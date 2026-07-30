import type { DialectValidator } from "./index";
import type { MongodbOutput, ValidationResult } from "@/shared/types";

const ALLOWED_OPERATORS = new Set([
  "$eq",
  "$gt",
  "$gte",
  "$lt",
  "$lte",
  "$ne",
  "$in",
  "$nin",
  "$and",
  "$or",
  "$nor",
  "$not",
  "$exists",
  "$type",
  "$regex",
  "$elemMatch",
  "$size",
  "$all",
  "$mod",
]);

const FORBIDDEN_OPERATORS = new Set(["$where", "$function", "$accumulator"]);

function getMaxDepth(obj: unknown, current = 0): number {
  if (obj === null || typeof obj !== "object") return current;
  if (Array.isArray(obj)) {
    if (obj.length === 0) return current;
    return Math.max(...obj.map((v) => getMaxDepth(v, current + 1)));
  }
  const values = Object.values(obj as Record<string, unknown>);
  if (values.length === 0) return current;
  return Math.max(...values.map((v) => getMaxDepth(v, current + 1)));
}

function isBsonSafe(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean") return true;
  if (typeof value === "bigint") return true;
  if (value instanceof Date) return true;
  if (Array.isArray(value)) return value.every(isBsonSafe);
  if (typeof value === "object") {
    return Object.values(value).every(isBsonSafe);
  }
  return false;
}

function findOperators(obj: unknown, path: string[] = []): string[] {
  const found: string[] = [];
  if (obj === null || typeof obj !== "object") return found;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (k.startsWith("$")) found.push([...path, k].join("."));
    found.push(...findOperators(v, [...path, k]));
  }
  return found;
}

export const mongodbValidator: DialectValidator<MongodbOutput> = {
  validate(output: MongodbOutput): Promise<ValidationResult> {
    const errors: ValidationResult["errors"] = [];
    const warnings: ValidationResult["warnings"] = [];
    const facts: string[] = [];

    if (!output.collection || output.collection.trim().length === 0) {
      errors.push({
        code: "EMPTY_COLLECTION",
        message: "Tên collection là bắt buộc",
        path: "collection",
      });
    }

    if (/\$|\./.test(output.collection)) {
      errors.push({
        code: "INVALID_COLLECTION",
        message: "Tên collection không được chứa '$' hoặc '.'",
        path: "collection",
      });
    }

    const filter = output.filter;
    if (!filter || typeof filter !== "object") {
      errors.push({
        code: "EMPTY_FILTER",
        message: "Filter phải là một object khác rỗng",
        path: "filter",
      });
      return Promise.resolve({ status: "invalid", errors, warnings, facts });
    }

    const serialized = JSON.stringify(filter);
    if (serialized.length > 8192) {
      errors.push({
        code: "FILTER_TOO_LARGE",
        message: `Filter sau khi serialize vượt giới hạn 8KB (${serialized.length} byte)`,
        path: "filter",
      });
    }

    const depth = getMaxDepth(filter);
    if (depth > 10) {
      errors.push({
        code: "FILTER_TOO_DEEP",
        message: `Độ sâu lồng nhau của filter là ${depth}, vượt quá giới hạn 10`,
        path: "filter",
      });
    }
    facts.push(`Độ sâu filter: ${depth}`);

    if (!isBsonSafe(filter)) {
      errors.push({
        code: "NON_BSON_SAFE",
        message: "Filter chứa các giá trị không an toàn với BSON",
        path: "filter",
      });
    }

    const operators = findOperators(filter);
    const forbidden = operators.filter((op) => {
      const last = op.split(".").pop() ?? "";
      return FORBIDDEN_OPERATORS.has(last);
    });
    if (forbidden.length > 0) {
      errors.push({
        code: "FORBIDDEN_OPERATOR",
        message: `Phát hiện operator bị cấm: ${forbidden.join(", ")}. Chúng cho phép thực thi mã tuỳ ý.`,
        path: "filter",
      });
    }

    const unknown = operators.filter((op) => {
      const last = op.split(".").pop() ?? "";
      return !ALLOWED_OPERATORS.has(last) && !FORBIDDEN_OPERATORS.has(last);
    });
    if (unknown.length > 0) {
      warnings.push({
        code: "UNKNOWN_OPERATOR",
        message: `Operator không nhận diện được: ${unknown.join(", ")}`,
        path: "filter",
      });
    }

    const usedOps = [...new Set(operators.map((o) => o.split(".").pop()))];
    if (usedOps.length > 0) {
      facts.push(`Các operator đã dùng: ${usedOps.join(", ")}`);
    }

    if (output.projection) {
      facts.push("Đã chỉ định Projection");
    }
    if (output.sort) {
      const sortKeys = Object.keys(output.sort);
      facts.push(`Sắp xếp (Sort) theo: ${sortKeys.join(", ")}`);
    }

    const status = errors.length > 0 ? "invalid" : warnings.length > 0 ? "warning" : "valid";
    return Promise.resolve({ status, errors, warnings, facts });
  },
};
