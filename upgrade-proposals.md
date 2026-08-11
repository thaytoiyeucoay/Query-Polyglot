# QueryPolyglot — Đề xuất nâng cấp

**Ngày:** 2026-07-30 · **Đối chiếu:** 2026-08-10
**Bối cảnh:** MVP đã hoàn tất và commit (`109555b`). 152 test pass, typecheck + lint sạch, 8 dialect hoạt động.
**Mục đích:** đề xuất hướng phát triển tiếp, ưu tiên theo tỉ lệ giá trị/chi phí.

> Các mục đã nằm trong `querypolyglot-architecture.md` §16 (lộ trình) hoặc §18 (ngoài phạm vi) được ghi rõ để tiện đối chiếu — phần này bổ sung chứ không thay thế.

---

## Tóm tắt

| # | Đề xuất | Giá trị | Effort | Trạng thái trong arch doc |
|---|---|---|---|---|
| A | Eval harness đo chất lượng dịch | ★★★★★ | 2–3 ngày | Chưa có |
| B | Thực thi trên fixture dataset → semantic diff bằng bằng chứng | ★★★★★ | 1–2 tuần | Mở rộng §18 (an toàn) |
| C | Parser thật cho 5 dialect còn lại | ★★★★ | 3 ngày – 1.5 tuần | Một phần §16 GĐ3 |
| D | Dialect registry — gom 10 file về 1 | ★★★★ | 1–2 ngày | Chưa có |
| E | Accessibility | ★★★ | 0.5 ngày | §16 GĐ2, chưa làm |
| F | i18n — message thành code + params | ★★★ | 2–3 ngày | Chưa có |
| G | Metrics thật | ★★★ | 1–2 ngày | §15 liệt kê, chưa làm |
| H | Streaming / perceived latency | ★★ | 0.5 – 4 ngày | Chưa có |
| I | Cache có kiểm soát | ★★ | 1 ngày | §13 đã nêu caveat |
| J | Permalink chia sẻ kết quả | ★★ | 0.5 ngày | Chưa có |

---

## Đối chiếu 2026-08-10

Rà soát từng mục theo code hiện tại (169 test — gồm tính năng **#1 Query→Query** từ `feature-proposals.md`, thay đổi duy nhất kể từ bản đầu). **Chưa mục nào hoàn thành**, nên chưa tick ✅ mục nào:

| # | Trạng thái | Bằng chứng / ghi chú |
|---|---|---|
| A | ⬜ chưa làm | Không có script `eval`, không golden set, không `evals/runs/` |
| B | ⬜ chưa làm | Không có engine thực thi fixture (PGlite/mingo/jq-wasm chưa khảo sát) |
| C | ⬜ chưa làm | `ripgrep.ts` vẫn không compile pattern (quick win chưa làm); jq/cypher vẫn heuristic |
| D | ⬜ chưa làm | Không có `src/server/dialects/`; thêm dialect vẫn sửa ~10 file |
| E | ⬜ gần như nguyên vẹn | Mode switch mới có `role=tablist/tab` + `aria-selected` (làm kèm #1 Query→Query); các chỗ thiếu nêu dưới (role=alert, aria-live, live region Copy, aria-label cho `<pre>`) vẫn còn |
| F | ⬜ chưa làm | `ValidationIssue`/`SemanticDiffEntry` vẫn trả câu chữ, chưa có `params` |
| G | ⬜ chưa làm | Không có `/api/metrics`, không counter; vẫn chỉ log JSON |
| H | ⬜ chưa làm | Loading vẫn là spinner; chưa có skeleton/đếm giây (mức 1) |
| I | ⬜ chưa làm | Không có cache response (chỉ cache nội bộ env/schema) |
| J | ⬜ chưa làm | Không encode state vào URL fragment |

Kết luận giữ nguyên lộ trình đề xuất: Sprint 1 (E → D → G) vẫn là khởi động hợp lý; nếu chỉ làm một mục, làm **A**.

---

## A. Eval harness đo chất lượng dịch

**Vấn đề.** 152 test hiện tại đều test *đường ống*: schema parse đúng chưa, validator bắt đúng chưa, error map đúng chưa. **Không một test nào đo bản dịch có đúng hay không.** Hệ quả:

- Đổi model → không biết tốt lên hay xấu đi.
- Sửa system prompt → không biết có làm hỏng dialect nào không.
- Chỉnh `temperature` từ 0.1 → 0 → không có cơ sở quyết định.

Đây là lỗ hổng lớn nhất còn lại của dự án. Mọi đề xuất bên dưới đều khó biện minh nếu không đo được tác động.

**Đề xuất.** Golden set ~50 case, mỗi case gồm `prompt` + `context` + `dialects` + kỳ vọng. Chấm 3 tầng:

1. **Validator status** — bao nhiêu % ra `valid`, bao nhiêu `warning`/`invalid`. Rẻ, khách quan, chạy được ngay.
2. **Structural assertion** — khẳng định về cấu trúc, không phải chuỗi chính xác. Ví dụ: "query PostgreSQL phải chứa JOIN", "phải có LIMIT", "phải dùng đúng 2 placeholder", "regex phải match được 3 chuỗi mẫu và không match 2 chuỗi khác".
3. **LLM-as-judge (tùy chọn)** — cho các case khó assert cứng. Đắt và nhiễu, chỉ dùng bổ sung.

Đầu ra: `pnpm eval` in bảng pass-rate theo dialect, so sánh được giữa các lần chạy và giữa các model.

```
dialect            valid  warn  invalid   struct-pass
postgresql          46     3      1         44/50
javascript-regex    49     1      0         47/50
cypher              38    10      2         31/50   ← điểm yếu
```

**Lưu ý thiết kế:** eval gọi LLM thật nên tốn tiền và không deterministic. Tách hẳn khỏi `pnpm test` (CI thường không nên chạy), chạy thủ công hoặc nightly. Lưu kết quả từng lần vào `evals/runs/` để so sánh theo thời gian.

**Tầng 2 đặc biệt hợp với regex:** có thể chấm hoàn toàn tự động bằng cách chạy pattern trên tập chuỗi mẫu — không cần judge, không cần người.

---

## B. Thực thi trên fixture dataset → semantic diff bằng bằng chứng

**Vấn đề.** Semantic diff hiện tại là rule tĩnh đọc từ capability matrix. Nó nói *"MongoDB không biểu diễn được join"* — đúng, nhưng là phát biểu chung về dialect, **không nói gì về chính hai query vừa sinh ra**. Người dùng vẫn phải tự đoán hai bản dịch có tương đương không.

Đây cũng đúng là điều `querypolyglot-architecture.md` §18 thừa nhận: *"Cam kết các dialect trả về tập kết quả hoàn toàn giống nhau khi không có dataset để kiểm chứng"* — ngoài phạm vi.

**Đề xuất: cung cấp cái dataset đó.** Đóng gói sẵn một fixture nhỏ trong repo (vài chục row `users`/`orders`, một file text, một JSON document), chạy thật các bản dịch trên đó, hiển thị result set cạnh nhau và highlight chỗ lệch.

Điều này **không vi phạm** lý do §18 loại execution ra: fixture nằm trong repo, không phải DB của user, không có network, không thực thi shell, không nhận dữ liệu ngoài.

**Khả thi in-process (cần khảo sát cụ thể trước khi chốt thư viện):**

| Dialect | Cách chạy | Khả thi |
|---|---|---|
| javascript-regex | `RegExp` native | ✅ dễ |
| postgresql | PGlite (Postgres biên dịch WASM) | ✅ khả thi |
| mongodb | `mingo` (cài đặt Mongo query operators bằng JS, in-memory) | ✅ khả thi |
| jq | `jq-wasm` | ✅ khả thi |
| ripgrep | Rust regex qua WASM trên file text fixture | ⚠️ cần khảo sát |
| mysql | Không có engine WASM phổ biến | ❌ khó |
| elasticsearch | Cần cluster thật | ❌ khó |
| cypher | Không có engine nhúng | ❌ khó |

→ phủ được **4–5/8 dialect**. Phải nói rõ trên UI dialect nào *"đã chạy thử trên dataset mẫu"* và dialect nào *"chỉ kiểm tra cú pháp"*. Đừng để người dùng tưởng cả 8 đều được kiểm chứng.

**Tại sao đáng làm dù chỉ phủ một nửa:** đây là thứ duy nhất trong danh sách biến sản phẩm từ *"công cụ dịch có kiểm tra cú pháp"* thành *"công cụ dịch có bằng chứng"*. Ngay cả 4 dialect cũng đủ để bắt được lớp lỗi mà không validator nào bắt nổi — bản dịch đúng cú pháp nhưng sai ngữ nghĩa.

**Nên làm sau A**, vì eval harness sẽ cho biết tần suất lỗi ngữ nghĩa thực tế có đủ cao để đáng đầu tư 1–2 tuần không.

---

## C. Parser thật cho 5 dialect còn lại

**Hiện trạng.** Chỉ **3/8** dialect được validate bằng parser thật:

| Dialect | Cách validate hiện tại | Mức tin cậy |
|---|---|---|
| javascript-regex | `new RegExp()` — compile thật | ✅ cao |
| postgresql | `node-sql-parser` — AST thật | ✅ cao |
| mysql | `node-sql-parser` — AST thật | ✅ cao |
| elasticsearch | allowlist key + depth + size | 🟡 heuristic |
| mongodb | allowlist operator + depth + BSON-safe | 🟡 heuristic |
| jq | **chỉ đếm cân bằng ngoặc** | 🔴 yếu |
| cypher | **chỉ regex keyword + cân bằng ngoặc** | 🔴 yếu |
| ripgrep | **không compile pattern gì cả** | 🔴 yếu nhất |

**Điểm đáng chú ý nhất: `ripgrep.ts` không hề compile pattern.** Nó chỉ kiểm tra flag có trong allowlist, glob, ký tự shell. Một pattern hỏng như `[unclosed` hoặc `(?<bad` sẽ đi qua với status `valid`. Đây là dialect có validation yếu nhất trong 8 cái, mà lại là 1 trong 3 dialect được chọn mặc định trên UI.

**Đề xuất theo thứ tự chi phí tăng dần:**

1. **ripgrep — quick win (nửa ngày).** Thử `new RegExp(pattern)` như xấp xỉ. Rust regex và JS regex khác nhau (Rust không có backreference/lookaround; JS không có `\p{...}` giống hệt), nên khi compile fail → báo lỗi; khi compile pass nhưng pattern dùng feature Rust không hỗ trợ (lookahead/lookbehind/backreference) → cảnh báo *"engine mặc định của ripgrep không hỗ trợ, cần `--pcre2`"*. Logic này đã có một phần trong `compare.ts` cho lookbehind — kéo vào validator là chỗ đúng của nó.
2. **ripgrep — làm đúng (2–3 ngày).** Rust regex crate biên dịch WASM, validate bằng đúng engine. Xử lý luôn phân biệt engine mặc định vs `--pcre2`.
3. **jq (1–2 ngày).** `jq-wasm` parse thật thay cho đếm ngoặc.
4. **cypher (~1 tuần).** Neo4j có grammar ANTLR chính thức → sinh parser JS. Nặng nhất nhưng cũng là dialect mà heuristic hiện tại mong manh nhất — hai vòng review vừa rồi cả hai bug Cypher đều đến từ chỗ này.

**Lợi ích phụ:** có parser thật thì bỏ được phần lớn heuristic tự viết, tức là bỏ luôn cả lớp bug "keyword trong string literal" đã xuất hiện hai lần.

---

## D. Dialect registry — gom 10 file về 1

**Vấn đề.** Thêm một dialect thứ 9 hiện phải sửa **10 file**:

```
src/shared/types.ts                      Dialect union + DIALECTS
src/server/llm/output-schema.ts          Zod variant + discriminatedUnion
src/server/prompts/build-prompt.ts       DIALECT_SPECS
src/server/prompts/system.ts             rule trong system prompt
src/server/validators/<new>.ts           validator mới
src/server/validators/index.ts           validatorMap
src/server/semantic-diff/capabilities.ts CAPABILITY_MATRIX (15 capability)
src/server/semantic-diff/compare.ts      nhóm TEXT/SQL/NOSQL/JSON
src/components/result-card.tsx           DIALECT_LABELS + formatOutput
src/components/translation-form.tsx      DIALECT_OPTIONS
```

Cộng thêm `route.ts` đang hardcode lại cả union type inline trong lời gọi `translate()` — thứ đáng ra chỉ cần đọc từ `Dialect`.

Quên một chỗ thì lỗi không lộ ra lúc compile: thiếu entry trong `CAPABILITY_MATRIX` sẽ chạy sai âm thầm ở `compare.ts`, thiếu trong `DIALECT_LABELS` chỉ hiện raw id trên UI.

**Đề xuất.** Một module mỗi dialect, khai báo trọn gói:

```ts
// src/server/dialects/cypher/index.ts
export const cypherModule: DialectModule = {
  id: "cypher",
  label: "Cypher (Neo4j)",
  group: "graph",
  promptSpec: "...",
  systemRules: ["..."],
  outputSchema: cypherSchema,
  validator: cypherValidator,
  capabilities: { graph_traversal: "full", join: "full", ... },
  format: (out) => out.query,
};
```

Registry gom lại thành `DIALECT_MODULES`, mọi nơi khác đọc từ đó. `Dialect` type suy ra từ registry chứ không khai báo tay. TypeScript ép khai báo đủ 15 capability — quên là compile fail thay vì sai âm thầm.

**Nên làm sớm, trước C và trước khi thêm dialect mới.** Refactor thuần, không đổi hành vi, và 152 test hiện có là lưới an toàn rất tốt cho đúng loại việc này.

Một lưu ý: `format()` cho result card nằm ở client, nên registry cần tách phần client-safe (label, format, group) khỏi phần server-only (validator, promptSpec) để không kéo `node-sql-parser` xuống browser. Ranh giới `src/shared` hiện tại đã đúng, giữ nguyên nguyên tắc đó.

---

## E. Accessibility

**Hiện trạng: 0 thuộc tính `aria-*` hoặc `role` trong toàn bộ 4 component.** Mục này đã nằm trong §16 Giai đoạn 2 của arch doc và chưa được tick.

Cụ thể cần:

| Chỗ | Thiếu |
|---|---|
| `page.tsx` error banner | `role="alert"` — hiện screen reader không đọc khi lỗi xuất hiện |
| `page.tsx` loading state | `aria-busy` / `aria-live="polite"` — không báo "đang dịch" |
| `result-card.tsx` nút Copy | Live region báo "Copied" — hiện chỉ đổi text, không thông báo |
| `result-card.tsx` `<pre>` | `aria-label` mô tả đây là output của dialect nào |
| `result-card.tsx` badge status | Status chỉ truyền tải bằng màu + text; cần đảm bảo contrast và không chỉ dựa vào màu |
| Toàn bộ | Focus ring rõ ràng khi tab |

Điểm tốt đã có: form dùng `fieldset`/`legend` đúng, mọi input đều có `<label htmlFor>`. Nền đã đúng, chỉ thiếu lớp thông báo động.

**Rẻ nhất trong toàn bộ danh sách — nửa ngày.** Nên làm ngay.

---

## F. i18n — message thành code + params

**Vấn đề.** Message tiếng Việt trong `compare.ts` nằm cạnh message tiếng Anh trong validator, trên cùng một màn hình. Đây là mục sót lại duy nhất từ review vòng 1.

**Đừng chỉ chọn một ngôn ngữ rồi dịch tay** — làm vậy là bỏ lỡ cơ hội sửa nguyên nhân gốc: **server đang trả câu chữ, đáng ra phải trả dữ liệu.**

**Đề xuất.** `ValidationIssue` và `SemanticDiffEntry` đã có sẵn field `code`. Bổ sung `params`, chuyển `message` thành tùy chọn (fallback cho API consumer):

```ts
type ValidationIssue = {
  code: "PARAMETER_MISMATCH";
  params: { found: 2, provided: 1 };
  path?: string;
};
```

UI tra bảng `code → template` theo locale và render. Lợi ích:

- Giải quyết triệt để chuyện trộn ngôn ngữ.
- Test assert theo `code` + `params` thay vì so chuỗi — bền hơn nhiều khi sửa câu chữ.
- API trở nên dùng được cho client không phải web (CLI, extension) mà không bị khoá vào một ngôn ngữ.

Đây là refactor có ảnh hưởng rộng (chạm mọi validator) nhưng cơ học và an toàn — làm cùng đợt với D thì hợp lý.

---

## G. Metrics thật

**Vấn đề.** `querypolyglot-architecture.md` §15 liệt kê 6 metric tối thiểu. Hiện chỉ có `console.log` JSON — không counter, không histogram, không cách nào trả lời *"tuần này tỉ lệ invalid-output là bao nhiêu"* ngoài việc grep log.

**Đề xuất.** Đúng theo §15: request count/success rate, LLM latency, timeout rate, rate-limit rate, invalid-output rate, validation status theo dialect, retry rate.

Hai lựa chọn:
- **Rẻ:** counter in-process + endpoint `/api/metrics` trả Prometheus text format. 1 ngày. Đủ dùng cho single instance.
- **Đúng:** OpenTelemetry, export sang backend có sẵn. 2 ngày. Cần thiết nếu chạy nhiều instance (cùng lý do rate limiter hiện chỉ là per-instance).

Metric **invalid-output rate theo model** đặc biệt đáng có — nó là tín hiệu trực tiếp cho biết prompt hay model đang có vấn đề, và ăn khớp với eval harness ở mục A.

---

## H. Streaming / perceived latency

**Vấn đề.** Một request là một call blocking tới 45s, người dùng nhìn spinner suốt.

**Hai mức, chênh lệch chi phí rất lớn:**

1. **Rẻ (nửa ngày).** Đếm giây trôi qua, skeleton card cho từng dialect đã chọn, thông báo tiến trình. Không đổi kiến trúc. Cải thiện cảm nhận đáng kể với chi phí gần bằng không.
2. **Đắt (3–4 ngày).** Stream thật, render từng dialect khi parse được. Nhưng phải cân nhắc: nó **phá vỡ nguyên tắc "parse xong mới validate"** — phải partial-parse JSON đang đến, và mất khả năng retry sạch khi schema sai giữa chừng (đã stream ra màn hình rồi thì rút lại thế nào?).

**Khuyến nghị: làm mức 1, hoãn mức 2.** Lợi ích thực tế của streaming ở đây thấp hơn vẻ ngoài, vì output là JSON có cấu trúc chứ không phải văn xuôi — người dùng không đọc được nửa cái query. Mức 1 lấy được phần lớn giá trị cảm nhận mà không đụng vào phần đã chạy ổn định.

---

## I. Cache có kiểm soát

§13 của arch doc đã nêu kèm caveat đúng. Triển khai:

- Key = `hash(normalized prompt + dialects + context + model + prompt version)`.
- TTL ngắn (15–60 phút).
- **Mặc định TẮT**, bật bằng env — vì prompt người dùng có thể chứa dữ liệu nhạy cảm (tên bảng, tên cột, sample input thật).
- Nhớ đưa **phiên bản prompt** vào key, nếu không sửa system prompt xong vẫn ăn cache cũ.

Effort 1 ngày. Giá trị phụ thuộc hoàn toàn vào pattern sử dụng thực tế — nếu mỗi prompt là duy nhất thì cache vô dụng. **Nên đo tỉ lệ trùng prompt (qua metric ở mục G) trước khi làm.**

---

## J. Permalink chia sẻ kết quả

Encode `{prompt, dialects, context}` vào URL fragment (base64), người khác mở link thì form được điền sẵn và tự chạy lại.

Giữ đúng quyết định §17.6 *"không persistence trong MVP"* — không lưu gì ở server, toàn bộ state nằm trong URL.

Lưu ý: fragment (`#...`) không được gửi lên server nên an toàn hơn query string; nhưng vẫn nằm trong lịch sử duyệt web, nên cảnh báo người dùng nếu prompt chứa dữ liệu nhạy cảm.

Effort nửa ngày.

---

## Những thứ mình KHÔNG đề xuất

Nêu rõ để khỏi mất thời gian cân nhắc lại:

| Ý tưởng | Lý do không |
|---|---|
| **Chạy query trên DB thật của user** | §18 loại đúng. Toàn bộ mô hình bảo mật hiện tại dựa trên "không bao giờ thực thi". Mục B đạt gần hết giá trị mà không đụng vào ranh giới đó. |
| **Nhiều LLM call cross-check lẫn nhau** | Đắt gấp N lần, và chưa có dữ liệu nào cho thấy nó cần. Làm A trước, để số liệu quyết định. |
| **Tự động chọn provider/model** | Không có cơ sở để chọn khi chưa có eval harness. §18 loại đúng. |
| **Persistence / account / history** | Phình phạm vi bảo mật và vận hành đáng kể. J giải quyết ~80% nhu cầu chia sẻ với ~2% chi phí. |
| **Thêm dialect thứ 9, 10, 11** | Trước khi mở rộng chiều rộng, nên siết chiều sâu: 5/8 dialect hiện chỉ validate bằng heuristic (mục C). Thêm dialect lúc này là nhân rộng điểm yếu. |
| **Đổi sang Tailwind / component library** | CSS modules hiện tại sạch và nhất quán. Đổi là chi phí thuần, không lợi ích. |

---

## Lộ trình đề xuất

**Sprint 1 — dọn nền (3–4 ngày).** `E` accessibility → `D` dialect registry → `G` metrics.
Rẻ, không rủi ro, và `D` làm mọi việc sau đó dễ hơn.

**Sprint 2 — dựng thước đo (2–3 ngày).** `A` eval harness.
Mốc quan trọng nhất. Sau bước này mọi thay đổi prompt/model đều đo được, và số liệu từ nó quyết định thứ tự các sprint sau.

**Sprint 3 — siết chất lượng (3–5 ngày).** `C` bắt đầu từ ripgrep quick win (nửa ngày, lợi ích tức thì), rồi jq. Hoãn Cypher parser tới khi eval cho thấy Cypher thực sự là điểm yếu.

**Sprint 4 — differentiator (1–2 tuần).** `B` fixture execution.
Chỉ khởi động nếu số liệu từ `A` cho thấy lỗi ngữ nghĩa đủ thường xuyên để đáng đầu tư.

**Sau đó, tuỳ nhu cầu:** `F` i18n, `H` mức 1, `I` (sau khi có số liệu cache hit từ `G`), `J`.

---

## Ghi chú

- Mọi thư viện nêu trên (PGlite, mingo, jq-wasm, Rust regex WASM, ANTLR Cypher grammar) **cần khảo sát và PoC trước khi chốt** — kích thước bundle, license, mức độ bảo trì, và độ trung thực so với engine thật đều phải kiểm chứng, đặc biệt với mục B.
- Thứ tự trên ưu tiên *đo trước, tối ưu sau*. Nếu chỉ làm được một mục duy nhất, làm `A`.
