import { Parser } from "node-sql-parser";
import type { DialectValidator } from "./index";
import type { PostgresqlOutput, TranslationContext, ValidationResult } from "@/shared/types";

const parser = new Parser();

const FORBIDDEN_STATEMENT_TYPES = new Set([
  "insert",
  "update",
  "delete",
  "drop",
  "alter",
  "create",
  "truncate",
  "grant",
  "revoke",
]);

function stripStringLiterals(sql: string): string {
  let result = "";
  let inString = false;
  let stringChar = "";
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (inString) {
      if (ch === stringChar && sql[i + 1] === stringChar) {
        i++;
        continue;
      }
      if (ch === stringChar) {
        inString = false;
        result += " ";
        continue;
      }
      continue;
    }
    if (ch === "'") {
      inString = true;
      stringChar = "'";
      result += " ";
      continue;
    }
    result += ch;
  }
  return result;
}

function extractTableNames(ast: unknown[]): Set<string> {
  const tables = new Set<string>();
  function walk(node: unknown): void {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (typeof obj.table === "string") {
      tables.add(obj.table.toLowerCase());
    }
    for (const value of Object.values(obj)) {
      walk(value);
    }
  }
  walk(ast);
  return tables;
}

export const postgresqlValidator: DialectValidator<PostgresqlOutput> = {
  validate(output: PostgresqlOutput, context: TranslationContext): Promise<ValidationResult> {
    const errors: ValidationResult["errors"] = [];
    const warnings: ValidationResult["warnings"] = [];
    const facts: string[] = [];

    const query = output.query.trim();

    if (/--|\/\*/.test(query)) {
      warnings.push({
        code: "SQL_COMMENTS",
        message: "Truy vấn chứa comment SQL, có thể là dấu hiệu rủi ro injection",
        path: "query",
      });
    }

    let ast: unknown[] | null = null;
    try {
      const parsed = parser.astify(query, { database: "postgresql" });
      ast = Array.isArray(parsed) ? parsed : [parsed];
      facts.push("Truy vấn parse thành công dưới dạng PostgreSQL");
    } catch (err) {
      errors.push({
        code: "PARSE_ERROR",
        message: `Parse SQL thất bại: ${err instanceof Error ? err.message : String(err)}`,
        path: "query",
      });
      return Promise.resolve({ status: "invalid", errors, warnings, facts });
    }

    if (ast && ast.length > 1) {
      errors.push({
        code: "MULTIPLE_STATEMENTS",
        message: "Truy vấn chứa nhiều câu lệnh",
        path: "query",
      });
    }

    if (ast && ast.length >= 1) {
      const stmt = ast[0] as { type?: string };
      const stmtType = (stmt.type ?? "").toLowerCase();

      if (FORBIDDEN_STATEMENT_TYPES.has(stmtType)) {
        errors.push({
          code: "FORBIDDEN_STATEMENT",
          message: `Loại câu lệnh '${stmtType}' không được phép; chỉ cho phép SELECT`,
          path: "query",
        });
      } else if (stmtType === "select") {
        facts.push("Câu lệnh là SELECT chỉ đọc");
      }
    }

    const stripped = stripStringLiterals(query);
    const placeholderCount = (stripped.match(/\$\d+/g) ?? []).length;
    if (placeholderCount > 0 && output.parameters.length === 0) {
      warnings.push({
        code: "PARAMETERS_MISSING",
        message:
          "Các mốc $1, $2... là placeholder tham số — mảng parameters hiện trống nên giá trị cụ thể chưa được điền. Kết quả chưa đầy đủ.",
        path: "parameters",
      });
    } else if (placeholderCount > 0 && output.parameters.length !== placeholderCount) {
      warnings.push({
        code: "PARAMETER_MISMATCH",
        message: `Tìm thấy ${placeholderCount} placeholder nhưng chỉ có ${output.parameters.length} tham số`,
        path: "parameters",
      });
    }

    if (context.sqlSchema && ast) {
      checkSchemaReferences(ast, context.sqlSchema, warnings, facts);
    }

    const status = errors.length > 0 ? "invalid" : warnings.length > 0 ? "warning" : "valid";
    return Promise.resolve({ status, errors, warnings, facts });
  },
};

function checkSchemaReferences(
  ast: unknown[],
  schema: Record<string, Record<string, string>>,
  warnings: ValidationResult["warnings"],
  facts: string[]
): void {
  const schemaTables = new Set(Object.keys(schema).map((t) => t.toLowerCase()));
  const referencedTables = extractTableNames(ast);

  for (const table of referencedTables) {
    if (schemaTables.has(table)) {
      facts.push(`Tham chiếu bảng đã biết: ${table}`);
    } else {
      warnings.push({
        code: "UNKNOWN_TABLE",
        message: `Bảng '${table}' không có trong schema được cung cấp`,
        path: "query",
      });
    }
  }
}
