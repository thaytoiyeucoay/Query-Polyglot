import type { TranslationContext, TranslationOutput, ValidationResult } from "@/shared/types";
import { javascriptRegexValidator } from "./javascript-regex";
import { postgresqlValidator } from "./postgresql";
import { ripgrepValidator } from "./ripgrep";
import { elasticsearchValidator } from "./elasticsearch";
import { mongodbValidator } from "./mongodb";
import { mysqlValidator } from "./mysql";
import { jqValidator } from "./jq";
import { cypherValidator } from "./cypher";

export interface DialectValidator<T extends TranslationOutput = TranslationOutput> {
  validate(output: T, context: TranslationContext): Promise<ValidationResult>;
}

const validatorMap: Record<string, DialectValidator> = {
  "javascript-regex": javascriptRegexValidator as DialectValidator,
  postgresql: postgresqlValidator as DialectValidator,
  ripgrep: ripgrepValidator as DialectValidator,
  elasticsearch: elasticsearchValidator as DialectValidator,
  mongodb: mongodbValidator as DialectValidator,
  mysql: mysqlValidator as DialectValidator,
  jq: jqValidator as DialectValidator,
  cypher: cypherValidator as DialectValidator,
};

export function getValidator(dialect: string): DialectValidator | undefined {
  return validatorMap[dialect];
}

export async function validateTranslation(
  output: TranslationOutput,
  context: TranslationContext
): Promise<ValidationResult> {
  const validator = getValidator(output.dialect);
  if (!validator) {
    return {
      status: "invalid",
      errors: [
        {
          code: "UNKNOWN_DIALECT",
          message: `Không có validator nào được đăng ký cho dialect: ${output.dialect}`,
        },
      ],
      warnings: [],
      facts: [],
    };
  }

  try {
    return await validator.validate(output, context);
  } catch (err) {
    return {
      status: "invalid",
      errors: [
        {
          code: "VALIDATOR_ERROR",
          message: `Validator gặp sự cố: ${err instanceof Error ? err.message : String(err)}`,
        },
      ],
      warnings: [],
      facts: [],
    };
  }
}

export { renderRipgrepCommand } from "./ripgrep";
