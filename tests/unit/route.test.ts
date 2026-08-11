import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockCheck, mockTranslate, mockRefine, mockExplain, TranslationError } = vi.hoisted(() => {
  class TranslationError extends Error {
    readonly code: string;
    readonly retryable: boolean;
    readonly statusCode: number;
    constructor(code: string, message: string, statusCode: number, retryable = false) {
      super(message);
      this.code = code;
      this.retryable = retryable;
      this.statusCode = statusCode;
    }
  }
  return {
    mockCheck: vi.fn(),
    mockTranslate: vi.fn(),
    mockRefine: vi.fn(),
    mockExplain: vi.fn(),
    TranslationError,
  };
});

vi.mock("@/server/config/rate-limiter", () => ({
  getRateLimiter: () => ({ check: mockCheck }),
  getClientIp: () => "1.2.3.4",
}));

vi.mock("@/server/orchestration/translate", () => ({
  translate: mockTranslate,
  refine: mockRefine,
  TranslationError,
}));

vi.mock("@/server/orchestration/explain", () => ({
  explain: mockExplain,
}));

import { POST } from "@/app/api/translations/route";

const VALID_BODY = JSON.stringify({ prompt: "find emails", dialects: ["postgresql"] });

function makeRequest(body: string): NextRequest {
  return new NextRequest("http://localhost/api/translations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

beforeEach(() => {
  mockCheck.mockReset();
  mockTranslate.mockReset();
  mockRefine.mockReset();
  mockExplain.mockReset();
  mockCheck.mockReturnValue({ allowed: true, remaining: 5, resetAt: Date.now() + 60_000 });
});

describe("POST /api/translations", () => {
  it("returns 400 on malformed JSON body", async () => {
    const res = await POST(makeRequest("{not json"));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("INVALID_REQUEST");
    expect(mockTranslate).not.toHaveBeenCalled();
  });

  it("returns 400 when schema validation fails", async () => {
    const res = await POST(makeRequest(JSON.stringify({ dialects: ["postgresql"] })));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("INVALID_REQUEST");
    expect(mockTranslate).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After when rate limited", async () => {
    mockCheck.mockReturnValue({ allowed: false, remaining: 0, resetAt: Date.now() + 30_000 });
    const res = await POST(makeRequest(VALID_BODY));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
    const json = await res.json();
    expect(json.error.code).toBe("RATE_LIMITED");
    expect(mockTranslate).not.toHaveBeenCalled();
  });

  it("returns 200 with body and remaining header on success", async () => {
    mockTranslate.mockResolvedValue({
      requestId: "req_abc",
      normalizedIntent: "intent",
      assumptions: [],
      results: [],
      semanticDiff: [],
      meta: { model: "m", retried: false, durationMs: 1 },
    });
    const res = await POST(makeRequest(VALID_BODY));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.requestId).toBe("req_abc");
    expect(res.headers.get("x-ratelimit-remaining")).toBe("5");
  });

  it("maps TranslationError status code (504)", async () => {
    mockTranslate.mockRejectedValue(new TranslationError("LLM_TIMEOUT", "timeout", 504, true));
    const res = await POST(makeRequest(VALID_BODY));
    expect(res.status).toBe(504);
    const json = await res.json();
    expect(json.error.code).toBe("LLM_TIMEOUT");
    expect(json.error.retryable).toBe(true);
  });

  it("maps TranslationError status code (429)", async () => {
    mockTranslate.mockRejectedValue(new TranslationError("LLM_RATE_LIMIT", "rl", 429, true));
    const res = await POST(makeRequest(VALID_BODY));
    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.error.code).toBe("LLM_RATE_LIMIT");
  });

  it("maps unexpected error to 500 INTERNAL_ERROR", async () => {
    mockTranslate.mockRejectedValue(new Error("boom"));
    const res = await POST(makeRequest(VALID_BODY));
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error.code).toBe("INTERNAL_ERROR");
  });

  it("dispatches refine mode to refine(), not translate()", async () => {
    mockRefine.mockResolvedValue({
      requestId: "req_rf",
      mode: "nl",
      normalizedIntent: "x",
      assumptions: [],
      results: [],
      semanticDiff: [],
      refinedDialects: ["postgresql"],
      meta: { model: "m", retried: false, durationMs: 1 },
    });
    const refineBody = JSON.stringify({
      mode: "refine",
      base: { mode: "nl", prompt: "tìm user", dialects: ["postgresql"] },
      previous: {
        normalizedIntent: "x",
        assumptions: [],
        translations: [{ dialect: "postgresql", query: "SELECT 1", parameters: [] }],
      },
      instruction: "giới hạn 20 dòng",
      refineDialects: ["postgresql"],
    });
    const res = await POST(makeRequest(refineBody));
    expect(res.status).toBe(200);
    expect(mockRefine).toHaveBeenCalled();
    expect(mockTranslate).not.toHaveBeenCalled();
  });

  it("returns 400 for refine missing instruction", async () => {
    const refineBody = JSON.stringify({
      mode: "refine",
      base: { mode: "nl", prompt: "tìm user", dialects: ["postgresql"] },
      previous: {
        normalizedIntent: "x",
        assumptions: [],
        translations: [{ dialect: "postgresql", query: "SELECT 1", parameters: [] }],
      },
      refineDialects: ["postgresql"],
    });
    const res = await POST(makeRequest(refineBody));
    expect(res.status).toBe(400);
    expect(mockRefine).not.toHaveBeenCalled();
  });

  it("dispatches explain mode to explain()", async () => {
    mockExplain.mockResolvedValue({
      requestId: "req_ex",
      mode: "explain",
      dialect: "postgresql",
      query: "SELECT 1",
      validation: { status: "valid", errors: [], warnings: [], facts: [] },
      summary: "Trả về 1 dòng.",
      clauses: [],
      warnings: [],
      assumptions: [],
      meta: { model: "m", durationMs: 1 },
    });
    const explainBody = JSON.stringify({
      mode: "explain",
      sourceDialect: "postgresql",
      sourceQuery: "SELECT 1",
    });
    const res = await POST(makeRequest(explainBody));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.mode).toBe("explain");
    expect(mockExplain).toHaveBeenCalled();
    expect(mockTranslate).not.toHaveBeenCalled();
  });

  it("returns 400 for explain missing sourceQuery", async () => {
    const res = await POST(
      makeRequest(JSON.stringify({ mode: "explain", sourceDialect: "postgresql" }))
    );
    expect(res.status).toBe(400);
    expect(mockExplain).not.toHaveBeenCalled();
  });
});
