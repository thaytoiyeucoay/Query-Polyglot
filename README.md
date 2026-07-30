# QueryPolyglot

Translate natural language into multiple query dialects with local validation and semantic comparison.

## Supported Dialects

- JavaScript Regex
- PostgreSQL
- MySQL
- ripgrep
- Elasticsearch DSL
- MongoDB
- jq
- Cypher (Neo4j)

## Quick Start

```bash
pnpm install
cp .env.example .env.local
# edit .env.local with your LLM endpoint config
pnpm dev
```

Open http://localhost:3000

## Commands

| Command | Description |
|---|---|
| `pnpm dev` | Start dev server |
| `pnpm build` | Production build |
| `pnpm start` | Start production server |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript check |
| `pnpm test` | Run all tests |

## Architecture

See [querypolyglot-architecture.md](./querypolyglot-architecture.md) for the full design document.

## Deployment notes

- **Rate limiting** (`src/server/config/rate-limiter.ts`) is in-memory and
  per-process. It does **not** share state across multiple instances or
  serverless function invocations, so it only enforces a per-instance ceiling.
  For a global limit, swap it for a shared store (e.g. Redis).
- `getClientIp` trusts `x-real-ip` / `x-forwarded-for`. This is only safe when
  the app sits behind a trusted reverse proxy that overwrites those headers from
  the real connection. Do not expose the app directly to the internet without
  one, or clients can spoof the header to bypass the rate limit.
