import { z } from "zod";

export const explainOutputSchema = z.object({
  summary: z.string().min(1).max(1200),
  clauses: z
    .array(
      z.object({
        fragment: z.string().max(400),
        explanation: z.string().max(600),
      })
    )
    .max(20)
    .default([]),
  warnings: z
    .array(
      z.object({
        code: z.string().max(64),
        message: z.string().max(600),
      })
    )
    .max(10)
    .default([]),
  assumptions: z.array(z.string().max(400)).max(10).default([]),
});

export type ExplainOutput = z.infer<typeof explainOutputSchema>;
