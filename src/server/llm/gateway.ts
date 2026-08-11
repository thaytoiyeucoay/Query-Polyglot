import type { LlmErrorKind } from "@/shared/types";

export type LlmGatewayConfig = {
  baseURL: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  jsonMode: "auto" | "schema" | "object";
};

export type LlmRequest = {
  systemPrompt: string;
  userPrompt: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  jsonSchema?: Record<string, unknown>;
  signal?: AbortSignal;
};

export type LlmResponse = {
  content: string;
  model: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
  };
};

export class LlmError extends Error {
  readonly kind: LlmErrorKind;
  readonly retryable: boolean;
  readonly responseContent?: string;

  constructor(
    kind: LlmErrorKind,
    message: string,
    options?: { cause?: unknown; responseContent?: string }
  ) {
    super(message, options);
    this.name = "LlmError";
    this.kind = kind;
    this.retryable = kind === "timeout" || kind === "rate_limit" || kind === "upstream";
    this.responseContent = options?.responseContent;
  }
}

export interface LlmGateway {
  complete(request: LlmRequest): Promise<LlmResponse>;
}
