import type { DialectValidator } from "./index";
import type { CypherOutput, ValidationResult } from "@/shared/types";

const READ_KEYWORDS = /\b(MATCH|OPTIONAL\s+MATCH|WHERE|WITH|RETURN|ORDER\s+BY|SKIP|LIMIT|UNWIND|YIELD|DISTINCT|AS|AND|OR|NOT|IN|STARTS\s+WITH|ENDS\s+WITH|CONTAINS|IS\s+NULL|IS\s+NOT\s+NULL)\b/i;

const WRITE_KEYWORDS_RE = /\b(CREATE|MERGE|DELETE|SET|REMOVE|DROP|FOREACH)\b/i;

const FORBIDDEN_KEYWORDS_RE = /\b(CALL|LOAD)\b/i;

function stripStringLiterals(query: string): string {
  let result = "";
  let inString = false;
  let stringChar = "";
  for (let i = 0; i < query.length; i++) {
    const ch = query[i];
    if (inString) {
      if (ch === "\\") {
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
    if (ch === '"' || ch === "'" || ch === "`") {
      inString = true;
      stringChar = ch;
      result += " ";
      continue;
    }
    result += ch;
  }
  return result;
}

function checkBalancedParens(query: string): string | null {
  let depth = 0;
  let inString = false;
  let stringChar = "";
  for (let i = 0; i < query.length; i++) {
    const ch = query[i];
    if (inString) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (ch === stringChar) {
        inString = false;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      inString = true;
      stringChar = ch;
      continue;
    }
    if (ch === "[") {
      let j = i + 1;
      while (j < query.length && query[j] !== "]") j++;
      i = j;
      continue;
    }
    if (ch === "(") depth++;
    if (ch === ")") {
      depth--;
      if (depth < 0) return "Thừa dấu ')'";
    }
  }
  if (depth !== 0) return `Thiếu ${depth} dấu ')' đóng cho '('`;
  return null;
}

export const cypherValidator: DialectValidator<CypherOutput> = {
  validate(output: CypherOutput): Promise<ValidationResult> {
    const errors: ValidationResult["errors"] = [];
    const warnings: ValidationResult["warnings"] = [];
    const facts: string[] = [];

    const query = output.query.trim();

    if (!query) {
      errors.push({
        code: "EMPTY_QUERY",
        message: "Truy vấn Cypher là bắt buộc",
        path: "query",
      });
      return Promise.resolve({ status: "invalid", errors, warnings, facts });
    }

    const stripped = stripStringLiterals(query);

    if (!/\bMATCH\b/i.test(stripped) && !/\bRETURN\b/i.test(stripped)) {
      errors.push({
        code: "MISSING_CORE_KEYWORD",
        message: "Truy vấn phải chứa ít nhất một trong: MATCH, RETURN",
        path: "query",
      });
    }

    const writeMatch = stripped.match(WRITE_KEYWORDS_RE);
    if (writeMatch) {
      const allWrites = stripped.match(new RegExp(WRITE_KEYWORDS_RE.source, "gi")) ?? [];
      errors.push({
        code: "WRITE_OPERATION",
        message: `Không cho phép thao tác ghi: ${[...new Set(allWrites.map((w) => w.toUpperCase()))].join(", ")}. Chỉ cho phép truy vấn đọc (MATCH/RETURN).`,
        path: "query",
      });
    }

    const forbiddenMatch = stripped.match(FORBIDDEN_KEYWORDS_RE);
    if (forbiddenMatch) {
      const allForbidden = stripped.match(new RegExp(FORBIDDEN_KEYWORDS_RE.source, "gi")) ?? [];
      errors.push({
        code: "FORBIDDEN_KEYWORD",
        message: `Từ khoá bị cấm: ${[...new Set(allForbidden.map((w) => w.toUpperCase()))].join(", ")}. Chúng có thể thực thi thủ tục tuỳ ý.`,
        path: "query",
      });
    }

    const parenError = checkBalancedParens(query);
    if (parenError) {
      errors.push({
        code: "UNBALANCED_PARENS",
        message: parenError,
        path: "query",
      });
    }

    const bracketMatches = query.match(/\[([^\]]*)\]/g);
    if (bracketMatches) {
      for (const bracket of bracketMatches) {
        const inner = bracket.slice(1, -1).trim();
        if (inner) facts.push(`Chi tiết quan hệ: [${inner}]`);
      }
    }

    const nodeMatches = query.match(/\(([^)]*)\)/g);
    if (nodeMatches) {
      facts.push(`Số mẫu node: ${nodeMatches.length}`);
    }

    if (/\bRETURN\b/i.test(stripped)) {
      facts.push("Có mệnh đề RETURN");
    }
    if (/\bWHERE\b/i.test(stripped)) {
      facts.push("Có bộ lọc WHERE");
    }
    if (/\bORDER\s+BY\b/i.test(stripped)) {
      facts.push("Có ORDER BY");
    }
    if (/\bLIMIT\b/i.test(stripped)) {
      facts.push("Có LIMIT");
    }

    if (!READ_KEYWORDS.test(stripped)) {
      warnings.push({
        code: "NO_RECOGNIZED_KEYWORDS",
        message: "Không tìm thấy từ khoá đọc nào của Cypher",
        path: "query",
      });
    }

    const status = errors.length > 0 ? "invalid" : warnings.length > 0 ? "warning" : "valid";
    return Promise.resolve({ status, errors, warnings, facts });
  },
};
