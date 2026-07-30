import { describe, it, expect } from "vitest";
import { elasticsearchValidator } from "@/server/validators/elasticsearch";

const ctx = {};

describe("elasticsearchValidator", () => {
  it("validates a correct match query", async () => {
    const result = await elasticsearchValidator.validate(
      {
        dialect: "elasticsearch",
        index: "users",
        query: { query: { match: { email: "example.com" } }, size: 10 },
      },
      ctx
    );
    expect(result.status).toBe("valid");
    expect(result.errors).toHaveLength(0);
  });

  it("validates a bool query", async () => {
    const result = await elasticsearchValidator.validate(
      {
        dialect: "elasticsearch",
        index: "users",
        query: {
          query: {
            bool: {
              must: [{ term: { status: "active" } }],
              filter: [{ range: { age: { gte: 18 } } }],
            },
          },
        },
      },
      ctx
    );
    expect(result.status).toBe("valid");
  });

  it("rejects empty index", async () => {
    const result = await elasticsearchValidator.validate(
      { dialect: "elasticsearch", index: "", query: { query: { match_all: {} } } },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "EMPTY_INDEX")).toBe(true);
  });

  it("rejects forbidden script clause", async () => {
    const result = await elasticsearchValidator.validate(
      {
        dialect: "elasticsearch",
        index: "users",
        query: { query: { script: { source: "doc['age'].value > 18" } } },
      },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "FORBIDDEN_CLAUSE")).toBe(true);
  });

  it("warns on wildcard index", async () => {
    const result = await elasticsearchValidator.validate(
      { dialect: "elasticsearch", index: "log*", query: { query: { match_all: {} } } },
      ctx
    );
    expect(result.warnings.some((w) => w.code === "WILDCARD_INDEX")).toBe(true);
  });

  it("warns on unknown query type", async () => {
    const result = await elasticsearchValidator.validate(
      {
        dialect: "elasticsearch",
        index: "users",
        query: { query: { custom_type: { field: "value" } } },
      },
      ctx
    );
    expect(result.warnings.some((w) => w.code === "UNKNOWN_QUERY_TYPE")).toBe(true);
  });

  it("warns on large size", async () => {
    const result = await elasticsearchValidator.validate(
      { dialect: "elasticsearch", index: "users", query: { query: { match_all: {} }, size: 20000 } },
      ctx
    );
    expect(result.warnings.some((w) => w.code === "LARGE_SIZE")).toBe(true);
  });

  it("reports query type facts", async () => {
    const result = await elasticsearchValidator.validate(
      {
        dialect: "elasticsearch",
        index: "users",
        query: { query: { term: { status: "active" } } },
      },
      ctx
    );
    expect(result.facts.some((f) => f.includes("term"))).toBe(true);
  });
});
