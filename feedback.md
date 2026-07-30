# Code Review — QueryPolyglot

**Vòng 1** (review đầu) · **Vòng 2** (re-check sau fix) · **Vòng 3** (re-check hiện tại) — 2026-07-29
**Phạm vi:** toàn bộ `src/` và `tests/`
**Trạng thái build:** `vitest` **145/145 pass (19 file)** · `tsc --noEmit` sạch · `eslint` sạch

---

## Trạng thái tổng quan

| Vòng | Phát hiện | Đã fix | Phát sinh mới | Test |
|---|---|---|---|---|
| 1 | 14 + phụ | — | — | 123 |
| 2 | — | 12/14 | 2 (A, B) | 123 |
| 3 | — | A, B + dọn dẹp | 0 | **145** (+22) |

Toàn bộ bug chức năng và bảo mật đã đóng. Còn lại là hạ tầng, quy trình và một điểm yếu về cách đặt test.

---

## ✅ Vòng 3 — verify bằng probe chạy thật

### A. Schema strict mode → đã fix

`src/server/orchestration/translate.ts:48-56` · `src/server/llm/openai-compatible.ts:47`

- Bỏ option `name` → root là object schema thật, hết `$ref` / `definitions` wrapper
- `delete raw.$schema`
- `strict: false` → không còn ràng buộc strict subset, hết chuyện 400-rồi-fallback mỗi request

### B. Cypher keyword trong string literal → đã fix

`src/server/validators/cypher.ts:9` — thêm `stripStringLiterals()`.

| Query | Kết quả |
|---|---|
| `WHERE n.note = 'please DELETE me' RETURN n` | valid ✓ |
| `WHERE n.label = "SET value" RETURN n` | valid ✓ |
| `` WHERE n.t = `SET weird` RETURN n `` | valid ✓ |
| `MATCH (n:User) DELETE(n) RETURN 1` | invalid ✓ |
| `CREATE (n:User {name: 'Alice'})` | invalid ✓ |
| `WHERE n.a = 'DELETE' AND n.b = 'x' DELETE n` | invalid ✓ (bắt đúng cái ngoài string) |

Escape `\'` xử lý đúng. PostgreSQL doubled-quote `'it''s ok; fine'` → valid ✓

### Dọn dẹp kèm theo

- `LlmRequest.messages` dead field → đã bỏ
- `responseContent` → field thật trong constructor `LlmError` (`gateway.ts:30-41`), hết cast `as LlmError & {...}`

### Test: 123 → 145 (+22), 19 file

3 file mới:

| File | Nội dung |
|---|---|
| `tests/unit/gateway-error-mapping.test.ts` | Mock thẳng `APIConnectionTimeoutError`, `APIUserAbortError`, `APIError(400/401/429/500)` — đúng vùng trước đây 0 coverage. Test fallback đếm `callCount === 3`, chi tiết tốt |
| `tests/unit/keyword-in-string.test.ts` | Bảng keyword-in-string cho Cypher + PostgreSQL + MySQL, có cả case ngược (`DELETE` thật vẫn phải bị chặn) |
| `tests/unit/json-schema.test.ts` | Assert root là object schema, có đủ variant ES/Mongo |

---

## 📌 Đính chính vòng 2

Vòng 2 mình ghi bug #1 (repair prompt) là "❌ chưa có test". **Sai.** `tests/unit/build-prompt.test.ts:54-62` đã có `describe("buildRepairPrompt")` assert prompt chứa request gốc + response cũ từ vòng đó rồi. Mình nhìn contract test rồi kết luận vội cho cả mục.

---

## ✅ Lịch sử — vòng 1 & 2

<details>
<summary>14 phát hiện vòng 1, tất cả đã đóng</summary>

| # | Vấn đề | Fix |
|---|---|---|
| 1 | Repair prompt mất ngữ cảnh | `buildRepairPrompt(originalUserPrompt, failedResponse, schemaError)` |
| 2 | `LLM_JSON_MODE=auto` = tắt JSON mode | `getInitialMode()` → `"schema"` |
| 3 | JSON Schema thiếu field ES/Mongo | Sinh từ `llmOutputSchema` qua `zod-to-json-schema` |
| 4 | Timeout/abort là code chết | `APIConnectionTimeoutError` + `APIUserAbortError` đặt trước `APIError` |
| 5 | Cypher bypass `DELETE(n)` | `WRITE_KEYWORDS_RE` với `\b` |
| 6 | `;` / `?` trong string literal (SQL) | `stripStringLiterals()` |
| 7 | Hai `requestId` khác nhau | Truyền từ route xuống `translate()` |
| 8 | Không lọc/dedupe dialect | `requestedSet` + `seenDialects` |
| 10 | `$where` trong cả ALLOWED lẫn FORBIDDEN | Bỏ khỏi ALLOWED |
| 11 | Cypher mâu thuẫn keyword | `CALL` bỏ khỏi READ, `CREATE` bỏ khỏi core-check |
| 12 | UI 8 dialect vs API 5 | `MAX_DIALECTS`, counter `n/5`, disable |
| 13 | `checkSchemaReferences` substring thô | `extractTableNames()` walk AST |
| 14 | `getMaxDepth` → `-Infinity` | Guard mảng rỗng |
| — | README, `.gitignore`, `FILTER_LIMITS` | Xử lý cả ba |

Vòng 2 phát sinh **A** (schema strict mode) và **B** (Cypher string literal) — cả hai đã đóng ở vòng 3.

</details>

---

## Còn lại

### 1. `json-schema.test.ts` không test đúng đường production

`tests/unit/json-schema.test.ts:6-9` tự gọi lại:

```ts
const raw = zodToJsonSchema(llmOutputSchema, { $refStrategy: "none" });
delete raw.$schema;
```

Đây là **bản copy** config chứ không phải import. `getJsonSchema()` ở `src/server/orchestration/translate.ts:48` không được export. Nếu ai đó sửa config bên `translate.ts` (thêm lại `name`, đổi `$refStrategy`), test vẫn xanh mà production vỡ — đúng kịch bản bug A.

**Sửa:** export `getJsonSchema` và test chính nó.

### 2. Rate limiter vẫn nửa vời

`src/server/config/rate-limiter.ts:73-83`

- ✅ Timer cleanup + `unref()`
- ❌ `getClientIp` tin `x-real-ip` rồi `x-forwarded-for` vô điều kiện → đổi header là reset counter
- ❌ Vẫn instance-local → vô tác dụng trên serverless / nhiều instance

Có thể chấp nhận được nếu deploy sau proxy tin cậy — nhưng nên ghi rõ giả định đó vào code hoặc README.

### 3. Chưa `git init`

**Ba vòng fix, không một commit.** Đây giờ là rủi ro lớn nhất còn lại: toàn bộ công sức nằm trong working directory, không lịch sử, không rollback.

### 4. `route.ts` vẫn 0 test

`tests/e2e/` và `tests/fixtures/` vẫn rỗng. Chưa có test cho rate limit path, malformed body, mapping status code.

### 5. Ngôn ngữ vẫn trộn

`src/server/semantic-diff/compare.ts` chưa đụng — message tiếng Việt cạnh validator tiếng Anh trên cùng màn hình.

### 6. Rất nhỏ — Cypher fail-open với string chưa đóng

`WHERE n.q = "unterminated DELETE RETURN n` → `valid`. String chưa đóng nuốt phần còn lại, guard tắt luôn. Query đó Neo4j cũng từ chối nên gần như vô hại, nhưng hướng fail là "mở" chứ không phải "đóng".

---

## Ưu tiên đề xuất

1. **`git init` + commit** — cao nhất, không liên quan code nhưng rủi ro lớn nhất
2. **Export `getJsonSchema` + test nó** — 5 phút, bịt đúng lỗ hổng đã từng để lọt bug A
3. Test cho `route.ts` (rate limit, malformed body, status mapping)
4. Ghi rõ giả định proxy cho `getClientIp`, hoặc chuyển rate limit sang store dùng chung
5. Thống nhất ngôn ngữ ở `compare.ts`

---

## Nhận xét chung

Ba vòng, chất lượng phản hồi rất tốt: fix đúng trọng tâm, không fix hình thức, và vòng 3 đã bổ sung test cho đúng những vùng từng để lọt bug. Riêng `gateway-error-mapping.test.ts` là ví dụ tốt — mock ở đúng lớp SDK thay vì lớp `LlmGateway` như trước, nên lần này bug #4 mới thực sự bị khoá.

Điểm cần giữ: **test phải chạy đúng đường mà production chạy.** Mục 1 ở trên là tàn dư cuối cùng của thói quen cũ — test đứng cạnh code thay vì đứng trên code.
