import { z } from "zod";

const envSchema = z.object({
  LLM_BASE_URL: z
    .string()
    .url("LLM_BASE_URL must be a valid URL")
    .refine((url) => url.startsWith("https://") || url.startsWith("http://"), {
      message: "LLM_BASE_URL must use http or https",
    }),
  LLM_API_KEY: z.string().min(1, "LLM_API_KEY is required"),
  LLM_MODEL: z.string().min(1, "LLM_MODEL is required"),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(45000),
  LLM_JSON_MODE: z.enum(["auto", "schema", "object"]).default("auto"),
});

export type EnvConfig = z.infer<typeof envSchema>;

let cached: EnvConfig | null = null;

export function loadEnv(): EnvConfig {
  if (cached) return cached;

  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const formatted = result.error.issues
      .map((i) => `  ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${formatted}`);
  }

  cached = result.data;
  return cached;
}

export function isLlmConfigured(): boolean {
  const result = envSchema.safeParse(process.env);
  return result.success;
}

export function resetEnvCache(): void {
  cached = null;
}
