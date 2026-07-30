import { describe, it, expect } from "vitest";
import { postgresqlValidator } from "@/server/validators/postgresql";
import { mysqlValidator } from "@/server/validators/mysql";
import { cypherValidator } from "@/server/validators/cypher";

const ctx = {};

describe("keyword-in-string-literal — SQL", () => {
  it("postgresql: semicolon inside string literal is valid", async () => {
    const result = await postgresqlValidator.validate(
      { dialect: "postgresql", query: "SELECT * FROM users WHERE note = 'a;b'", parameters: [] },
      ctx
    );
    expect(result.status).toBe("valid");
  });

  it("postgresql: question mark inside string literal does not inflate placeholder count", async () => {
    const result = await postgresqlValidator.validate(
      { dialect: "postgresql", query: "SELECT * FROM users WHERE note = 'what?' AND id = $1", parameters: [1] },
      ctx
    );
    expect(result.status).toBe("valid");
    expect(result.warnings.some((w) => w.code === "PARAMETER_MISMATCH")).toBe(false);
  });

  it("mysql: semicolon inside string literal is valid", async () => {
    const result = await mysqlValidator.validate(
      { dialect: "mysql", query: "SELECT * FROM users WHERE note = 'a;b'", parameters: [] },
      ctx
    );
    expect(result.status).toBe("valid");
  });

  it("mysql: question mark inside string literal does not inflate placeholder count", async () => {
    const result = await mysqlValidator.validate(
      { dialect: "mysql", query: "SELECT * FROM users WHERE note = 'what?' AND id = ?", parameters: [1] },
      ctx
    );
    expect(result.status).toBe("valid");
    expect(result.warnings.some((w) => w.code === "PARAMETER_MISMATCH")).toBe(false);
  });

  it("postgresql: real multiple statements still rejected", async () => {
    const result = await postgresqlValidator.validate(
      { dialect: "postgresql", query: "SELECT 1; DROP TABLE users", parameters: [] },
      ctx
    );
    expect(result.status).toBe("invalid");
  });
});

describe("keyword-in-string-literal — Cypher", () => {
  it("DELETE inside string literal is valid", async () => {
    const result = await cypherValidator.validate(
      { dialect: "cypher", query: "MATCH (n) WHERE n.note = 'please DELETE me' RETURN n" },
      ctx
    );
    expect(result.status).toBe("valid");
  });

  it("CREATE inside string literal is valid", async () => {
    const result = await cypherValidator.validate(
      { dialect: "cypher", query: "MATCH (n) WHERE n.action = 'CREATE account' RETURN n" },
      ctx
    );
    expect(result.status).toBe("valid");
  });

  it("CALL inside string literal is valid", async () => {
    const result = await cypherValidator.validate(
      { dialect: "cypher", query: "MATCH (n) WHERE n.note = 'CALL support' RETURN n" },
      ctx
    );
    expect(result.status).toBe("valid");
  });

  it("real DELETE outside string is still rejected", async () => {
    const result = await cypherValidator.validate(
      { dialect: "cypher", query: "MATCH (n:User) DELETE(n) RETURN 1" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "WRITE_OPERATION")).toBe(true);
  });

  it("real CREATE outside string is still rejected", async () => {
    const result = await cypherValidator.validate(
      { dialect: "cypher", query: "CREATE (n:User {name: 'Alice'})" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "WRITE_OPERATION")).toBe(true);
  });

  it("SET inside double-quoted string is valid", async () => {
    const result = await cypherValidator.validate(
      { dialect: "cypher", query: 'MATCH (n) WHERE n.label = "SET value" RETURN n' },
      ctx
    );
    expect(result.status).toBe("valid");
  });
});
