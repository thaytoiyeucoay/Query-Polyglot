"use client";

import { useState, useCallback, useMemo, useRef } from "react";
import { TranslationForm } from "@/components/translation-form";
import type { FormInput } from "@/components/translation-form";
import { ResultCard } from "@/components/result-card";
import { SemanticDiff } from "@/components/semantic-diff";
import { ExplainCard } from "@/components/explain-card";
import type { Dialect, TranslationResponse, ExplainResponse, ApiError } from "@/shared/types";
import styles from "./page.module.css";

const MAX_REFINE_TURNS = 10;

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; data: TranslationResponse | ExplainResponse }
  | { status: "error"; error: ApiError["error"] };

export default function Home() {
  const [state, setState] = useState<State>({ status: "idle" });
  const [lastBase, setLastBase] = useState<FormInput | null>(null);
  const [refineTurns, setRefineTurns] = useState(0);
  const [refineSel, setRefineSel] = useState<Dialect[] | null>(null);
  const [refineText, setRefineText] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  const post = useCallback(async (body: unknown) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ status: "loading" });

    try {
      const res = await fetch("/api/translations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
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
        return false;
      }

      setState({ status: "success", data: json as TranslationResponse | ExplainResponse });
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setState({ status: "idle" });
        return false;
      }
      setState({
        status: "error",
        error: {
          code: "NETWORK_ERROR",
          message: "Không kết nối được tới server",
          retryable: true,
        },
      });
      return false;
    }
  }, []);

  const handleSubmit = useCallback(
    async (input: FormInput) => {
      setLastBase(input);
      setRefineTurns(0);
      setRefineSel(null);
      setRefineText("");
      await post(input);
    },
    [post]
  );

  const handleCancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const data = state.status === "success" ? state.data : null;
  const isExplain = !!data && data.mode === "explain";
  const resolvedSel = useMemo(
    () =>
      refineSel ??
      (data && data.mode !== "explain" ? data.results.map((r) => r.dialect) : []),
    [refineSel, data]
  );
  const atTurnLimit = refineTurns >= MAX_REFINE_TURNS;
  const canRefine =
    !!data &&
    !isExplain &&
    !!lastBase &&
    refineText.trim().length > 0 &&
    resolvedSel.length > 0 &&
    !atTurnLimit &&
    state.status !== "loading";

  const toggleRefineSel = useCallback(
    (d: Dialect) => {
      setRefineSel(
        resolvedSel.includes(d)
          ? resolvedSel.filter((x) => x !== d)
          : [...resolvedSel, d]
      );
    },
    [resolvedSel]
  );

  const handleRefine = useCallback(async () => {
    if (!canRefine || !data || !lastBase) return;
    const ok = await post({
      mode: "refine",
      base: {
        mode: lastBase.mode,
        prompt: lastBase.prompt,
        sourceDialect: lastBase.sourceDialect,
        sourceQuery: lastBase.sourceQuery,
        dialects: lastBase.dialects ?? [],
        context: lastBase.context,
      },
      previous: {
        normalizedIntent: data.normalizedIntent,
        assumptions: data.assumptions,
        translations: data.results.map((r) => r.output),
        refinedTurn: refineTurns,
      },
      instruction: refineText.trim(),
      refineDialects: resolvedSel,
    });
    if (ok) {
      setRefineTurns((t) => t + 1);
      setRefineText("");
      setRefineSel(null);
    }
  }, [canRefine, data, lastBase, post, refineTurns, refineText, resolvedSel]);

  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <div className={styles.logoRow}>
          <span className={styles.logoMark}>QP</span>
          <h1 className={styles.title}>QueryPolyglot</h1>
        </div>
        <p className={styles.subtitle}>
          Dịch ngôn ngữ tự nhiên hoặc query có sẵn sang nhiều dialect truy vấn —
          kèm kiểm tra cú pháp cục bộ và so sánh ngữ nghĩa.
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
        <div className={styles.loadingState} aria-live="polite">
          <div className={styles.spinner} />
          <p>Đang dịch sang các dialect…</p>
        </div>
      )}

      {state.status === "error" && (
        <div className={styles.errorBanner} role="alert">
          <span>
            <strong>{state.error.code}</strong> — {state.error.message}
            {state.error.retryable ? " (có thể thử lại)" : ""}
          </span>
        </div>
      )}

      {data && isExplain && (
        <section className={styles.results}>
          <ExplainCard data={data} />
        </section>
      )}

      {data && !isExplain && (
        <section className={styles.results}>
          <div className={styles.meta}>
            <span className={styles.metaIntent}>
              {data.normalizedIntent ||
                (data.source && data.results.length === 0
                  ? "Truy vấn nguồn không hợp lệ — chưa gọi LLM"
                  : "")}
            </span>
            <span className={styles.metaStats}>
              <span className={styles.metaBadge}>
                {data.meta.durationMs}ms
              </span>
              {data.meta.retried && (
                <span className={styles.metaBadge}>đã thử lại</span>
              )}
              {refineTurns > 0 && (
                <span className={styles.metaBadge}>
                  tinh chỉnh ×{refineTurns}
                </span>
              )}
            </span>
          </div>

          {data.assumptions.length > 0 && (
            <div className={styles.assumptions}>
              <strong>Giả định</strong>
              <ul>
                {data.assumptions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
          )}

          {data.source && (
            <div className={styles.cards}>
              <ResultCard result={data.source} tag="Nguồn" />
            </div>
          )}

          <div className={styles.cards}>
            {data.results.map((r) => (
              <ResultCard
                key={r.dialect}
                result={r}
                tag={
                  data.refinedDialects?.includes(r.dialect)
                    ? "Vừa tinh chỉnh"
                    : undefined
                }
              />
            ))}
          </div>

          {data.results.length > 0 && (
            <div className={styles.refineBox}>
              <div className={styles.refineHead}>
                <span className={styles.label}>Tinh chỉnh kết quả</span>
                <span className={styles.turnCount}>
                  lượt {refineTurns}/{MAX_REFINE_TURNS}
                </span>
              </div>
              <div className={styles.chipRow} role="group" aria-label="Dialect sẽ tinh chỉnh">
                {data.results.map((r) => (
                  <button
                    key={r.dialect}
                    type="button"
                    aria-pressed={resolvedSel.includes(r.dialect)}
                    className={`${styles.chip} ${
                      resolvedSel.includes(r.dialect) ? styles.chipActive : ""
                    }`}
                    onClick={() => toggleRefineSel(r.dialect)}
                  >
                    {r.dialect}
                  </button>
                ))}
              </div>
              <textarea
                className={styles.textarea}
                value={refineText}
                onChange={(e) => setRefineText(e.target.value)}
                placeholder='VD: "thêm sắp xếp theo ngày tạo giảm dần", "giới hạn 20 dòng", "chỉ sửa bản PostgreSQL"...'
                rows={2}
                maxLength={2000}
                aria-label="Chỉ dẫn tinh chỉnh"
              />
              <div className={styles.refineActions}>
                <button
                  type="button"
                  className={styles.submitBtn}
                  disabled={!canRefine}
                  onClick={handleRefine}
                >
                  Tinh chỉnh
                </button>
                {atTurnLimit && (
                  <span className={styles.refineHint}>
                    Đã đạt giới hạn {MAX_REFINE_TURNS} lượt — chạy yêu cầu mới để
                    bắt đầu lại.
                  </span>
                )}
              </div>
            </div>
          )}

          <SemanticDiff entries={data.semanticDiff} />
        </section>
      )}
    </main>
  );
}
