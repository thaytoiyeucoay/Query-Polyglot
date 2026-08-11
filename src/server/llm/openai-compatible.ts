import OpenAI from "openai";
import type { LlmGateway, LlmGatewayConfig, LlmRequest, LlmResponse } from "./gateway";
import { LlmError } from "./gateway";
import { logger } from "@/server/observability/logger";

type ResponseFormatMode = "schema" | "object" | "none";

export class OpenAiCompatibleGateway implements LlmGateway {
  private client: OpenAI;
  private config: LlmGatewayConfig;

  constructor(config: LlmGatewayConfig) {
    this.config = config;
    this.client = new OpenAI({
      baseURL: config.baseURL,
      apiKey: config.apiKey,
      timeout: config.timeoutMs,
      maxRetries: 0,
    });
  }

  private getInitialMode(): ResponseFormatMode {
    if (this.config.jsonMode === "schema") return "schema";
    if (this.config.jsonMode === "object") return "object";
    return "schema";
  }

  private buildParams(
    request: LlmRequest,
    mode: ResponseFormatMode
  ): OpenAI.ChatCompletionCreateParamsNonStreaming {
    const params: OpenAI.ChatCompletionCreateParamsNonStreaming = {
      model: this.config.model,
      messages: [
        { role: "system", content: request.systemPrompt },
        ...(request.history ?? [{ role: "user" as const, content: request.userPrompt }]),
      ],
      temperature: 0.1,
      max_tokens: 4096,
    };

    if (mode === "schema" && request.jsonSchema) {
      params.response_format = {
        type: "json_schema",
        json_schema: {
          name: "translation_output",
          strict: false,
          schema: request.jsonSchema as Record<string, unknown>,
        },
      };
    } else if (mode === "object") {
      params.response_format = { type: "json_object" };
    }

    return params;
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const mode = this.getInitialMode();
    return this.tryComplete(request, mode);
  }

  private async tryComplete(
    request: LlmRequest,
    mode: ResponseFormatMode
  ): Promise<LlmResponse> {
    const params = this.buildParams(request, mode);

    try {
      const completion = await this.client.chat.completions.create(params, {
        signal: request.signal,
      });

      const choice = completion.choices[0];
      if (!choice?.message?.content) {
        throw new LlmError("invalid_output", "LLM returned empty content");
      }

      logger.info("LLM request completed", {
        model: completion.model,
        responseMode: mode,
        usage: completion.usage
          ? {
              promptTokens: completion.usage.prompt_tokens,
              completionTokens: completion.usage.completion_tokens,
            }
          : undefined,
      });

      return {
        content: choice.message.content,
        model: completion.model ?? this.config.model,
        usage: completion.usage
          ? {
              promptTokens: completion.usage.prompt_tokens ?? undefined,
              completionTokens: completion.usage.completion_tokens ?? undefined,
            }
          : undefined,
      };
    } catch (err) {
      if (err instanceof LlmError) throw err;

      if (err instanceof OpenAI.APIConnectionTimeoutError) {
        throw new LlmError("timeout", "LLM connection timed out", { cause: err });
      }

      if (err instanceof OpenAI.APIUserAbortError) {
        throw new LlmError("aborted", "LLM request was aborted", { cause: err });
      }

      if (err instanceof OpenAI.APIError) {
        const upstreamMessage = err.message ?? "unknown";
        logger.error("LLM API error", {
          status: err.status,
          message: upstreamMessage,
          responseMode: mode,
        });

        if (err.status === 400 && mode !== "none") {
          const nextMode: ResponseFormatMode = mode === "schema" ? "object" : "none";
          logger.warn("Falling back response_format", { from: mode, to: nextMode });
          return this.tryComplete(request, nextMode);
        }

        if (err.status === 401 || err.status === 403) {
          throw new LlmError("auth", "LLM authentication failed", { cause: err });
        }
        if (err.status === 429) {
          throw new LlmError("rate_limit", "LLM rate limit exceeded", { cause: err });
        }
        if (err.status === 408) {
          throw new LlmError("timeout", "LLM request timed out", { cause: err });
        }
        throw new LlmError("upstream", `LLM upstream error (${err.status}): ${upstreamMessage}`, { cause: err });
      }

      if (err instanceof Error && err.name === "AbortError") {
        throw new LlmError("aborted", "LLM request was aborted", { cause: err });
      }

      throw new LlmError("upstream", "Unexpected LLM error", { cause: err });
    }
  }
}
