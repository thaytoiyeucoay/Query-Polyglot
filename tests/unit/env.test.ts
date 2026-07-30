import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadEnv, isLlmConfigured, resetEnvCache } from "@/server/config/env";

describe("env config", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    resetEnvCache();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    resetEnvCache();
  });

  it("loads valid config", () => {
    process.env.LLM_BASE_URL = "https://llm.example.com/v1";
    process.env.LLM_API_KEY = "test-key";
    process.env.LLM_MODEL = "test-model";

    const config = loadEnv();
    expect(config.LLM_BASE_URL).toBe("https://llm.example.com/v1");
    expect(config.LLM_API_KEY).toBe("test-key");
    expect(config.LLM_MODEL).toBe("test-model");
    expect(config.LLM_TIMEOUT_MS).toBe(45000);
    expect(config.LLM_JSON_MODE).toBe("auto");
  });

  it("throws on missing required fields", () => {
    delete process.env.LLM_BASE_URL;
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_MODEL;

    expect(() => loadEnv()).toThrow("Invalid environment configuration");
  });

  it("throws on invalid URL", () => {
    process.env.LLM_BASE_URL = "not-a-url";
    process.env.LLM_API_KEY = "key";
    process.env.LLM_MODEL = "model";

    expect(() => loadEnv()).toThrow();
  });

  it("respects custom timeout", () => {
    process.env.LLM_BASE_URL = "https://llm.example.com/v1";
    process.env.LLM_API_KEY = "key";
    process.env.LLM_MODEL = "model";
    process.env.LLM_TIMEOUT_MS = "10000";

    const config = loadEnv();
    expect(config.LLM_TIMEOUT_MS).toBe(10000);
  });

  it("isLlmConfigured returns true for valid config", () => {
    process.env.LLM_BASE_URL = "https://llm.example.com/v1";
    process.env.LLM_API_KEY = "key";
    process.env.LLM_MODEL = "model";

    expect(isLlmConfigured()).toBe(true);
  });

  it("isLlmConfigured returns false for missing config", () => {
    delete process.env.LLM_BASE_URL;
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_MODEL;

    expect(isLlmConfigured()).toBe(false);
  });
});
