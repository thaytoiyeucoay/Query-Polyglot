# QueryPolyglot — Đề xuất tính năng mới

**Ngày:** 2026-07-30 · **Cập nhật:** 2026-08-10
**Bối cảnh:** MVP đã xong — dịch ngôn ngữ tự nhiên → 8 dialect, validate cục bộ, semantic diff.

> File này bàn về **tính năng cho người dùng**. Phần nâng cấp kỹ thuật (parser, eval harness, registry, metrics...) nằm ở [upgrade-proposals.md](./upgrade-proposals.md).

---

## Tóm tắt

| # | Tính năng | Giá trị | Effort | Tái dùng được gì |
|---|---|---|---|---|
| 1 | **Query → Query** (dịch chéo dialect) ✅ đã làm | ★★★★★ | 3–4 ngày | Gần như toàn bộ pipeline |
| 2 | **Refine** — chỉnh sửa bằng hội thoại ✅ đã làm | ★★★★★ | 3–5 ngày | Pipeline + cần lại `messages` |
| 3 | **Explain** — query → tiếng người ✅ đã làm | ★★★★ | 2 ngày | Gateway + prompt mới |
| 4 | **Regex Flavor Pack** (7 flavor) | ★★★★ | 1–2 tuần | Toàn bộ khung dialect |
| 5 | **Import schema** từ DDL / JSON mẫu | ★★★★ | 2–3 ngày | Context đã có sẵn |
| 6 | **Xuất code chạy được** (không chỉ query thô) | ★★★★ | 3–4 ngày | `formatOutput` mở rộng |
| 7 | **ORM / Query builder** làm dialect đích | ★★★★ | 1 tuần/nhóm | Khung dialect |
| 8 | **Fix my query** — sửa query hỏng | ★★★ | 2 ngày | Validator + prompt |
| 9 | **Nhóm dialect Observability** (PromQL, KQL, Lucene, SPL) | ★★★ | 1–2 tuần | Khung dialect |
| 10 | **Nhóm SQL phương ngữ** (SQLite, T-SQL, BigQuery, ClickHouse...) | ★★★ | 3–4 ngày/cái | `node-sql-parser` hỗ trợ sẵn nhiều |
| 11 | **History + Permalink** | ★★★ | 1–2 ngày | — |
| 12 | **Capability Explorer** — tra cứu độc lập | ★★ | 1 ngày | `CAPABILITY_MATRIX` đã có |
| 13 | **CLI** | ★★★ | 2–3 ngày | Toàn bộ `src/server` |
| 14 | **Public API + key** | ★★ | 3–4 ngày | Route đã có |
| 15 | **VS Code extension** | ★★ | 1–2 tuần | Qua CLI hoặc API |

---

# Nhóm 1 — Đổi chiều dịch

Hiện tại app chỉ chạy một chiều: **tiếng người → nhiều dialect**. Đây là nhóm mở ra các chiều còn lại, và là nhóm giá trị cao nhất vì tái dùng gần hết những gì đã xây.

## 1. Query → Query (dịch chéo dialect) ✅

**Trạng thái: đã triển khai (2026-08-10).** Những gì đã đóng tàu:

- Tab "Từ query có sẵn" trên UI: chọn dialect nguồn + dán query, dialect đích tự loại nguồn.
- Validate nguồn cục bộ **trước** khi gọi LLM — nguồn hỏng trả về ngay kèm card nguồn báo lỗi, không tốn LLM call.
- Prompt dịch chéo + system prompt riêng cho query mode; response thêm `mode` và `source`.
- Semantic diff sắc hơn đúng như kỳ vọng: note `SOURCE_LOSS_*` phát khi nguồn *thực sự dùng* một khả năng (JOIN, lookbehind, backreference, graph traversal, placeholder, aggregation) mà đích không có; có dedupe với các note cũ.
- 17 test mới (11 unit + 6 contract), tổng 169/169 pass.

**Đây có lẽ là nhu cầu thật phổ biến hơn cả nhu cầu hiện tại.** Lập trình viên hiếm khi bắt đầu từ con số không — họ thường đã có sẵn một query và cần chuyển sang hệ khác:

> *"Tôi có câu SQL này, viết bằng MongoDB thì thế nào?"*
> *"Đội kia dùng Elasticsearch, chuyển giúp cái filter Mongo này."*
> *"Migrate từ MySQL sang PostgreSQL, câu này có chạy được không?"*

**Cách hoạt động:** thêm chế độ nhập thứ hai — chọn dialect nguồn, dán query, chọn các dialect đích. Pipeline gần như giữ nguyên:

```
query nguồn → validate bằng validator nguồn (bắt lỗi ngay, trước khi tốn tiền LLM)
            → LLM dịch chéo
            → Zod parse → validate các đích → semantic diff
```

**Điểm hay:** semantic diff trở nên *sắc hơn nhiều* ở chế độ này. Khi có query nguồn cụ thể, có thể chỉ ra chính xác thứ bị mất: *"câu SQL nguồn dùng `LEFT JOIN` — bản MongoDB dưới đây chỉ query một collection, phần join bị bỏ"*. Hiện tại diff chỉ nói được điều chung chung về dialect.

**Tái dùng:** validator, semantic diff, result card, output schema — gần như toàn bộ. Chủ yếu là prompt mới + một chế độ nhập trên UI.

**Effort:** 3–4 ngày. **Tỉ lệ giá trị/chi phí cao nhất trong toàn bộ danh sách.**

## 2. Refine — chỉnh sửa bằng hội thoại ✅

**Trạng thái: đã triển khai (2026-08-11).**

- Ô "Tinh chỉnh kết quả" dưới kết quả: chỉ dẫn tự do + chip chọn dialect cần sinh lại (mặc định chọn tất cả).
- Hội thoại 3 turn stateless: user gốc → assistant (JSON kết quả trước) → user (chỉ dẫn). `LlmRequest.history` được khôi phục đúng cho nhu cầu này.
- Chỉ sinh lại các dialect được chọn; phần giữ nguyên được validate lại server-side để response tự nhất quán.
- Giả định cũ + mới gộp và khử trùng; semantic diff chạy trên tập đã gộp (kèm nguồn nếu base là query mode).
- Giới hạn 10 lượt: client hiển thị "lượt n/10" và disable, server chặn bằng `previous.refinedTurn` trong schema.
- Response thêm `refinedDialects`; card được tinh chỉnh gắn tag "Vừa tinh chỉnh".
- 14 test mới (5 contract refine + 7 unit schema/prompt + 2 route dispatch), tổng 183/183 pass.

**Vấn đề hiện tại:** kết quả ra rồi mà chưa ưng thì phải sửa prompt gốc và chạy lại từ đầu — mất hết ngữ cảnh, và các dialect khác cũng bị sinh lại dù đang đúng.

**Đề xuất:** ô nhập follow-up dưới kết quả.

> *"thêm sắp xếp theo ngày tạo giảm dần"*
> *"bỏ phân biệt hoa thường"*
> *"giới hạn 20 dòng"*
> *"chỉ sửa bản PostgreSQL thôi"*

**Cần gì:** giữ lịch sử hội thoại (prompt gốc → kết quả → yêu cầu chỉnh → kết quả mới). Đây chính là chỗ `LlmRequest.messages` quay lại — field đó vừa bị gỡ ở vòng review trước vì lúc ấy không ai dùng. Lần này nó có lý do thật.

**Lưu ý thiết kế:** cho phép chỉnh **một dialect cụ thể** thay vì cả loạt — tiết kiệm token và giữ nguyên phần đang đúng. Hợp với nguyên tắc "một LLM call mỗi request" ở §17.4: một lần refine vẫn là một call, chỉ là input có thêm ngữ cảnh.

**Rủi ro:** hội thoại dài làm phình prompt và tăng chi phí. Nên giới hạn số lượt (5–10) và cắt bớt lịch sử cũ.

**Effort:** 3–5 ngày.

## 3. Explain — query → tiếng người ✅

**Trạng thái: đã triển khai (2026-08-11).**

- Tab "Giải thích query" trên form: chọn dialect + dán query → card giải thích.
- Đầu ra tiếng Việt: tóm tắt 1-3 câu, chú thích từng mệnh đề (fragment trích nguyên văn + vai trò), cảnh báo, giả định.
- **Local signals** (`src/server/explain/local-signals.ts`): cảnh báo có bằng chứng tính cục bộ trước khi gọi LLM — SELECT *, không WHERE, leading wildcard, non-sargable (MONTH()/LOWER()...), ORDER BY không LIMIT, ReDoS, match_all/filter rỗng, node Cypher không nhãn. LLM nhận các signals này để mở rộng chứ không lặp lại (dedupe theo code).
- Tái dùng `parseSourceQuery` + validator: query dán vào được kiểm tra cục bộ và hiển thị badge hợp lệ/cảnh báo/không hợp lệ.
- Query hỏng vẫn được giải thích (validation invalid hiển thị kèm), vì mục tiêu là đọc hiểu.
- 19 test mới (unit signals/schema/prompt + contract explain + route dispatch), tổng 202/202 pass.

Chiều ngược lại hoàn toàn: dán một query bất kỳ, nhận giải thích.

- Tóm tắt query này làm gì.
- Chú thích từng mệnh đề (`WHERE` này lọc cái gì, `$lookup` kia join với đâu).
- Cảnh báo: thiếu index, `SELECT *`, khả năng full scan, regex có nguy cơ ReDoS.

**Đối tượng khác hẳn:** người review code, người mới vào dự án, người tiếp nhận codebase cũ. Đây là cách kéo thêm nhóm người dùng mà không cần xây gì mới nhiều.

**Kết hợp với #1 sẽ rất mạnh:** dán query → hiểu nó làm gì → thấy nó ở 5 dialect khác.

**Effort:** 2 ngày. Chủ yếu là prompt mới + một kiểu output card mới.

## 8. Fix my query — sửa query hỏng

Dán query bị lỗi → app validate → nếu hỏng thì đề xuất bản sửa kèm giải thích lỗi.

**Điểm mạnh riêng của app này:** validator cục bộ đã bắt được lỗi cú pháp **trước khi** gọi LLM, nên prompt gửi đi có thể kèm luôn thông báo lỗi chính xác từ parser (`node-sql-parser` báo sai ở đâu). Chất lượng sửa sẽ cao hơn hẳn so với việc chỉ ném query hỏng cho LLM tự đoán.

**Effort:** 2 ngày. Phần lớn logic đã có sẵn.

---

# Nhóm 2 — Mở rộng dialect

## 4. Regex Flavor Pack ⭐

Hiện có đúng một flavor: JavaScript. Nhưng **dịch regex giữa các flavor là một nỗi đau có thật và rất phổ biến** — và là bài toán mà app này hợp một cách tự nhiên, vì nó vốn đã có sẵn khái niệm "cùng ý định, nhiều cách viết, khác khả năng".

Đề xuất thêm: **PCRE2, Python `re`, Go RE2, Java, .NET, POSIX ERE, Rust regex**.

Khác biệt giữa các flavor rất thật và rất dễ dính bẫy:

| Tính năng | JS | PCRE2 | Python | Go RE2 | .NET |
|---|---|---|---|---|---|
| Lookbehind | ✅ | ✅ | ⚠️ chỉ độ dài cố định | ❌ | ✅ |
| Backreference | ✅ | ✅ | ✅ | ❌ | ✅ |
| Named group | `(?<n>)` | `(?P<n>)` / `(?<n>)` | `(?P<n>)` | `(?P<n>)` | `(?<n>)` |
| Atomic group | ❌ | ✅ | ❌ | ❌ | ✅ |
| `\d` với Unicode | tuỳ flag | tuỳ flag | mặc định rộng | ASCII | rộng |

**Đây chính xác là thứ `CAPABILITY_MATRIX` và semantic diff được sinh ra để làm** — chỉ là hiện đang áp cho khoảng cách SQL↔NoSQL, vốn xa nhau tới mức lời cảnh báo thành chung chung. Với regex flavor, khoảng cách gần hơn nên cảnh báo sẽ **cụ thể và hữu dụng hơn nhiều**: *"pattern dùng lookbehind — Go RE2 không hỗ trợ, không có cách viết tương đương"*.

**Bonus:** phần lớn flavor validate được bằng chính engine thật (Python qua Pyodide, Go/Rust qua WASM), nên độ tin cậy cao hơn hẳn các dialect hiện tại.

**Effort:** 1–2 tuần cho cả bộ. Có thể làm dần từng flavor.

## 7. ORM / Query builder làm dialect đích

**Điều lập trình viên thực sự cần là code dán được vào dự án, không phải query thô.**

Đề xuất nhóm dialect mới:

- **TypeScript/JS:** Prisma, Drizzle, TypeORM, Mongoose, Knex
- **Python:** SQLAlchemy, Django ORM, pandas / Polars
- **Go:** GORM, sqlc
- **Java:** JPA Criteria, jOOQ

Ví dụ cùng một ý định:

```ts
// Prisma
prisma.user.findMany({
  where: { email: { endsWith: "@example.com" } },
  orderBy: { createdAt: "desc" },
  take: 20,
})
```

**Validate thế nào:** khó parse đầy đủ, nhưng có thể kiểm bằng TypeScript compiler API (với Prisma/Drizzle nếu có schema), hoặc tối thiểu là AST parse để đảm bảo cú pháp JS/Python hợp lệ. Nên gắn nhãn rõ mức validation thấp hơn các dialect có parser thật.

**Effort:** ~1 tuần mỗi nhóm ngôn ngữ.

## 9. Nhóm Observability & Logs

**PromQL, LogQL (Loki), KQL (Azure/Kusto), SPL (Splunk), Lucene query syntax.**

Nhóm người dùng hoàn toàn khác — SRE, security analyst, người trực on-call — và họ *rất* hay phải chuyển đổi giữa các hệ này khi công ty đổi công cụ giám sát.

> *"Alert này viết bằng PromQL, đội mới dùng Datadog, chuyển giúp."*

Lucene cũng là bổ sung tự nhiên vì đã có Elasticsearch DSL — hai cách biểu diễn của cùng một hệ, dịch qua lại rất hay dùng.

**Effort:** 1–2 tuần cho cả nhóm.

## 10. Nhóm SQL phương ngữ

**SQLite, SQL Server (T-SQL), Oracle, BigQuery, Snowflake, ClickHouse, DuckDB, Spark SQL.**

Rẻ bất ngờ: `node-sql-parser` đã dùng trong dự án **hỗ trợ sẵn nhiều phương ngữ trong số này** — chỉ cần đổi tham số `database` khi gọi `astify()`. Validator hiện tại của PostgreSQL/MySQL gần như bê nguyên được.

Giá trị thực tế cao trong bối cảnh **migration database** — chỗ mà semantic diff phát huy đúng vai trò: *"`ILIKE` là cú pháp riêng của PostgreSQL, SQL Server không có; đã đổi sang `LOWER() LIKE`"*.

**Effort:** 3–4 ngày mỗi phương ngữ, giảm dần khi làm quen.

---

# Nhóm 3 — Giảm ma sát đầu vào

## 5. Import schema từ DDL hoặc dữ liệu mẫu

**Vấn đề hiện tại:** muốn dùng context schema thì phải **tự gõ tay JSON**:

```json
{"users": {"id": "uuid", "email": "text", "created_at": "timestamptz"}}
```

Gần như không ai làm việc này cho một schema thật 20 bảng. Tính năng context tốt nhưng đang bị chôn sau một rào cản nhập liệu quá lớn.

**Đề xuất — nhận nhiều định dạng đầu vào, tự chuyển thành JSON schema nội bộ:**

| Dán vào | Xử lý |
|---|---|
| `CREATE TABLE ...` (DDL) | Parse bằng `node-sql-parser` — **đã có trong dự án** |
| JSON mẫu | Suy ra kiểu từ dữ liệu |
| CSV (dòng header + vài dòng) | Suy ra tên cột + kiểu |
| `schema.prisma` | Parse |
| Django `models.py` / SQLAlchemy | Parse |

**Đây có thể là tính năng cải thiện chất lượng đầu ra nhiều nhất với chi phí thấp nhất** — vì schema là thứ giúp LLM sinh query đúng tên bảng, tên cột thay vì bịa. Hiện tại tính năng đã tồn tại nhưng thực tế ít ai chạm tới vì phải gõ tay.

**Effort:** 2–3 ngày (bắt đầu từ DDL và JSON — hai cái đáng giá nhất).

---

# Nhóm 4 — Đầu ra dùng được ngay

## 6. Xuất code chạy được

Hiện tại result card trả query thô. Nhưng để chạy thật vẫn phải tự viết phần bao quanh — kết nối, bind tham số, xử lý lỗi.

**Đề xuất:** nút chọn ngôn ngữ/driver, xuất đoạn code hoàn chỉnh:

```python
# Python + psycopg
cur.execute(
    "SELECT * FROM users WHERE email LIKE %s ORDER BY created_at DESC LIMIT 20",
    ("%@example.com",),
)
```

```go
// Go + database/sql
rows, err := db.Query(
    `SELECT * FROM users WHERE email LIKE $1 ORDER BY created_at DESC LIMIT 20`,
    "%@example.com",
)
```

**Điểm quan trọng về an toàn:** phần này nên **render bằng code (template), không nhờ LLM sinh**. Output schema đã tách sẵn `query` và `parameters` riêng biệt — chính là dữ liệu cần để sinh lời gọi bind tham số **đúng cách theo từng driver**. Làm bằng template thì đảm bảo không bao giờ sinh ra chuỗi nối SQL, tức là không bao giờ dạy người dùng viết code dính SQL injection.

Việc tách `query`/`parameters` từ đầu (§17.3) giờ trả cổ tức đúng chỗ này.

**Effort:** 3–4 ngày. Mở rộng dần theo driver.

---

# Nhóm 5 — Bề mặt mới

## 13. CLI

```bash
npx querypolyglot "tìm user có email @example.com trong 30 ngày qua" \
  --dialects postgresql,mongodb \
  --schema ./schema.sql \
  --json
```

Toàn bộ `src/server/**` là code Node thuần, **không phụ thuộc Next.js** — nên CLI gần như chỉ là một lớp vỏ mỏng gọi thẳng `translate()`. Có `--json` thì cắm được vào script, pipeline, git hook.

`querypolyglot-architecture.md` §18 xếp CLI ngoài phạm vi MVP; giờ MVP xong rồi thì đây là bề mặt rẻ nhất để mở thêm.

**Effort:** 2–3 ngày.

## 14. Public API + key

Mở `POST /api/translations` ra ngoài, kèm API key và quota. Cho phép người khác tích hợp.

Cần thêm: quản lý key, quota theo key (rate limiter hiện tại theo IP và chỉ per-instance — xem `upgrade-proposals.md` §2), tài liệu API. Đây là bước có tính chất *sản phẩm hoá*, chỉ nên làm khi đã có người thực sự hỏi.

**Effort:** 3–4 ngày.

## 15. VS Code extension

Bôi đen một câu comment mô tả ý định → sinh query ngay tại chỗ. Hoặc bôi đen query có sẵn → chuyển dialect / giải thích (dùng #1 và #3).

Đây là nơi công cụ này *thuộc về* nhất — lập trình viên không muốn rời editor để mở web. Nhưng nên làm sau CLI, vì extension gọi lại được CLI/API thay vì dựng lại logic.

**Effort:** 1–2 tuần.

---

# Nhóm 6 — Chất lượng sử dụng

## 11. History + Permalink

- **History:** lưu ở `localStorage`, không đụng server — giữ đúng quyết định "không persistence" ở §17.6.
- **Permalink:** encode `{prompt, dialects, context}` vào URL fragment. Chia sẻ được mà không lưu gì phía server.

Cảnh báo người dùng nếu prompt chứa dữ liệu nhạy cảm — URL vẫn nằm trong lịch sử trình duyệt.

**Effort:** 1–2 ngày.

## 12. Capability Explorer

`CAPABILITY_MATRIX` hiện có **8 dialect × 15 capability = 120 ô dữ liệu đã được nghiên cứu kỹ**, nhưng người dùng chỉ thấy được vài mẩu rơi ra trong semantic diff sau khi đã dịch xong.

**Đề xuất:** một trang tra cứu độc lập — bảng đầy đủ, lọc theo capability (*"dialect nào hỗ trợ lookbehind?"*), so sánh hai dialect cạnh nhau.

Đây là **nội dung có giá trị SEO và giá trị tham khảo tự thân** — người ta tìm "MongoDB vs Elasticsearch capabilities" rồi phát hiện ra công cụ. Tận dụng tài sản đã có sẵn, gần như không tốn gì.

**Effort:** 1 ngày.

---

# Lộ trình đề xuất

**Đợt 1 — mở chiều dịch (1–2 tuần).** `#1` Query→Query → `#3` Explain → `#5` Import schema.

Ba tính năng này tái dùng nhiều nhất, chi phí thấp nhất, và cùng nhau biến app từ *"công cụ một chiều"* thành *"trạm trung chuyển query"*. `#1` nên làm đầu tiên — nhiều khả năng nó sẽ trở thành cách dùng chính, vượt cả luồng hiện tại.

**Đợt 2 — chiều sâu tương tác (1 tuần).** `#2` Refine + `#8` Fix my query.

Sau đợt 1 sẽ có dữ liệu thực tế người dùng hay muốn sửa gì, làm cơ sở thiết kế refine cho đúng.

**Đợt 3 — chọn một hướng mở rộng dialect (1–2 tuần).** Ba nhánh, **nên chọn một**:

- `#4` **Regex Flavor Pack** — hợp nhất về mặt kỹ thuật, validate được bằng engine thật, nỗi đau có thật và rõ ràng.
- `#10` **SQL phương ngữ** — rẻ nhất (`node-sql-parser` đỡ phần lớn), hợp với bối cảnh migration.
- `#9` **Observability** — mở ra nhóm người dùng mới hoàn toàn, nhưng xa nhất so với năng lực hiện có.

Nếu phải chọn: **`#4`**, vì nó khai thác đúng thế mạnh sẵn có (semantic diff cụ thể, validate bằng engine thật) thay vì chỉ cộng thêm số lượng dialect.

**Đợt 4 — bề mặt & hoàn thiện.** `#13` CLI → `#6` Xuất code → `#11` History/Permalink → `#12` Capability Explorer.

`#12` chỉ tốn 1 ngày mà có giá trị marketing riêng — có thể chen vào bất cứ lúc nào.

---

# Ghi chú

- **Đừng làm `#7` ORM và `#14` API sớm.** ORM cần validation tốt mới đáng tin, mà validation cho ORM khó; API chỉ nên mở khi có người thật hỏi.
- **`#1` và `#3` nên đi cùng nhau** — dán query → hiểu nó → thấy nó ở dialect khác, là một mạch trải nghiệm liền lạc.
- Mọi tính năng thêm dialect (`#4`, `#7`, `#9`, `#10`) sẽ **dễ hơn hẳn** nếu làm dialect registry (`upgrade-proposals.md` §D) trước — hiện thêm một dialect phải sửa 10 file.
- Trước khi mở rộng chiều rộng, nhớ rằng 5/8 dialect hiện tại mới chỉ validate bằng heuristic. Thêm dialect mà không siết validation là nhân rộng điểm yếu.
