import { describe, it, expect } from "vitest";
import { translationRequestSchema } from "@/shared/api-schema";

describe("translationRequestSchema", () => {
  it("accepts a valid request", () => {
    const input = {
      prompt: "Find users with email from example.com",
      dialects: ["javascript-regex", "postgresql"],
    };
    const result = translationRequestSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it("accepts a request with context", () => {
    const input = {
      prompt: "Find recent users",
      dialects: ["postgresql"],
      context: {
        sqlSchema: { users: { id: "uuid", email: "text" } },
        sampleInput: "alice@example.com",
        timezone: "Asia/Bangkok",
      },
    };
    const result = translationRequestSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it("rejects empty prompt", () => {
    const result = translationRequestSchema.safeParse({
      prompt: "",
      dialects: ["postgresql"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty dialects", () => {
    const result = translationRequestSchema.safeParse({
      prompt: "test",
      dialects: [],
    });
    expect(result.success).toBe(false);
  });

  it("rejects duplicate dialects", () => {
    const result = translationRequestSchema.safeParse({
      prompt: "test",
      dialects: ["postgresql", "postgresql"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects unknown dialect", () => {
    const result = translationRequestSchema.safeParse({
      prompt: "test",
      dialects: ["redis"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects prompt exceeding max length", () => {
    const result = translationRequestSchema.safeParse({
      prompt: "a".repeat(4001),
      dialects: ["postgresql"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects too many dialects", () => {
    const result = translationRequestSchema.safeParse({
      prompt: "test",
      dialects: ["javascript-regex", "postgresql", "ripgrep", "javascript-regex", "postgresql", "ripgrep"],
    });
    expect(result.success).toBe(false);
  });
});
