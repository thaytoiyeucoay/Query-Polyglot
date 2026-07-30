import { describe, it, expect } from "vitest";
import { tryParseLlmOutput, extractJsonFromText } from "@/server/llm/output-schema";

describe("tryParseLlmOutput", () => {
  it("parses valid output", () => {
    const input = {
      normalizedIntent: "Find emails",
      assumptions: [],
      translations: [
        { dialect: "javascript-regex", pattern: "@example\\.com", flags: "g" },
      ],
    };
    const result = tryParseLlmOutput(input);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.normalizedIntent).toBe("Find emails");
      expect(result.data.translations).toHaveLength(1);
    }
  });

  it("rejects missing normalizedIntent", () => {
    const result = tryParseLlmOutput({
      assumptions: [],
      translations: [{ dialect: "postgresql", query: "SELECT 1", parameters: [] }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects unknown dialect", () => {
    const result = tryParseLlmOutput({
      normalizedIntent: "test",
      assumptions: [],
      translations: [{ dialect: "mongodb", filter: {} }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty translations", () => {
    const result = tryParseLlmOutput({
      normalizedIntent: "test",
      assumptions: [],
      translations: [],
    });
    expect(result.success).toBe(false);
  });

  it("accepts postgresql with parameters", () => {
    const result = tryParseLlmOutput({
      normalizedIntent: "test",
      assumptions: ["assumes table exists"],
      translations: [
        { dialect: "postgresql", query: "SELECT * FROM users WHERE id = $1", parameters: [1, "test", true, null] },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("accepts ripgrep with fileGlob", () => {
    const result = tryParseLlmOutput({
      normalizedIntent: "test",
      assumptions: [],
      translations: [
        { dialect: "ripgrep", pattern: "TODO", flags: ["--ignore-case"], fileGlob: "*.ts" },
      ],
    });
    expect(result.success).toBe(true);
  });
});

describe("extractJsonFromText", () => {
  it("parses pure JSON", () => {
    const result = extractJsonFromText('{"key": "value"}');
    expect(result).toEqual({ key: "value" });
  });

  it("extracts JSON from markdown fence", () => {
    const result = extractJsonFromText('```json\n{"key": "value"}\n```');
    expect(result).toEqual({ key: "value" });
  });

  it("extracts JSON from surrounding text", () => {
    const result = extractJsonFromText('Here is the result: {"key": "value"} done');
    expect(result).toEqual({ key: "value" });
  });

  it("returns null for non-JSON", () => {
    const result = extractJsonFromText("no json here");
    expect(result).toBeNull();
  });
});
