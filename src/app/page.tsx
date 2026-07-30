"use client";

import { useState, useCallback, useRef } from "react";
import { TranslationForm } from "@/components/translation-form";
import { ResultCard } from "@/components/result-card";
import { SemanticDiff } from "@/components/semantic-diff";
import type { Dialect, TranslationResponse, ApiError } from "@/shared/types";
import styles from "./page.module.css";

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; data: TranslationResponse }
  | { status: "error"; error: ApiError["error"] };

export default function Home() {
  const [state, setState] = useState<State>({ status: "idle" });
  const abortRef = useRef<AbortController | null>(null);

  const handleSubmit = useCallback(
    async (input: {
      prompt: string;
      dialects: Dialect[];
      context?: Record<string, unknown>;
    }) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setState({ status: "loading" });

      try {
        const res = await fetch("/api/translations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
          signal: controller.signal,
        });

        const json = await res.json();

        if (!res.ok) {
          setState({
            status: "error",
            error: json.error ?? {
              code: "UNKNOWN",
              message: "Yêu cầu thất bại",
              retryable: false,
            },
          });
          return;
        }

        setState({ status: "success", data: json as TranslationResponse });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setState({ status: "idle" });
          return;
        }
        setState({
          status: "error",
          error: {
            code: "NETWORK_ERROR",
            message: "Không kết nối được tới server",
            retryable: true,
          },
        });
      }
    },
    []
  );

  const handleCancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <div className={styles.logoRow}>
          <span className={styles.logoMark}>QP</span>
          <h1 className={styles.title}>QueryPolyglot</h1>
        </div>
        <p className={styles.subtitle}>
          Dịch ngôn ngữ tự nhiên sang nhiều dialect truy vấn — kèm kiểm tra cú
          pháp cục bộ và so sánh ngữ nghĩa.
        </p>
      </header>

      <section className={styles.formSection}>
        <TranslationForm
          onSubmit={handleSubmit}
          loading={state.status === "loading"}
          onCancel={handleCancel}
        />
      </section>

      {state.status === "loading" && (
        <div className={styles.loadingState}>
          <div className={styles.spinner} />
          <p>Đang dịch sang các dialect…</p>
        </div>
      )}

      {state.status === "error" && (
        <div className={styles.errorBanner}>
          <span>
            <strong>{state.error.code}</strong> — {state.error.message}
            {state.error.retryable ? " (có thể thử lại)" : ""}
          </span>
        </div>
      )}

      {state.status === "success" && (
        <section className={styles.results}>
          <div className={styles.meta}>
            <span className={styles.metaIntent}>
              {state.data.normalizedIntent}
            </span>
            <span className={styles.metaStats}>
              <span className={styles.metaBadge}>
                {state.data.meta.durationMs}ms
              </span>
              {state.data.meta.retried && (
                <span className={styles.metaBadge}>đã thử lại</span>
              )}
            </span>
          </div>

          {state.data.assumptions.length > 0 && (
            <div className={styles.assumptions}>
              <strong>Giả định</strong>
              <ul>
                {state.data.assumptions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
          )}

          <div className={styles.cards}>
            {state.data.results.map((r) => (
              <ResultCard key={r.dialect} result={r} />
            ))}
          </div>

          <SemanticDiff entries={state.data.semanticDiff} />
        </section>
      )}
    </main>
  );
}
