import { describe, it, expect } from "vitest";
import { mongodbValidator } from "@/server/validators/mongodb";

const ctx = {};

describe("mongodbValidator", () => {
  it("validates a correct filter", async () => {
    const result = await mongodbValidator.validate(
      {
        dialect: "mongodb",
        collection: "users",
        filter: { email: "test@example.com", age: { $gte: 18 } },
      },
      ctx
    );
    expect(result.status).toBe("valid");
    expect(result.errors).toHaveLength(0);
  });

  it("validates with projection and sort", async () => {
    const result = await mongodbValidator.validate(
      {
        dialect: "mongodb",
        collection: "users",
        filter: { active: true },
        projection: { email: 1, _id: 0 },
        sort: { createdAt: -1 },
      },
      ctx
    );
    expect(result.status).toBe("valid");
    expect(result.facts.some((f) => f.includes("Projection"))).toBe(true);
    expect(result.facts.some((f) => f.includes("Sort"))).toBe(true);
  });

  it("rejects empty collection", async () => {
    const result = await mongodbValidator.validate(
      { dialect: "mongodb", collection: "", filter: { a: 1 } },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "EMPTY_COLLECTION")).toBe(true);
  });

  it("rejects collection with $ or .", async () => {
    const result = await mongodbValidator.validate(
      { dialect: "mongodb", collection: "my.collection", filter: { a: 1 } },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "INVALID_COLLECTION")).toBe(true);
  });

  it("rejects $where operator", async () => {
    const result = await mongodbValidator.validate(
      {
        dialect: "mongodb",
        collection: "users",
        filter: { $where: "this.age > 18" },
      },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "FORBIDDEN_OPERATOR")).toBe(true);
  });

  it("rejects $function operator", async () => {
    const result = await mongodbValidator.validate(
      {
        dialect: "mongodb",
        collection: "users",
        filter: { $expr: { $function: { body: "function() { return true; }" } } },
      },
      ctx
    );
    expect(result.status).toBe("invalid");
    expect(result.errors.some((e) => e.code === "FORBIDDEN_OPERATOR")).toBe(true);
  });

  it("warns on unknown operator", async () => {
    const result = await mongodbValidator.validate(
      {
        dialect: "mongodb",
        collection: "users",
        filter: { age: { $customOp: 18 } },
      },
      ctx
    );
    expect(result.warnings.some((w) => w.code === "UNKNOWN_OPERATOR")).toBe(true);
  });

  it("reports operator facts", async () => {
    const result = await mongodbValidator.validate(
      {
        dialect: "mongodb",
        collection: "users",
        filter: { age: { $gte: 18, $lt: 65 }, email: { $regex: "@example" } },
      },
      ctx
    );
    expect(result.facts.some((f) => f.includes("$gte"))).toBe(true);
    expect(result.facts.some((f) => f.includes("$regex"))).toBe(true);
  });
});
