import type { DialectValidator } from "./index";
import type { JqOutput, ValidationResult } from "@/shared/types";

const BALANCED_PAIRS: Array<[string, string]> = [
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
];

function checkBalanced(filter: string): string | null {
  for (const [open, close] of BALANCED_PAIRS) {
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = 0; i < filter.length; i++) {
      const ch = filter[i];
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === "\\") {
        escape = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === open) depth++;
      if (ch === close) {
        depth--;
        if (depth < 0) return `Thừa '${close}' tại vị trí ${i}`;
      }
    }
    if (depth !== 0) return `Thiếu ${depth} dấu '${close}' đóng cho '${open}'`;
  }
  return null;
}

export const jqValidator: DialectValidator<JqOutput> = {
  validate(output: JqOutput): Promise<ValidationResult> {
    const errors: ValidationResult["errors"] = [];
    const warnings: ValidationResult["warnings"] = [];
    const facts: string[] = [];

    const filter = output.filter.trim();

    if (!filter) {
      errors.push({
        code: "EMPTY_FILTER",
        message: "Biểu thức lọc jq là bắt buộc",
        path: "filter",
      });
      return Promise.resolve({ status: "invalid", errors, warnings, facts });
    }

    const balanceError = checkBalanced(filter);
    if (balanceError) {
      errors.push({
        code: "UNBALANCED_BRACKETS",
        message: balanceError,
        path: "filter",
      });
    }

    if (filter.startsWith("|") || filter.endsWith("|")) {
      errors.push({
        code: "STRAY_PIPE",
        message: "Filter bắt đầu hoặc kết thúc bằng toán tử pipe",
        path: "filter",
      });
    }

    if (/\|\|/.test(filter) === false && /\|{2,}/.test(filter)) {
      warnings.push({
        code: "MULTIPLE_PIPES",
        message: "Phát hiện nhiều ký tự pipe liên tiếp",
        path: "filter",
      });
    }

    const hasDot = /\./.test(filter);
    if (!hasDot && !filter.startsWith("if") && !filter.startsWith("reduce") && !filter.startsWith("foreach")) {
      warnings.push({
        code: "NO_DOT_ACCESS",
        message: "Filter không chứa '.' — hầu hết filter jq truy cập trường bằng '.'",
        path: "filter",
      });
    }

    const features: string[] = [];
    if (/\w\[\]/.test(filter)) features.push("lặp mảng (array iteration .[])");
    if (/\.\[[0-9]/.test(filter)) features.push("chỉ số mảng (array index)");
    if (/select\(/.test(filter)) features.push("select()");
    if (/map\(/.test(filter)) features.push("map()");
    if (/keys/.test(filter)) features.push("keys");
    if (/length/.test(filter)) features.push("length");
    if (/to_entries/.test(filter)) features.push("to_entries()");
    if (/\|>/.test(filter) === false && /\|/.test(filter)) features.push("chuỗi pipe (pipe chain)");
    if (/if\s.*then\s.*else/.test(filter)) features.push("rẽ nhánh (if/then/else)");
    if (/reduce/.test(filter)) features.push("reduce");
    if (features.length > 0) facts.push(`Tính năng: ${features.join(", ")}`);

    const status = errors.length > 0 ? "invalid" : warnings.length > 0 ? "warning" : "valid";
    return Promise.resolve({ status, errors, warnings, facts });
  },
};
