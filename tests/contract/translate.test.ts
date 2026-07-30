import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { LlmError } from "@/server/llm/gateway";
import type { LlmGateway, LlmResponse } from "@/server/llm/gateway";
import { translate } from "@/server/orchestration/translate";
import type { Dialect } from "@/shared/types";

const VALID_OUTPUT = {
  normalizedIntent: "Find users by email domain",
  assumptions: ["Assumes table users exists"],
  translations: [
    {
      dialect: "postgresql",
      query: "SELECT * FROM users WHERE email LIKE $1",
      parameters: ["%@example.com"],
    },
    {
      dialect: "javascript-regex",
      pattern: "@example\\.com$",
      flags: "i",
    },
  ],
};

function mockGateway(response: Partial<LlmResponse> & { content: string }): LlmGateway {
  return {
    async complete(): Promise<LlmResponse> {
      return {
        content: response.content,
        model: response.model ?? "test-model",
        usage: response.usage,
      };
    },
  };
}

function mockErrorGateway(error: LlmError): LlmGateway {
  return {
    async complete(): Promise<LlmResponse> {
      throw error;
    },
  };
}

const originalEnv = process.env;

beforeEach(() => {
  process.env = { ...originalEnv };
  process.env.LLM_BASE_URL = "https://llm.example.com/v1";
  process.env.LLM_API_KEY = "sk-test-key-123456789012345678901234";
  process.env.LLM_MODEL = "test-model";
  process.env.LLM_TIMEOUT_MS = "5000";
  process.env.LLM_JSON_MODE = "auto";
});

afterEach(() => {
  process.env = originalEnv;
});

describe("translate — contract tests", () => {
  it("returns valid translation on success", async () => {
    const gateway = mockGateway({ content: JSON.stringify(VALID_OUTPUT) });

    const result = await translate({
      prompt: "Find users with email from example.com",
      dialects: ["postgresql", "javascript-regex"] as Dialect[],
      gateway,
    });

    expect(result.requestId).toMatch(/^req_/);
    expect(result.normalizedIntent).toBe("Find users by email domain");
    expect(result.results).toHaveLength(2);
    expect(result.meta.retried).toBe(false);
    expect(result.meta.model).toBe("test-model");
  });

  it("retries once on invalid output then succeeds", async () => {
    let callCount = 0;
    const gateway: LlmGateway = {
      async complete(): Promise<LlmResponse> {
        callCount++;
        if (callCount === 1) {
          return { content: "not json at all", model: "test-model" };
        }
        return { content: JSON.stringify(VALID_OUTPUT), model: "test-model" };
      },
    };

    const result = await translate({
      prompt: "Find users",
      dialects: ["postgresql"] as Dialect[],
      gateway,
    });

    expect(result.meta.retried).toBe(true);
    expect(result.results).toHaveLength(1);
    expect(result.results[0].dialect).toBe("postgresql");
  });

  it("throws LLM_TIMEOUT on timeout error", async () => {
    const gateway = mockErrorGateway(new LlmError("timeout", "timed out"));

    await expect(
      translate({ prompt: "test", dialects: ["postgresql"] as Dialect[], gateway })
    ).rejects.toMatchObject({
      code: "LLM_TIMEOUT",
      statusCode: 504,
      retryable: true,
    });
  });

  it("throws LLM_AUTH_ERROR on auth failure (no retry)", async () => {
    const gateway = mockErrorGateway(new LlmError("auth", "bad key"));

    await expect(
      translate({ prompt: "test", dialects: ["postgresql"] as Dialect[], gateway })
    ).rejects.toMatchObject({
      code: "LLM_AUTH_ERROR",
      statusCode: 502,
      retryable: false,
    });
  });

  it("throws LLM_RATE_LIMIT on rate limit", async () => {
    const gateway = mockErrorGateway(new LlmError("rate_limit", "too many"));

    await expect(
      translate({ prompt: "test", dialects: ["postgresql"] as Dialect[], gateway })
    ).rejects.toMatchObject({
      code: "LLM_RATE_LIMIT",
      statusCode: 429,
      retryable: true,
    });
  });

  it("throws LLM_INVALID_OUTPUT when retry also fails", async () => {
    const gateway = mockGateway({ content: "still not json" });

    await expect(
      translate({ prompt: "test", dialects: ["postgresql"] as Dialect[], gateway })
    ).rejects.toMatchObject({
      code: "LLM_INVALID_OUTPUT",
      retryable: true,
    });
  });

  it("throws REQUEST_ABORTED on abort", async () => {
    const gateway = mockErrorGateway(new LlmError("aborted", "cancelled"));

    await expect(
      translate({ prompt: "test", dialects: ["postgresql"] as Dialect[], gateway })
    ).rejects.toMatchObject({
      code: "REQUEST_ABORTED",
      statusCode: 499,
      retryable: false,
    });
  });

  it("extracts JSON from markdown fence", async () => {
    const gateway = mockGateway({
      content: "```json\n" + JSON.stringify(VALID_OUTPUT) + "\n```",
    });

    const result = await translate({
      prompt: "test",
      dialects: ["postgresql"] as Dialect[],
      gateway,
    });

    expect(result.normalizedIntent).toBe("Find users by email domain");
  });

  it("returns partial results when one dialect is invalid", async () => {
    const output = {
      normalizedIntent: "test",
      assumptions: [],
      translations: [
        { dialect: "postgresql", query: "SELECT * FROM users", parameters: [] },
        { dialect: "javascript-regex", pattern: "[invalid", flags: "" },
      ],
    };
    const gateway = mockGateway({ content: JSON.stringify(output) });

    const result = await translate({
      prompt: "test",
      dialects: ["postgresql", "javascript-regex"] as Dialect[],
      gateway,
    });

    expect(result.results).toHaveLength(2);
    const pg = result.results.find((r) => r.dialect === "postgresql");
    const js = result.results.find((r) => r.dialect === "javascript-regex");
    expect(pg?.validation.status).toBe("valid");
    expect(js?.validation.status).toBe("invalid");
  });

  it("does not leak API key in response", async () => {
    const gateway = mockGateway({ content: JSON.stringify(VALID_OUTPUT) });

    const result = await translate({
      prompt: "test",
      dialects: ["postgresql"] as Dialect[],
      gateway,
    });

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("sk-test-key");
    expect(serialized).not.toContain("LLM_API_KEY");
  });

  it("generates semantic diff for multiple dialects", async () => {
    const gateway = mockGateway({ content: JSON.stringify(VALID_OUTPUT) });

    const result = await translate({
      prompt: "test",
      dialects: ["postgresql", "javascript-regex"] as Dialect[],
      gateway,
    });

    expect(result.semanticDiff.length).toBeGreaterThan(0);
    expect(result.semanticDiff.some((e) => e.code === "CONTEXT_REQUIRED")).toBe(true);
  });
});
