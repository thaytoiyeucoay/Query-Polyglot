import type { Dialect } from "@/shared/types";
import type { LocalSignal } from "@/server/explain/local-signals";

export function buildExplainSystemPrompt(): string {
  return `You are QueryPolyglot Explain. You analyze a query in any supported dialect and explain it in Vietnamese for a developer audience. Return ONLY valid JSON matching the required schema. No markdown fences, no commentary.`;
}

export function buildExplainPrompt(
  dialect: Dialect,
  query: string,
  facts: string[],
  signals: LocalSignal[]
): string {
  const sections: string[] = [];

  sections.push(`Explain the following ${dialect} query in Vietnamese.`);
  sections.push("");
  sections.push("## Query");
  sections.push("```");
  sections.push(query);
  sections.push("```");

  if (facts.length > 0) {
    sections.push("");
    sections.push("## Local validator facts");
    for (const f of facts) sections.push(`- ${f}`);
  }

  if (signals.length > 0) {
    sections.push("");
    sections.push("## Local analyzer signals (already detected — do not repeat verbatim, expand with query-specific detail)");
    for (const s of signals) sections.push(`- [${s.code}] ${s.message}`);
  }

  sections.push("");
  sections.push(
    `Return a JSON object:
{
  "summary": "1-3 câu tóm tắt query này làm gì, bằng tiếng Việt",
  "clauses": [{"fragment": "<đoạn trích nguyên văn từ query>", "explanation": "<vai trò của mệnh đề đó>"}],
  "warnings": [{"code": "<MÃ_NGẮN>", "message": "<cảnh báo cụ thể, tiếng Việt>"}],
  "assumptions": ["<giả định nếu có>"]
}
Rules:
- clauses: đi qua từng mệnh đề chính (WHERE, JOIN, ORDER BY, LIMIT, $lookup, aggs, flags...); fragment phải là chuỗi con nguyên văn của query.
- warnings: chỉ nêu vấn đề cụ thể và hành động được (full scan, index không dùng được, SELECT *, ReDoS, wildcard đầu...); trả mảng rỗng nếu không có gì.
- Viết tự nhiên, dành cho lập trình viên; không dịch máy móc.`
  );

  return sections.join("\n");
}
