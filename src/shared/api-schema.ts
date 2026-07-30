import { z } from "zod";
import { DIALECTS } from "./types";

const MAX_PROMPT_LENGTH = 4000;
const MAX_DIALECTS = 5;
const MAX_SCHEMA_TABLES = 20;
const MAX_SCHEMA_COLUMNS = 50;
const MAX_SAMPLE_INPUT_LENGTH = 500;

export const translationRequestSchema = z.object({
  prompt: z
    .string()
    .min(1, "Yêu cầu (prompt) là bắt buộc")
    .max(MAX_PROMPT_LENGTH, `Prompt không được vượt quá ${MAX_PROMPT_LENGTH} ký tự`),
  dialects: z
    .array(z.enum(DIALECTS as unknown as [string, ...string[]]))
    .min(1, "Cần chọn ít nhất một dialect")
    .max(MAX_DIALECTS, `Chỉ được chọn tối đa ${MAX_DIALECTS} dialect`)
    .refine((arr) => new Set(arr).size === arr.length, {
      message: "Không được chọn trùng dialect",
    }),
  context: z
    .object({
      sqlSchema: z
        .record(
          z.string().max(128),
          z
            .record(z.string().max(128), z.string().max(64))
            .refine((cols) => Object.keys(cols).length <= MAX_SCHEMA_COLUMNS, {
              message: `Mỗi bảng có tối đa ${MAX_SCHEMA_COLUMNS} cột`,
            })
        )
        .refine((tables) => Object.keys(tables).length <= MAX_SCHEMA_TABLES, {
          message: `Tối đa ${MAX_SCHEMA_TABLES} bảng`,
        })
        .optional(),
      sampleInput: z.string().max(MAX_SAMPLE_INPUT_LENGTH).optional(),
      timezone: z.string().max(64).optional(),
    })
    .optional(),
});

export type TranslationRequestInput = z.infer<typeof translationRequestSchema>;

export const validationIssueSchema = z.object({
  code: z.string(),
  message: z.string(),
  path: z.string().optional(),
});

export const validationResultSchema = z.object({
  status: z.enum(["valid", "warning", "invalid"]),
  errors: z.array(validationIssueSchema),
  warnings: z.array(validationIssueSchema),
  facts: z.array(z.string()),
});

export const semanticDiffEntrySchema = z.object({
  code: z.string(),
  severity: z.enum(["info", "warning", "error"]),
  dialects: z.array(z.string()),
  message: z.string(),
});

export const dialectResultSchema = z.object({
  dialect: z.string(),
  output: z.record(z.unknown()),
  validation: validationResultSchema,
});

export const translationResponseSchema = z.object({
  requestId: z.string(),
  normalizedIntent: z.string(),
  assumptions: z.array(z.string()),
  results: z.array(dialectResultSchema),
  semanticDiff: z.array(semanticDiffEntrySchema),
  meta: z.object({
    model: z.string(),
    retried: z.boolean(),
    durationMs: z.number(),
  }),
});

export const apiErrorSchema = z.object({
  requestId: z.string(),
  error: z.object({
    code: z.string(),
    message: z.string(),
    retryable: z.boolean(),
  }),
});
