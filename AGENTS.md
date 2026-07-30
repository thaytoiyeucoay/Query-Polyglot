# AGENTS.md — QueryPolyglot

## Commands

```bash
pnpm dev          # Start dev server (http://localhost:3000)
pnpm build        # Production build
pnpm start        # Start production server
pnpm lint         # ESLint
pnpm typecheck    # tsc --noEmit
pnpm test         # Run all unit/contract tests (vitest)
pnpm test:watch   # Watch mode
```

## Environment

Copy `.env.example` to `.env.local` and set:

```
LLM_BASE_URL=https://your-llm-endpoint/v1
LLM_API_KEY=your-key
LLM_MODEL=your-model
LLM_TIMEOUT_MS=45000
LLM_JSON_MODE=auto
```

## Architecture

- Next.js App Router, TypeScript strict, pnpm
- Server-only LLM access (API key never reaches browser)
- 8 dialects: javascript-regex, postgresql, mysql, ripgrep, elasticsearch, mongodb, jq, cypher
- Flow: API → orchestrator → LLM gateway → Zod parse → validators (parallel) → semantic diff
- One LLM call, max one retry on schema failure
- No query execution — validation only

## Key paths

```
src/shared/          # Types + Zod schemas (no server deps)
src/server/config/   # Env validation
src/server/llm/      # Gateway + output schema
src/server/prompts/  # System + user prompt builder
src/server/validators/  # One file per dialect
src/server/semantic-diff/  # Capability matrix + compare
src/server/orchestration/  # translate.ts — main flow
src/app/api/         # health + translations routes
src/components/      # Form, result cards, semantic diff
tests/               # unit + contract
```

## Conventions

- No comments in code unless asked
- Validators are pure functions, no DB/shell execution
- Logger redacts secrets automatically
- CSS modules, no Tailwind
- Monospace font for technical UI elements
