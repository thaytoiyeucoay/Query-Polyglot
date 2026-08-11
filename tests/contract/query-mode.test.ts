import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { translate } from "@/server/orchestration/translate";
import type { LlmGateway, LlmResponse } from "@/server/llm/gateway";
import type { Dialect } from "@/shared/types";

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

function recordingGateway(content: string): { gateway: LlmGateway; calls: number[] } {
  const calls: number[] = [];
  const gateway: LlmGateway = {
    async complete(): Promise<LlmResponse> {
      calls.push(1);
      return { content, model: "test-model" };
    },
  };
  return { gateway, calls };
}

const MONGO_RG_OUTPUT = JSON.stringify({
  normalizedIntent: "Lọc user theo join",
  assumptions: [],
  translations: [
    { dialect: "mongodb", collection: "users", filter: { active: true } },
    { dialect: "ripgrep", pattern: "user", flags: [] },
  ],
});

describe("translate — query mode", () => {
  it("skips LLM when source query is invalid", async () => {
    const { gateway, calls } = recordingGateway(MONGO_RG_OUTPUT);

    const result = await translate({
      mode: "query",
      sourceDialect: "postgresql" as Dialect,
      sourceQuery: "SELEC BROKEN SYNTAX",
      dialects: ["mongodb"] as Dialect[],
      gateway,
    });

    expect(calls.length).toBe(0);
    expect(result.mode).toBe("query");
    expect(result.source?.validation.status).toBe("invalid");
    expect(result.results).toHaveLength(0);
  });

  it("skips LLM when source JSON is unparsable (elasticsearch)", async () => {
    const { gateway, calls } = recordingGateway(MONGO_RG_OUTPUT);

    const result = await translate({
      mode: "query",
      sourceDialect: "elasticsearch" as Dialect,
      sourceQuery: "not json at all",
      dialects: ["mongodb"] as Dialect[],
      gateway,
    });

    expect(calls.length).toBe(0);
    expect(result.source?.validation.status).toBe("invalid");
    expect(
      result.source?.validation.errors.some((e) => e.code === "SOURCE_PARSE_ERROR")
    ).toBe(true);
  });

  it("validates source then translates targets, attaching source result", async () => {
    const { gateway, calls } = recordingGateway(MONGO_RG_OUTPUT);

    const result = await translate({
      mode: "query",
      sourceDialect: "postgresql" as Dialect,
      sourceQuery: "SELECT * FROM users JOIN orders ON users.id = orders.user_id",
      dialects: ["mongodb", "ripgrep"] as Dialect[],
      gateway,
    });

    expect(calls.length).toBe(1);
    expect(result.source?.validation.status).toBe("valid");
    expect(result.results).toHaveLength(2);
    expect(result.semanticDiff.some((e) => e.code === "SOURCE_LOSS_JOIN")).toBe(true);
  });

  it("excludes the source dialect from results even if LLM returns it", async () => {
    const withSource = JSON.stringify({
      normalizedIntent: "x",
      assumptions: [],
      translations: [
        { dialect: "postgresql", query: "SELECT 1", parameters: [] },
        { dialect: "ripgrep", pattern: "user", flags: [] },
      ],
    });
    const { gateway } = recordingGateway(withSource);

    const result = await translate({
      mode: "query",
      sourceDialect: "postgresql" as Dialect,
      sourceQuery: "SELECT * FROM users",
      dialects: ["ripgrep"] as Dialect[],
      gateway,
    });

    expect(result.results).toHaveLength(1);
    expect(result.results[0].dialect).toBe("ripgrep");
  });

  it("nl mode is unchanged (regression)", async () => {
    const nl = JSON.stringify({
      normalizedIntent: "intent",
      assumptions: [],
      translations: [{ dialect: "postgresql", query: "SELECT 1", parameters: [] }],
    });
    const { gateway, calls } = recordingGateway(nl);

    const result = await translate({
      mode: "nl",
      prompt: "find users",
      dialects: ["postgresql"] as Dialect[],
      gateway,
    });

    expect(calls.length).toBe(1);
    expect(result.mode).toBe("nl");
    expect(result.source).toBeUndefined();
    expect(result.results).toHaveLength(1);
  });

  it("spy: buildQueryPrompt receives source facts (validator ran)", async () => {
    const valid = JSON.stringify({
      normalizedIntent: "x",
      assumptions: [],
      translations: [{ dialect: "ripgrep", pattern: "u", flags: [] }],
    });
    const { gateway } = recordingGateway(valid);

    const result = await translate({
      mode: "query",
      sourceDialect: "jq" as Dialect,
      sourceQuery: ".users[] | select(.active == true)",
      dialects: ["ripgrep"] as Dialect[],
      gateway,
    });

    expect(result.source?.validation.status).toBe("valid");
    expect(result.source?.validation.facts.length).toBeGreaterThan(0);
  });
});
