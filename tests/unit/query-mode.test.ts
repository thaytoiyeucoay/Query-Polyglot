import { describe, it, expect } from "vitest";
import { translationRequestSchema } from "@/shared/api-schema";
import { buildQueryPrompt } from "@/server/prompts/build-prompt";
import { computeSemanticDiff } from "@/server/semantic-diff/compare";
import type { TranslationOutput } from "@/shared/types";

describe("request schema — query mode", () => {
  it("accepts a valid query-mode request", () => {
    const result = translationRequestSchema.safeParse({
      mode: "query",
      sourceDialect: "postgresql",
      sourceQuery: "SELECT * FROM users",
      dialects: ["mongodb", "ripgrep"],
    });
    expect(result.success).toBe(true);
  });

  it("rejects query mode without sourceQuery", () => {
    const result = translationRequestSchema.safeParse({
      mode: "query",
      sourceDialect: "postgresql",
      dialects: ["mongodb"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects query mode without sourceDialect", () => {
    const result = translationRequestSchema.safeParse({
      mode: "query",
      sourceQuery: "SELECT 1",
      dialects: ["mongodb"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects query mode when all targets equal source", () => {
    const result = translationRequestSchema.safeParse({
      mode: "query",
      sourceDialect: "postgresql",
      sourceQuery: "SELECT 1",
      dialects: ["postgresql"],
    });
    expect(result.success).toBe(false);
  });

  it("still accepts legacy nl request without mode", () => {
    const result = translationRequestSchema.safeParse({
      prompt: "find emails",
      dialects: ["postgresql"],
    });
    expect(result.success).toBe(true);
  });

  it("rejects nl mode without prompt", () => {
    const result = translationRequestSchema.safeParse({
      mode: "nl",
      dialects: ["postgresql"],
    });
    expect(result.success).toBe(false);
  });
});

describe("buildQueryPrompt", () => {
  it("includes source query, source facts and target specs", () => {
    const prompt = buildQueryPrompt(
      "postgresql",
      "SELECT * FROM users JOIN orders ON users.id = orders.user_id",
      ["Câu lệnh là SELECT chỉ đọc"],
      ["mongodb", "ripgrep"]
    );
    expect(prompt).toContain("SELECT * FROM users JOIN orders");
    expect(prompt).toContain("Câu lệnh là SELECT chỉ đọc");
    expect(prompt).toContain("## MongoDB");
    expect(prompt).toContain("## ripgrep");
    expect(prompt).not.toContain("## PostgreSQL\n");
  });
});

describe("computeSemanticDiff — source-specific notes", () => {
  it("flags JOIN loss from SQL source to text target", () => {
    const source: TranslationOutput = {
      dialect: "postgresql",
      query: "SELECT * FROM users JOIN orders ON users.id = orders.user_id",
      parameters: [],
    };
    const targets: TranslationOutput[] = [
      { dialect: "ripgrep", pattern: "user", flags: [] },
    ];
    const entries = computeSemanticDiff(targets, new Map(), source);
    const loss = entries.find((e) => e.code === "SOURCE_LOSS_JOIN");
    expect(loss).toBeDefined();
    expect(loss?.dialects).toEqual(["ripgrep"]);
  });

  it("flags lookbehind loss from regex source to SQL target", () => {
    const source: TranslationOutput = {
      dialect: "javascript-regex",
      pattern: "(?<=@)\\w+",
      flags: "",
    };
    const targets: TranslationOutput[] = [
      { dialect: "postgresql", query: "SELECT 1", parameters: [] },
    ];
    const entries = computeSemanticDiff(targets, new Map(), source);
    expect(entries.some((e) => e.code === "SOURCE_LOSS_LOOKBEHIND")).toBe(true);
  });

  it("does not duplicate when target-side join note already exists", () => {
    const source: TranslationOutput = {
      dialect: "postgresql",
      query: "SELECT * FROM a JOIN b ON a.id = b.a_id",
      parameters: [],
    };
    const targets: TranslationOutput[] = [
      { dialect: "mysql", query: "SELECT * FROM a JOIN b ON a.id = b.a_id", parameters: [] },
      { dialect: "ripgrep", pattern: "x", flags: [] },
    ];
    const entries = computeSemanticDiff(targets, new Map(), source);
    expect(entries.some((e) => e.code === "JOIN_NOT_EXPRESSIBLE")).toBe(true);
    expect(entries.some((e) => e.code === "SOURCE_LOSS_JOIN")).toBe(false);
  });

  it("emits no source notes when source unused capability", () => {
    const source: TranslationOutput = {
      dialect: "postgresql",
      query: "SELECT * FROM users",
      parameters: [],
    };
    const targets: TranslationOutput[] = [
      { dialect: "ripgrep", pattern: "user", flags: [] },
    ];
    const entries = computeSemanticDiff(targets, new Map(), source);
    expect(entries.some((e) => e.code.startsWith("SOURCE_LOSS_"))).toBe(false);
  });
});
