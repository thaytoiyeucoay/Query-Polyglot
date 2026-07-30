import { z } from "zod";

const MAX_INTENT_LENGTH = 500;
const MAX_ASSUMPTIONS = 10;
const MAX_ASSUMPTION_LENGTH = 300;
const MAX_PATTERN_LENGTH = 2000;
const MAX_QUERY_LENGTH = 4000;
const MAX_PARAMETERS = 20;
const MAX_FLAGS = 10;
const MAX_GLOB_LENGTH = 200;
const MAX_INDEX_LENGTH = 200;
const MAX_COLLECTION_LENGTH = 200;

const scalarParam = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const javascriptRegexSchema = z.object({
  dialect: z.literal("javascript-regex"),
  pattern: z.string().min(1).max(MAX_PATTERN_LENGTH),
  flags: z.string().max(10).default(""),
});

const postgresqlSchema = z.object({
  dialect: z.literal("postgresql"),
  query: z.string().min(1).max(MAX_QUERY_LENGTH),
  parameters: z.array(scalarParam).max(MAX_PARAMETERS).default([]),
});

const ripgrepSchema = z.object({
  dialect: z.literal("ripgrep"),
  pattern: z.string().min(1).max(MAX_PATTERN_LENGTH),
  flags: z.array(z.string().max(30)).max(MAX_FLAGS).default([]),
  fileGlob: z.string().max(MAX_GLOB_LENGTH).optional(),
});

const elasticsearchSchema = z.object({
  dialect: z.literal("elasticsearch"),
  index: z.string().min(1).max(MAX_INDEX_LENGTH),
  query: z.record(z.unknown()),
});

const mongodbSchema = z.object({
  dialect: z.literal("mongodb"),
  collection: z.string().min(1).max(MAX_COLLECTION_LENGTH),
  filter: z.record(z.unknown()),
  projection: z.record(z.unknown()).optional(),
  sort: z.record(z.unknown()).optional(),
});

const mysqlSchema = z.object({
  dialect: z.literal("mysql"),
  query: z.string().min(1).max(MAX_QUERY_LENGTH),
  parameters: z.array(scalarParam).max(MAX_PARAMETERS).default([]),
});

const jqSchema = z.object({
  dialect: z.literal("jq"),
  filter: z.string().min(1).max(MAX_PATTERN_LENGTH),
});

const cypherSchema = z.object({
  dialect: z.literal("cypher"),
  query: z.string().min(1).max(MAX_QUERY_LENGTH),
});

export const llmOutputSchema = z.object({
  normalizedIntent: z.string().min(1).max(MAX_INTENT_LENGTH),
  assumptions: z
    .array(z.string().max(MAX_ASSUMPTION_LENGTH))
    .max(MAX_ASSUMPTIONS)
    .default([]),
  translations: z
    .array(
      z.discriminatedUnion("dialect", [
        javascriptRegexSchema,
        postgresqlSchema,
        ripgrepSchema,
        elasticsearchSchema,
        mongodbSchema,
        mysqlSchema,
        jqSchema,
        cypherSchema,
      ])
    )
    .min(1)
    .max(8),
});

export type LlmOutput = z.infer<typeof llmOutputSchema>;

export function parseLlmOutput(raw: unknown): LlmOutput {
  return llmOutputSchema.parse(raw);
}

export function tryParseLlmOutput(
  raw: unknown
): { success: true; data: LlmOutput } | { success: false; error: string } {
  const result = llmOutputSchema.safeParse(raw);
  if (result.success) {
    return { success: true, data: result.data };
  }
  const messages = result.error.issues
    .map((i) => `${i.path.join(".")}: ${i.message}`)
    .join("; ");
  return { success: false, error: messages };
}

export function extractJsonFromText(text: string): unknown | null {
  const trimmed = text.trim();

  try {
    return JSON.parse(trimmed);
  } catch {
    // not pure JSON
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
  if (fenceMatch) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // invalid JSON in fence
    }
  }

  const braceStart = trimmed.indexOf("{");
  const braceEnd = trimmed.lastIndexOf("}");
  if (braceStart !== -1 && braceEnd > braceStart) {
    try {
      return JSON.parse(trimmed.slice(braceStart, braceEnd + 1));
    } catch {
      // not valid JSON
    }
  }

  return null;
}
