import { describe, it, expect } from "vitest";
import OpenAI from "openai";
import { OpenAiCompatibleGateway } from "@/server/llm/openai-compatible";
import type { LlmRequest } from "@/server/llm/gateway";

const config = {
  baseURL: "https://fake.example.com/v1",
  apiKey: "sk-fake",
  model: "fake-model",
  timeoutMs: 5000,
  jsonMode: "auto" as const,
};

const dummyRequest: LlmRequest = {
  systemPrompt: "test",
  userPrompt: "test",
};

function makeGatewayWithMockCreate(mockCreate: () => Promise<unknown>): OpenAiCompatibleGateway {
  const gw = new OpenAiCompatibleGateway(config);
  (gw as unknown as { client: { chat: { completions: { create: () => Promise<unknown> } } } }).client = {
    chat: { completions: { create: mockCreate } },
  };
  return gw;
}

describe("openai-compatible error mapping", () => {
  it("maps APIConnectionTimeoutError to timeout", async () => {
    const gw = makeGatewayWithMockCreate(async () => {
      throw new OpenAI.APIConnectionTimeoutError();
    });

    await expect(gw.complete(dummyRequest)).rejects.toMatchObject({
      kind: "timeout",
    });
  });

  it("maps APIUserAbortError to aborted", async () => {
    const gw = makeGatewayWithMockCreate(async () => {
      throw new OpenAI.APIUserAbortError();
    });

    await expect(gw.complete(dummyRequest)).rejects.toMatchObject({
      kind: "aborted",
    });
  });

  it("maps 401 APIError to auth", async () => {
    const gw = makeGatewayWithMockCreate(async () => {
      throw new OpenAI.APIError(401, {}, "Unauthorized", {} as never);
    });

    await expect(gw.complete(dummyRequest)).rejects.toMatchObject({
      kind: "auth",
    });
  });

  it("maps 429 APIError to rate_limit", async () => {
    const gw = makeGatewayWithMockCreate(async () => {
      throw new OpenAI.APIError(429, {}, "Rate limited", {} as never);
    });

    await expect(gw.complete(dummyRequest)).rejects.toMatchObject({
      kind: "rate_limit",
    });
  });

  it("maps 400 APIError with schema mode to fallback (object then none)", async () => {
    let callCount = 0;
    const gw = makeGatewayWithMockCreate(async () => {
      callCount++;
      if (callCount <= 2) {
        throw new OpenAI.APIError(400, {}, "Bad request: unsupported response_format", {} as never);
      }
      return {
        choices: [{ message: { content: '{"normalizedIntent":"x","assumptions":[],"translations":[{"dialect":"postgresql","query":"SELECT 1","parameters":[]}]}' } }],
        model: "fake-model",
      };
    });

    const result = await gw.complete(dummyRequest);
    expect(result.content).toContain("normalizedIntent");
    expect(callCount).toBe(3);
  });

  it("maps 500 APIError to upstream", async () => {
    const gw = makeGatewayWithMockCreate(async () => {
      throw new OpenAI.APIError(500, {}, "Internal server error", {} as never);
    });

    await expect(gw.complete(dummyRequest)).rejects.toMatchObject({
      kind: "upstream",
    });
  });

  it("AbortError name maps to aborted", async () => {
    const gw = makeGatewayWithMockCreate(async () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    });

    await expect(gw.complete(dummyRequest)).rejects.toMatchObject({
      kind: "aborted",
    });
  });
});
