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

export function buildUserPrompt(
  prompt: string,
  dialects: Dialect[],
  context?: TranslationContext
): string {
  const sections: string[] = [];

  sections.push(`Translate the following request into exactly these dialects: ${dialects.join(", ")}`);
  sections.push("");
  sections.push(`Request: ${prompt}`);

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
    sections.push(`## Sample Input`);
    sections.push(context.sampleInput);
  }

  if (context?.timezone) {
    sections.push("");
    sections.push(`## Timezone`);
    sections.push(context.timezone);
  }

  sections.push("");
  sections.push("## Dialect Specifications");
  for (const dialect of dialects) {
    sections.push("");
    sections.push(DIALECT_SPECS[dialect]);
  }

  sections.push("");
  sections.push(
    `Return a JSON object with this shape:
{
  "normalizedIntent": "<short summary>",
  "assumptions": ["<assumption 1>", ...],
  "translations": [<one object per dialect>]
}`
  );

  return sections.join("\n");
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
