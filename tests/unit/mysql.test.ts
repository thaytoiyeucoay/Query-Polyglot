import { describe, it, expect } from "vitest";
import { mysqlValidator } from "@/server/validators/mysql";

const ctx = {};

describe("mysqlValidator", () => {
  it("validates a correct SELECT with ? placeholders", async () => {
    const result = await mysqlValidator.validate(
      {
        dialect: "mysql",
        query: "SELECT * FROM users WHERE email = ? AND age > ?",
        parameters: ["test@test.com", 18],
      },
      ctx
    );
    expect(result.status).toBe("valid");
    expect(result.facts.some((f) => f.includes("SELECT"))).toBe(true);
  });

  it("rejects INSERT statement", async () => {
    const result = await mysqlValidator.validate(
      {
        dialect: "mysql",
        query: "INSERT INTO users (email) VALUES (?)",
        parameters: ["test@test.com"],
      },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "FORBIDDEN_STATEMENT")).toBe(true);
  });

  it("rejects DELETE statement", async () => {
    const result = await mysqlValidator.validate(
      {
        dialect: "mysql",
        query: "DELETE FROM users WHERE id = ?",
        parameters: [1],
      },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "FORBIDDEN_STATEMENT")).toBe(true);
  });

  it("rejects multiple statements", async () => {
    const result = await mysqlValidator.validate(
      {
        dialect: "mysql",
        query: "SELECT 1; DROP TABLE users;",
        parameters: [],
      },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "MULTIPLE_STATEMENTS")).toBe(true);
  });

  it("rejects unparseable SQL", async () => {
    const result = await mysqlValidator.validate(
      {
        dialect: "mysql",
        query: "SELEC BROKEN SYNTAX",
        parameters: [],
      },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "PARSE_ERROR")).toBe(true);
  });

  it("warns on parameter count mismatch", async () => {
    const result = await mysqlValidator.validate(
      {
        dialect: "mysql",
        query: "SELECT * FROM users WHERE email = ? AND age > ?",
        parameters: ["test@test.com"],
      },
      ctx
    );
    expect(result.warnings.some((w) => w.code === "PARAMETER_MISMATCH")).toBe(true);
  });

  it("warns PARAMETERS_MISSING when placeholders present but parameters empty", async () => {
    const result = await mysqlValidator.validate(
      {
        dialect: "mysql",
        query: "SELECT * FROM users WHERE name LIKE ? AND MONTH(birth_date) = ?",
        parameters: [],
      },
      ctx
    );
    expect(result.warnings.some((w) => w.code === "PARAMETERS_MISSING")).toBe(true);
  });
});
