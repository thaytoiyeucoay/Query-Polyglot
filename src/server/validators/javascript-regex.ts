import type { DialectValidator } from "./index";
import type { JavascriptRegexOutput, ValidationResult } from "@/shared/types";

const ALLOWED_FLAGS = new Set(["d", "g", "i", "m", "s", "u", "v", "y"]);

export const BACKTRACKING_PATTERNS = [
  /(\+|\*|\{[0-9]+,\})\s*(\+|\*|\{[0-9]+,\})/,
  /\([^)]*(\+|\*)[^)]*\)\s*(\+|\*)/,
  /\(\?[^)]*\)\s*(\+|\*)/,
];

export const javascriptRegexValidator: DialectValidator<JavascriptRegexOutput> = {
  validate(output: JavascriptRegexOutput): Promise<ValidationResult> {
    const errors: ValidationResult["errors"] = [];
    const warnings: ValidationResult["warnings"] = [];
    const facts: string[] = [];

    const invalidFlags = [...output.flags].filter((f) => !ALLOWED_FLAGS.has(f));
    if (invalidFlags.length > 0) {
      errors.push({
        code: "INVALID_FLAGS",
        message: `Cờ regex không được hỗ trợ: ${invalidFlags.join(", ")}`,
        path: "flags",
      });
    }

    if (output.flags.includes("v") && output.flags.includes("u")) {
      errors.push({
        code: "CONFLICTING_FLAGS",
        message: "Cờ 'u' và 'v' không thể dùng cùng lúc",
        path: "flags",
      });
    }

    let compiled = false;
    try {
      new RegExp(output.pattern, output.flags);
      compiled = true;
      facts.push("Pattern biên dịch thành công bằng new RegExp()");
    } catch (err) {
      errors.push({
        code: "COMPILE_ERROR",
        message: `Biên dịch RegExp thất bại: ${err instanceof Error ? err.message : String(err)}`,
        path: "pattern",
      });
    }

    if (compiled) {
      for (const bp of BACKTRACKING_PATTERNS) {
        if (bp.test(output.pattern)) {
          warnings.push({
            code: "POTENTIAL_BACKTRACKING",
            message: "Pattern có nguy cơ bị catastrophic backtracking (ReDoS)",
            path: "pattern",
          });
          break;
        }
      }

      if (output.pattern.length > 500) {
        warnings.push({
          code: "LONG_PATTERN",
          message: "Pattern dài bất thường, có thể khó bảo trì",
          path: "pattern",
        });
      }

      if (output.flags.includes("g")) {
        facts.push("Cờ Global: khớp mọi vị trí trong chuỗi");
      }
      if (output.flags.includes("i")) {
        facts.push("Bật so khớp Case-insensitive");
      }
      if (output.flags.includes("m")) {
        facts.push("Chế độ Multiline: ^ và $ khớp đầu/cuối dòng");
      }
    }

    const status = errors.length > 0 ? "invalid" : warnings.length > 0 ? "warning" : "valid";
    return Promise.resolve({ status, errors, warnings, facts });
  },
};
