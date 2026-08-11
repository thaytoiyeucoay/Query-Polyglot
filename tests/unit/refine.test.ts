import { describe, it, expect } from "vitest";
import { translationRequestSchema } from "@/shared/api-schema";
import { buildRefinePrompt } from "@/server/prompts/build-prompt";

const VALID_PREVIOUS = {
  normalizedIntent: "intent",
  assumptions: [],
  translations: [
    { dialect: "postgresql", query: "SELECT 1", parameters: [] },
    { dialect: "mongodb", collection: "users", filter: {} },
  ],
};

const VALID_BASE = {
  mode: "nl",
  prompt: "tìm user",
  dialects: ["postgresql", "mongodb"],
};

describe("request schema — refine mode", () => {
  it("accepts a valid refine request", () => {
    const result = translationRequestSchema.safeParse({
      mode: "refine",
      base: VALID_BASE,
      previous: VALID_PREVIOUS,
      instruction: "giới hạn 20 dòng",
      refineDialects: ["postgresql"],
    });
    expect(result.success).toBe(true);
  });

  it("rejects refine without instruction", () => {
    const result = translationRequestSchema.safeParse({
      mode: "refine",
      base: VALID_BASE,
      previous: VALID_PREVIOUS,
      refineDialects: ["postgresql"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects refineDialects not present in previous results", () => {
    const result = translationRequestSchema.safeParse({
      mode: "refine",
      base: VALID_BASE,
      previous: VALID_PREVIOUS,
      instruction: "sửa",
      refineDialects: ["cypher"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects refine without base", () => {
    const result = translationRequestSchema.safeParse({
      mode: "refine",
      previous: VALID_PREVIOUS,
      instruction: "sửa",
      refineDialects: ["postgresql"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects when turn limit reached", () => {
    const result = translationRequestSchema.safeParse({
      mode: "refine",
      base: VALID_BASE,
      previous: { ...VALID_PREVIOUS, refinedTurn: 10 },
      instruction: "sửa",
      refineDialects: ["postgresql"],
    });
    expect(result.success).toBe(false);
  });

  it("validates base constraints inside refine", () => {
    const result = translationRequestSchema.safeParse({
      mode: "refine",
      base: { mode: "query", dialects: ["mongodb"] },
      previous: VALID_PREVIOUS,
      instruction: "sửa",
      refineDialects: ["postgresql"],
    });
    expect(result.success).toBe(false);
  });
});

describe("buildRefinePrompt", () => {
  it("includes instruction and dialects to regenerate", () => {
    const prompt = buildRefinePrompt("giới hạn 20 dòng", ["postgresql"]);
    expect(prompt).toContain("giới hạn 20 dòng");
    expect(prompt).toContain("postgresql");
  });
});
