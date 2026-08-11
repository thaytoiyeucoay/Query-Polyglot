"use client";

import { useState, useCallback, useMemo } from "react";
import type { Dialect, TranslationContext, TranslationMode } from "@/shared/types";
import styles from "./translation-form.module.css";

const MAX_DIALECTS = 5;

const DIALECT_OPTIONS: { value: Dialect; label: string }[] = [
  { value: "javascript-regex", label: "JavaScript Regex" },
  { value: "postgresql", label: "PostgreSQL" },
  { value: "mysql", label: "MySQL" },
  { value: "ripgrep", label: "ripgrep" },
  { value: "elasticsearch", label: "Elasticsearch" },
  { value: "mongodb", label: "MongoDB" },
  { value: "jq", label: "jq" },
  { value: "cypher", label: "Cypher" },
];

export type FormInput = {
  mode: TranslationMode | "explain";
  prompt?: string;
  sourceDialect?: Dialect;
  sourceQuery?: string;
  dialects?: Dialect[];
  context?: TranslationContext;
};

type Props = {
  onSubmit: (input: FormInput) => void;
  loading: boolean;
  onCancel: () => void;
};

type SchemaValidation =
  | { status: "empty" }
  | { status: "valid" }
  | { status: "invalid"; error: string };

function validateSchemaJson(text: string): SchemaValidation {
  if (!text.trim()) return { status: "empty" };
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { status: "invalid", error: "Schema phải là một object JSON" };
    }
    for (const [table, columns] of Object.entries(parsed)) {
      if (typeof columns !== "object" || columns === null || Array.isArray(columns)) {
        return { status: "invalid", error: `Bảng "${table}" phải là object dạng cột: kiểu` };
      }
    }
    return { status: "valid" };
  } catch (err) {
    return { status: "invalid", error: err instanceof Error ? err.message : "JSON không hợp lệ" };
  }
}

const SOURCE_PLACEHOLDER: Partial<Record<Dialect, string>> = {
  postgresql: "VD: SELECT * FROM users WHERE email LIKE $1",
  mysql: "VD: SELECT * FROM users WHERE email LIKE ?",
  "javascript-regex": "VD: [a-z]+@example\\.com  (không kèm dấu / và cờ)",
  ripgrep: "VD: TODO\\(.*\\)",
  jq: 'VD: .users[] | select(.active == true) | .email',
  cypher: "VD: MATCH (u:User)-[:KNOWS]->(f) WHERE u.active = true RETURN f",
  elasticsearch: 'VD: {"query":{"match":{"email":"example.com"}}}',
  mongodb: 'VD: {"email":{"$regex":"@example\\.com$"},"active":true}',
};

export function TranslationForm({ onSubmit, loading, onCancel }: Props) {
  const [mode, setMode] = useState<TranslationMode | "explain">("nl");
  const [prompt, setPrompt] = useState("");
  const [sourceDialect, setSourceDialect] = useState<Dialect>("postgresql");
  const [sourceQuery, setSourceQuery] = useState("");
  const [selectedDialects, setSelectedDialects] = useState<Dialect[]>([
    "postgresql",
    "javascript-regex",
    "ripgrep",
  ]);
  const [sampleInput, setSampleInput] = useState("");
  const [timezone, setTimezone] = useState("");
  const [schemaText, setSchemaText] = useState("");
  const [showContext, setShowContext] = useState(false);

  const schemaValidation = useMemo(() => validateSchemaJson(schemaText), [schemaText]);

  const effectiveDialects = useMemo(
    () => (mode === "query" ? selectedDialects.filter((d) => d !== sourceDialect) : selectedDialects),
    [mode, selectedDialects, sourceDialect]
  );
  const atMax = effectiveDialects.length >= MAX_DIALECTS;

  const toggleDialect = useCallback(
    (dialect: Dialect) => {
      setSelectedDialects((prev) => {
        if (prev.includes(dialect)) {
          return prev.filter((d) => d !== dialect);
        }
        const current = mode === "query" ? prev.filter((d) => d !== sourceDialect) : prev;
        if (current.length >= MAX_DIALECTS) return prev;
        return [...prev, dialect];
      });
    },
    [mode, sourceDialect]
  );

  const buildContext = useCallback((): TranslationContext | undefined => {
    const context: TranslationContext = {};
    if (sampleInput.trim()) context.sampleInput = sampleInput.trim();
    if (timezone.trim()) context.timezone = timezone.trim();
    if (schemaText.trim() && schemaValidation.status === "valid") {
      context.sqlSchema = JSON.parse(schemaText);
    }
    return Object.keys(context).length > 0 ? context : undefined;
  }, [sampleInput, timezone, schemaText, schemaValidation]);

  const canSubmit =
    mode === "nl"
      ? prompt.trim().length > 0 && effectiveDialects.length > 0
      : mode === "explain"
        ? sourceQuery.trim().length > 0
        : sourceQuery.trim().length > 0 && effectiveDialects.length > 0;

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!canSubmit) return;

      if (mode === "query") {
        onSubmit({
          mode,
          sourceDialect,
          sourceQuery: sourceQuery.trim(),
          dialects: effectiveDialects,
          context: buildContext(),
        });
      } else if (mode === "explain") {
        onSubmit({
          mode,
          sourceDialect,
          sourceQuery: sourceQuery.trim(),
        });
      } else {
        onSubmit({
          mode,
          prompt: prompt.trim(),
          dialects: effectiveDialects,
          context: buildContext(),
        });
      }
    },
    [mode, prompt, sourceDialect, sourceQuery, effectiveDialects, canSubmit, buildContext, onSubmit]
  );

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <div className={styles.modeSwitch} role="tablist" aria-label="Chế độ nhập">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "nl"}
          className={`${styles.modeBtn} ${mode === "nl" ? styles.modeBtnActive : ""}`}
          onClick={() => setMode("nl")}
        >
          Ngôn ngữ tự nhiên
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "query"}
          className={`${styles.modeBtn} ${mode === "query" ? styles.modeBtnActive : ""}`}
          onClick={() => setMode("query")}
        >
          Từ query có sẵn
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "explain"}
          className={`${styles.modeBtn} ${mode === "explain" ? styles.modeBtnActive : ""}`}
          onClick={() => setMode("explain")}
        >
          Giải thích query
        </button>
      </div>

      {mode === "nl" ? (
        <div className={styles.field}>
          <label htmlFor="prompt" className={styles.label}>
            Yêu cầu bằng ngôn ngữ tự nhiên
          </label>
          <textarea
            id="prompt"
            className={styles.textarea}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="VD: Tìm các user có email thuộc example.com được tạo trong 30 ngày gần nhất"
            rows={3}
            maxLength={4000}
            required
          />
        </div>
      ) : (
        <>
          <div className={styles.field}>
            <label htmlFor="sourceDialect" className={styles.label}>
              Dialect nguồn
            </label>
            <select
              id="sourceDialect"
              className={styles.select}
              value={sourceDialect}
              onChange={(e) => setSourceDialect(e.target.value as Dialect)}
            >
              {DIALECT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label htmlFor="sourceQuery" className={styles.label}>
              Truy vấn nguồn
            </label>
            <textarea
              id="sourceQuery"
              className={`${styles.textarea} ${styles.textareaMono}`}
              value={sourceQuery}
              onChange={(e) => setSourceQuery(e.target.value)}
              placeholder={SOURCE_PLACEHOLDER[sourceDialect] ?? "Dán truy vấn nguồn vào đây"}
              rows={4}
              maxLength={8000}
              required
            />
          </div>
        </>
      )}

      {mode !== "explain" && (
      <fieldset className={styles.fieldset}>
        <legend className={styles.label}>
          Dialect đích{" "}
          <span className={styles.dialectCount}>
            {effectiveDialects.length}/{MAX_DIALECTS}
          </span>
        </legend>
        <div className={styles.dialectRow}>
          {DIALECT_OPTIONS.map((opt) => {
            const isSelected = effectiveDialects.includes(opt.value);
            const isSource = mode === "query" && opt.value === sourceDialect;
            const isDisabled = loading || isSource || (atMax && !isSelected);
            return (
              <label
                key={opt.value}
                className={`${styles.checkboxLabel} ${isDisabled && !isSelected ? styles.checkboxDisabled : ""}`}
              >
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleDialect(opt.value)}
                  disabled={isDisabled}
                />
                {opt.label}
              </label>
            );
          })}
        </div>
      </fieldset>
      )}

      {mode !== "explain" && (
        <>
      <button
        type="button"
        className={styles.contextToggle}
        onClick={() => setShowContext((v) => !v)}
      >
        {showContext ? "Ẩn" : "Hiện"} ngữ cảnh tuỳ chọn
      </button>

      {showContext && (
        <div className={styles.contextSection}>
          <div className={styles.field}>
            <label htmlFor="sampleInput" className={styles.label}>
              Dữ liệu mẫu
            </label>
            <input
              id="sampleInput"
              className={styles.input}
              value={sampleInput}
              onChange={(e) => setSampleInput(e.target.value)}
              placeholder="VD: alice@example.com"
              maxLength={500}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="timezone" className={styles.label}>
              Múi giờ
            </label>
            <input
              id="timezone"
              className={styles.input}
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="VD: Asia/Bangkok"
              maxLength={64}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="schema" className={styles.label}>
              Schema SQL (JSON)
            </label>
            <textarea
              id="schema"
              className={`${styles.textarea} ${
                schemaValidation.status === "invalid" ? styles.textareaError : ""
              }`}
              value={schemaText}
              onChange={(e) => setSchemaText(e.target.value)}
              placeholder='{"users": {"id": "uuid", "email": "text", "created_at": "timestamptz"}}'
              rows={3}
            />
            {schemaValidation.status === "invalid" && (
              <span className={styles.schemaError}>{schemaValidation.error}</span>
            )}
            {schemaValidation.status === "valid" && (
              <span className={styles.schemaValid}>Schema JSON hợp lệ</span>
            )}
          </div>
        </div>
      )}
        </>
      )}

      <div className={styles.actions}>
        <button
          type="submit"
          className={styles.submitBtn}
          disabled={loading || !canSubmit}
        >
          {loading
            ? "Đang xử lý..."
            : mode === "query"
              ? "Dịch chéo"
              : mode === "explain"
                ? "Giải thích"
                : "Dịch"}
        </button>
        {loading && (
          <button type="button" className={styles.cancelBtn} onClick={onCancel}>
            Huỷ
          </button>
        )}
      </div>
    </form>
  );
}
