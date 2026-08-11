import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { refine } from "@/server/orchestration/translate";
import type { LlmGateway, LlmRequest, LlmResponse } from "@/server/llm/gateway";
import type { Dialect, TranslationOutput } from "@/shared/types";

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

const PREV_PG: TranslationOutput = {
  dialect: "postgresql",
  query: "SELECT * FROM users",
  parameters: [],
};
const PREV_MONGO: TranslationOutput = {
  dialect: "mongodb",
  collection: "users",
  filter: { active: true },
};

function recordingGateway(content: string): {
  gateway: LlmGateway;
  calls: LlmRequest[];
} {
  const calls: LlmRequest[] = [];
  const gateway: LlmGateway = {
    async complete(req: LlmRequest): Promise<LlmResponse> {
      calls.push(req);
      return { content, model: "test-model" };
    },
  };
  return { gateway, calls };
}

describe("refine", () => {
  it("regenerates only selected dialects and keeps the rest", async () => {
    const llmReply = JSON.stringify({
      normalizedIntent: "intent đã tinh chỉnh",
      assumptions: ["giới hạn 20 dòng"],
      translations: [
        { dialect: "postgresql", query: "SELECT * FROM users LIMIT 20", parameters: [] },
      ],
    });
    const { gateway, calls } = recordingGateway(llmReply);

    const result = await refine({
      base: { mode: "nl", prompt: "tìm user", dialects: ["postgresql", "mongodb"] as Dialect[] },
      previous: {
        normalizedIntent: "intent cũ",
        assumptions: ["giả định cũ"],
        translations: [PREV_PG, PREV_MONGO],
      },
      instruction: "giới hạn 20 dòng",
      refineDialects: ["postgresql"] as Dialect[],
      gateway,
    });

    expect(calls.length).toBe(1);
    expect(result.results).toHaveLength(2);
    expect(result.refinedDialects).toEqual(["postgresql"]);

    const pg = result.results.find((r) => r.dialect === "postgresql");
    const mongo = result.results.find((r) => r.dialect === "mongodb");
    expect((pg?.output as { query?: string }).query).toContain("LIMIT 20");
    expect((mongo?.output as { filter?: unknown }).filter).toEqual({ active: true });
  });

  it("sends 3-turn history with the previous output as assistant message", async () => {
    const llmReply = JSON.stringify({
      normalizedIntent: "x",
      assumptions: [],
      translations: [
        { dialect: "postgresql", query: "SELECT * FROM users LIMIT 20", parameters: [] },
      ],
    });
    const { gateway, calls } = recordingGateway(llmReply);

    await refine({
      base: { mode: "nl", prompt: "tìm user", dialects: ["postgresql"] as Dialect[] },
      previous: {
        normalizedIntent: "intent cũ",
        assumptions: [],
        translations: [PREV_PG],
      },
      instruction: "giới hạn 20 dòng",
      refineDialects: ["postgresql"] as Dialect[],
      gateway,
    });

    const history = calls[0].history;
    expect(history).toBeDefined();
    expect(history?.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(history?.[1].content).toContain('"dialect":"postgresql"');
    expect(history?.[2].content).toContain("giới hạn 20 dòng");
    expect(calls[0].userPrompt).toContain("giới hạn 20 dòng");
  });

  it("merges previous and new assumptions without duplicates", async () => {
    const llmReply = JSON.stringify({
      normalizedIntent: "x",
      assumptions: ["giả định cũ", "giả định mới"],
      translations: [
        { dialect: "postgresql", query: "SELECT * FROM users LIMIT 20", parameters: [] },
      ],
    });
    const { gateway } = recordingGateway(llmReply);

    const result = await refine({
      base: { mode: "nl", prompt: "tìm user", dialects: ["postgresql"] as Dialect[] },
      previous: {
        normalizedIntent: "intent cũ",
        assumptions: ["giả định cũ"],
        translations: [PREV_PG],
      },
      instruction: "sửa",
      refineDialects: ["postgresql"] as Dialect[],
      gateway,
    });

    expect(result.assumptions).toEqual(["giả định cũ", "giả định mới"]);
  });

  it("re-validates source and attaches it in query mode", async () => {
    const llmReply = JSON.stringify({
      normalizedIntent: "x",
      assumptions: [],
      translations: [{ dialect: "ripgrep", pattern: "user", flags: [] }],
    });
    const { gateway, calls } = recordingGateway(llmReply);

    const result = await refine({
      base: {
        mode: "query",
        sourceDialect: "postgresql" as Dialect,
        sourceQuery: "SELECT * FROM users",
        dialects: ["postgresql", "ripgrep"] as Dialect[],
      },
      previous: {
        normalizedIntent: "intent cũ",
        assumptions: [],
        translations: [PREV_PG, { dialect: "ripgrep", pattern: "u", flags: [] }],
      },
      instruction: "đổi pattern",
      refineDialects: ["ripgrep"] as Dialect[],
      gateway,
    });

    expect(calls.length).toBe(1);
    expect(result.source?.validation.status).toBe("valid");
    expect(result.mode).toBe("query");
    expect(calls[0].history?.[0].content).toContain("SELECT * FROM users");
  });

  it("skips LLM when query-mode source is invalid", async () => {
    const { gateway, calls } = recordingGateway("{}");

    const result = await refine({
      base: {
        mode: "query",
        sourceDialect: "postgresql" as Dialect,
        sourceQuery: "SELEC BROKEN",
        dialects: ["postgresql", "ripgrep"] as Dialect[],
      },
      previous: {
        normalizedIntent: "x",
        assumptions: [],
        translations: [PREV_PG],
      },
      instruction: "sửa",
      refineDialects: ["ripgrep"] as Dialect[],
      gateway,
    });

    expect(calls.length).toBe(0);
    expect(result.source?.validation.status).toBe("invalid");
    expect(result.results).toHaveLength(0);
  });
});
