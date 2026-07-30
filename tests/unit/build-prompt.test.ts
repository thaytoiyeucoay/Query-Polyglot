import { describe, it, expect } from "vitest";
import { buildUserPrompt, buildRepairPrompt } from "@/server/prompts/build-prompt";

describe("buildUserPrompt", () => {
  it("includes only requested dialects", () => {
    const prompt = buildUserPrompt("find emails", ["postgresql"]);
    expect(prompt).toContain("postgresql");
    expect(prompt).not.toContain("## JavaScript Regex");
    expect(prompt).not.toContain("## ripgrep");
  });

  it("includes all requested dialects", () => {
    const prompt = buildUserPrompt("find emails", [
      "javascript-regex",
      "postgresql",
      "ripgrep",
    ]);
    expect(prompt).toContain("## JavaScript Regex");
    expect(prompt).toContain("## PostgreSQL");
    expect(prompt).toContain("## ripgrep");
  });

  it("includes schema context when provided", () => {
    const prompt = buildUserPrompt("find users", ["postgresql"], {
      sqlSchema: { users: { id: "uuid", email: "text" } },
    });
    expect(prompt).toContain("users");
    expect(prompt).toContain("id: uuid");
    expect(prompt).toContain("email: text");
  });

  it("includes sample input when provided", () => {
    const prompt = buildUserPrompt("find emails", ["javascript-regex"], {
      sampleInput: "alice@example.com",
    });
    expect(prompt).toContain("alice@example.com");
  });

  it("includes timezone when provided", () => {
    const prompt = buildUserPrompt("recent users", ["postgresql"], {
      timezone: "Asia/Bangkok",
    });
    expect(prompt).toContain("Asia/Bangkok");
  });

  it("omits context section when not provided", () => {
    const prompt = buildUserPrompt("find emails", ["ripgrep"]);
    expect(prompt).not.toContain("## Available SQL Schema");
    expect(prompt).not.toContain("## Sample Input");
    expect(prompt).not.toContain("## Timezone");
  });
});

describe("buildRepairPrompt", () => {
  it("includes the schema error and original context", () => {
    const prompt = buildRepairPrompt(
      "Find users with email from example.com",
      '{"bad": "json"}',
      "translations: required"
    );
    expect(prompt).toContain("translations: required");
    expect(prompt).toContain("Find users with email from example.com");
    expect(prompt).toContain('{"bad": "json"}');
  });
});
