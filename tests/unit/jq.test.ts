import { describe, it, expect } from "vitest";
import { jqValidator } from "@/server/validators/jq";

const ctx = {};

describe("jqValidator", () => {
  it("validates a correct filter", async () => {
    const result = await jqValidator.validate(
      { dialect: "jq", filter: ".users[] | select(.active == true) | .email" },
      ctx
    );
    expect(result.status).toBe("valid");
    expect(result.errors).toHaveLength(0);
  });

  it("validates a simple field access", async () => {
    const result = await jqValidator.validate(
      { dialect: "jq", filter: ".name" },
      ctx
    );
    expect(result.status).toBe("valid");
  });

  it("rejects unbalanced brackets", async () => {
    const result = await jqValidator.validate(
      { dialect: "jq", filter: ".users[ | .name" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "UNBALANCED_BRACKETS")).toBe(true);
  });

  it("rejects unbalanced parens", async () => {
    const result = await jqValidator.validate(
      { dialect: "jq", filter: "select(.active" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "UNBALANCED_BRACKETS")).toBe(true);
  });

  it("rejects stray pipe at start", async () => {
    const result = await jqValidator.validate(
      { dialect: "jq", filter: "| .name" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "STRAY_PIPE")).toBe(true);
  });

  it("rejects empty filter", async () => {
    const result = await jqValidator.validate(
      { dialect: "jq", filter: "" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "EMPTY_FILTER")).toBe(true);
  });

  it("reports features in facts", async () => {
    const result = await jqValidator.validate(
      { dialect: "jq", filter: ".users[] | select(.active) | map(.email)" },
      ctx
    );
    expect(result.facts.some((f) => f.includes("array iteration"))).toBe(true);
    expect(result.facts.some((f) => f.includes("select()"))).toBe(true);
    expect(result.facts.some((f) => f.includes("map()"))).toBe(true);
  });
});
