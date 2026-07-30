import type { Dialect, SemanticDiffEntry, TranslationOutput } from "@/shared/types";
import {
  CAPABILITY_MATRIX,
  CAPABILITY_DESCRIPTIONS,
  type Capability,
} from "./capabilities";

const TEXT_DIALECTS: Dialect[] = ["javascript-regex", "ripgrep"];
const SQL_DIALECTS: Dialect[] = ["postgresql", "mysql"];
const NOSQL_DIALECTS: Dialect[] = ["elasticsearch", "mongodb"];
const JSON_DIALECTS: Dialect[] = ["jq", "elasticsearch", "mongodb"];

export function computeSemanticDiff(
  translations: TranslationOutput[],
  factsByDialect: Map<Dialect, string[]>
): SemanticDiffEntry[] {
  const entries: SemanticDiffEntry[] = [];
  const dialects = translations.map((t) => t.dialect);

  if (dialects.length < 2) return entries;

  addContextRequiredNote(dialects, entries);
  addCapabilityGaps(dialects, entries);
  addPatternFeatureNotes(translations, factsByDialect, entries);
  addJoinNotes(translations, entries);
  addGraphNotes(translations, entries);

  return entries;
}

function addContextRequiredNote(dialects: Dialect[], entries: SemanticDiffEntry[]): void {
  const hasStructured = dialects.some((d) => SQL_DIALECTS.includes(d) || NOSQL_DIALECTS.includes(d) || d === "cypher");
  const hasTextBased = dialects.some((d) => TEXT_DIALECTS.includes(d));

  if (hasStructured && hasTextBased) {
    const structured = dialects.filter((d) => SQL_DIALECTS.includes(d) || NOSQL_DIALECTS.includes(d) || d === "cypher");
    entries.push({
      code: "CONTEXT_REQUIRED",
      severity: "info",
      dialects: structured,
      message:
        "Các dialect có cấu trúc (SQL, NoSQL, Cypher) làm việc trên dữ liệu có kiểu và schema; regex và ripgrep làm việc trên text thô. Kết quả không so sánh trực tiếp được nếu không có dataset.",
    });
  }
}

function addCapabilityGaps(dialects: Dialect[], entries: SemanticDiffEntry[]): void {
  const capabilities = Object.keys(CAPABILITY_MATRIX[dialects[0]]) as Capability[];

  for (const cap of capabilities) {
    const supportLevels = dialects.map((d) => ({
      dialect: d,
      support: CAPABILITY_MATRIX[d][cap],
    }));

    const hasFull = supportLevels.some((s) => s.support === "full");
    const hasNone = supportLevels.some((s) => s.support === "none");

    if (hasFull && hasNone) {
      const fullDialects = supportLevels.filter((s) => s.support === "full").map((s) => s.dialect);
      const noneDialects = supportLevels.filter((s) => s.support === "none").map((s) => s.dialect);

      entries.push({
        code: `CAPABILITY_GAP_${cap.toUpperCase()}`,
        severity: "info",
        dialects: noneDialects,
        message: `${CAPABILITY_DESCRIPTIONS[cap]}: ${fullDialects.join(", ")} hỗ trợ nhưng ${noneDialects.join(", ")} không.`,
      });
    }
  }
}

function addPatternFeatureNotes(
  translations: TranslationOutput[],
  factsByDialect: Map<Dialect, string[]>,
  entries: SemanticDiffEntry[]
): void {
  const jsRegex = translations.find((t) => t.dialect === "javascript-regex");
  const ripgrep = translations.find((t) => t.dialect === "ripgrep");

  if (jsRegex && jsRegex.dialect === "javascript-regex") {
    const pattern = jsRegex.pattern;
    if (/\(\?<[=!]/.test(pattern) && ripgrep) {
      const rgFacts = factsByDialect.get("ripgrep") ?? [];
      const hasPcre2 = rgFacts.some((f) => f.includes("pcre2")) ||
        (ripgrep.dialect === "ripgrep" && ripgrep.flags.includes("--pcre2"));
      if (!hasPcre2) {
        entries.push({
          code: "LOOKBEHIND_ENGINE_MISMATCH",
          severity: "warning",
          dialects: ["ripgrep"],
          message:
            "JavaScript regex dùng lookbehind, nhưng engine mặc định của ripgrep không hỗ trợ. Thêm flag --pcre2 vào ripgrep để có hành vi tương đương.",
        });
      }
    }
  }
}

function addJoinNotes(translations: TranslationOutput[], entries: SemanticDiffEntry[]): void {
  const dialects = translations.map((t) => t.dialect);

  for (const sqlDialect of SQL_DIALECTS) {
    const sqlOutput = translations.find((t) => t.dialect === sqlDialect);
    if (!sqlOutput) continue;

    const query = sqlOutput.dialect === "postgresql" || sqlOutput.dialect === "mysql"
      ? sqlOutput.query.toLowerCase()
      : "";

    if (query.includes("join")) {
      const otherDialects = dialects.filter((d) => !SQL_DIALECTS.includes(d));
      if (otherDialects.length > 0) {
        entries.push({
          code: "JOIN_NOT_EXPRESSIBLE",
          severity: "warning",
          dialects: otherDialects,
          message: `${sqlDialect === "postgresql" ? "PostgreSQL" : "MySQL"} dùng JOIN để kết hợp nhiều bảng. Các dialect text và NoSQL không thể biểu diễn join nhiều nguồn.`,
        });
      }
      break;
    }
  }
}

function addGraphNotes(translations: TranslationOutput[], entries: SemanticDiffEntry[]): void {
  const dialects = translations.map((t) => t.dialect);
  const cypher = translations.find((t) => t.dialect === "cypher");

  if (cypher && cypher.dialect === "cypher") {
    const query = cypher.query;
    const hasGraphTraversal = /-\[.*\]->|<-\[.*\]-|-\[.*\]-/.test(query);
    if (hasGraphTraversal) {
      const otherDialects = dialects.filter((d) => d !== "cypher");
      if (otherDialects.length > 0) {
        entries.push({
          code: "GRAPH_TRAVERSAL_NOT_EXPRESSIBLE",
          severity: "warning",
          dialects: otherDialects,
          message:
            "Cypher duyệt quan hệ đồ thị giữa các node. Các dialect khác không có khái niệm duyệt đồ thị.",
        });
      }
    }
  }

  const hasJson = dialects.some((d) => JSON_DIALECTS.includes(d));
  const hasNonJson = dialects.some((d) => !JSON_DIALECTS.includes(d) && !TEXT_DIALECTS.includes(d));
  if (hasJson && hasNonJson) {
    const jqOutput = translations.find((t) => t.dialect === "jq");
    if (jqOutput && jqOutput.dialect === "jq" && jqOutput.filter.includes("|")) {
      entries.push({
        code: "JSON_PIPELINE_NOT_EXPRESSIBLE",
        severity: "info",
        dialects: dialects.filter((d) => d !== "jq"),
        message:
          "jq dùng pipeline để biến đổi JSON từng bước. SQL và Cypher không có mô hình biến đổi theo chuỗi tương đương.",
      });
    }
  }
}
