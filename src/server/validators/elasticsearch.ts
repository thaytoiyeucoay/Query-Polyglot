import type { DialectValidator } from "./index";
import type { ElasticsearchOutput, ValidationResult } from "@/shared/types";

const ALLOWED_QUERY_CLAUSES = new Set([
  "query",
  "size",
  "from",
  "sort",
  "_source",
  "aggs",
  "aggregations",
  "highlight",
  "track_total_hits",
]);

const ALLOWED_QUERY_TYPES = new Set([
  "match",
  "match_phrase",
  "match_all",
  "match_none",
  "term",
  "terms",
  "range",
  "exists",
  "prefix",
  "wildcard",
  "regexp",
  "bool",
  "constant_score",
  "ids",
]);

const FORBIDDEN_ES_KEYS = ["script", "script_fields", "runtime_mappings"];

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

function findKey(obj: unknown, keys: Set<string>, path: string[] = []): string[] {
  const found: string[] = [];
  if (obj === null || typeof obj !== "object") return found;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (keys.has(k)) found.push([...path, k].join("."));
    found.push(...findKey(v, keys, [...path, k]));
  }
  return found;
}

export const elasticsearchValidator: DialectValidator<ElasticsearchOutput> = {
  validate(output: ElasticsearchOutput): Promise<ValidationResult> {
    const errors: ValidationResult["errors"] = [];
    const warnings: ValidationResult["warnings"] = [];
    const facts: string[] = [];

    if (!output.index || output.index.trim().length === 0) {
      errors.push({
        code: "EMPTY_INDEX",
        message: "Tên index là bắt buộc",
        path: "index",
      });
    }

    if (/[*?\\/]/.test(output.index)) {
      warnings.push({
        code: "WILDCARD_INDEX",
        message: "Tên index chứa ký tự wildcard hoặc ký tự đặc biệt",
        path: "index",
      });
    }

    const query = output.query;
    if (!query || typeof query !== "object" || Object.keys(query).length === 0) {
      errors.push({
        code: "EMPTY_QUERY",
        message: "Thân query phải là một object khác rỗng",
        path: "query",
      });
      return Promise.resolve({ status: "invalid", errors, warnings, facts });
    }

    const serialized = JSON.stringify(query);
    if (serialized.length > 8192) {
      errors.push({
        code: "QUERY_TOO_LARGE",
        message: `Query sau khi serialize vượt giới hạn 8KB (${serialized.length} byte)`,
        path: "query",
      });
    }

    const depth = getMaxDepth(query);
    if (depth > 10) {
      errors.push({
        code: "QUERY_TOO_DEEP",
        message: `Độ sâu lồng nhau của query là ${depth}, vượt quá giới hạn 10`,
        path: "query",
      });
    }
    facts.push(`Độ sâu query: ${depth}`);

    const forbidden = findKey(query, new Set(FORBIDDEN_ES_KEYS));
    if (forbidden.length > 0) {
      errors.push({
        code: "FORBIDDEN_CLAUSE",
        message: `Phát hiện mệnh đề bị cấm: ${forbidden.join(", ")}. Không cho phép script chạy phía server.`,
        path: "query",
      });
    }

    const topKeys = Object.keys(query);
    const unknownTop = topKeys.filter((k) => !ALLOWED_QUERY_CLAUSES.has(k));
    if (unknownTop.length > 0) {
      warnings.push({
        code: "UNKNOWN_TOP_KEY",
        message: `Khóa cấp đỉnh không nhận diện được: ${unknownTop.join(", ")}`,
        path: "query",
      });
    }

    const queryBody = query.query as Record<string, unknown> | undefined;
    if (queryBody && typeof queryBody === "object") {
      const queryTypes = Object.keys(queryBody);
      const unknownTypes = queryTypes.filter((t) => !ALLOWED_QUERY_TYPES.has(t));
      if (unknownTypes.length > 0) {
        warnings.push({
          code: "UNKNOWN_QUERY_TYPE",
          message: `Loại query không nhận diện được: ${unknownTypes.join(", ")}`,
          path: "query.query",
        });
      }
      facts.push(`Loại truy vấn: ${queryTypes.join(", ")}`);
    }

    if (typeof query.size === "number" && query.size > 10000) {
      warnings.push({
        code: "LARGE_SIZE",
        message: "size vượt quá 10000; có thể gây vấn đề hiệu năng",
        path: "query.size",
      });
    }

    const status = errors.length > 0 ? "invalid" : warnings.length > 0 ? "warning" : "valid";
    return Promise.resolve({ status, errors, warnings, facts });
  },
};
