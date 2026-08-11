import { describe, it, expect } from "vitest";
import { translationRequestSchema } from "@/shared/api-schema";
import { collectLocalSignals } from "@/server/explain/local-signals";
import { buildExplainPrompt } from "@/server/prompts/explain";
import type { TranslationOutput } from "@/shared/types";

describe("request schema — explain mode", () => {
  it("accepts a valid explain request", () => {
    const result = translationRequestSchema.safeParse({
      mode: "explain",
      sourceDialect: "postgresql",
      sourceQuery: "SELECT * FROM users",
    });
    expect(result.success).toBe(true);
  });

  it("rejects explain without sourceQuery", () => {
    const result = translationRequestSchema.safeParse({
      mode: "explain",
      sourceDialect: "postgresql",
    });
    expect(result.success).toBe(false);
  });

  it("rejects explain without sourceDialect", () => {
    const result = translationRequestSchema.safeParse({
      mode: "explain",
      sourceQuery: "SELECT 1",
    });
    expect(result.success).toBe(false);
  });
});

describe("collectLocalSignals", () => {
  it("flags SELECT_STAR and NO_FILTER", () => {
    const out: TranslationOutput = { dialect: "postgresql", query: "SELECT * FROM users", parameters: [] };
    const signals = collectLocalSignals("postgresql", out);
    expect(signals.some((s) => s.code === "SELECT_STAR")).toBe(true);
    expect(signals.some((s) => s.code === "NO_FILTER")).toBe(true);
  });

  it("flags LEADING_WILDCARD", () => {
    const out: TranslationOutput = {
      dialect: "mysql",
      query: "SELECT id FROM users WHERE name LIKE '%k'",
      parameters: [],
    };
    const signals = collectLocalSignals("mysql", out);
    expect(signals.some((s) => s.code === "LEADING_WILDCARD")).toBe(true);
  });

  it("flags NON_SARGABLE", () => {
    const out: TranslationOutput = {
      dialect: "mysql",
      query: "SELECT id FROM users WHERE MONTH(birth_date) = 8",
      parameters: [],
    };
    const signals = collectLocalSignals("mysql", out);
    expect(signals.some((s) => s.code === "NON_SARGABLE")).toBe(true);
  });

  it("flags UNBOUNDED_RESULT", () => {
    const out: TranslationOutput = {
      dialect: "postgresql",
      query: "SELECT id FROM users WHERE active = true ORDER BY created_at",
      parameters: [],
    };
    const signals = collectLocalSignals("postgresql", out);
    expect(signals.some((s) => s.code === "UNBOUNDED_RESULT")).toBe(true);
  });

  it("flags REDOS_RISK for dangerous regex", () => {
    const out: TranslationOutput = { dialect: "javascript-regex", pattern: "(a+)+b", flags: "" };
    const signals = collectLocalSignals("javascript-regex", out);
    expect(signals.some((s) => s.code === "REDOS_RISK")).toBe(true);
  });

  it("flags FULL_SCAN for match_all and empty mongo filter", () => {
    const es: TranslationOutput = { dialect: "elasticsearch", index: "users", query: { query: { match_all: {} } } };
    expect(collectLocalSignals("elasticsearch", es).some((s) => s.code === "FULL_SCAN")).toBe(true);

    const mongo: TranslationOutput = { dialect: "mongodb", collection: "users", filter: {} };
    expect(collectLocalSignals("mongodb", mongo).some((s) => s.code === "FULL_SCAN")).toBe(true);
  });

  it("flags FULL_SCAN for label-less cypher without WHERE", () => {
    const out: TranslationOutput = { dialect: "cypher", query: "MATCH (n) RETURN n" };
    expect(collectLocalSignals("cypher", out).some((s) => s.code === "FULL_SCAN")).toBe(true);
  });

  it("returns nothing for a clean query", () => {
    const out: TranslationOutput = {
      dialect: "postgresql",
      query: "SELECT id, email FROM users WHERE email LIKE $1 LIMIT 20",
      parameters: ["%@example.com"],
    };
    expect(collectLocalSignals("postgresql", out)).toHaveLength(0);
  });
});

describe("buildExplainPrompt", () => {
  it("includes query, facts and signals", () => {
    const prompt = buildExplainPrompt(
      "postgresql",
      "SELECT * FROM users",
      ["Câu lệnh là SELECT chỉ đọc"],
      [{ code: "SELECT_STAR", message: "SELECT * lấy toàn bộ cột" }]
    );
    expect(prompt).toContain("SELECT * FROM users");
    expect(prompt).toContain("Câu lệnh là SELECT chỉ đọc");
    expect(prompt).toContain("SELECT_STAR");
  });
});
