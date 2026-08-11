import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { explain } from "@/server/orchestration/explain";
import type { LlmGateway, LlmRequest, LlmResponse } from "@/server/llm/gateway";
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

function recordingGateway(content: string): { gateway: LlmGateway; calls: LlmRequest[] } {
  const calls: LlmRequest[] = [];
  const gateway: LlmGateway = {
    async complete(req: LlmRequest): Promise<LlmResponse> {
      calls.push(req);
      return { content, model: "test-model" };
    },
  };
  return { gateway, calls };
}

describe("explain", () => {
  it("returns summary, clauses and validation for a valid query", async () => {
    const llmReply = JSON.stringify({
      summary: "Lấy toàn bộ user từ bảng users.",
      clauses: [
        { fragment: "SELECT *", explanation: "chọn toàn bộ cột" },
        { fragment: "FROM users", explanation: "bảng nguồn" },
      ],
      warnings: [],
      assumptions: [],
    });
    const { gateway, calls } = recordingGateway(llmReply);

    const result = await explain({
      dialect: "postgresql" as Dialect,
      query: "SELECT * FROM users",
      gateway,
    });

    expect(calls.length).toBe(1);
    expect(result.mode).toBe("explain");
    expect(result.dialect).toBe("postgresql");
    expect(result.validation.status).toBe("valid");
    expect(result.summary).toContain("user");
    expect(result.clauses).toHaveLength(2);
    expect(result.warnings.some((w) => w.code === "SELECT_STAR")).toBe(true);
    expect(result.warnings.some((w) => w.code === "NO_FILTER")).toBe(true);
  });

  it("dedupes LLM warnings that duplicate local signals", async () => {
    const llmReply = JSON.stringify({
      summary: "x",
      clauses: [],
      warnings: [
        { code: "SELECT_STAR", message: "LLM bản trùng — phải bị lọc" },
        { code: "MISSING_INDEX", message: "cột email chưa có index" },
      ],
      assumptions: [],
    });
    const { gateway } = recordingGateway(llmReply);

    const result = await explain({
      dialect: "postgresql" as Dialect,
      query: "SELECT * FROM users",
      gateway,
    });

    const starWarnings = result.warnings.filter((w) => w.code === "SELECT_STAR");
    expect(starWarnings).toHaveLength(1);
    expect(starWarnings[0].message).not.toContain("LLM bản trùng");
    expect(result.warnings.some((w) => w.code === "MISSING_INDEX")).toBe(true);
  });

  it("still explains when source JSON is unparsable, with invalid validation", async () => {
    const llmReply = JSON.stringify({
      summary: "Đây là filter MongoDB lọc user aktif.",
      clauses: [],
      warnings: [],
      assumptions: [],
    });
    const { gateway, calls } = recordingGateway(llmReply);

    const result = await explain({
      dialect: "mongodb" as Dialect,
      query: "{not json",
      gateway,
    });

    expect(calls.length).toBe(1);
    expect(result.validation.status).toBe("invalid");
    expect(result.summary).toContain("MongoDB");
  });
});
