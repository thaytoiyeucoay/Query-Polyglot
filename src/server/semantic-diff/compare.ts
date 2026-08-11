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

const DIALECT_LABELS: Record<Dialect, string> = {
  "javascript-regex": "JavaScript Regex",
  postgresql: "PostgreSQL",
  ripgrep: "ripgrep",
  elasticsearch: "Elasticsearch",
  mongodb: "MongoDB",
  mysql: "MySQL",
  jq: "jq",
  cypher: "Cypher",
};

const STRUCTURAL_CAPS: Capability[] = [
  "join",
  "graph_traversal",
  "lookbehind",
  "backreferences",
  "parameterized_query",
  "aggregation",
];

const CONCEPT_CODES: Partial<Record<Capability, string[]>> = {
  join: ["JOIN_NOT_EXPRESSIBLE"],
  graph_traversal: ["GRAPH_TRAVERSAL_NOT_EXPRESSIBLE"],
  lookbehind: ["LOOKBEHIND_ENGINE_MISMATCH"],
};

const LOSS_SEVERITY: Partial<Record<Capability, "info" | "warning">> = {
  join: "warning",
  graph_traversal: "warning",
  lookbehind: "warning",
  backreferences: "warning",
};

export function computeSemanticDiff(
  translations: TranslationOutput[],
  factsByDialect: Map<Dialect, string[]>,
  source?: TranslationOutput
): SemanticDiffEntry[] {
  const entries: SemanticDiffEntry[] = [];
  const dialects = translations.map((t) => t.dialect);

  if (dialects.length < 2 && !source) return entries;

  addContextRequiredNote(dialects, entries);
  addCapabilityGaps(dialects, entries);
  addPatternFeatureNotes(translations, factsByDialect, entries);
  addJoinNotes(translations, entries);
  addGraphNotes(translations, entries);

  if (source) {
    addSourceSpecificNotes(source, translations, entries);
  }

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
  if (dialects.length < 2) return;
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

function sqlQuery(o: TranslationOutput): string {
  return o.dialect === "postgresql" || o.dialect === "mysql" ? o.query : "";
}

function regexPattern(o: TranslationOutput): string {
  return o.dialect === "javascript-regex" ? o.pattern : "";
}

function cypherQuery(o: TranslationOutput): string {
  return o.dialect === "cypher" ? o.query : "";
}

function sourceUses(cap: Capability, source: TranslationOutput): boolean {
  switch (cap) {
    case "join":
      return /\bjoin\b/i.test(sqlQuery(source));
    case "graph_traversal":
      return /-\[.*\]->|<-\[.*\]-|-\[.*\]-/.test(cypherQuery(source));
    case "lookbehind":
      return /\(\?<[=!]/.test(regexPattern(source));
    case "backreferences":
      return /\\[1-9]/.test(regexPattern(source));
    case "parameterized_query":
      return /\$\d+/.test(sqlQuery(source)) || /\?/.test(sqlQuery(source));
    case "aggregation": {
      if (/\bgroup\s+by\b|\bcount\s*\(|\bsum\s*\(|\bavg\s*\(|\bmin\s*\(|\bmax\s*\(/i.test(sqlQuery(source))) {
        return true;
      }
      if (source.dialect === "elasticsearch") {
        return "aggs" in source.query || "aggregations" in source.query;
      }
      return false;
    }
    default:
      return false;
  }
}

const LOSS_MESSAGE: Record<Capability, (src: string, dst: string) => string> = {
  join: (src, dst) =>
    `Truy vấn nguồn (${src}) dùng JOIN để kết hợp nhiều nguồn dữ liệu; bản ${dst} không biểu diễn được join nên phần kết hợp này bị mất hoặc chỉ còn xấp xỉ.`,
  graph_traversal: (src, dst) =>
    `Truy vấn nguồn (${src}) duyệt quan hệ đồ thị giữa các node; ${dst} không có khái niệm duyệt đồ thị nên phần này không thể chuyển sang.`,
  lookbehind: (src, dst) =>
    `Pattern nguồn (${src}) dùng lookbehind; engine mặc định của ${dst} không hỗ trợ lookbehind (cần --pcre2 ở ripgrep).`,
  backreferences: (src, dst) =>
    `Pattern nguồn (${src}) dùng backreference tới nhóm đã capture; ${dst} không hỗ trợ backreference.`,
  parameterized_query: (src, dst) =>
    `Truy vấn nguồn (${src}) tách tham số ra khỏi câu lệnh; ${dst} không có cơ chế placeholder tham số nên giá trị phải nhúng trực tiếp.`,
  aggregation: (src, dst) =>
    `Truy vấn nguồn (${src}) có phép tổng hợp (GROUP BY / aggregation); ${dst} không biểu diễn được phép tổng hợp tương đương.`,
  structured_data: () => "",
  full_text_search: () => "",
  unicode_property: () => "",
  file_filtering: () => "",
  multiline: () => "",
  case_insensitive: () => "",
  schema_awareness: () => "",
  nested_documents: () => "",
  json_transformation: () => "",
};

function hasEntryForDialect(
  entries: SemanticDiffEntry[],
  dialect: Dialect,
  cap: Capability
): boolean {
  const codes = CONCEPT_CODES[cap] ?? [];
  const own = `SOURCE_LOSS_${cap.toUpperCase()}`;
  return entries.some(
    (e) => e.dialects.includes(dialect) && (codes.includes(e.code) || e.code === own)
  );
}

function addSourceSpecificNotes(
  source: TranslationOutput,
  translations: TranslationOutput[],
  entries: SemanticDiffEntry[]
): void {
  const srcLabel = DIALECT_LABELS[source.dialect];

  for (const target of translations) {
    if (target.dialect === source.dialect) continue;
    const dstLabel = DIALECT_LABELS[target.dialect];

    for (const cap of STRUCTURAL_CAPS) {
      if (CAPABILITY_MATRIX[source.dialect][cap] !== "full") continue;
      if (CAPABILITY_MATRIX[target.dialect][cap] !== "none") continue;
      if (!sourceUses(cap, source)) continue;
      if (hasEntryForDialect(entries, target.dialect, cap)) continue;

      entries.push({
        code: `SOURCE_LOSS_${cap.toUpperCase()}`,
        severity: LOSS_SEVERITY[cap] ?? "info",
        dialects: [target.dialect],
        message: LOSS_MESSAGE[cap](srcLabel, dstLabel),
      });
    }
  }
}
