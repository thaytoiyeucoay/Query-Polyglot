import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockCheck, mockTranslate, TranslationError } = vi.hoisted(() => {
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
    TranslationError,
  };
});

vi.mock("@/server/config/rate-limiter", () => ({
  getRateLimiter: () => ({ check: mockCheck }),
  getClientIp: () => "1.2.3.4",
}));

vi.mock("@/server/orchestration/translate", () => ({
  translate: mockTranslate,
  TranslationError,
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
});
