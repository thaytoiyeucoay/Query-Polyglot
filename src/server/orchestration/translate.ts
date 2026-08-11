import { randomUUID } from "crypto";
import { zodToJsonSchema } from "zod-to-json-schema";
import type {
  Dialect,
  DialectResult,
  SemanticDiffEntry,
  TranslationContext,
  TranslationMode,
  TranslationOutput,
  TranslationResponse,
  ValidationResult,
} from "@/shared/types";
import { loadEnv } from "@/server/config/env";
import { OpenAiCompatibleGateway } from "@/server/llm/openai-compatible";
import { LlmError } from "@/server/llm/gateway";
import type { LlmGateway } from "@/server/llm/gateway";
import { llmOutputSchema, extractJsonFromText, tryParseLlmOutput } from "@/server/llm/output-schema";
import type { LlmOutput } from "@/server/llm/output-schema";
import { buildSystemPrompt } from "@/server/prompts/system";
import { buildUserPrompt, buildQueryPrompt, buildRefinePrompt, buildRepairPrompt } from "@/server/prompts/build-prompt";
import { validateTranslation } from "@/server/validators";
import { computeSemanticDiff } from "@/server/semantic-diff/compare";
import { logger } from "@/server/observability/logger";

export type TranslateInput = {
  mode?: TranslationMode;
  prompt?: string;
  sourceDialect?: Dialect;
  sourceQuery?: string;
  dialects: Dialect[];
  context?: TranslationContext;
  signal?: AbortSignal;
  gateway?: LlmGateway;
  requestId?: string;
};

export class TranslationError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode: number, retryable = false) {
    super(message);
    this.name = "TranslationError";
    this.code = code;
    this.retryable = retryable;
    this.statusCode = statusCode;
  }
}

let cachedJsonSchema: Record<string, unknown> | null = null;

export function getJsonSchema(): Record<string, unknown> {
  if (cachedJsonSchema) return cachedJsonSchema;
  const raw = zodToJsonSchema(llmOutputSchema, {
    $refStrategy: "none",
  }) as Record<string, unknown>;
  delete raw.$schema;
  cachedJsonSchema = raw;
  return raw;
}

type ParsedSource = { ok: true; output: TranslationOutput } | { ok: false; error: string };

export function parseSourceQuery(dialect: Dialect, raw: string): ParsedSource {
  const text = raw.trim();
  if (!text) return { ok: false, error: "Truy vấn nguồn rỗng" };

  switch (dialect) {
    case "postgresql":
      return { ok: true, output: { dialect, query: text, parameters: [] } };
    case "mysql":
      return { ok: true, output: { dialect, query: text, parameters: [] } };
    case "cypher":
      return { ok: true, output: { dialect, query: text } };
    case "jq":
      return { ok: true, output: { dialect, filter: text } };
    case "javascript-regex":
      return { ok: true, output: { dialect, pattern: text, flags: "" } };
    case "ripgrep":
      return { ok: true, output: { dialect, pattern: text, flags: [] } };
    case "elasticsearch": {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch (err) {
        return { ok: false, error: `JSON không hợp lệ: ${err instanceof Error ? err.message : String(err)}` };
      }
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return { ok: false, error: "Truy vấn Elasticsearch phải là một JSON object" };
      }
      return { ok: true, output: { dialect, index: "__source__", query: parsed as Record<string, unknown> } };
    }
    case "mongodb": {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch (err) {
        return { ok: false, error: `JSON không hợp lệ: ${err instanceof Error ? err.message : String(err)}` };
      }
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return { ok: false, error: "Filter MongoDB phải là một JSON object" };
      }
      return { ok: true, output: { dialect, collection: "__source__", filter: parsed as Record<string, unknown> } };
    }
    default:
      return { ok: false, error: `Dialect nguồn không hỗ trợ: ${dialect}` };
  }
}

export function emptySourceShell(dialect: Dialect): TranslationOutput {
  switch (dialect) {
    case "elasticsearch":
      return { dialect, index: "", query: {} };
    case "mongodb":
      return { dialect, collection: "", filter: {} };
    case "javascript-regex":
      return { dialect, pattern: "", flags: "" };
    case "ripgrep":
      return { dialect, pattern: "", flags: [] };
    case "jq":
      return { dialect, filter: "" };
    case "cypher":
      return { dialect, query: "" };
    default:
      return { dialect: dialect as "postgresql", query: "", parameters: [] };
  }
}

export function invalidResult(message: string): ValidationResult {
  return {
    status: "invalid",
    errors: [{ code: "SOURCE_PARSE_ERROR", message }],
    warnings: [],
    facts: [],
  };
}

function emptyResponse(
  requestId: string,
  mode: TranslationMode,
  env: ReturnType<typeof loadEnv>,
  startTime: number,
  source?: DialectResult
): TranslationResponse {
  return {
    requestId,
    mode,
    normalizedIntent: "",
    assumptions: [],
    source,
    results: [],
    semanticDiff: [],
    meta: { model: env.LLM_MODEL, retried: false, durationMs: Date.now() - startTime },
  };
}

export async function translate(input: TranslateInput): Promise<TranslationResponse> {
  const requestId = input.requestId ?? `req_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const startTime = Date.now();
  const env = loadEnv();
  const mode: TranslationMode = input.mode ?? "nl";
  const context: TranslationContext = input.context ?? {};

  const gateway: LlmGateway = input.gateway ?? new OpenAiCompatibleGateway({
    baseURL: env.LLM_BASE_URL,
    apiKey: env.LLM_API_KEY,
    model: env.LLM_MODEL,
    timeoutMs: env.LLM_TIMEOUT_MS,
    jsonMode: env.LLM_JSON_MODE,
  });

  const jsonSchema = getJsonSchema();

  let sourceResult: DialectResult | undefined;
  let sourceOutput: TranslationOutput | undefined;
  let targetDialects: Dialect[];
  let systemPrompt: string;
  let userPrompt: string;

  if (mode === "query") {
    const sourceDialect = input.sourceDialect as Dialect;
    const parsed = parseSourceQuery(sourceDialect, input.sourceQuery ?? "");

    if (!parsed.ok) {
      sourceResult = {
        dialect: sourceDialect,
        output: emptySourceShell(sourceDialect),
        validation: invalidResult(parsed.error),
      };
      logger.info("Source query unparsable, skipping LLM", { requestId, sourceDialect });
      return emptyResponse(requestId, mode, env, startTime, sourceResult);
    }

    sourceOutput = parsed.output;
    const sourceValidation = await validateTranslation(sourceOutput, context);
    sourceResult = { dialect: sourceDialect, output: sourceOutput, validation: sourceValidation };

    if (sourceValidation.status === "invalid") {
      logger.info("Source query invalid, skipping LLM", { requestId, sourceDialect });
      return emptyResponse(requestId, mode, env, startTime, sourceResult);
    }

    targetDialects = input.dialects.filter((d) => d !== sourceDialect);
    systemPrompt = buildSystemPrompt("query");
    userPrompt = buildQueryPrompt(
      sourceDialect,
      input.sourceQuery ?? "",
      sourceValidation.facts,
      targetDialects,
      context
    );
  } else {
    targetDialects = input.dialects;
    systemPrompt = buildSystemPrompt("nl");
    userPrompt = buildUserPrompt(input.prompt ?? "", targetDialects, context);
  }

  let llmOutput: LlmOutput;
  let retried = false;
  let firstResponseContent = "";

  try {
    llmOutput = await callAndParse(gateway, systemPrompt, userPrompt, jsonSchema, input.signal);
  } catch (err) {
    if (err instanceof LlmError && err.kind === "invalid_output") {
      firstResponseContent = err.responseContent ?? "";
      logger.warn("First LLM call produced invalid output, attempting retry", { requestId });
      retried = true;
      const repairPrompt = buildRepairPrompt(userPrompt, firstResponseContent, err.message);
      try {
        llmOutput = await callAndParse(gateway, systemPrompt, repairPrompt, jsonSchema, input.signal);
      } catch (retryErr) {
        throw mapLlmError(retryErr, requestId);
      }
    } else {
      throw mapLlmError(err, requestId);
    }
  }

  const allTranslations = llmOutput.translations as TranslationOutput[];

  const requestedSet = new Set(targetDialects);
  const seenDialects = new Set<string>();
  const translations: TranslationOutput[] = [];

  for (const t of allTranslations) {
    if (!requestedSet.has(t.dialect)) continue;
    if (seenDialects.has(t.dialect)) continue;
    seenDialects.add(t.dialect);
    translations.push(t);
  }

  const missingDialects = targetDialects.filter((d) => !seenDialects.has(d));
  if (missingDialects.length > 0) {
    logger.warn("LLM output missing requested dialects", { requestId, missingDialects });
  }

  const { results, factsByDialect } = await validateAll(translations, context);

  const semanticDiff: SemanticDiffEntry[] = computeSemanticDiff(
    translations,
    factsByDialect,
    sourceOutput
  );

  const durationMs = Date.now() - startTime;

  logger.info("Translation completed", {
    requestId,
    mode,
    dialectCount: results.length,
    missingDialects: missingDialects.length > 0 ? missingDialects : undefined,
    durationMs,
    retried,
  });

  return {
    requestId,
    mode,
    normalizedIntent: llmOutput.normalizedIntent,
    assumptions: llmOutput.assumptions,
    source: sourceResult,
    results,
    semanticDiff,
    meta: {
      model: env.LLM_MODEL,
      retried,
      durationMs,
    },
  };
}

async function validateAll(
  translations: TranslationOutput[],
  context: TranslationContext
): Promise<{ results: DialectResult[]; factsByDialect: Map<Dialect, string[]> }> {
  const settled = await Promise.allSettled(
    translations.map((t) => validateTranslation(t, context))
  );
  const factsByDialect = new Map<Dialect, string[]>();
  const results: DialectResult[] = translations.map((t, i) => {
    const s = settled[i];
    const validation =
      s.status === "fulfilled"
        ? s.value
        : {
            status: "invalid" as const,
            errors: [
              {
                code: "VALIDATOR_ERROR",
                message: "Validator gặp lỗi không mong muốn",
              },
            ],
            warnings: [],
            facts: [],
          };
    factsByDialect.set(t.dialect, validation.facts);
    return { dialect: t.dialect, output: t, validation };
  });
  return { results, factsByDialect };
}

export type RefineInput = {
  base: {
    mode?: TranslationMode;
    prompt?: string;
    sourceDialect?: Dialect;
    sourceQuery?: string;
    dialects: Dialect[];
    context?: TranslationContext;
  };
  previous: {
    normalizedIntent: string;
    assumptions: string[];
    translations: TranslationOutput[];
  };
  instruction: string;
  refineDialects: Dialect[];
  signal?: AbortSignal;
  gateway?: LlmGateway;
  requestId?: string;
};

export async function refine(input: RefineInput): Promise<TranslationResponse> {
  const requestId = input.requestId ?? `req_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const startTime = Date.now();
  const env = loadEnv();
  const baseMode: TranslationMode = input.base.mode ?? "nl";
  const context: TranslationContext = input.base.context ?? {};

  const gateway: LlmGateway = input.gateway ?? new OpenAiCompatibleGateway({
    baseURL: env.LLM_BASE_URL,
    apiKey: env.LLM_API_KEY,
    model: env.LLM_MODEL,
    timeoutMs: env.LLM_TIMEOUT_MS,
    jsonMode: env.LLM_JSON_MODE,
  });

  let sourceOutput: TranslationOutput | undefined;
  let sourceResult: DialectResult | undefined;
  let sourceFacts: string[] = [];

  if (baseMode === "query" && input.base.sourceDialect) {
    const parsed = parseSourceQuery(input.base.sourceDialect, input.base.sourceQuery ?? "");
    if (!parsed.ok) {
      sourceResult = {
        dialect: input.base.sourceDialect,
        output: emptySourceShell(input.base.sourceDialect),
        validation: invalidResult(parsed.error),
      };
      return emptyResponse(requestId, baseMode, env, startTime, sourceResult);
    }
    sourceOutput = parsed.output;
    const sourceValidation = await validateTranslation(sourceOutput, context);
    sourceFacts = sourceValidation.facts;
    sourceResult = {
      dialect: input.base.sourceDialect,
      output: sourceOutput,
      validation: sourceValidation,
    };
    if (sourceValidation.status === "invalid") {
      return emptyResponse(requestId, baseMode, env, startTime, sourceResult);
    }
  }

  const originalUserPrompt =
    baseMode === "query"
      ? buildQueryPrompt(
          input.base.sourceDialect as Dialect,
          input.base.sourceQuery ?? "",
          sourceFacts,
          input.base.dialects,
          context
        )
      : buildUserPrompt(input.base.prompt ?? "", input.base.dialects, context);

  const assistantContent = JSON.stringify({
    normalizedIntent: input.previous.normalizedIntent,
    assumptions: input.previous.assumptions,
    translations: input.previous.translations,
  });

  const refineUserPrompt = buildRefinePrompt(input.instruction, input.refineDialects);
  const systemPrompt = buildSystemPrompt(baseMode);
  const jsonSchema = getJsonSchema();

  const history: Array<{ role: "user" | "assistant"; content: string }> = [
    { role: "user", content: originalUserPrompt },
    { role: "assistant", content: assistantContent },
    { role: "user", content: refineUserPrompt },
  ];

  let llmOutput: LlmOutput;
  let retried = false;

  try {
    llmOutput = await callAndParse(gateway, systemPrompt, refineUserPrompt, jsonSchema, input.signal, history);
  } catch (err) {
    if (err instanceof LlmError && err.kind === "invalid_output") {
      logger.warn("Refine LLM call produced invalid output, attempting retry", { requestId });
      retried = true;
      const repairPrompt = buildRepairPrompt(refineUserPrompt, err.responseContent ?? "", err.message);
      try {
        llmOutput = await callAndParse(gateway, systemPrompt, repairPrompt, jsonSchema, input.signal, [
          history[0],
          history[1],
          { role: "user", content: repairPrompt },
        ]);
      } catch (retryErr) {
        throw mapLlmError(retryErr, requestId);
      }
    } else {
      throw mapLlmError(err, requestId);
    }
  }

  const refineSet = new Set(input.refineDialects);
  const seenDialects = new Set<string>();
  const refined: TranslationOutput[] = [];

  for (const t of llmOutput.translations as TranslationOutput[]) {
    if (!refineSet.has(t.dialect)) continue;
    if (seenDialects.has(t.dialect)) continue;
    seenDialects.add(t.dialect);
    refined.push(t);
  }

  const kept = input.previous.translations.filter((t) => !refineSet.has(t.dialect));
  const merged = [...kept, ...refined];

  const { results, factsByDialect } = await validateAll(merged, context);
  const semanticDiff = computeSemanticDiff(merged, factsByDialect, sourceOutput);

  const assumptions = [...new Set([...input.previous.assumptions, ...llmOutput.assumptions])];
  const durationMs = Date.now() - startTime;

  logger.info("Refine completed", {
    requestId,
    refinedDialects: refined.map((t) => t.dialect),
    keptCount: kept.length,
    durationMs,
    retried,
  });

  return {
    requestId,
    mode: baseMode,
    normalizedIntent: llmOutput.normalizedIntent,
    assumptions,
    source: sourceResult,
    results,
    semanticDiff,
    refinedDialects: refined.map((t) => t.dialect),
    meta: {
      model: env.LLM_MODEL,
      retried,
      durationMs,
    },
  };
}

async function callAndParse(
  gateway: LlmGateway,
  systemPrompt: string,
  userPrompt: string,
  jsonSchema: Record<string, unknown>,
  signal?: AbortSignal,
  history?: Array<{ role: "user" | "assistant"; content: string }>
): Promise<LlmOutput> {
  const response = await gateway.complete({
    systemPrompt,
    userPrompt,
    history,
    jsonSchema,
    signal,
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(response.content);
  } catch {
    parsed = extractJsonFromText(response.content);
  }

  if (parsed === null || parsed === undefined) {
    throw new LlmError("invalid_output", "LLM response is not valid JSON", {
      responseContent: response.content,
    });
  }

  const result = tryParseLlmOutput(parsed);
  if (!result.success) {
    throw new LlmError("invalid_output", `Schema validation failed: ${result.error}`, {
      responseContent: response.content,
    });
  }

  return result.data;
}

export function mapLlmError(err: unknown, requestId: string): TranslationError {
  if (err instanceof TranslationError) return err;

  if (err instanceof LlmError) {
    switch (err.kind) {
      case "timeout":
        return new TranslationError("LLM_TIMEOUT", "Dịch vụ LLM không phản hồi kịp thời", 504, true);
      case "auth":
        return new TranslationError("LLM_AUTH_ERROR", "Xác thực LLM thất bại. Kiểm tra lại cấu hình server.", 502, false);
      case "rate_limit":
        return new TranslationError("LLM_RATE_LIMIT", "Vượt giới hạn tốc độ LLM. Thử lại sau.", 429, true);
      case "aborted":
        return new TranslationError("REQUEST_ABORTED", "Yêu cầu đã bị huỷ", 499, false);
      case "invalid_output":
        return new TranslationError("LLM_INVALID_OUTPUT", "LLM trả về kết quả không thể phân tích", 502, true);
      default:
        return new TranslationError("LLM_UPSTREAM_ERROR", "Lỗi dịch vụ LLM", 502, true);
    }
  }

  logger.error("Unexpected translation error", { requestId, error: String(err) });
  return new TranslationError("INTERNAL_ERROR", "Đã xảy ra lỗi không mong muốn", 500, false);
}
