---
last_mapped_commit: 9912b98583ee71268bf60d8271d392faf7e5c740
last_mapped_at: 2026-12-10
---
# Codebase Structure

**Analysis Date:** 2026-12-10

## Directory Layout

```
Meshwork/
├── compose.yaml                 # backend :8000, frontend :3000, mcp :8080, falkordb :6379/:3001
├── CLAUDE.md                    # repo map, API, data model, commands (English)
├── MISSION.md                   # product vision (Russian)
├── TODO.md                      # frozen MVP list; live backlog is the Meshwork graph
├── README.md                    # quick start
├── .mcp.json                    # Claude Code → http://localhost:8080/mcp
├── .github/workflows/ci.yml     # fmt, clippy, tests, npm check/lint/build
├── docs/
│   ├── architecture.md          # C4 diagrams (Russian); update on architecture changes
│   ├── operations.md            # backup, tokens, MCP env (Russian)
│   └── design/                  # static HTML mockups (*.dc.html), not built or served
├── scripts/
│   ├── backup-falkordb.sh
│   ├── restore-falkordb.sh
│   └── mcp-token.sh             # issue a token into .mcp-token / launchctl
├── .claude/skills/              # meshwork-tasks, gh-stack (agent workflow, not runtime)
├── .agents/skills/gh-stack/     # same gh-stack skill, second copy
├── meshwork/
│   ├── backend_rs/              # API crate `backend_rs`
│   ├── mcp_rs/                  # MCP crate `mcp_rs`
│   └── frontend/webapp/         # SvelteKit app `webapp`
└── .planning/codebase/          # these maps
```

Rust build output (`target/`) and `node_modules/` are untracked. Do not commit them. `.env` files are not the backend config; the backend reads process env. Frontend build-time config is `VITE_API_URL` (see `meshwork/frontend/webapp/.env.example` — existence only, do not commit secrets).

## Directory Purposes

**`meshwork/backend_rs/`:**
- Purpose: REST API and the token CLI. The only process that speaks Cypher.
- Contains: `src/` library + binaries, `tests/api.rs` integration tests, `Dockerfile`, `Cargo.toml`, `Cargo.lock`.
- Key files: `src/lib.rs` (router and handlers), `src/db.rs` (queries), `src/schemas.rs` (JSON contract), `src/main.rs` (server), `src/bin/meshwork-token.rs` (CLI).

**`meshwork/backend_rs/src/`:**
- Purpose: All backend Rust. Flat; no `handlers/` or `models/` tree.
- Contains: One file per concern (see Key File Locations). `db` is a private module (`mod db` in `lib.rs`). `auth`, `connection`, `error`, `events`, `frontier`, and `schemas` are public so the CLI and tests can use them.
- Key files: listed below.

**`meshwork/backend_rs/tests/`:**
- Purpose: HTTP integration tests against a live FalkorDB on `localhost:6379`.
- Contains: `api.rs` only. They are `#[ignore]`d so `cargo test` without a database stays green; CI and local full runs pass `-- --include-ignored`.
- Key files: `meshwork/backend_rs/tests/api.rs`.

**`meshwork/mcp_rs/`:**
- Purpose: Streamable-HTTP MCP server. Thin REST client. No FalkorDB dependency in `Cargo.toml`.
- Contains: `src/*.rs`, `Dockerfile`, `Cargo.toml`, `Cargo.lock`, `.dockerignore`. Crate guide: `meshwork/mcp_rs/CLAUDE.md`.
- Key files: `src/tools.rs`, `src/backend.rs`, `src/auth.rs`, `src/model.rs`.

**`meshwork/frontend/webapp/`:**
- Purpose: The UI. SvelteKit 2, Svelte 5 runes, Tailwind 4, Vite.
- Contains: `src/`, `package.json`, `package-lock.json`, `svelte.config.js`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js`, `.prettierrc`, `Dockerfile`.
- Key files: `src/lib/api.ts`, `src/lib/graphStore.svelte.ts`, `src/routes/+layout.svelte`.

**`meshwork/frontend/webapp/src/lib/`:**
- Purpose: Code shared by every route. The `$lib` alias points here (`tsconfig.json`).
- Contains: HTTP client, stores, small pure helpers, and `components/`.
- Key files: `api.ts`, `graphStore.svelte.ts`, `session.svelte.ts`, `liveRefresh.ts`, `activity.ts`, `status.ts`, `priority.ts`, `time.ts`.

**`meshwork/frontend/webapp/src/lib/components/`:**
- Purpose: Widgets used by more than one route.
- Contains: Svelte 5 components (PascalCase filenames).
- Key files: `Rail.svelte`, `GraphHeader.svelte`, `TopBar.svelte`, `NewTaskDialog.svelte`, `TaskComments.svelte`, `TaskActivity.svelte`, `Markdown.svelte`, `StatusPill.svelte`, `AssigneePicker.svelte`, `OwnTokens.svelte`.

**`meshwork/frontend/webapp/src/routes/`:**
- Purpose: URL map. One folder per route; `+page.svelte` is the screen; `+layout.svelte` wraps children.
- Contains: Graph list, actor admin, "You", and the graph projections. No `+page.server.ts`.
- Key files: see Naming Conventions and Key File Locations.

**`meshwork/frontend/webapp/src/routes/graph/`:**
- Purpose: Canvas pieces that are not routes, plus the "reopen last graph" page.
- Contains: `TaskNode.svelte`, `GraphControls.svelte`, `ContextMenu.svelte`, `types.ts`, `lastGraph.ts`, `+page.svelte`.
- Key files: `types.ts` (`TaskFlowNode`, `NODE_WIDTH`, `NODE_HEIGHT`), `lastGraph.ts` (`LAST_GRAPH_KEY`).

**`docs/`:**
- Purpose: Product and operator documentation. Russian, except this planning map and `CLAUDE.md`.
- Contains: `architecture.md`, `operations.md`, `design/*.dc.html` (visual reference, not imported by the app).
- Key files: `docs/architecture.md`. Update it when containers or the data model change.

**`scripts/`:**
- Purpose: Host helpers for FalkorDB dump/restore and issuing the MCP token. Not part of the request path.
- Contains: shell only.
- Key files: `scripts/backup-falkordb.sh`, `scripts/restore-falkordb.sh`, `scripts/mcp-token.sh`.

**`.github/workflows/`:**
- Purpose: CI on push and PR to `main` and `dev`.
- Contains: `ci.yml`. Backend job uses FalkorDB `v4.22.2` (keep equal to `compose.yaml`). Frontend job runs `npm run check`, `lint`, `build`. MCP job runs fmt, clippy, unit tests.

## Key File Locations

**Entry Points:**
- `meshwork/backend_rs/src/main.rs`: Server. Env, connect, indexes, migrate, bind `:8000`.
- `meshwork/backend_rs/src/lib.rs`: `app()` router and every HTTP handler. Add a route here.
- `meshwork/backend_rs/src/bin/meshwork-token.rs`: CLI `create` | `list` | `revoke`.
- `meshwork/mcp_rs/src/main.rs`: MCP process. Env, bind `:8080`.
- `meshwork/mcp_rs/src/lib.rs`: `/health` and `/mcp`.
- `meshwork/frontend/webapp/src/routes/+page.ts`: `/` → `/graphs`.
- `meshwork/frontend/webapp/src/routes/+layout.svelte`: Shell (`Rail` + children).
- `meshwork/frontend/webapp/src/app.html`: HTML document shell.
- `compose.yaml`: All four services and the `falkordb_data` volume.

**Configuration:**
- `compose.yaml`: Service env (`FALKORDB_URL`, `CORS_ALLOW_ORIGINS`, `BACKEND_URL`), ports, FalkorDB image tag, AOF.
- `meshwork/backend_rs/Cargo.toml`: axum 0.6, falkordb 0.9, tokio, serde, tower-http, sha2, uuid.
- `meshwork/mcp_rs/Cargo.toml`: axum 0.8, rmcp 3, reqwest, schemars. Edition 2024.
- `meshwork/frontend/webapp/package.json`: scripts `dev`, `build`, `preview`, `check`, `lint`, `format`.
- `meshwork/frontend/webapp/svelte.config.js`: `vitePreprocess`, `@sveltejs/adapter-auto`.
- `meshwork/frontend/webapp/vite.config.ts`: Tailwind Vite plugin + SvelteKit.
- `meshwork/frontend/webapp/src/lib/api.ts`: `API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'`.
- `.mcp.json`: MCP client URL and `MESHWORK_MCP_TOKEN` header placeholder.
- `meshwork/backend_rs/Dockerfile`: rust:1.99-trixie build, debian trixie runtime, binaries `backend_rs` and `meshwork-token`.
- `meshwork/mcp_rs/Dockerfile`: release binary `mcp_rs`.
- `meshwork/frontend/webapp/Dockerfile`: Node 24 build, `npm run preview` on port 3000.
- `.github/workflows/ci.yml`: CI.

**Core Logic:**
- `meshwork/backend_rs/src/db.rs`: Cypher. New persistence goes here, not in the handler.
- `meshwork/backend_rs/src/schemas.rs`: Request and response structs. `Status::as_str`, `Priority::as_str`, `DEFAULT_SPACE_ID`.
- `meshwork/backend_rs/src/auth.rs`: Token generate/hash, `identify` middleware, `Caller`.
- `meshwork/backend_rs/src/connection.rs`: `connect`, `wait_until_ready`, `ensure_connection_layer`, `ensure_indexes`, `migrate`.
- `meshwork/backend_rs/src/frontier.rs`: `ready_tasks` for `GET /ready_tasks`.
- `meshwork/backend_rs/src/events.rs`: `diff` for the change log.
- `meshwork/backend_rs/src/error.rs`: `AppError`, `Result`, `db_err`.
- `meshwork/mcp_rs/src/tools.rs`: Tool definitions (`#[tool]`).
- `meshwork/mcp_rs/src/backend.rs`: reqwest methods matching the routes tools call.
- `meshwork/mcp_rs/src/model.rs`: Serde types. Update when `schemas.rs` changes.
- `meshwork/mcp_rs/src/graph.rs`: `ready_tasks`, `dependents` (unit-tested, no network).
- `meshwork/mcp_rs/src/view.rs`: `Brief`, `Neighbor` response shapes.
- `meshwork/frontend/webapp/src/lib/graphStore.svelte.ts`: Open-graph tasks, filters, mutations.
- `meshwork/frontend/webapp/src/lib/session.svelte.ts`: Signed-in actor.
- `meshwork/frontend/webapp/src/routes/graph/[id]/+page.svelte`: xyflow canvas, dagre, layout save.
- `meshwork/frontend/webapp/src/routes/graph/[id]/board/+page.svelte`: Columns by `STATUS_ORDER`.
- `meshwork/frontend/webapp/src/routes/graph/[id]/table/+page.svelte`: Filterable table.
- `meshwork/frontend/webapp/src/routes/graph/[id]/task/[taskId]/+page.svelte`: Task detail, edits.
- `meshwork/frontend/webapp/src/lib/activity.ts`: Event → sentence. Pure.

**Testing:**
- `meshwork/backend_rs/tests/api.rs`: Full HTTP against FalkorDB. Add an API test here.
- `meshwork/backend_rs/src/frontier.rs`: `#[cfg(test)]` frontier cases.
- `meshwork/backend_rs/src/events.rs`: `diff` unit tests.
- `meshwork/backend_rs/src/connection.rs`: loading-error string match.
- `meshwork/mcp_rs/src/graph.rs`, `view.rs`, `model.rs`, `auth.rs`: MCP unit tests. No live backend.

## Naming Conventions

**Files:**
- Rust modules: `snake_case.rs` matching the module (`auth.rs`, `graph.rs`). One concern per file. Binaries live in `src/bin/<name>.rs` and the package name in `Cargo.toml` is the library (`backend_rs`, `mcp_rs`).
- Svelte components: `PascalCase.svelte` (`TaskNode.svelte`, `StatusPill.svelte`).
- Svelte route files: framework names only — `+page.svelte`, `+layout.svelte`, `+page.ts`. Dynamic segments are bracket folders: `[id]`, `[taskId]`.
- Non-component TS: `camelCase.ts` for helpers (`liveRefresh.ts`, `activity.ts`, `lastGraph.ts`). Stores that use runes end in `.svelte.ts` (`graphStore.svelte.ts`, `session.svelte.ts`) so the Svelte compiler allows `$state`.
- Docs: `lowercase.md` at repo or `docs/` root. Design mockups: `PascalCase.dc.html` under `docs/design/`.
- Shell: `kebab-case.sh` in `scripts/`.

**Directories:**
- Route URL mirrors the folder: `src/routes/graphs/new/+page.svelte` → `/graphs/new`. `src/routes/graph/[id]/board/+page.svelte` → `/graph/:id/board`.
- Shared UI goes in `src/lib/components/`, not next to a route. Canvas-only pieces stay in `src/routes/graph/` because only the canvas imports them (`TaskNode.svelte`, `ContextMenu.svelte`).
- Do not add a `meshwork/backend/` or a second frontend. The three crates are `backend_rs`, `mcp_rs`, and `frontend/webapp`.

**Rust items:**
- Functions and modules: `snake_case`. Types and enums: `PascalCase`. Constants: `SCREAMING_SNAKE` (`DEFAULT_SPACE_ID`, `NOT_A_TOKEN`).
- Handler functions are private `async fn` in `lib.rs` (`add_task`, `edit_task`). Query functions are `pub async fn` in `db.rs` (`create_task`, `get_all_tasks`).
- JSON enums use serde `rename_all = "SCREAMING_SNAKE_CASE"` (`TODO`, `IN_PROGRESS`, `HIGH`). Store and send those strings, not the Rust variant name.

**TypeScript:**
- Exported types and classes: `PascalCase` (`Task`, `MeshworkAPI`, `ApiError`, `GraphStore`).
- Functions and locals: `camelCase`. Module singletons: `api`, `session`, `graphStore`.
- Status and priority on the wire match the backend (`Status.TODO = 'TODO'`).

**API paths:**
- Collection reads are plural (`/v0/graphs`, `/v0/actors`, `/v0/spaces`).
- Graph-scoped routes are `/v0/:graph_id/...` with no space segment.
- Task create is `POST /v0/:graph_id/task/add/` (trailing slash). Edge routes are `POST /v0/:graph_id/connect_nodes/` and `disconnect_nodes/` with body `{ node_dependency, node_dependee }`.
- Create-graph response field is `ID`, not `id`. Other resources use `id`.

## Where to Add New Code

**New REST endpoint:**
- Primary code: register the route in `app()` and add the handler in `meshwork/backend_rs/src/lib.rs`. Put the Cypher in `meshwork/backend_rs/src/db.rs`. Add request/response types in `meshwork/backend_rs/src/schemas.rs`.
- Client: add the method and types on `MeshworkAPI` in `meshwork/frontend/webapp/src/lib/api.ts`. If the open graph should show it, call that method from `graphStore` (`meshwork/frontend/webapp/src/lib/graphStore.svelte.ts`), not from the page.
- Agents: if an agent should call it, add a method on `meshwork/mcp_rs/src/backend.rs`, the serde types in `meshwork/mcp_rs/src/model.rs`, and a `#[tool]` in `meshwork/mcp_rs/src/tools.rs`. Skip this for UI-only routes (layout is UI-only today).
- Tests: extend `meshwork/backend_rs/tests/api.rs`. Pure branching (frontier-style) gets `#[cfg(test)]` in the same file as the function.
- Order inside the handler: auth check if required, validate inputs, `ensure_*` / `resolve_actors`, then writes, then `db::add_events` if a task changed, then return the reloaded struct.
- A new label looked up by `id` also needs a line in `connection::ensure_indexes`.

**New task field:**
- Add it to `schemas::Task`, `NewTask`, and `TaskUpdate` (`schemas.rs`).
- Map it in `db::row_to_task` and in `db::create_task` / `db::update_task_props`.
- If a PUT can change it, teach `events::diff` (`events.rs`) so the activity log records it, and teach `describe` in `meshwork/frontend/webapp/src/lib/activity.ts`.
- Mirror the field on `Task` in `lib/api.ts` and `meshwork/mcp_rs/src/model.rs`.
- Surface it on `routes/graph/[id]/task/[taskId]/+page.svelte`. Board and Table read `graphStore`; add a column or card line there only when the field should show in that projection.

**New screen (same data, new projection):**
- Add `meshwork/frontend/webapp/src/routes/graph/[id]/<name>/+page.svelte`.
- Read `graphStore`. Do not fetch tasks again. The parent `routes/graph/[id]/+layout.svelte` already loads and polls.
- Add a tab in `lib/components/GraphHeader.svelte` (`view` union is `'graph' | 'board' | 'table'`).
- Put chrome that other graph screens need in `lib/components/`. Keep xyflow-only widgets in `routes/graph/`.

**New screen outside a graph (list, settings):**
- Add `meshwork/frontend/webapp/src/routes/<name>/+page.svelte`.
- Call `api` directly and keep screen state local, as `routes/graphs/+page.svelte` and `routes/actors/+page.svelte` do. Use `mergeById` from `lib/liveRefresh.ts` when polling.
- Add a rail link in `lib/components/Rail.svelte` if it is primary navigation.

**New shared widget:**
- Implementation: `meshwork/frontend/webapp/src/lib/components/<Name>.svelte`.
- Props with `$props()`. No Svelte 4 `export let`.
- Markdown through `Markdown.svelte`. Actor chips through `ActorAvatar.svelte` / `Avatar.svelte`. Status through `StatusPill.svelte` and `lib/status.ts`.

**New MCP tool:**
- Implementation: `meshwork/mcp_rs/src/tools.rs` (parameter struct with `JsonSchema` and a doc comment per field, function takes `caller: Caller`).
- HTTP call: `meshwork/mcp_rs/src/backend.rs`.
- Non-trivial filtering: `meshwork/mcp_rs/src/graph.rs` with unit tests.
- Response shape: `meshwork/mcp_rs/src/view.rs` (`Brief` for lists and writes, full task only from `get_task_context` or `list_tasks` with `full`).
- Do not add `delete_*`.

**New query / migration:**
- Query: `meshwork/backend_rs/src/db.rs`, `.with_param` only.
- One-shot data fix: a function in `db.rs` called from `connection::migrate` in `meshwork/backend_rs/src/connection.rs`. Make it idempotent.

**Utilities:**
- Backend helpers that are not Cypher: a new file under `meshwork/backend_rs/src/` and a `pub mod` in `lib.rs` (follow `frontier.rs` and `events.rs` — pure, unit-tested).
- Frontend helpers with no runes: `meshwork/frontend/webapp/src/lib/<name>.ts`.
- Frontend helpers that need `$state`: `meshwork/frontend/webapp/src/lib/<name>.svelte.ts`.

**Tests:**
- Backend HTTP: `meshwork/backend_rs/tests/api.rs` (needs FalkorDB, `cargo test -- --include-ignored`).
- Backend pure: `#[cfg(test)]` at the bottom of the module under test.
- MCP pure: `#[cfg(test)]` in `graph.rs`, `view.rs`, `model.rs`, `auth.rs`. Run `cargo test` in `meshwork/mcp_rs`.
- Frontend: no test runner is configured. Verify UI in the browser. `npm run check` is the type gate.

## Special Directories

**`docs/design/`:**
- Purpose: Static HTML mockups of screens (`Graph.dc.html`, `Board.dc.html`, `Table.dc.html`, `Task.dc.html`, others) plus `canvas.json` and `README.md`.
- Generated: No.
- Committed: Yes. The Svelte app does not import this folder. Match the live UI to the mockups when changing layout; do not serve these files.

**`.claude/skills/` and `.agents/skills/`:**
- Purpose: Agent skills. `meshwork-tasks` (under `.claude/skills/`) is how agents take work on this repo. `gh-stack` is duplicated in both trees.
- Generated: No.
- Committed: Yes. Not loaded by the backend or the web app.

**`.planning/`:**
- Purpose: GSD planning artifacts, including this codebase map.
- Generated: Written by planning agents.
- Committed: Yes, when the planning workflow commits them. Runtime code must not import it.

**`meshwork/backend_rs/target/`, `meshwork/mcp_rs/target/`, `meshwork/frontend/webapp/node_modules/`, `meshwork/frontend/webapp/.svelte-kit/`:**
- Purpose: Build output.
- Generated: Yes.
- Committed: No.

**FalkorDB volume `falkordb_data` (compose name `meshwork_falkordb_data`):**
- Purpose: The only copy of user graphs, actors, tokens (hashes), comments, and events.
- Generated: By the database at runtime.
- Committed: No. Back up with `scripts/backup-falkordb.sh`. Never remove the volume to "reset" a dev environment unless that data loss is intended.

## Route Map

| URL | File | Data |
|-----|------|------|
| `/` | `src/routes/+page.ts` | Redirect 307 to `/graphs` |
| `/graphs` | `src/routes/graphs/+page.svelte` | `api.listGraphs`, then `api.getAllTasks` per graph for waiting reasons |
| `/graphs/new` | `src/routes/graphs/new/+page.svelte` | `api.createGraph` + `api.addTask`, then `/graph/:id` |
| `/graph` | `src/routes/graph/+page.svelte` | Last id in `localStorage` (`lastGraph.ts`) or `api.createGraph` |
| `/graph/:id` | `src/routes/graph/[id]/+page.svelte` | `graphStore` via `[id]/+layout.svelte`; canvas local node state |
| `/graph/:id/board` | `src/routes/graph/[id]/board/+page.svelte` | `graphStore.visible` grouped by status |
| `/graph/:id/table` | `src/routes/graph/[id]/table/+page.svelte` | `graphStore.tasks` plus local assignee/tag filters |
| `/graph/:id/task/:taskId` | `src/routes/graph/[id]/task/[taskId]/+page.svelte` | Task from `graphStore.byId`; comments and events fetched in the child components |
| `/actors` | `src/routes/actors/+page.svelte` | `api.listActors` and actor mutations, local state |
| `/me` | `src/routes/me/+page.svelte` | `session`, `OwnTokens.svelte` → `/v0/me/tokens` |

`[id]/+layout.svelte` wraps every `/graph/:id/**` page: it loads the store, starts `liveRefresh`, holds refresh while the new-task dialog is open, writes `meshwork:lastGraphId`, and sends an unknown id back to `/graphs`.

## Backend Module Map

| File | Put this here | Do not put this here |
|------|----------------|----------------------|
| `src/lib.rs` | Routes, HTTP validation, status codes, calling `db` / `events` / `frontier` | Cypher strings, token hashing |
| `src/db.rs` | Cypher, row mapping, single-query atomic operations (`claim_task`) | HTTP status decisions, JSON serde attributes |
| `src/schemas.rs` | Serde structs and enums shared by handlers and `db` | Query logic |
| `src/auth.rs` | Bearer parse, SHA-256, issue/list/revoke, `identify` | Route table |
| `src/connection.rs` | Socket, ping middleware, indexes, startup migration | Per-request business writes |
| `src/frontier.rs` | Ready-task predicate and sort | Database reads (caller passes `Vec<Task>`) |
| `src/events.rs` | Before/after diff | Writing the `(:Event)` nodes (`db::add_events` does that) |
| `src/error.rs` | `AppError` → response | Logging of happy-path requests (handlers use `tracing::info`) |
| `src/main.rs` | Process env and bind | Handlers |
| `src/bin/meshwork-token.rs` | CLI argv | A second copy of hash or Cypher (call `auth` and `connection`) |

## Frontend Import Rules

Use the `$lib` alias for anything under `src/lib/`:

```typescript
import { api } from '$lib/api';
import { graphStore } from '$lib/graphStore.svelte';
import { session } from '$lib/session.svelte';
import GraphHeader from '$lib/components/GraphHeader.svelte';
```

Route-local files use relative imports (`import TaskNode from '../TaskNode.svelte'` from `routes/graph/[id]/+page.svelte`).

There is no barrel `index.ts`. Import the module that owns the symbol.

`lib/api.ts` is the only file that should call `fetch` for the backend. Components and stores call `api.*`.

---

*Structure analysis: 2026-12-10*
