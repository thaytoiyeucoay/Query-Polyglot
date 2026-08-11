import type { Dialect, TranslationOutput } from "@/shared/types";
import { BACKTRACKING_PATTERNS } from "@/server/validators/javascript-regex";

export type LocalSignal = { code: string; message: string };

function sqlSignals(query: string): LocalSignal[] {
  const out: LocalSignal[] = [];
  if (/\bselect\s+\*/i.test(query)) {
    out.push({
      code: "SELECT_STAR",
      message:
        "SELECT * lấy toàn bộ cột — nên liệt kê cột cụ thể để giảm I/O và tránh vỡ khi schema đổi.",
    });
  }
  if (!/\bwhere\b/i.test(query)) {
    out.push({
      code: "NO_FILTER",
      message: "Không có WHERE — truy vấn quét toàn bộ bảng.",
    });
  }
  if (/\blike\s+'%/i.test(query)) {
    out.push({
      code: "LEADING_WILDCARD",
      message:
        "LIKE với '%' đứng đầu khiến index (nếu có) không dùng được — sẽ quét toàn bảng.",
    });
  }
  if (/\bwhere\b[\s\S]*\b(month|year|day|hour|lower|upper|trim|cast|to_char|date)\s*\(/i.test(query)) {
    out.push({
      code: "NON_SARGABLE",
      message:
        "WHERE gọi hàm trên cột (vd MONTH(...), LOWER(...)) khiến index không dùng được dù cột có index.",
    });
  }
  if (/\border\s+by\b/i.test(query) && !/\blimit\b/i.test(query)) {
    out.push({
      code: "UNBOUNDED_RESULT",
      message: "ORDER BY không kèm LIMIT có thể phải sắp xếp và trả về tập kết quả rất lớn.",
    });
  }
  return out;
}

function regexSignals(pattern: string): LocalSignal[] {
  const out: LocalSignal[] = [];
  if (BACKTRACKING_PATTERNS.some((bp) => bp.test(pattern))) {
    out.push({
      code: "REDOS_RISK",
      message:
        "Pattern có cấu trúc dễ gây catastrophic backtracking (ReDoS) — chi phí có thể bùng nổ với input dài.",
    });
  }
  if (/\(\?<[=!]/.test(pattern)) {
    out.push({
      code: "LOOKBEHIND",
      message: "Pattern dùng lookbehind — chỉ một số engine hỗ trợ (JS, PCRE2; Go RE2 thì không).",
    });
  }
  return out;
}

export function collectLocalSignals(
  dialect: Dialect,
  output: TranslationOutput
): LocalSignal[] {
  switch (dialect) {
    case "postgresql":
      return output.dialect === "postgresql" ? sqlSignals(output.query) : [];
    case "mysql":
      return output.dialect === "mysql" ? sqlSignals(output.query) : [];
    case "javascript-regex":
      return output.dialect === "javascript-regex" ? regexSignals(output.pattern) : [];
    case "ripgrep":
      return output.dialect === "ripgrep" ? regexSignals(output.pattern) : [];
    case "mongodb": {
      if (output.dialect !== "mongodb") return [];
      if (Object.keys(output.filter).length === 0) {
        return [
          {
            code: "FULL_SCAN",
            message: "Filter rỗng — truy vấn quét toàn bộ collection.",
          },
        ];
      }
      return [];
    }
    case "elasticsearch": {
      if (output.dialect !== "elasticsearch") return [];
      const body = output.query.query as Record<string, unknown> | undefined;
      if (!body || "match_all" in body) {
        return [
          {
            code: "FULL_SCAN",
            message: "match_all (hoặc thiếu query) — trả về toàn bộ index.",
          },
        ];
      }
      return [];
    }
    case "cypher": {
      if (output.dialect !== "cypher") return [];
      const q = output.query;
      if (/\(\s*[a-zA-Z_]*\s*\)/.test(q) && !/\bwhere\b/i.test(q)) {
        return [
          {
            code: "FULL_SCAN",
            message: "Node không nhãn và không WHERE — Neo4j phải duyệt toàn bộ node.",
          },
        ];
      }
      return [];
    }
    default:
      return [];
  }
}
