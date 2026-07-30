import { describe, it, expect } from "vitest";
import { getJsonSchema } from "@/server/orchestration/translate";

describe("generated JSON schema (production path)", () => {
  const raw = getJsonSchema();

  it("root is an object schema, not a $ref wrapper", () => {
    expect(raw.type).toBe("object");
    expect(raw.$ref).toBeUndefined();
    expect(raw.definitions).toBeUndefined();
    expect(raw.$schema).toBeUndefined();
  });

  it("has required top-level fields", () => {
    const required = raw.required as string[];
    expect(required).toContain("normalizedIntent");
    expect(required).toContain("translations");
  });

  it("translations anyOf includes ES and MongoDB variant schemas", () => {
    const props = raw.properties as Record<string, unknown>;
    const translations = props.translations as Record<string, unknown>;
    const items = translations.items as Record<string, unknown>;
    const anyOf = items.anyOf as Array<Record<string, unknown>>;
    expect(Array.isArray(anyOf)).toBe(true);
    expect(anyOf.length).toBe(8);

    const allProps = anyOf.flatMap(
      (variant) => Object.keys((variant.properties ?? {}) as Record<string, unknown>)
    );

    expect(allProps).toContain("index");
    expect(allProps).toContain("collection");
    expect(allProps).toContain("filter");
    expect(allProps).toContain("projection");
    expect(allProps).toContain("sort");
  });

  it("snapshot — schema structure is stable", () => {
    const serialized = JSON.stringify(raw, null, 2);
    expect(serialized.length).toBeGreaterThan(500);
    expect(serialized).toContain('"dialect"');
    expect(serialized).toContain('"normalizedIntent"');
    expect(serialized).toContain('"elasticsearch"');
    expect(serialized).toContain('"mongodb"');
    expect(serialized).toContain('"cypher"');
    expect(serialized).toContain('"jq"');
  });
});
