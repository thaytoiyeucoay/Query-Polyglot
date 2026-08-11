import type { Dialect, TranslationContext } from "@/shared/types";

const DIALECT_SPECS: Record<Dialect, string> = {
  "javascript-regex": `## JavaScript Regex
Return an object with:
- "dialect": "javascript-regex"
- "pattern": the regex pattern string (no delimiters)
- "flags": a string of flags from {d, g, i, m, s, u, v, y}
The pattern must be compilable by new RegExp(pattern, flags).`,

  postgresql: `## PostgreSQL
Return an object with:
- "dialect": "postgresql"
- "query": a single read-only SELECT statement using $1, $2, ... placeholders for dynamic values
- "parameters": an array of parameter values matching the placeholders
Do not include INSERT, UPDATE, DELETE, DROP, ALTER, CREATE, TRUNCATE, or multiple statements.`,

  ripgrep: `## ripgrep
Return an object with:
- "dialect": "ripgrep"
- "pattern": the search pattern
- "flags": an array of flags from the allowlist: --ignore-case, --word-regexp, --fixed-strings, --line-regexp, --multiline, --smart-case, --hidden, --no-ignore, --type, --glob, --count, --files-with-matches, --max-depth, --pcre2
- "fileGlob": optional glob pattern for file filtering (e.g. "*.ts")
Do not return a shell command, paths, or arguments outside these fields.`,

  elasticsearch: `## Elasticsearch DSL
Return an object with:
- "dialect": "elasticsearch"
- "index": the target index name (no wildcards)
- "query": a JSON object representing the Elasticsearch query DSL body
The query object may contain: query, size, from, sort, _source, aggs, highlight, track_total_hits.
Allowed query types: match, match_phrase, match_all, term, terms, range, exists, bool, prefix, wildcard, regexp, constant_score, ids.
Do NOT include "script", "script_fields", or "runtime_mappings" — server-side scripting is forbidden.`,

  mongodb: `## MongoDB
Return an object with:
- "dialect": "mongodb"
- "collection": the target collection name (no "$" or ".")
- "filter": a JSON object representing the MongoDB query filter
- "projection": optional JSON object for field projection
- "sort": optional JSON object for sort specification
Allowed operators: $eq, $gt, $gte, $lt, $lte, $ne, $in, $nin, $and, $or, $nor, $not, $exists, $type, $regex, $elemMatch, $size, $all, $mod.
Do NOT include $where, $function, or $accumulator — they allow arbitrary code execution.`,

  mysql: `## MySQL
Return an object with:
- "dialect": "mysql"
- "query": a single read-only SELECT statement using ? placeholders for dynamic values
- "parameters": an array of parameter values matching the placeholders (in order)
Do not include INSERT, UPDATE, DELETE, DROP, ALTER, CREATE, TRUNCATE, or multiple statements.`,

  jq: `## jq
Return an object with:
- "dialect": "jq"
- "filter": a valid jq filter expression (e.g. ".users[] | select(.active == true) | .email")
The filter must have balanced brackets and valid pipe usage.`,

  cypher: `## Cypher (Neo4j)
Return an object with:
- "dialect": "cypher"
- "query": a read-only Cypher query using MATCH, WHERE, RETURN, WITH, ORDER BY, LIMIT
Use (n:Label) for nodes and [r:TYPE]->(m) for relationships.
Do NOT include CREATE, MERGE, DELETE, SET, REMOVE, DROP, CALL, or LOAD — only read queries are allowed.`,
};

function appendContext(sections: string[], context?: TranslationContext): void {
  if (context?.sqlSchema && Object.keys(context.sqlSchema).length > 0) {
    sections.push("");
    sections.push("## Available SQL Schema");
    for (const [table, columns] of Object.entries(context.sqlSchema)) {
      const cols = Object.entries(columns)
        .map(([col, type]) => `${col}: ${type}`)
        .join(", ");
      sections.push(`- ${table}(${cols})`);
    }
  }

  if (context?.sampleInput) {
    sections.push("");
    sections.push("## Sample Input");
    sections.push(context.sampleInput);
  }

  if (context?.timezone) {
    sections.push("");
    sections.push("## Timezone");
    sections.push(context.timezone);
  }
}

function appendTargetSpecs(sections: string[], dialects: Dialect[]): void {
  sections.push("");
  sections.push("## Target Dialect Specifications");
  for (const dialect of dialects) {
    sections.push("");
    sections.push(DIALECT_SPECS[dialect]);
  }
}

const OUTPUT_SHAPE = `Return a JSON object with this shape:
{
  "normalizedIntent": "<short summary of what the query does>",
  "assumptions": ["<assumption 1>", ...],
  "translations": [<one object per target dialect>]
}`;

export function buildUserPrompt(
  prompt: string,
  dialects: Dialect[],
  context?: TranslationContext
): string {
  const sections: string[] = [];

  sections.push(`Translate the following request into exactly these dialects: ${dialects.join(", ")}`);
  sections.push("");
  sections.push(`Request: ${prompt}`);

  appendContext(sections, context);
  appendTargetSpecs(sections, dialects);

  sections.push("");
  sections.push(OUTPUT_SHAPE);

  return sections.join("\n");
}

export function buildQueryPrompt(
  sourceDialect: Dialect,
  sourceQuery: string,
  sourceFacts: string[],
  targetDialects: Dialect[],
  context?: TranslationContext
): string {
  const sections: string[] = [];

  sections.push(
    `Translate the SOURCE query below from dialect "${sourceDialect}" into exactly these TARGET dialects: ${targetDialects.join(", ")}.`
  );
  sections.push("Preserve the exact semantics of the source query.");

  sections.push("");
  sections.push(`## Source query (${sourceDialect})`);
  sections.push("```");
  sections.push(sourceQuery);
  sections.push("```");

  if (sourceFacts.length > 0) {
    sections.push("");
    sections.push("## Source analysis (from local validator)");
    for (const fact of sourceFacts) {
      sections.push(`- ${fact}`);
    }
  }

  appendContext(sections, context);
  appendTargetSpecs(sections, targetDialects);

  sections.push("");
  sections.push(
    `For each target dialect, reproduce the source query's behavior as faithfully as possible. If a construct (e.g. a JOIN, a graph traversal, a lookbehind) has no equivalent in a target dialect, emit the closest approximation and describe the lost semantics in "assumptions".`
  );
  sections.push("");
  sections.push(OUTPUT_SHAPE);

  return sections.join("\n");
}

export function buildRefinePrompt(instruction: string, refineDialects: Dialect[]): string {
  return `The user is refining the previous translation result with a follow-up instruction.

## Refinement instruction
${instruction}

## Dialects to regenerate
${refineDialects.join(", ")}

Rules:
- Apply the instruction and return the updated translations for ONLY the listed dialects (same JSON shape as before: normalizedIntent, assumptions, translations).
- Do not include any dialect that is not listed.
- Preserve the semantics of the original request except where the instruction changes them.
- Keep SQL parameter arrays consistent: if a regenerated query contains placeholders ($1/?), the parameters array must include the matching values.
- Record any new assumptions introduced by the refinement in the assumptions array.`;
}

export function buildRepairPrompt(
  originalUserPrompt: string,
  failedResponse: string,
  schemaError: string
): string {
  return `Your previous response did not match the required JSON schema.

## Original request
${originalUserPrompt}

## Your previous (invalid) response
${failedResponse}

## Schema validation errors
${schemaError}

## Instructions
Fix the errors above and return ONLY the corrected JSON object. Follow these rules:
- Return valid JSON only, no markdown fences.
- Each requested dialect must appear exactly once in the translations array.
- SQL (PostgreSQL) must use $1, $2, ... placeholders. MySQL must use ? placeholders.
- ripgrep flags must be from the allowlist.
- Elasticsearch and MongoDB must not contain script/function clauses.`;
}
