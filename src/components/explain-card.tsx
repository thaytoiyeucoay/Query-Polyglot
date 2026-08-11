"use client";

import type { ExplainResponse } from "@/shared/types";
import styles from "./explain-card.module.css";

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

export function ExplainCard({ data }: { data: ExplainResponse }) {
  const statusClass = styles[data.validation.status] ?? "";

  return (
    <div className={styles.card}>
      <div className={styles.header}>
        <h3 className={styles.title}>
          <span className={styles.titleDot} />
          Giải thích {DIALECT_LABELS[data.dialect] ?? data.dialect}
        </h3>
        <span className={`${styles.badge} ${statusClass}`}>
          {STATUS_LABELS[data.validation.status] ?? data.validation.status}
        </span>
      </div>

      <pre className={styles.code}>
        <code>{data.query}</code>
      </pre>

      <section className={styles.section}>
        <h4 className={styles.sectionTitle}>Tóm tắt</h4>
        <p className={styles.summary}>{data.summary}</p>
      </section>

      {data.clauses.length > 0 && (
        <section className={styles.section}>
          <h4 className={styles.sectionTitle}>Từng mệnh đề</h4>
          <ul className={styles.clauses}>
            {data.clauses.map((c, i) => (
              <li key={i} className={styles.clause}>
                <code className={styles.fragment}>{c.fragment}</code>
                <p className={styles.clauseText}>{c.explanation}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={styles.section}>
        <h4 className={styles.sectionTitle}>Cảnh báo</h4>
        {data.warnings.length === 0 ? (
          <p className={styles.noWarnings}>Không có cảnh báo nào.</p>
        ) : (
          <div className={styles.warnings}>
            {data.warnings.map((w, i) => (
              <div key={i} className={styles.warningItem}>
                <strong>{w.code}</strong>: {w.message}
              </div>
            ))}
          </div>
        )}
      </section>

      {data.validation.facts.length > 0 && (
        <section className={styles.section}>
          <h4 className={styles.sectionTitle}>Kiểm tra cục bộ</h4>
          <ul className={styles.facts}>
            {data.validation.facts.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </section>
      )}

      {data.assumptions.length > 0 && (
        <section className={styles.section}>
          <h4 className={styles.sectionTitle}>Giả định</h4>
          <ul className={styles.facts}>
            {data.assumptions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
