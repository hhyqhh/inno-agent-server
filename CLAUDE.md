# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

> `AGENTS.md` (imported above) is the highest-priority project rulebook (hard invariants, red lines, doc navigation). This file adds the practical command reference and the big-picture architecture that spans multiple subsystems.

## Commands

All commands run from the repo root. Node >= 22.19.0, npm workspaces.

```bash
npm install                                  # install all workspace deps

# Build
npm run build                                # backend tsc + web tsc & vite build
npm --workspace inno-agent run build         # backend only (tsc -> dist/)
npm --workspace inno-agent-web run build     # web only
npm --workspace inno-agent run dev           # backend tsc --watch

# Unit tests (no PostgreSQL / no real network)
npm test                                     # vitest run: backend src/**/*.test.ts + web src/**/*.test.{ts,tsx}
npx vitest run apps/inno-agent/src/logger.test.ts          # single file
npx vitest run -t "some test name"                          # single test by name

# Integration tests (ParadeDB PG17; set INNO_TEST_DATABASE_URL or let it auto-start Docker)
npm run test:integration                     # vitest run --config vitest.integration.config.ts

# Local dev
npm run dev:server                           # backend on :3000 (node dist/server.js — build first)
npm run web:dev                              # Vite on :5173, proxies /api -> http://127.0.0.1:3000
npm run restart                              # build + restart both (restart-dev.sh)
npm run restart:fast                         # restart without rebuilding
bash restart-dev.sh --help                   # build/start/stop/status/logs/smoke-test

# Database / auth
npm run auth:migrate --workspace inno-agent  # apply Better Auth + tenant migrations
npm run auth:schema --workspace inno-agent   # print generated schema

# Extra tooling
npm run sandbox:fsck                         # clean orphan E2B sandboxes
npm run skills:publish                       # publish platform skills to object storage
npm run skills:import-hub                    # one-time import from content hub
npm run benchmark:durable                    # capacity harness (faux providers)
npm run eval:l2-retrieval                    # L2 retrieval evaluation
```

- There is **no linter/formatter** configured yet (ESLint is the planned choice). Match surrounding indentation/quotes; avoid unrelated reformatting.
- CI is `.github/workflows/test.yml`: `npm test`, `npm run test:integration` (with a ParadeDB PG17 service container), then `npm run build`.
- Unit tests exclude `*.integration.test.ts`; `*.test.tsx` runs under jsdom, `.test.ts` under node.

## Architecture

Four layers: **Web UI (React) / Feishu / WeChat → authenticated app services → pi-durable runtime → tenant-scoped memory**.

### Monorepo layout
- `apps/inno-agent/` — backend HTTP server (TypeScript ESM, `tsc` → `dist/`, entry `dist/server.js`). Workspace name `inno-agent`.
- `apps/inno-agent/web/` — frontend (React 19 + Tailwind 4 + Vite 6). Workspace name `inno-agent-web`.
- `apps/showcase/` — static showcase viewer (`inno-agent-showcase`).
- `skills/` — platform skill seeds; `scripts/` — content hub + eval scripts; `deploy/` — Dockerfile/compose; `docs/` — design docs and `docs/guidelines/`.

### Backend (`apps/inno-agent/src/`)
- **Single runtime**: every conversation runs on `pi-durable` (PostgreSQL-backed `ds_*` store per session). The PI SDK kernel is never modified; business capabilities are registered as tools via `defineInnoTool` (`src/agent/inno-tool.ts`). Session lifecycle lives in `durable-runtime.ts`, `durable-session-service.ts`, `pg-durable-storage.ts` (lease/epoch fencing), with SSE projection/journal in `durable-projection.ts`, `durable-stream-store.ts`, `pg-stream-journal.ts`.
- **HTTP**: plain `http.createServer` in `src/server.ts`; routes are split by domain under `src/server/routes/` and registered through `src/server/route-dispatch.ts`. Session core routes are in `src/server/durable-routes.ts`.
- **Auth / multi-tenant**: Better Auth + PostgreSQL. `TenantContext` is bound in `src/tenants/http.ts` and propagated via AsyncLocalStorage (`src/tenants/current.ts`); ownership (`ownsRequestResource`) is checked before business logic. Requests can be routed to a tenant's worker via Rendezvous Hash (`src/tenants/durable-tenant-router.ts`, optional PG registry in `worker-registry.ts`).
- **Storage (Local-Disk Zero)**: PostgreSQL (ParadeDB PG17 with `vector`, `pg_trgm`, `pg_search`) holds auth, durable, L1/L2/L3, jobs, check-ins, workspaces, skills; object storage (`src/object-store/`) holds files/binaries/skills/chat images. In-memory/file backends are unit-test only. Add DB changes as numbered migrations in `src/db/migrations.ts` (advisory-locked, `schema_migrations`); never edit applied migrations.
- **Paths & config**: `src/runtime.ts` is the only path resolver (CLI flag > env var > `~/.inno-agent/...`); `src/config.ts` (`normalizeConfig`) is the only config entry point. `config.json` is operator-managed read-only; per-tenant overrides live in PG `tenant_configs` merged via `src/tenants/config.ts`.
- **Execution environments** (`src/sandbox/`, `src/agent/durable-env.ts`), chosen in `server.ts`:
  1. `config.sandbox.enabled` → E2B remote sandbox (`SandboxManager` + `e2b-backend.ts`);
  2. `INNO_EXEC_BACKEND=local` → `LocalExecManager` on worker host (no interactive PTY);
  3. default → `WorkspaceFileEnv` (`read`/`write`/`edit` inside workspace with symlink containment; write/edit require persisted approval).
- **Memory**: L1 learner profile `src/memory/learner/`, L2 structured wiki `src/memory/l2/` (BM25 + graphology, binaries in object storage), L3 cross-session recall `src/memory/l3/` (PG BM25).
- **Scheduler/check-ins/channels**: `src/scheduler/` (`tenant_jobs` / `tenant_job_runs` with claim leases), `src/checkins/`, `src/channels/` (Feishu, WeChat iLink, QQ/WeChat bridge).
- **Logging/shutdown**: Pino to stdout via `src/logger.ts` (never `console.log`, never local log files); graceful shutdown via `createGracefulShutdownHandler` (`src/utils/process-fallback.ts`).

### Frontend (`apps/inno-agent/web/src/`)
- Strict layering: **React component → `stores/` (EventEmitter) → `api/` → `api/client.ts`**. Components and stores must not call `fetch` directly; all REST/SSE goes through `api/`.
- React 19 + Tailwind 4 only for new UI (`react/`); no new Lit components. Reuse existing libraries per `web/AGENTS.md` whitelist; don't add competing libraries.
- Four themes in `themes.css` (`light`/`warm`/`ocean`/`innospark`); every user-visible string must go through i18n (`i18n/`, `zh-CN` default + `en`) with both locales updated.
- `vite.config.ts` / `vite-shared-plugins.ts` contains required plugins (`stubLmStudioPlugin`, `link-katex-fonts`, `manualChunks`); do not remove them. Dev proxy targets `http://127.0.0.1:3000` (IPv4 literal, intentional).

### Conventions that bite
- Backend ESM + `Node16` resolution: every relative import needs a `.js` suffix.
- Backend `@earendil-works/pi-durable` and `pi-ai` are pinned to `1.4.0`. Read their types from `apps/inno-agent/node_modules/` — the root-hoisted `pi-ai` is an older copy for the web workspace.
- New config field → add to `normalizeConfig` + `config.example.json`; new env var → update `.env.example`; docs/architecture change → update `AGENTS.md` or `docs/guidelines/*.md`.
- Read the scoped rulebooks before touching a module: `apps/inno-agent/AGENTS.md` (backend), `apps/inno-agent/web/AGENTS.md` (frontend), `docs/guidelines/*.md` (coding, testing, PR/migrations, migration roadmap), and `docs/guidelines/architecture-map.md` for the full subsystem map.
