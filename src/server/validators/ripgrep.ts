import type { DialectValidator } from "./index";
import type { RipgrepOutput, ValidationResult } from "@/shared/types";

const ALLOWED_FLAGS = new Set([
  "--ignore-case",
  "--word-regexp",
  "--fixed-strings",
  "--line-regexp",
  "--multiline",
  "--smart-case",
  "--hidden",
  "--no-ignore",
  "--type",
  "--glob",
  "--count",
  "--files-with-matches",
  "--max-depth",
  "--pcre2",
]);

const SHORT_FLAG_MAP: Record<string, string> = {
  "-i": "--ignore-case",
  "-w": "--word-regexp",
  "-F": "--fixed-strings",
  "-x": "--line-regexp",
  "-U": "--multiline",
  "-S": "--smart-case",
  "-.": "--hidden",
  "-c": "--count",
  "-l": "--files-with-matches",
};

export const ripgrepValidator: DialectValidator<RipgrepOutput> = {
  validate(output: RipgrepOutput): Promise<ValidationResult> {
    const errors: ValidationResult["errors"] = [];
    const warnings: ValidationResult["warnings"] = [];
    const facts: string[] = [];

    const normalizedFlags = output.flags.map((f) => SHORT_FLAG_MAP[f] ?? f);

    const invalidFlags = normalizedFlags.filter((f) => !ALLOWED_FLAGS.has(f));
    if (invalidFlags.length > 0) {
      errors.push({
        code: "INVALID_FLAGS",
        message: `Cờ không nằm trong danh sách cho phép: ${invalidFlags.join(", ")}`,
        path: "flags",
      });
    }

    if (normalizedFlags.includes("--ignore-case") && normalizedFlags.includes("--smart-case")) {
      warnings.push({
        code: "REDUNDANT_FLAGS",
        message: "--smart-case đã xử lý phân biệt hoa thường; --ignore-case có thể thừa",
        path: "flags",
      });
    }

    if (normalizedFlags.includes("--fixed-strings")) {
      facts.push("Chế độ literal (fixed-strings): pattern được coi là chuỗi nguyên văn, không phải regex");
    }

    if (output.fileGlob) {
      if (/[*?{}\[\]!]/.test(output.fileGlob) === false && !output.fileGlob.includes("*")) {
        warnings.push({
          code: "UNUSUAL_GLOB",
          message: "fileGlob không chứa ký tự glob; hãy kiểm tra lại xem có đúng ý không",
          path: "fileGlob",
        });
      }
      facts.push(`Bộ lọc file: ${output.fileGlob}`);
    }

    if (/[;|&$`]/.test(output.pattern)) {
      warnings.push({
        code: "SHELL_CHARS_IN_PATTERN",
        message: "Pattern chứa các ký tự đặc biệt của shell; hãy quote cẩn thận khi chép",
        path: "pattern",
      });
    }

    if (output.pattern.length > 0) {
      facts.push("Pattern khác rỗng");
    }

    const status = errors.length > 0 ? "invalid" : warnings.length > 0 ? "warning" : "valid";
    return Promise.resolve({ status, errors, warnings, facts });
  },
};

export function renderRipgrepCommand(output: RipgrepOutput, targetShell: "bash" | "powershell" = "bash"): string {
  const parts: string[] = ["rg"];

  const normalizedFlags = output.flags.map((f) => SHORT_FLAG_MAP[f] ?? f);
  for (const flag of normalizedFlags) {
    parts.push(flag);
  }

  if (output.fileGlob) {
    parts.push("--glob");
    parts.push(quoteArg(output.fileGlob, targetShell));
  }

  parts.push(quoteArg(output.pattern, targetShell));

  return parts.join(" ");
}

function quoteArg(arg: string, shell: "bash" | "powershell"): string {
  if (shell === "powershell") {
    if (/^[a-zA-Z0-9._\-]+$/.test(arg)) return arg;
    return `'${arg.replace(/'/g, "''")}'`;
  }
  if (/^[a-zA-Z0-9._\-]+$/.test(arg)) return arg;
  return `'${arg.replace(/'/g, "'\\''")}'`;
}
