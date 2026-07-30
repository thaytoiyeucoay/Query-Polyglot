import { describe, it, expect } from "vitest";
import { ripgrepValidator, renderRipgrepCommand } from "@/server/validators/ripgrep";

const ctx = {};

describe("ripgrepValidator", () => {
  it("validates a correct pattern with allowed flags", async () => {
    const result = await ripgrepValidator.validate(
      { dialect: "ripgrep", pattern: "example\\.com", flags: ["--ignore-case"] },
      ctx
    );
    expect(result.status).toBe("valid");
    expect(result.errors).toHaveLength(0);
  });

  it("rejects flags not in allowlist", async () => {
    const result = await ripgrepValidator.validate(
      { dialect: "ripgrep", pattern: "test", flags: ["--execute", "--dangerous"] },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "INVALID_FLAGS")).toBe(true);
  });

  it("normalizes short flags", async () => {
    const result = await ripgrepValidator.validate(
      { dialect: "ripgrep", pattern: "test", flags: ["-i", "-w"] },
      ctx
    );
    expect(result.status).toBe("valid");
  });

  it("warns about redundant case flags", async () => {
    const result = await ripgrepValidator.validate(
      { dialect: "ripgrep", pattern: "test", flags: ["--ignore-case", "--smart-case"] },
      ctx
    );
    expect(result.warnings.some((w) => w.code === "REDUNDANT_FLAGS")).toBe(true);
  });

  it("warns about shell characters in pattern", async () => {
    const result = await ripgrepValidator.validate(
      { dialect: "ripgrep", pattern: "test;rm -rf /", flags: [] },
      ctx
    );
    expect(result.warnings.some((w) => w.code === "SHELL_CHARS_IN_PATTERN")).toBe(true);
  });

  it("reports facts for fixed-strings", async () => {
    const result = await ripgrepValidator.validate(
      { dialect: "ripgrep", pattern: "literal", flags: ["--fixed-strings"] },
      ctx
    );
    expect(result.facts.some((f) => f.includes("literal"))).toBe(true);
  });
});

describe("renderRipgrepCommand", () => {
  it("renders a basic command", () => {
    const cmd = renderRipgrepCommand({
      dialect: "ripgrep",
      pattern: "hello",
      flags: [],
    });
    expect(cmd).toBe("rg hello");
  });

  it("renders with flags and glob", () => {
    const cmd = renderRipgrepCommand({
      dialect: "ripgrep",
      pattern: "test",
      flags: ["--ignore-case"],
      fileGlob: "*.ts",
    });
    expect(cmd).toBe("rg --ignore-case --glob '*.ts' test");
  });

  it("quotes patterns with special characters", () => {
    const cmd = renderRipgrepCommand({
      dialect: "ripgrep",
      pattern: "hello world",
      flags: [],
    });
    expect(cmd).toBe("rg 'hello world'");
  });

  it("renders for powershell", () => {
    const cmd = renderRipgrepCommand(
      { dialect: "ripgrep", pattern: "it's", flags: [] },
      "powershell"
    );
    expect(cmd).toBe("rg 'it''s'");
  });
});
