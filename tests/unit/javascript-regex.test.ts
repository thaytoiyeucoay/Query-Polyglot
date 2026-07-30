import { describe, it, expect } from "vitest";
import { javascriptRegexValidator } from "@/server/validators/javascript-regex";

const ctx = {};

describe("javascriptRegexValidator", () => {
  it("validates a correct pattern", async () => {
    const result = await javascriptRegexValidator.validate(
      { dialect: "javascript-regex", pattern: "[a-z]+@example\\.com", flags: "i" },
      ctx
    );
    expect(result.status).toBe("valid");
    expect(result.errors).toHaveLength(0);
  });

  it("rejects invalid flags", async () => {
    const result = await javascriptRegexValidator.validate(
      { dialect: "javascript-regex", pattern: "test", flags: "z" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "INVALID_FLAGS")).toBe(true);
  });

  it("rejects conflicting u and v flags", async () => {
    const result = await javascriptRegexValidator.validate(
      { dialect: "javascript-regex", pattern: "test", flags: "uv" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "CONFLICTING_FLAGS")).toBe(true);
  });

  it("rejects uncompilable pattern", async () => {
    const result = await javascriptRegexValidator.validate(
      { dialect: "javascript-regex", pattern: "[invalid", flags: "" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "COMPILE_ERROR")).toBe(true);
  });

  it("warns about potential backtracking", async () => {
    const result = await javascriptRegexValidator.validate(
      { dialect: "javascript-regex", pattern: "(a+)+b", flags: "" },
      ctx
    );
    expect(result.warnings.some((w) => w.code === "POTENTIAL_BACKTRACKING")).toBe(true);
  });

  it("reports facts for flags", async () => {
    const result = await javascriptRegexValidator.validate(
      { dialect: "javascript-regex", pattern: "test", flags: "gi" },
      ctx
    );
    expect(result.facts.some((f) => f.includes("Global"))).toBe(true);
    expect(result.facts.some((f) => f.includes("Case-insensitive"))).toBe(true);
  });
});
