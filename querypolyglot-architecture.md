# QueryPolyglot — Kiến trúc web app

## 1. Mục tiêu

QueryPolyglot là web app chuyển một yêu cầu bằng ngôn ngữ tự nhiên thành nhiều loại truy vấn tương đương, kiểm tra cú pháp cục bộ và chỉ ra khác biệt về khả năng biểu đạt giữa các dialect.

Luồng chính:

```text
Natural language
    → một lần gọi LLM
    → structured output
    → chuẩn hóa và validate trên server
    → semantic diff theo rule
    → hiển thị kết quả trên web
```

Mục tiêu của phiên bản đầu:

- Chạy dưới dạng web app, backend Node.js và codebase TypeScript.
- LLM được cấu hình bằng `base URL`, `API key` và `model` do chủ hệ thống cung cấp.
- API key chỉ tồn tại ở server, tuyệt đối không gửi xuống browser.
- Mỗi yêu cầu thông thường chỉ gọi LLM một lần; chỉ retry tối đa một lần khi output sai schema hoặc không thể sửa cục bộ.
- Không thực thi trực tiếp SQL, MongoDB query, Elasticsearch query hoặc shell command do LLM sinh ra.

## 2. Giả định tích hợp LLM

Phiên bản MVP giả định endpoint do người vận hành cung cấp tương thích OpenAI API, tối thiểu với API chat/completions hoặc responses và JSON output.

Biến môi trường:

```dotenv
LLM_BASE_URL=https://llm.example.com/v1
LLM_API_KEY=replace-me
LLM_MODEL=your-model-name
LLM_TIMEOUT_MS=45000
LLM_JSON_MODE=auto
```

Quy tắc:

- `LLM_API_KEY` chỉ được đọc trong Node.js server runtime.
- Không dùng biến có tiền tố public như `NEXT_PUBLIC_` cho secret.
- Không ghi API key, authorization header, prompt chứa dữ liệu nhạy cảm hoặc raw LLM response vào log.
- `LLM_BASE_URL` cần được kiểm tra khi khởi động. Trong môi trường production nên dùng allowlist host để giảm rủi ro SSRF và cấu hình nhầm.
- `LLM_JSON_MODE=auto` ưu tiên JSON Schema nếu endpoint hỗ trợ; nếu không thì hạ xuống JSON object và validate lại bằng Zod.
- Nếu endpoint không tương thích OpenAI API, bổ sung adapter mới sau MVP thay vì đưa logic riêng của từng provider vào orchestrator.

> Giả định hiện tại: base URL và API key được người vận hành cấu hình khi deploy, không phải do từng người dùng nhập trên giao diện.

## 3. Phạm vi dialect

### MVP

| Dialect | Output chuẩn hóa | Mức validation |
|---|---|---|
| JavaScript Regex | `pattern`, `flags` | Compile bằng `RegExp`; phát hiện flag không hỗ trợ |
| PostgreSQL | `query`, `parameters` | Parse syntax/AST; kiểm tra statement type và identifier nếu có schema |
| ripgrep | `pattern`, `flags`, `fileGlob` | Validate pattern/flag; server tự render command để copy |

### Sau MVP

| Dialect | Output chuẩn hóa | Mức validation |
|---|---|---|
| Elasticsearch DSL | `index`, `query` | JSON shape, allowlist query clauses, giới hạn depth/size |
| MongoDB filter | `collection`, `filter`, `projection`, `sort` | BSON-safe value, allowlist operator, giới hạn depth/size |
| PCRE2/Python Regex | `pattern`, `flags`, `engine` | Validate bằng đúng engine; không coi JS `RegExp` là validator thay thế |

Validation chỉ chứng minh output đúng cấu trúc/cú pháp trong phạm vi validator. Nó không chứng minh truy vấn trả về đúng dữ liệu khi chưa chạy trên dataset thật.

## 4. Kiến trúc tổng thể

```text
┌──────────────────────────────────────────────────────────┐
│ Browser                                                  │
│ - Natural-language input                                 │
│ - Chọn dialect và nhập schema/context                    │
│ - Result cards, validation status, semantic diff         │
└───────────────────────────┬──────────────────────────────┘
                            │ HTTPS / JSON
┌───────────────────────────▼──────────────────────────────┐
│ Node.js Web Server                                       │
│                                                          │
│  API route                                               │
│    → auth/rate limit/input limits                        │
│    → orchestrator                                        │
│       → prompt builder                                   │
│       → LLM gateway                                      │
│       → output schema parser                             │
│       → validators (parallel)                            │
│       → semantic diff engine                             │
│    → sanitized response                                  │
└───────────────────────────┬──────────────────────────────┘
                            │ server-to-server
┌───────────────────────────▼──────────────────────────────┐
│ OpenAI-compatible LLM endpoint                           │
│ LLM_BASE_URL + LLM_API_KEY + LLM_MODEL                   │
└──────────────────────────────────────────────────────────┘
```

### Thành phần

1. **Web UI**
   - Form nhập yêu cầu, schema/context tùy chọn và danh sách dialect.
   - Hiển thị từng kết quả trong card/tab, có copy button và trạng thái `valid`, `warning`, `invalid`.
   - Semantic diff tập trung vào khác biệt có ý nghĩa, không chỉ diff chuỗi.
   - Không gọi endpoint LLM trực tiếp.

2. **API layer**
   - Validate request bằng Zod.
   - Giới hạn kích thước input, số dialect, schema context và thời gian xử lý.
   - Gọi orchestrator và chuẩn hóa lỗi thành error code ổn định.
   - Có rate limit theo user/IP tùy cách deploy.

3. **Orchestrator**
   - Tạo request ID và quản lý deadline chung.
   - Build prompt chỉ cho các dialect được chọn.
   - Gọi LLM qua một gateway duy nhất.
   - Parse output, loại bỏ field thừa và chạy validators song song.
   - Tạo semantic diff bằng capability matrix.
   - Retry tối đa một lần chỉ khi lỗi có khả năng sửa được.

4. **LLM gateway**
   - Nhận config `baseURL`, `apiKey`, `model`, `timeout`.
   - Che giấu chi tiết SDK khỏi business logic.
   - Phân loại lỗi: timeout, auth, rate limit, upstream, invalid output.
   - Không tự động retry lỗi auth hoặc request không hợp lệ.

5. **Validation layer**
   - Mỗi validator tuân theo cùng một interface.
   - Validator là pure function nếu có thể, không truy cập database thật.
   - Không spawn shell từ chuỗi command do model trả về.

6. **Semantic diff engine**
   - Dùng capability matrix tĩnh và facts thu được từ AST/output.
   - Ví dụ: regex có lookbehind nhưng ripgrep engine đã chọn không hỗ trợ; SQL cần table/schema context; MongoDB filter không có join.
   - LLM chỉ cung cấp `assumptions`; kết luận tương thích do rule của app tạo.

## 5. Luồng xử lý một request

```text
1. Browser POST /api/translations
2. API validate và sanitize input
3. Prompt builder tạo prompt theo dialect đã chọn
4. LLM gateway gọi endpoint với structured output
5. Zod parse response
6. Nếu parse lỗi:
   - thử extract JSON an toàn một lần
   - nếu vẫn lỗi, retry LLM tối đa một lần với lỗi schema rút gọn
7. Chạy validator cho từng dialect bằng Promise.allSettled
8. Semantic diff engine tổng hợp capability gaps
9. API trả response đã sanitize
10. UI render kết quả; không cần streaming trong MVP
```

Không dùng streaming ở MVP vì kết quả phải hoàn tất structured parsing và validation trước khi hiển thị là “đã kiểm tra”. UI có thể hiển thị loading state và hủy request bằng `AbortController`.

## 6. API contract

### `POST /api/translations`

Request:

```json
{
  "prompt": "Tìm các user có email thuộc example.com và được tạo trong 30 ngày gần nhất",
  "dialects": ["javascript-regex", "postgresql", "ripgrep"],
  "context": {
    "sqlSchema": {
      "users": {
        "id": "uuid",
        "email": "text",
        "created_at": "timestamptz"
      }
    },
    "sampleInput": "alice@example.com",
    "timezone": "Asia/Bangkok"
  }
}
```

Response:

```json
{
  "requestId": "req_...",
  "normalizedIntent": "Lọc user theo domain email và thời điểm tạo",
  "assumptions": [
    "Mốc hiện tại do database xác định"
  ],
  "results": [
    {
      "dialect": "postgresql",
      "output": {
        "query": "SELECT * FROM users WHERE email LIKE $1 AND created_at >= NOW() - INTERVAL '30 days'",
        "parameters": ["%@example.com"]
      },
      "validation": {
        "status": "valid",
        "errors": [],
        "warnings": []
      }
    }
  ],
  "semanticDiff": [
    {
      "code": "CONTEXT_REQUIRED",
      "severity": "info",
      "dialects": ["postgresql"],
      "message": "SQL cần table và column context; regex và ripgrep chỉ làm việc trên text."
    }
  ],
  "meta": {
    "model": "configured-model",
    "retried": false,
    "durationMs": 1234
  }
}
```

Lỗi API dùng cấu trúc ổn định:

```json
{
  "requestId": "req_...",
  "error": {
    "code": "LLM_TIMEOUT",
    "message": "Dịch vụ LLM không phản hồi trong thời gian cho phép",
    "retryable": true
  }
}
```

Không trả stack trace, raw upstream body hoặc thông tin secret cho client.

## 7. Schema output của LLM

LLM chỉ trả dữ liệu, không trả Markdown fence và không trả shell command hoàn chỉnh:

```ts
type TranslationOutput = {
  normalizedIntent: string;
  assumptions: string[];
  translations: Array<
    | {
        dialect: "javascript-regex";
        pattern: string;
        flags: string;
      }
    | {
        dialect: "postgresql";
        query: string;
        parameters: Array<string | number | boolean | null>;
      }
    | {
        dialect: "ripgrep";
        pattern: string;
        flags: string[];
        fileGlob?: string;
      }
  >;
};
```

Các nguyên tắc quan trọng:

- SQL phải dùng parameter placeholder cho giá trị động; tránh ghép literal không cần thiết.
- Với ripgrep, model chỉ sinh `pattern` và allowlisted flags. App chịu trách nhiệm render câu lệnh để người dùng copy.
- Mỗi translation phải có đúng một dialect đã yêu cầu; thiếu hoặc trùng dialect là validation error.
- Prompt và schema giới hạn độ dài mọi string/array để tránh output quá lớn.
- `assumptions` mô tả điều model phải giả định, không được xem là kết quả validation.

## 8. Thiết kế validator

Interface chung:

```ts
type ValidationStatus = "valid" | "warning" | "invalid";

type ValidationResult = {
  status: ValidationStatus;
  errors: Array<{ code: string; message: string; path?: string }>;
  warnings: Array<{ code: string; message: string; path?: string }>;
  facts: string[];
};

interface DialectValidator<T> {
  validate(output: T, context: TranslationContext): Promise<ValidationResult>;
}
```

### JavaScript Regex

- Reject flags ngoài allowlist.
- Compile bằng `new RegExp(pattern, flags)`.
- Cảnh báo pattern có nguy cơ catastrophic backtracking bằng rule/linter; không chạy pattern trên input không giới hạn.
- Test với `sampleInput` chỉ khi có timeout/worker isolation phù hợp.

### PostgreSQL

- Parse query thành AST bằng PostgreSQL parser.
- MVP mặc định chỉ cho phép một read-only `SELECT`.
- Reject multiple statements, comment bất thường và statement thay đổi dữ liệu.
- Nếu user cung cấp schema, kiểm tra table/column ở mức tốt nhất có thể và cảnh báo identifier không xác định.
- Không kết nối hoặc chạy query trên database của user trong MVP.

### ripgrep

- Chỉ nhận pattern, flags và optional glob dưới dạng field riêng.
- Flags dùng allowlist, ví dụ `--ignore-case`, `--word-regexp`, `--fixed-strings`.
- Không chấp nhận path hoặc shell fragment từ model.
- Renderer shell phải quote theo target shell; validation không spawn command.

### Elasticsearch và MongoDB

- Chỉ bổ sung sau khi định nghĩa allowlist operator rõ ràng.
- Reject server-side scripting và operator nguy hiểm mặc định.
- Giới hạn nesting depth, array length và serialized size.
- Chỉ validate offline; không tự kết nối cluster/database.

## 9. Bảo mật và riêng tư

- Secret chỉ nằm ở server environment hoặc secret manager của nền tảng deploy.
- Endpoint LLM chỉ được gọi từ backend.
- Áp dụng input/body limit và output token limit.
- Rate limit `/api/translations`; nếu app có tài khoản thì quota theo user đáng tin cậy hơn IP.
- Thiết lập timeout và abort upstream request khi client hủy hoặc deadline hết.
- Dữ liệu schema và sample có thể nhạy cảm: mặc định không lưu prompt/history ở server.
- Log chỉ gồm request ID, latency, status, dialect count và mã lỗi đã sanitize.
- Escape nội dung khi render; code output luôn hiển thị như text, không dùng `dangerouslySetInnerHTML`.
- Không thực thi output. Các nút “copy” chỉ sao chép text đã render.
- Thêm security headers, HTTPS, dependency audit và secret scanning trong CI.

Nếu sau này hỗ trợ API key do từng user nhập (BYOK), key chỉ nên giữ trong encrypted server-side session hoặc bộ nhớ ngắn hạn; không lưu trong `localStorage`.

## 10. Tech stack đề xuất

- **Runtime**: Node.js active LTS.
- **Language**: TypeScript strict mode.
- **Web framework**: Next.js App Router, chạy Node.js runtime cho API routes.
- **UI**: React + CSS framework/component system tùy chọn.
- **LLM client**: OpenAI-compatible client được bọc bởi `LlmGateway`; không gọi SDK trực tiếp từ UI hoặc orchestrator.
- **Runtime schema**: Zod.
- **Validation**:
  - JavaScript `RegExp` + regex linter/safety rules.
  - PostgreSQL-specific parser.
  - JSON Schema/Ajv cho phần JSON-based dialect khi mở rộng.
- **Testing**: Vitest cho unit/contract tests; Playwright cho critical web flow.
- **Logging**: structured logger với redaction.
- **Package manager**: pnpm.

Không cần database cho MVP. Nếu bổ sung account, history hoặc quota, dùng PostgreSQL qua một persistence layer riêng; không trộn persistence vào translation core.

## 11. Cấu trúc project

```text
querypolyglot/
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── health/route.ts
│   │   │   └── translations/route.ts
│   │   ├── page.tsx
│   │   ├── layout.tsx
│   │   └── globals.css
│   ├── components/
│   │   ├── translation-form.tsx
│   │   ├── result-card.tsx
│   │   └── semantic-diff.tsx
│   ├── server/
│   │   ├── config/
│   │   │   └── env.ts
│   │   ├── llm/
│   │   │   ├── gateway.ts
│   │   │   ├── openai-compatible.ts
│   │   │   └── output-schema.ts
│   │   ├── prompts/
│   │   │   ├── system.ts
│   │   │   └── build-prompt.ts
│   │   ├── orchestration/
│   │   │   └── translate.ts
│   │   ├── validators/
│   │   │   ├── index.ts
│   │   │   ├── javascript-regex.ts
│   │   │   ├── postgresql.ts
│   │   │   └── ripgrep.ts
│   │   ├── semantic-diff/
│   │   │   ├── capabilities.ts
│   │   │   └── compare.ts
│   │   └── observability/
│   │       └── logger.ts
│   └── shared/
│       ├── api-schema.ts
│       └── types.ts
├── tests/
│   ├── fixtures/
│   ├── unit/
│   ├── contract/
│   └── e2e/
├── .env.example
├── next.config.ts
├── package.json
├── tsconfig.json
└── querypolyglot-architecture.md
```

Quy tắc dependency:

```text
app/api → orchestration → llm + validators + semantic-diff
components → shared types
server modules → không import components/app UI
shared → không phụ thuộc server secret hoặc framework runtime
```

## 12. Error handling và retry

| Trường hợp | Xử lý |
|---|---|
| Input sai | Trả `400 INVALID_REQUEST`, không gọi LLM |
| API key/base URL/model sai | Trả lỗi cấu hình hoặc `502 LLM_AUTH_ERROR`, không retry |
| LLM timeout/rate limit | Trả lỗi retryable; server chỉ retry tự động nếu policy và deadline cho phép |
| Output không parse được | Một repair attempt cục bộ, sau đó tối đa một LLM retry |
| Một dialect invalid | Vẫn trả các dialect còn lại; đánh dấu dialect lỗi |
| Tất cả dialect invalid | Trả response thành công có validation errors hoặc `422`, chọn một quy ước và giữ nhất quán |
| Validator crash | Dùng `Promise.allSettled`, đánh dấu `VALIDATOR_ERROR`, không làm mất toàn bộ response |

MVP nên trả `200` khi LLM đã tạo được response đúng schema, kể cả một dialect bị `invalid`; HTTP error dành cho lỗi request, hệ thống hoặc upstream khiến translation không thể hoàn thành.

## 13. Token, latency và cost control

- Chỉ gửi specification của dialect được user chọn.
- Giới hạn prompt, schema context, sample input và số dialect.
- Đặt output token cap thay vì chỉ ước lượng token.
- Không gửi few-shot examples dài cho mọi request; chọn example theo dialect.
- Cache chỉ nên dùng khi key cache không chứa secret và đã chuẩn hóa prompt/context. Mặc định tắt cache nếu dữ liệu nhạy cảm.
- Ghi nhận latency và usage do endpoint trả về nếu có, nhưng không phụ thuộc vào field usage để app hoạt động.

Ước lượng phải được đo bằng model thực tế tại `LLM_BASE_URL`; không hard-code một con số token chung cho mọi provider/model.

## 14. Kiểm thử

### Unit tests

- Request/response Zod schema.
- Prompt builder không chèn dialect ngoài yêu cầu.
- Mỗi validator với valid, warning và invalid fixtures.
- Capability matrix và semantic diff rules.
- Secret redaction trong logger.

### Contract tests

- Mock OpenAI-compatible endpoint cho JSON Schema mode và fallback JSON mode.
- Timeout, auth failure, rate limit, malformed JSON và missing dialect.
- Đảm bảo API key chỉ xuất hiện ở upstream authorization header và không xuất hiện trong response/log.

### E2E tests

- Nhập prompt → nhận ba result cards → copy output.
- Hủy request đang chạy.
- Hiển thị partial validation failure.
- Responsive layout và keyboard navigation.

## 15. Health check và vận hành

`GET /api/health` chỉ kiểm tra process và config shape, không gọi LLM ở mỗi request:

```json
{
  "status": "ok",
  "llmConfigured": true
}
```

Không trả base URL đầy đủ, model nội bộ nếu không cần thiết hoặc bất kỳ phần nào của API key. Một upstream readiness check riêng có thể được bảo vệ và chạy theo lịch.

Các metric tối thiểu:

- Request count và success rate.
- LLM latency, timeout, rate-limit rate.
- Invalid structured-output rate.
- Validation status theo dialect.
- Retry rate.

## 16. Lộ trình triển khai

### Giai đoạn 1 — Web MVP

- [ ] Khởi tạo Next.js + TypeScript strict.
- [ ] Config validation cho `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`.
- [ ] Web form và `POST /api/translations`.
- [ ] OpenAI-compatible LLM gateway + structured output.
- [ ] JavaScript Regex, PostgreSQL và ripgrep.
- [ ] Local validation + semantic notes cơ bản.
- [ ] Unit/contract tests và secret redaction.

### Giai đoạn 2 — Hoàn thiện trải nghiệm

- [ ] Semantic diff dựa trên capability matrix.
- [ ] Schema editor có validation.
- [ ] Request cancellation, rate limiting và observability.
- [ ] Responsive UI, accessibility và E2E tests.

### Giai đoạn 3 — Mở rộng dialect

- [ ] Elasticsearch DSL.
- [ ] MongoDB filter.
- [ ] PCRE2/Python Regex bằng đúng engine.
- [ ] Adapter cho API không tương thích OpenAI nếu thực sự cần.

## 17. Quyết định kiến trúc

1. **Web-first, server-owned LLM access:** Browser chỉ gọi API nội bộ; base URL và API key không bao giờ đi xuống client.

2. **OpenAI-compatible gateway cho MVP:** Phù hợp với cách cấu hình bằng base URL/API key/model, đồng thời giữ một interface để thay adapter.

3. **Structured data thay vì command string:** Giảm lỗi parse và ngăn việc thực thi shell fragment do LLM tạo.

4. **Một LLM call, validation cục bộ:** Kiểm soát latency/cost; retry là ngoại lệ có giới hạn, không phải luồng mặc định.

5. **Partial result thay vì all-or-nothing:** Một dialect lỗi không làm mất các dialect hợp lệ còn lại.

6. **Không persistence trong MVP:** Giảm phạm vi bảo mật và vận hành. History/account có thể bổ sung sau qua layer riêng.

7. **Validation không đồng nghĩa execution:** App kiểm tra cấu trúc/cú pháp và capability; không cam kết semantic correctness trên dữ liệu thật.

## 18. Ngoài phạm vi MVP

- Chạy truy vấn trực tiếp trên database, Elasticsearch hoặc MongoDB của user.
- Thực thi command trên server.
- VS Code extension và CLI.
- Multi-tenant BYOK, billing và persistent history.
- Tự động chọn provider/model.
- Cam kết các dialect trả về tập kết quả hoàn toàn giống nhau khi không có dataset để kiểm chứng.
