import { describe, it, expect } from "vitest";
import { cypherValidator } from "@/server/validators/cypher";

const ctx = {};

describe("cypherValidator", () => {
  it("validates a correct MATCH query", async () => {
    const result = await cypherValidator.validate(
      {
        dialect: "cypher",
        query: "MATCH (u:User)-[:KNOWS]->(f:User) WHERE u.active = true RETURN u, f",
      },
      ctx
    );
    expect(result.status).toBe("valid");
    expect(result.errors).toHaveLength(0);
  });

  it("validates a simple RETURN", async () => {
    const result = await cypherValidator.validate(
      { dialect: "cypher", query: "MATCH (n) RETURN n LIMIT 10" },
      ctx
    );
    expect(result.status).toBe("valid");
  });

  it("rejects CREATE statement", async () => {
    const result = await cypherValidator.validate(
      { dialect: "cypher", query: "CREATE (n:User {name: 'Alice'})" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "WRITE_OPERATION")).toBe(true);
  });

  it("rejects DELETE statement", async () => {
    const result = await cypherValidator.validate(
      { dialect: "cypher", query: "MATCH (n) DELETE n" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "WRITE_OPERATION")).toBe(true);
  });

  it("rejects CALL keyword", async () => {
    const result = await cypherValidator.validate(
      { dialect: "cypher", query: "CALL db.labels() YIELD label RETURN label" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "FORBIDDEN_KEYWORD")).toBe(true);
  });

  it("rejects unbalanced parens", async () => {
    const result = await cypherValidator.validate(
      { dialect: "cypher", query: "MATCH (n:User RETURN n" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "UNBALANCED_PARENS")).toBe(true);
  });

  it("rejects query without core keywords", async () => {
    const result = await cypherValidator.validate(
      { dialect: "cypher", query: "something random here" },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "MISSING_CORE_KEYWORD")).toBe(true);
  });

  it("reports facts about clauses", async () => {
    const result = await cypherValidator.validate(
      {
        dialect: "cypher",
        query: "MATCH (u:User) WHERE u.age > 18 RETURN u ORDER BY u.name LIMIT 5",
      },
      ctx
    );
    expect(result.facts.some((f) => f.includes("RETURN"))).toBe(true);
    expect(result.facts.some((f) => f.includes("WHERE"))).toBe(true);
    expect(result.facts.some((f) => f.includes("ORDER BY"))).toBe(true);
    expect(result.facts.some((f) => f.includes("LIMIT"))).toBe(true);
  });
});
