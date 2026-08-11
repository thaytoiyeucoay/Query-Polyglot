import { randomUUID } from "crypto";
import { zodToJsonSchema } from "zod-to-json-schema";
import type {
  Dialect,
  ExplainResponse,
  ExplainWarning,
  ValidationResult,
} from "@/shared/types";
import { loadEnv } from "@/server/config/env";
import { OpenAiCompatibleGateway } from "@/server/llm/openai-compatible";
import { LlmError } from "@/server/llm/gateway";
import type { LlmGateway } from "@/server/llm/gateway";
import { extractJsonFromText } from "@/server/llm/output-schema";
import { explainOutputSchema } from "@/server/explain/schema";
import type { ExplainOutput } from "@/server/explain/schema";
import { collectLocalSignals } from "@/server/explain/local-signals";
import { buildExplainSystemPrompt, buildExplainPrompt } from "@/server/prompts/explain";
import { buildRepairPrompt } from "@/server/prompts/build-prompt";
import {
  parseSourceQuery,
  emptySourceShell,
  invalidResult,
  mapLlmError,
} from "@/server/orchestration/translate";
import { validateTranslation } from "@/server/validators";
import { logger } from "@/server/observability/logger";

export type ExplainInput = {
  dialect: Dialect;
  query: string;
  signal?: AbortSignal;
  gateway?: LlmGateway;
  requestId?: string;
};

let cachedExplainSchema: Record<string, unknown> | null = null;

function getExplainJsonSchema(): Record<string, unknown> {
  if (cachedExplainSchema) return cachedExplainSchema;
  const raw = zodToJsonSchema(explainOutputSchema, {
    $refStrategy: "none",
  }) as Record<string, unknown>;
  delete raw.$schema;
  cachedExplainSchema = raw;
  return raw;
}

async function callAndParseExplain(
  gateway: LlmGateway,
  systemPrompt: string,
  userPrompt: string,
  signal?: AbortSignal
): Promise<ExplainOutput> {
  const response = await gateway.complete({
    systemPrompt,
    userPrompt,
    jsonSchema: getExplainJsonSchema(),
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

  const result = explainOutputSchema.safeParse(parsed);
  if (!result.success) {
    const messages = result.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new LlmError("invalid_output", `Schema validation failed: ${messages}`, {
      responseContent: response.content,
    });
  }

  return result.data;
}

export async function explain(input: ExplainInput): Promise<ExplainResponse> {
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

  const parsed = parseSourceQuery(input.dialect, input.query);
  const sourceOutput = parsed.ok ? parsed.output : emptySourceShell(input.dialect);
  const validation: ValidationResult = parsed.ok
    ? await validateTranslation(sourceOutput, {})
    : invalidResult(parsed.error);

  const signals = collectLocalSignals(input.dialect, sourceOutput);

  const systemPrompt = buildExplainSystemPrompt();
  const userPrompt = buildExplainPrompt(
    input.dialect,
    input.query,
    validation.facts,
    signals
  );

  let llmOutput: ExplainOutput;
  try {
    llmOutput = await callAndParseExplain(gateway, systemPrompt, userPrompt, input.signal);
  } catch (err) {
    if (err instanceof LlmError && err.kind === "invalid_output") {
      logger.warn("Explain LLM call produced invalid output, attempting retry", { requestId });
      const repairPrompt = buildRepairPrompt(userPrompt, err.responseContent ?? "", err.message);
      try {
        llmOutput = await callAndParseExplain(gateway, systemPrompt, repairPrompt, input.signal);
      } catch (retryErr) {
        throw mapLlmError(retryErr, requestId);
      }
    } else {
      throw mapLlmError(err, requestId);
    }
  }

  const localCodes = new Set(signals.map((s) => s.code.toUpperCase()));
  const warnings: ExplainWarning[] = [
    ...signals,
    ...llmOutput.warnings.filter((w) => !localCodes.has(w.code.toUpperCase())),
  ];

  const durationMs = Date.now() - startTime;

  logger.info("Explain completed", {
    requestId,
    dialect: input.dialect,
    clauseCount: llmOutput.clauses.length,
    warningCount: warnings.length,
    durationMs,
  });

  return {
    requestId,
    mode: "explain",
    dialect: input.dialect,
    query: input.query,
    validation,
    summary: llmOutput.summary,
    clauses: llmOutput.clauses,
    warnings,
    assumptions: llmOutput.assumptions,
    meta: {
      model: env.LLM_MODEL,
      durationMs,
    },
  };
}
