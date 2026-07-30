import { describe, it, expect, vi, beforeEach } from "vitest";

describe("logger redaction", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("redacts api key values", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { logger } = await import("@/server/observability/logger");

    logger.info("test", { apiKey: "sk-secret123456789012345678901234" });

    const output = consoleSpy.mock.calls[0]?.[0] as string;
    expect(output).not.toContain("sk-secret123456789012345678901234");
    expect(output).toContain("[REDACTED]");
  });

  it("redacts authorization header", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { logger } = await import("@/server/observability/logger");

    logger.info("test", { authorization: "Bearer sk-abc123def456ghi789jkl012mno" });

    const output = consoleSpy.mock.calls[0]?.[0] as string;
    expect(output).not.toContain("Bearer sk-abc123");
    expect(output).toContain("[REDACTED]");
  });

  it("redacts Bearer tokens in string values", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { logger } = await import("@/server/observability/logger");

    logger.info("test", { header: "Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig" });

    const output = consoleSpy.mock.calls[0]?.[0] as string;
    expect(output).not.toContain("eyJhbGciOiJIUzI1NiJ9");
  });

  it("preserves non-sensitive data", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { logger } = await import("@/server/observability/logger");

    logger.info("test", { requestId: "req_123", durationMs: 456 });

    const output = consoleSpy.mock.calls[0]?.[0] as string;
    expect(output).toContain("req_123");
    expect(output).toContain("456");
  });

  it("redacts nested sensitive keys", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { logger } = await import("@/server/observability/logger");

    logger.info("test", { config: { apiKey: "secret-value" } });

    const output = consoleSpy.mock.calls[0]?.[0] as string;
    expect(output).not.toContain("secret-value");
  });
});
