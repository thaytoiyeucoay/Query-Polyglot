import { describe, it, expect } from "vitest";
import { computeSemanticDiff } from "@/server/semantic-diff/compare";
import type { Dialect, TranslationOutput } from "@/shared/types";

describe("computeSemanticDiff", () => {
  it("returns empty for single dialect", () => {
    const translations: TranslationOutput[] = [
      { dialect: "postgresql", query: "SELECT 1", parameters: [] },
    ];
    const result = computeSemanticDiff(translations, new Map());
    expect(result).toHaveLength(0);
  });

  it("adds CONTEXT_REQUIRED when SQL and text-based dialects coexist", () => {
    const translations: TranslationOutput[] = [
      { dialect: "postgresql", query: "SELECT 1", parameters: [] },
      { dialect: "javascript-regex", pattern: "test", flags: "" },
    ];
    const result = computeSemanticDiff(translations, new Map());
    expect(result.some((e) => e.code === "CONTEXT_REQUIRED")).toBe(true);
  });

  it("detects capability gaps", () => {
    const translations: TranslationOutput[] = [
      { dialect: "postgresql", query: "SELECT 1", parameters: [] },
      { dialect: "ripgrep", pattern: "test", flags: [] },
    ];
    const result = computeSemanticDiff(translations, new Map());
    expect(result.some((e) => e.code.startsWith("CAPABILITY_GAP_"))).toBe(true);
  });

  it("warns about lookbehind engine mismatch", () => {
    const translations: TranslationOutput[] = [
      { dialect: "javascript-regex", pattern: "(?<=@)\\w+", flags: "" },
      { dialect: "ripgrep", pattern: "@\\w+", flags: [] },
    ];
    const result = computeSemanticDiff(translations, new Map());
    expect(result.some((e) => e.code === "LOOKBEHIND_ENGINE_MISMATCH")).toBe(true);
  });

  it("does not warn about lookbehind when pcre2 flag is present", () => {
    const translations: TranslationOutput[] = [
      { dialect: "javascript-regex", pattern: "(?<=@)\\w+", flags: "" },
      { dialect: "ripgrep", pattern: "(?<=@)\\w+", flags: ["--pcre2"] },
    ];
    const facts = new Map<Dialect, string[]>();
    const result = computeSemanticDiff(translations, facts);
    expect(result.some((e) => e.code === "LOOKBEHIND_ENGINE_MISMATCH")).toBe(false);
  });

  it("warns about JOIN not expressible in non-SQL dialects", () => {
    const translations: TranslationOutput[] = [
      { dialect: "postgresql", query: "SELECT * FROM users JOIN orders ON users.id = orders.user_id", parameters: [] },
      { dialect: "ripgrep", pattern: "user", flags: [] },
    ];
    const result = computeSemanticDiff(translations, new Map());
    expect(result.some((e) => e.code === "JOIN_NOT_EXPRESSIBLE")).toBe(true);
  });
});
