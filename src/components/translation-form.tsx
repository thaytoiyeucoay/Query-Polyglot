"use client";

import { useState, useCallback, useMemo } from "react";
import type { Dialect } from "@/shared/types";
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

type Props = {
  onSubmit: (input: {
    prompt: string;
    dialects: Dialect[];
    context?: {
      sqlSchema?: Record<string, Record<string, string>>;
      sampleInput?: string;
      timezone?: string;
    };
  }) => void;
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

export function TranslationForm({ onSubmit, loading, onCancel }: Props) {
  const [prompt, setPrompt] = useState("");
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
  const atMax = selectedDialects.length >= MAX_DIALECTS;

  const toggleDialect = useCallback((dialect: Dialect) => {
    setSelectedDialects((prev) => {
      if (prev.includes(dialect)) {
        return prev.filter((d) => d !== dialect);
      }
      if (prev.length >= MAX_DIALECTS) return prev;
      return [...prev, dialect];
    });
  }, []);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!prompt.trim() || selectedDialects.length === 0) return;

      const context: {
        sqlSchema?: Record<string, Record<string, string>>;
        sampleInput?: string;
        timezone?: string;
      } = {};

      if (sampleInput.trim()) context.sampleInput = sampleInput.trim();
      if (timezone.trim()) context.timezone = timezone.trim();

      if (schemaText.trim() && schemaValidation.status === "valid") {
        context.sqlSchema = JSON.parse(schemaText);
      }

      onSubmit({
        prompt: prompt.trim(),
        dialects: selectedDialects,
        context: Object.keys(context).length > 0 ? context : undefined,
      });
    },
    [prompt, selectedDialects, sampleInput, timezone, schemaText, schemaValidation, onSubmit]
  );

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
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

      <fieldset className={styles.fieldset}>
        <legend className={styles.label}>
          Dialect{" "}
          <span className={styles.dialectCount}>
            {selectedDialects.length}/{MAX_DIALECTS}
          </span>
        </legend>
        <div className={styles.dialectRow}>
          {DIALECT_OPTIONS.map((opt) => {
            const isSelected = selectedDialects.includes(opt.value);
            const isDisabled = loading || (atMax && !isSelected);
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

      <div className={styles.actions}>
        <button
          type="submit"
          className={styles.submitBtn}
          disabled={loading || !prompt.trim() || selectedDialects.length === 0}
        >
          {loading ? "Đang dịch..." : "Dịch"}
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
