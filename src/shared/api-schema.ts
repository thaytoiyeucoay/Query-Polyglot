import { z } from "zod";
import { DIALECTS } from "./types";

const MAX_PROMPT_LENGTH = 4000;
const MAX_SOURCE_QUERY_LENGTH = 8000;
const MAX_INSTRUCTION_LENGTH = 2000;
const MAX_DIALECTS = 5;
const MAX_SCHEMA_TABLES = 20;
const MAX_SCHEMA_COLUMNS = 50;
const MAX_SAMPLE_INPUT_LENGTH = 500;
const MAX_REFINE_TURNS = 10;

const dialectEnum = z.enum(DIALECTS as unknown as [string, ...string[]]);

const contextSchema = z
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
  .optional();

const dialectsSchema = z
  .array(dialectEnum)
  .min(1, "Cần chọn ít nhất một dialect")
  .max(MAX_DIALECTS, `Chỉ được chọn tối đa ${MAX_DIALECTS} dialect`)
  .refine((arr) => new Set(arr).size === arr.length, {
    message: "Không được chọn trùng dialect",
  });

const baseSchema = z.object({
  mode: z.enum(["nl", "query"]).optional(),
  prompt: z.string().max(MAX_PROMPT_LENGTH).optional(),
  sourceDialect: dialectEnum.optional(),
  sourceQuery: z.string().max(MAX_SOURCE_QUERY_LENGTH).optional(),
  dialects: dialectsSchema,
  context: contextSchema,
});

const previousSchema = z.object({
  normalizedIntent: z.string(),
  assumptions: z.array(z.string()),
  translations: z.array(z.record(z.unknown())).min(1),
  refinedTurn: z.number().int().min(0).max(MAX_REFINE_TURNS).optional(),
});

type BaseLike = z.infer<typeof baseSchema>;

function checkBase(b: BaseLike, ctx: z.RefinementCtx, pathPrefix: (string | number)[] = []): void {
  const mode = b.mode ?? "nl";
  if (mode === "query") {
    if (!b.sourceDialect) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...pathPrefix, "sourceDialect"],
        message: "Chế độ query cần chọn dialect nguồn",
      });
    }
    if (!b.sourceQuery || b.sourceQuery.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...pathPrefix, "sourceQuery"],
        message: "Chế độ query cần dán truy vấn nguồn",
      });
    }
    if (b.sourceDialect && b.dialects.every((d) => d === b.sourceDialect)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...pathPrefix, "dialects"],
        message: "Cần chọn ít nhất một dialect đích khác dialect nguồn",
      });
    }
  } else {
    if (!b.prompt || b.prompt.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...pathPrefix, "prompt"],
        message: "Yêu cầu (prompt) là bắt buộc",
      });
    }
  }
}

export const translationRequestSchema = z
  .object({
    mode: z.enum(["nl", "query", "refine", "explain"]).optional(),
    prompt: z.string().max(MAX_PROMPT_LENGTH).optional(),
    sourceDialect: dialectEnum.optional(),
    sourceQuery: z.string().max(MAX_SOURCE_QUERY_LENGTH).optional(),
    dialects: dialectsSchema.optional(),
    context: contextSchema,
    base: baseSchema.optional(),
    previous: previousSchema.optional(),
    instruction: z.string().max(MAX_INSTRUCTION_LENGTH).optional(),
    refineDialects: z
      .array(dialectEnum)
      .max(MAX_DIALECTS)
      .refine((arr) => new Set(arr).size === arr.length, {
        message: "Không được chọn trùng dialect",
      })
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.mode === "refine") {
      if (!data.base) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["base"],
          message: "Refine cần yêu cầu gốc (base)",
        });
      } else {
        checkBase(data.base, ctx, ["base"]);
      }
      if (!data.previous) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["previous"],
          message: "Refine cần kết quả lần trước (previous)",
        });
      }
      if (!data.instruction || data.instruction.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["instruction"],
          message: "Chỉ dẫn tinh chỉnh là bắt buộc",
        });
      }
      if (!data.refineDialects || data.refineDialects.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["refineDialects"],
          message: "Cần chọn ít nhất một dialect để tinh chỉnh",
        });
      }
      if (data.previous && data.refineDialects) {
        const prevDialects = new Set(
          data.previous.translations
            .map((t) => (t as { dialect?: unknown }).dialect)
            .filter((d): d is string => typeof d === "string")
        );
        for (const d of data.refineDialects) {
          if (!prevDialects.has(d)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["refineDialects"],
              message: `Dialect '${d}' không có trong kết quả lần trước`,
            });
          }
        }
      }
      if ((data.previous?.refinedTurn ?? 0) >= MAX_REFINE_TURNS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["previous", "refinedTurn"],
          message: `Đã đạt giới hạn ${MAX_REFINE_TURNS} lượt tinh chỉnh`,
        });
      }
      return;
    }

    if (data.mode === "explain") {
      if (!data.sourceDialect) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["sourceDialect"],
          message: "Explain cần chọn dialect của query",
        });
      }
      if (!data.sourceQuery || data.sourceQuery.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["sourceQuery"],
          message: "Explain cần dán query cần giải thích",
        });
      }
      return;
    }

    if (!data.dialects) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dialects"],
        message: "Cần chọn ít nhất một dialect",
      });
      return;
    }
    checkBase(
      {
        mode: data.mode,
        prompt: data.prompt,
        sourceDialect: data.sourceDialect,
        sourceQuery: data.sourceQuery,
        dialects: data.dialects,
        context: data.context,
      },
      ctx
    );
  });

export type TranslationRequestInput = z.infer<typeof translationRequestSchema>;

export const MAX_TURNS = MAX_REFINE_TURNS;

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
  mode: z.enum(["nl", "query"]),
  normalizedIntent: z.string(),
  assumptions: z.array(z.string()),
  source: dialectResultSchema.optional(),
  results: z.array(dialectResultSchema),
  semanticDiff: z.array(semanticDiffEntrySchema),
  refinedDialects: z.array(z.string()).optional(),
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
