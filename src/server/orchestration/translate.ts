import { randomUUID } from "crypto";
import { zodToJsonSchema } from "zod-to-json-schema";
import type {
  Dialect,
  DialectResult,
  SemanticDiffEntry,
  TranslationContext,
  TranslationOutput,
  TranslationResponse,
} from "@/shared/types";
import { loadEnv } from "@/server/config/env";
import { OpenAiCompatibleGateway } from "@/server/llm/openai-compatible";
import { LlmError } from "@/server/llm/gateway";
import type { LlmGateway } from "@/server/llm/gateway";
import { llmOutputSchema, extractJsonFromText, tryParseLlmOutput } from "@/server/llm/output-schema";
import type { LlmOutput } from "@/server/llm/output-schema";
import { buildSystemPrompt } from "@/server/prompts/system";
import { buildUserPrompt, buildRepairPrompt } from "@/server/prompts/build-prompt";
import { validateTranslation } from "@/server/validators";
import { computeSemanticDiff } from "@/server/semantic-diff/compare";
import { logger } from "@/server/observability/logger";

export type TranslateInput = {
  prompt: string;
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

export async function translate(input: TranslateInput): Promise<TranslationResponse> {
  const requestId = input.requestId ?? `req_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const startTime = Date.now();
  const env = loadEnv();

  const gateway: LlmGateway = input.gateway ?? new OpenAiCompatibleGateway({
    baseURL: env.LLM_BASE_URL,
    apiKey: env.LLM_API_KEY,
    model: env.LLM_MODEL,
    timeoutMs: env.LLM_TIMEOUT_MS,
    jsonMode: env.LLM_JSON_MODE,
  });

  const systemPrompt = buildSystemPrompt();
  const userPrompt = buildUserPrompt(input.prompt, input.dialects, input.context);
  const jsonSchema = getJsonSchema();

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

  const requestedSet = new Set(input.dialects);
  const seenDialects = new Set<string>();
  const translations: TranslationOutput[] = [];

  for (const t of allTranslations) {
    if (!requestedSet.has(t.dialect)) continue;
    if (seenDialects.has(t.dialect)) continue;
    seenDialects.add(t.dialect);
    translations.push(t);
  }

  const missingDialects = input.dialects.filter((d) => !seenDialects.has(d));
  if (missingDialects.length > 0) {
    logger.warn("LLM output missing requested dialects", { requestId, missingDialects });
  }

  const context: TranslationContext = input.context ?? {};
  const factsByDialect = new Map<Dialect, string[]>();

  const validationResults = await Promise.allSettled(
    translations.map((t) => validateTranslation(t, context))
  );

  const results: DialectResult[] = translations.map((t, i) => {
    const settled = validationResults[i];
    const validation =
      settled.status === "fulfilled"
        ? settled.value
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

    return {
      dialect: t.dialect,
      output: t,
      validation,
    };
  });

  const semanticDiff: SemanticDiffEntry[] = computeSemanticDiff(translations, factsByDialect);

  const durationMs = Date.now() - startTime;

  logger.info("Translation completed", {
    requestId,
    dialectCount: results.length,
    missingDialects: missingDialects.length > 0 ? missingDialects : undefined,
    durationMs,
    retried,
  });

  return {
    requestId,
    normalizedIntent: llmOutput.normalizedIntent,
    assumptions: llmOutput.assumptions,
    results,
    semanticDiff,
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
  signal?: AbortSignal
): Promise<LlmOutput> {
  const response = await gateway.complete({
    systemPrompt,
    userPrompt,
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

function mapLlmError(err: unknown, requestId: string): TranslationError {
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
