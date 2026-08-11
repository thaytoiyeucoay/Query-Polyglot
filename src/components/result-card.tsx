"use client";

import { useState, useCallback } from "react";
import type { DialectResult } from "@/shared/types";
import styles from "./result-card.module.css";

const DIALECT_LABELS: Record<string, string> = {
  "javascript-regex": "JavaScript Regex",
  postgresql: "PostgreSQL",
  ripgrep: "ripgrep",
  elasticsearch: "Elasticsearch",
  mongodb: "MongoDB",
  mysql: "MySQL",
  jq: "jq",
  cypher: "Cypher",
};

const STATUS_LABELS: Record<string, string> = {
  valid: "Hợp lệ",
  warning: "Cảnh báo",
  invalid: "Không hợp lệ",
};

function formatOutput(result: DialectResult): string {
  const output = result.output;
  switch (output.dialect) {
    case "javascript-regex":
      return `new RegExp(${JSON.stringify(output.pattern)}, ${JSON.stringify(output.flags)})`;
    case "postgresql": {
      let text = output.query;
      if (output.parameters.length > 0) {
        text += `\n\n-- Tham số:\n${output.parameters
          .map((p: unknown, i: number) => `-- $${i + 1} = ${JSON.stringify(p)}`)
          .join("\n")}`;
      }
      return text;
    }
    case "mysql": {
      let text = output.query;
      if (output.parameters.length > 0) {
        text += `\n\n-- Tham số:\n${output.parameters
          .map((p: unknown, i: number) => `-- ? (${i + 1}) = ${JSON.stringify(p)}`)
          .join("\n")}`;
      }
      return text;
    }
    case "ripgrep": {
      const parts = ["rg"];
      for (const flag of output.flags) parts.push(flag);
      if (output.fileGlob) parts.push("--glob", output.fileGlob);
      parts.push(JSON.stringify(output.pattern));
      return parts.join(" ");
    }
    case "elasticsearch":
      return `GET /${output.index}/_search\n${JSON.stringify(output.query, null, 2)}`;
    case "mongodb": {
      const parts = [`db.${output.collection}.find(`];
      parts.push(JSON.stringify(output.filter, null, 2));
      if (output.projection) {
        parts.push(`, ${JSON.stringify(output.projection, null, 2)}`);
      }
      parts.push(")");
      if (output.sort) {
        parts.push(`.sort(${JSON.stringify(output.sort, null, 2)})`);
      }
      return parts.join("");
    }
    case "jq":
      return output.filter;
    case "cypher":
      return output.query;
    default:
      return JSON.stringify(output, null, 2);
  }
}

type Props = {
  result: DialectResult;
  tag?: string;
};

export function ResultCard({ result, tag }: Props) {
  const [copied, setCopied] = useState(false);
  const outputText = formatOutput(result);
  const statusClass = styles[result.validation.status] ?? "";

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(outputText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard not available
    }
  }, [outputText]);

  return (
    <div className={styles.card}>
      <div className={styles.header}>
        <h3 className={styles.title}>
          <span className={styles.titleDot} />
          {DIALECT_LABELS[result.dialect] ?? result.dialect}
          {tag && <span className={styles.tag}>{tag}</span>}
        </h3>
        <span className={`${styles.badge} ${statusClass}`}>
          {STATUS_LABELS[result.validation.status] ?? result.validation.status}
        </span>
      </div>

      <pre className={styles.code}>
        <code>{outputText}</code>
      </pre>

      <button className={styles.copyBtn} onClick={handleCopy}>
        {copied ? "Đã chép" : "Chép"}
      </button>

      {result.validation.errors.length > 0 && (
        <div className={styles.issues}>
          {result.validation.errors.map((err, i) => (
            <div key={i} className={styles.errorItem}>
              <strong>{err.code}</strong>: {err.message}
            </div>
          ))}
        </div>
      )}

      {result.validation.warnings.length > 0 && (
        <div className={styles.issues}>
          {result.validation.warnings.map((w, i) => (
            <div key={i} className={styles.warningItem}>
              <strong>{w.code}</strong>: {w.message}
            </div>
          ))}
        </div>
      )}

      {result.validation.facts.length > 0 && (
        <ul className={styles.facts}>
          {result.validation.facts.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
