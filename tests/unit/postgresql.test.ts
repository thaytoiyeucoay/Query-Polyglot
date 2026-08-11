import { describe, it, expect } from "vitest";
import { postgresqlValidator } from "@/server/validators/postgresql";

const ctx = {};

describe("postgresqlValidator", () => {
  it("validates a correct SELECT", async () => {
    const result = await postgresqlValidator.validate(
      {
        dialect: "postgresql",
        query: "SELECT * FROM users WHERE email LIKE $1",
        parameters: ["%@example.com"],
      },
      ctx
    );
    expect(result.status).toBe("valid");
    expect(result.errors).toHaveLength(0);
    expect(result.facts.some((f) => f.includes("SELECT"))).toBe(true);
  });

  it("rejects multiple statements", async () => {
    const result = await postgresqlValidator.validate(
      {
        dialect: "postgresql",
        query: "SELECT 1; DROP TABLE users;",
        parameters: [],
      },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "MULTIPLE_STATEMENTS")).toBe(true);
  });

  it("rejects INSERT statement", async () => {
    const result = await postgresqlValidator.validate(
      {
        dialect: "postgresql",
        query: "INSERT INTO users (email) VALUES ($1)",
        parameters: ["test@test.com"],
      },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "FORBIDDEN_STATEMENT")).toBe(true);
  });

  it("rejects DELETE statement", async () => {
    const result = await postgresqlValidator.validate(
      {
        dialect: "postgresql",
        query: "DELETE FROM users WHERE id = $1",
        parameters: [1],
      },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "FORBIDDEN_STATEMENT")).toBe(true);
  });

  it("rejects unparseable SQL", async () => {
    const result = await postgresqlValidator.validate(
      {
        dialect: "postgresql",
        query: "SELEC BROKEN SYNTAX HERE",
        parameters: [],
      },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "PARSE_ERROR")).toBe(true);
  });

  it("warns on parameter count mismatch", async () => {
    const result = await postgresqlValidator.validate(
      {
        dialect: "postgresql",
        query: "SELECT * FROM users WHERE email = $1 AND age > $2",
        parameters: ["test@test.com"],
      },
      ctx
    );
    expect(result.warnings.some((w) => w.code === "PARAMETER_MISMATCH")).toBe(true);
  });

  it("warns PARAMETERS_MISSING when placeholders present but parameters empty", async () => {
    const result = await postgresqlValidator.validate(
      {
        dialect: "postgresql",
        query: "SELECT * FROM users WHERE email = $1 AND age > $2",
        parameters: [],
      },
      ctx
    );
    expect(result.warnings.some((w) => w.code === "PARAMETERS_MISSING")).toBe(true);
  });

  it("warns about SQL comments", async () => {
    const result = await postgresqlValidator.validate(
      {
        dialect: "postgresql",
        query: "SELECT * FROM users -- get all",
        parameters: [],
      },
      ctx
    );
    expect(result.warnings.some((w) => w.code === "SQL_COMMENTS")).toBe(true);
  });

  it("checks schema references when context provided", async () => {
    const result = await postgresqlValidator.validate(
      {
        dialect: "postgresql",
        query: "SELECT * FROM orders WHERE id = $1",
        parameters: [1],
      },
      { sqlSchema: { users: { id: "uuid", email: "text" } } }
    );
    expect(result.warnings.some((w) => w.code === "UNKNOWN_TABLE")).toBe(true);
  });
});
