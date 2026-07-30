"use client";

import type { SemanticDiffEntry } from "@/shared/types";
import styles from "./semantic-diff.module.css";

const SEVERITY_ICONS: Record<string, string> = {
  info: "i",
  warning: "!",
  error: "×",
};

type Props = {
  entries: SemanticDiffEntry[];
};

export function SemanticDiff({ entries }: Props) {
  if (entries.length === 0) return null;

  return (
    <section className={styles.section}>
      <h2 className={styles.heading}>Khác biệt ngữ nghĩa</h2>
      <ul className={styles.list}>
        {entries.map((entry, i) => (
          <li
            key={`${entry.code}-${i}`}
            className={`${styles.item} ${styles[entry.severity] ?? ""}`}
          >
            <span className={styles.icon}>
              {SEVERITY_ICONS[entry.severity] ?? "?"}
            </span>
            <div>
              <span className={styles.dialects}>
                {entry.dialects.join(", ")}
              </span>
              <p className={styles.message}>{entry.message}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
