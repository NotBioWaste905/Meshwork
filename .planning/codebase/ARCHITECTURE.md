---
last_mapped_commit: 9912b98583ee71268bf60d8271d392faf7e5c740
last_mapped_at: 2026-12-10
---
<!-- refreshed: 2026-12-10 -->
# Architecture

**Analysis Date:** 2026-12-10

## System Overview

Meshwork is a task tracker whose model is a directed acyclic graph: tasks are nodes, `DEPENDS_ON` edges are blockers, and Graph / Board / Table are projections of one task list. Four processes, started together by `compose.yaml`:

```text
┌──────────────────────────────────────────────────────────────────────────┐
│  Clients                                                                  │
│  Browser (SvelteKit)          AI agent (MCP HTTP)        meshwork-token  │
│  `meshwork/frontend/webapp`   `.mcp.json` → :8080/mcp    CLI in backend  │
└──────────────┬───────────────────────────┬──────────────────────┬────────┘
               │ REST JSON /v0             │ REST JSON /v0        │ Cypher
               ▼                           ▼                      │
┌──────────────────────────────┐  ┌─────────────────────────┐    │
│  Backend API  :8000          │  │  MCP server  :8080      │    │
│  `meshwork/backend_rs`       │◄─┤  `meshwork/mcp_rs`      │    │
│  axum 0.6, one Falkor client │  │  axum 0.8 + rmcp, no DB │    │
└──────────────┬───────────────┘  └─────────────────────────┘    │
               │ Redis protocol (falkordb crate)                 │
               ▼                                                 ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  FalkorDB  :6379  (browser UI :3001)                                     │
│  One named graph (`FALKORDB_GRAPH`, default `meshwork`)                  │
│  Labels: Space, Graph, Task, Actor, Token, Comment, Event               │
└──────────────────────────────────────────────────────────────────────────┘
```

Product context (Russian): `MISSION.md`. Container diagrams (Russian, keep in sync on significant changes): `docs/architecture.md`. Operator notes: `docs/operations.md`. The live backlog is the Meshwork graph, reached through MCP (`.claude/skills/meshwork-tasks/SKILL.md`). `TODO.md` is frozen.

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| HTTP router | Routes, CORS, middleware order, handlers | `meshwork/backend_rs/src/lib.rs` |
| Process bootstrap | Env, Falkor connect, indexes, migrations, bind | `meshwork/backend_rs/src/main.rs` |
| Cypher | Every query; row → API struct | `meshwork/backend_rs/src/db.rs` |
| Connection | One multiplexed socket, ping, indexes, migrate | `meshwork/backend_rs/src/connection.rs` |
| Auth | Bearer `mw_…` → `Caller`; issue/list/revoke | `meshwork/backend_rs/src/auth.rs` |
| Token CLI | First token, list, revoke, direct to FalkorDB | `meshwork/backend_rs/src/bin/meshwork-token.rs` |
| API contract | `Task`, `Status`, `Space`, request bodies | `meshwork/backend_rs/src/schemas.rs` |
| Frontier | Pure `ready_tasks` (no I/O) | `meshwork/backend_rs/src/frontier.rs` |
| Change log diff | Field diff before an `(:Event)` write | `meshwork/backend_rs/src/events.rs` |
| HTTP errors | `AppError` → `{message}` + status | `meshwork/backend_rs/src/error.rs` |
| MCP router | `/health` open, `/mcp` behind bearer | `meshwork/mcp_rs/src/lib.rs` |
| MCP tools | Workflow tools, no delete | `meshwork/mcp_rs/src/tools.rs` |
| MCP REST client | Forwards the caller's token | `meshwork/mcp_rs/src/backend.rs` |
| MCP auth | `GET /v0/me`, injects `Caller` | `meshwork/mcp_rs/src/auth.rs` |
| MCP contract mirror | Hand-written copy of `schemas.rs` | `meshwork/mcp_rs/src/model.rs` |
| HTTP client (UI) | The only `fetch` to the backend | `meshwork/frontend/webapp/src/lib/api.ts` |
| Open-graph state | Tasks shared by Graph, Board, Table, Task | `meshwork/frontend/webapp/src/lib/graphStore.svelte.ts` |
| Signed-in actor | Token in `localStorage`, `GET /v0/me` | `meshwork/frontend/webapp/src/lib/session.svelte.ts` |
| App shell | Rail + page slot | `meshwork/frontend/webapp/src/routes/+layout.svelte` |
| Graph shell | Load graph, poll, new-task dialog | `meshwork/frontend/webapp/src/routes/graph/[id]/+layout.svelte` |

## Pattern Overview

**Overall:** Modular monolith API plus a thin MCP adapter, with a client-rendered multi-view UI over one shared store. Persistence is a property graph, not an ORM.

**Key Characteristics:**
- One FalkorDB graph holds every space, graph, task, actor, token, comment, and event. User-facing graphs are `(:Graph {id})` nodes, not separate database graphs. Tests use a throwaway FalkorDB graph named `test_<uuid>`.
- Handlers in `meshwork/backend_rs/src/lib.rs` own HTTP. `db.rs` owns Cypher. `frontier.rs` and `events.rs` are pure functions with unit tests.
- FalkorDB has no multi-statement transaction. Each `query()` is atomic; a handler that runs several queries is not. Validate, then write.
- The web app does not use SvelteKit `load` for data. Routes are client components. The only `load` is a redirect in `meshwork/frontend/webapp/src/routes/+page.ts`.
- Graph, Board, and Table do not each fetch tasks. `graph/[id]/+layout.svelte` calls `graphStore.load`, and the three views plus the task page read `graphStore`.
- MCP never opens FalkorDB. It is a separate crate because `backend_rs` is axum 0.6 and `rmcp` needs axum 0.8 (`meshwork/mcp_rs/CLAUDE.md`).
- The REST contract is written three times and kept in lockstep: `schemas.rs`, `api.ts`, `model.rs`.

## Layers

**Web UI (SvelteKit, client-rendered):**
- Purpose: Three projections of one task list, plus graph list, actors, and the signed-in actor.
- Location: `meshwork/frontend/webapp/src/`
- Contains: Routes under `routes/`, shared widgets under `lib/components/`, the HTTP client and stores under `lib/`.
- Depends on: `MeshworkAPI` (`lib/api.ts`) and `VITE_API_URL` (default `http://localhost:8000`).
- Used by: The browser. Compose serves `vite preview` on port 3000 (`meshwork/frontend/webapp/Dockerfile`). `npm run dev` is port 5173. Backend CORS allows both (`meshwork/backend_rs/src/main.rs`).

**MCP adapter:**
- Purpose: Workflow-shaped tools for agents. Compact responses (`view::Brief` omits the description).
- Location: `meshwork/mcp_rs/src/`
- Contains: Tool router, bearer check, reqwest client, pure graph helpers.
- Depends on: Backend `BACKEND_URL` (default `http://localhost:8000`).
- Used by: MCP clients. Claude Code uses root `.mcp.json` (`http://localhost:8080/mcp`, `Authorization: Bearer ${MESHWORK_MCP_TOKEN}`).

**HTTP API:**
- Purpose: `/v0/...` JSON for spaces, graphs, tasks, actors, tokens, comments, events, layout, edges.
- Location: `meshwork/backend_rs/src/lib.rs` (`app()`), handlers in the same file.
- Contains: Axum extractors (`State`, `Path`, `Query`, `Json`, `Extension<Caller>`), status codes, event logging on writes.
- Depends on: `db`, `auth`, `frontier`, `events`, `schemas`, `error`.
- Used by: The web app, the MCP server, and `meshwork/backend_rs/tests/api.rs`.

**Query layer:**
- Purpose: Parameterized Cypher and row mapping.
- Location: `meshwork/backend_rs/src/db.rs`
- Contains: `create_*` / `get_*` / `list_*` / `set_*` functions taking `&mut AsyncGraph`.
- Depends on: `falkordb::AsyncGraph`, `schemas`, `error::db_err`.
- Used by: Handlers, `auth.rs`, `connection::migrate`.

**Graph database:**
- Purpose: The system of record.
- Location: FalkorDB service in `compose.yaml` (`falkordb/falkordb:v4.22.2`, same pin in `.github/workflows/ci.yml`). Volume `falkordb_data`, AOF on.
- Contains: Labels and edges listed under Key Abstractions.
- Depends on: Nothing in-repo.
- Used by: Backend process and `meshwork-token` only. The UI and MCP do not connect.

## Data Flow

### Primary Request Path

Opening `/graph/:id` (Graph, Board, or Table share this load):

1. `routes/+layout.svelte` renders `Rail` and the page. `session` (`lib/session.svelte.ts`) reads `localStorage` key `meshwork.token` and calls `api.me` before other requests (`api.waitFor`).
2. `routes/graph/[id]/+layout.svelte` runs `graphStore.load(id)` in an `$effect`.
3. `GraphStore.load` (`lib/graphStore.svelte.ts`) fires `api.getGraph`, `api.getAllTasks`, and `api.listActors` together.
4. `MeshworkAPI.request` (`lib/api.ts`) `fetch`es `${VITE_API_URL}/v0/...` with `Authorization: Bearer` when a token is set. Failures become `ApiError(status, data.message)`.
5. Axum middleware, last added runs first (`lib.rs` `app()`): `connection::ensure_connection_layer` (read-only `RETURN 1`, one retry on a dead socket), then `auth::identify` (hash the token, look up `(:Token)-[:OF]->(:Actor)`, insert `Caller`).
6. The handler clones `state.graph` (`AsyncGraph` is a cheap handle on the one socket) and calls `db::*`. Example: `get_all_tasks` → `db::ensure_graph` then `db::get_all_tasks`.
7. `db.rs` binds values with `.with_param`. Rows become `schemas::Task` (status stored as the API string `TODO` / `IN_PROGRESS` / …).
8. JSON returns to the store. `tasks`, `byId`, `dependents`, `ready`, and `visible` are `$derived`. The canvas page builds xyflow nodes from `graphStore.tasks` (`routes/graph/[id]/+page.svelte`).

A task edit from the task page:

1. `routes/graph/[id]/task/[taskId]/+page.svelte` calls `graphStore.updateTask`.
2. `GraphStore.write` bumps `epoch` so a poll that overlaps the write is dropped, then `api.updateTask` → `PUT /v0/:graph/task/:id`.
3. `edit_task` (`lib.rs`) loads the task, validates name, `pr_url`, dependencies, and actors, checks cycles with `ensure_no_cycle` → `db::find_cycle`, then writes props, edges, assignees, reporter.
4. `events::diff` compares before and after. Blocker adds/removes are extra `Change`s. `db::add_events` stores `(:Event)-[:ON]->(:Task)` and `(:Event)-[:BY]->(:Actor)`.
5. The handler returns the task after the write. The store replaces that id in `tasks`. Board and Table see it because they read the same store.

### Agent (MCP) Path

1. Client `POST`s `http://localhost:8080/mcp` with `Authorization: Bearer mw_…` (compose publishes MCP on `127.0.0.1:8080` only).
2. `auth::require_actor` (`meshwork/mcp_rs/src/auth.rs`) rejects a bearer that does not start with `mw_`, calls `Backend::me` (`GET /v0/me`), and stores `Caller { backend, actor }` on the request. Tools take `caller: Caller` and call only `caller.backend`.
3. Tools in `tools.rs`: `whoami`, `list_actors`, `create_actor`, `list_graphs`, `create_graph`, `list_tasks`, `list_ready_tasks`, `get_task_context`, `claim_task`, `create_task`, `update_task`, `link_tasks`, `unlink_tasks`, `list_comments`, `add_comment`. There is no delete tool.
4. `list_ready_tasks` loads all tasks and filters in `meshwork/mcp_rs/src/graph.rs` (`ready_tasks`), default `for: me` (unassigned plus the caller's tasks). The backend frontier (`frontier.rs`) is the HTTP `GET ready_tasks` path; the MCP copy adds the caller filter. Keep the two definitions aligned: `TODO`, every dependency `DONE`, missing dependency is not done, highest priority first.
5. Backend errors `{message}` become `isError` tool results (`respond` in `tools.rs`), not MCP protocol errors.
6. Writes hit the same handlers as the UI, so they show up on the next UI poll (`liveRefresh`, 12s, `lib/liveRefresh.ts`).

### Canvas Layout Path

1. `Task.position` is persisted (`x`, `y` on the task node). `PUT /v0/:graph/layout` (`save_layout` in `lib.rs`) writes many positions in one query and does not bump `updated_at`.
2. The canvas keeps a module-level `savedPositions` map so switching to Board and back does not wait on the network (`routes/graph/[id]/+page.svelte`). On drag, place, and auto-layout it calls `graphStore.saveLayout` with every node, not a delta.
3. Nodes with `position: null` are placed by `@dagrejs/dagre` (`rankdir: 'LR'`). Edges are drawn blocker → blocked (`depends_on` entry is the source handle's node).

### Comments and Activity Path

Comments and the change log are not in `graphStore`. `TaskComments.svelte` and `TaskActivity.svelte` call `api.listComments` / `api.listEvents` and poll with `liveRefresh`. `lib/activity.ts` turns an event into a sentence. Posting a comment requires a token (`add_comment` → 401 otherwise).

### Token Issuance Path

`meshwork-token` (`src/bin/meshwork-token.rs`) uses `connection::connect` and `auth::issue_token` directly. It does not go through HTTP. `create` prints only the token on stdout. Over HTTP an actor mints more tokens only for itself (`POST /v0/me/tokens`), which already requires a token. The UI pastes a token on `/me` (`routes/me/+page.svelte`, `OwnTokens.svelte`).

**State Management:**
- Backend: `AppState { graph: AsyncGraph }` is the only shared handle. No per-request transaction, no cache.
- Frontend singletons, created at module load: `api` (`lib/api.ts`), `session` (`lib/session.svelte.ts`), `graphStore` (`lib/graphStore.svelte.ts`). Graph list (`routes/graphs/+page.svelte`) and actors (`routes/actors/+page.svelte`) keep their own `$state` and call `api` directly; they do not go through `graphStore`.
- `graphStore.hold()` pauses polling while a form or a canvas drag is open. `write()` drops a refresh that overlaps an own request (`mergeById` in `lib/liveRefresh.ts` keeps object identity when a task did not change, so the canvas is not rebuilt).
- MCP `Meshwork` is stateless. Identity lives on the request (`Caller`).

## Key Abstractions

**Space / Graph / Task:**
- Purpose: Tenant container, one goal-graph, one unit of work.
- Examples: `schemas::Space`, `GraphInfo`, `Task` in `meshwork/backend_rs/src/schemas.rs`; TS mirrors in `lib/api.ts`.
- Pattern: `(:Space {id})` ← `[:IN]` — `(:Graph)` ← `[:PART_OF]` — `(:Task)`. Exactly one space per graph. Graph ids are globally unique, so `/v0/:graph_id/...` does not include the space. Omitted `space` on create uses `DEFAULT_SPACE_ID` (`"default"`). The web app never sends `space` (`createGraph` posts `{name}` only); every UI graph lands in the default space. Space CRUD exists on the API (`/v0/spaces`) and has no screen yet.

**Dependency edge (`DEPENDS_ON`):**
- Purpose: The blocking edge `MISSION.md` calls `BLOCKS`. Do not rename the relationship.
- Examples: `db::connect`, `db::set_dependencies`, `db::find_cycle`; UI `api.connectNodes`.
- Pattern: `(dependee)-[:DEPENDS_ON]->(dependency)` means the dependency blocks the dependee. The graph stays a DAG: a cycle is HTTP 409 (`ensure_no_cycle`). There are no OR-dependencies. `PART_OF` is task→graph (and the product idea of project nodes inside a graph is not a separate label). `AFFECTS` is not implemented.

**Actor:**
- Purpose: A person or agent, global across graphs. `kind` is `human` | `agent`.
- Examples: `schemas::Actor`, `db::resolve_actors`, `routes/actors/+page.svelte`.
- Pattern: Task `users` in responses are actor ids. Requests accept id or name; unknown is 404 before any write. `name` is unique and never equal to another actor's id. `(:Task)-[:ASSIGNED_TO]->(:Actor)`, at most one `[:REPORTED_BY]`, `[:CREATED_BY]` from Task, Graph, and Space. Merge (`POST /v0/actors/:id/merge`) moves assignments, reporter, tokens, and comment authorship. Delete removes assignments only with `?unassign=true` and leaves comments with `author: null`.

**Caller:**
- Purpose: Who the request is.
- Examples: `auth::Caller(pub Option<Actor>)` in `meshwork/backend_rs/src/auth.rs`; `mcp_rs::auth::Caller { backend, actor }`.
- Pattern: No header → `Caller(None)` and the request still runs. A present but malformed or unknown token → 401. Claim, comments, and `/v0/me/tokens` require `Some`. MCP has no anonymous caller.

**Frontier:**
- Purpose: Tasks that can be started now.
- Examples: `frontier::ready_tasks`, `GET /v0/:graph/ready_tasks`, `graphStore.ready`, MCP `graph::ready_tasks`.
- Pattern: `status == TODO` and every `depends_on` id is `DONE`. Sort by priority `HIGH` then `NORMAL` then `LOW`. `unassigned_only` drops tasks that already have users. The UI recomputes the same predicate locally so filters do not need a second request.

**Event:**
- Purpose: Append-only change log in the same FalkorDB graph.
- Examples: `events::Change`, `events::diff`, `db::add_events`, `GET /v0/:graph/task/:id/events`.
- Pattern: `kind` is `created`, `field`, `blocker_added`, or `blocker_removed`. Description is logged as changed without its text. Any new write path that changes a task must log. Layout saves do not. Deleted with the task.

## Entry Points

**Backend server:**
- Location: `meshwork/backend_rs/src/main.rs` (`#[tokio::main]`, binary `backend_rs`)
- Triggers: `cargo run` or the `backend` service in `compose.yaml`.
- Responsibilities: `FALKORDB_URL` (default `falkor://falkordb:6379`), `FALKORDB_GRAPH` (default `meshwork`), `CORS_ALLOW_ORIGINS`, `PORT` (default 8000). `connection::connect` → `wait_until_ready` (up to 60s) → `ensure_indexes` → `migrate` → `app()` → `axum::Server::bind`.

**Token CLI:**
- Location: `meshwork/backend_rs/src/bin/meshwork-token.rs`
- Triggers: `cargo run --bin meshwork-token -- create <actor>`, or `docker compose exec backend meshwork-token …`, or `scripts/mcp-token.sh`.
- Responsibilities: `create`, `list`, `revoke`. Same Falkor URL and graph name as the server. Does not start HTTP.

**MCP server:**
- Location: `meshwork/mcp_rs/src/main.rs`
- Triggers: `cargo run` in `meshwork/mcp_rs`, or the `mcp` service.
- Responsibilities: `BACKEND_URL`, `MCP_BIND` (default `0.0.0.0:8080`), `MCP_ALLOWED_HOSTS` (rmcp allows only loopback Host headers unless extended). `MCP_TOKENS` is ignored. Builds `app(Backend, hosts)` from `meshwork/mcp_rs/src/lib.rs`.

**Web app:**
- Location: `meshwork/frontend/webapp/src/routes/+page.ts` redirects `/` to `/graphs`. Shell is `routes/+layout.svelte`.
- Triggers: `npm run dev` (:5173) or compose `npm run preview` (:3000).
- Responsibilities: Render. Data comes from `lib/api.ts` in the browser, not from a SvelteKit server load.

**Health:**
- `GET /` and `GET /health` on the backend (`lib.rs` `root`, `health`) skip the `/v0/` middleware.
- `GET /health` on MCP (`meshwork/mcp_rs/src/lib.rs`) is outside the auth layer.

## Architectural Constraints

- **Threading:** Tokio multi-thread runtime. One multiplexed Redis socket (`connection::connect` sets `with_num_connections(NonZeroU8::MIN)`). Concurrent requests share it. The per-request ping exists so a reconnect happens on the ping, not on a write. Do not retry handler queries; a retried write can apply twice. While FalkorDB is down, `/v0/` returns 500 after the ping fails (~10s).
- **Startup race:** FalkorDB accepts TCP before AOF/RDB is loaded. `wait_until_ready` retries "loading the dataset" and connection errors. Compose healthchecks `redis-cli ping` and restarts the backend on failure.
- **Recursion limit:** `#![recursion_limit = "256"]` at the top of `meshwork/backend_rs/src/lib.rs` is required. The falkordb async futures exceed rustc's default.
- **Global state:** `AppState` is the backend singleton. Frontend module singletons: `api`, `session`, `graphStore`. Canvas `savedPositions` is process-local (the browser tab), not the source of truth. MCP tools hold no tokens.
- **Circular imports:** None in the Rust crates (`db` is private to the backend library; `frontier` and `events` do not call `db`). Frontend: `session` → `api`; `graphStore` → `api`, `session`, `liveRefresh`. Do not import `graphStore` from `api.ts` or `session.svelte.ts`.
- **Axum split:** Do not merge `mcp_rs` into `backend_rs` while rmcp requires axum 0.8 and the API is axum 0.6. Changing "what the database does" belongs in `backend_rs`, not in a tool.
- **Indexes:** `connection::ensure_indexes` creates id indexes for Task, Graph, Space, Actor, Token, plus `Actor.name` and `Token.hash`. A new label looked up by id needs an index there.
- **Migrations:** Put data migrations in `connection::migrate` (after indexes). Current steps: free-text `(:User)` assignees → `(:Actor)` (`db::migrate_users_to_actors`); graphs without a space → default space (`db::migrate_graphs_to_default_space`). Both are idempotent.
- **Contract trio:** A field added to `schemas.rs` must be added to `lib/api.ts` and, if any tool returns or accepts it, to `meshwork/mcp_rs/src/model.rs`. `CreateGraphResponse.id` serializes as `ID` (`#[serde(rename = "ID")]`). The UI reads `ID` (`routes/graphs/new/+page.svelte`).
- **Query parameters:** Pass values only with `.with_param`. Never format a user value into a Cypher string.
- **Validate then write:** Handlers check that the graph, tasks, and actors exist before the first mutation (`add_task`, `edit_task`, `connect_nodes`, `save_layout`). Keep that order so a 400/404 leaves no partial edges.
- **Event logging:** Create, PUT, claim, connect, and disconnect write events. A new mutating endpoint must call `db::add_events` (or `events::diff`).
- **Edge name:** Keep `DEPENDS_ON`. Direction is dependee → dependency (blocked → blocker) in the database, and dependency → dependee on the canvas.
- **Auth boundary:** Spaces are the future access boundary. Today a missing token is anonymous access, not a 401, except where the handler calls `require_actor` / checks `Caller`. Requiring a token on every `/v0/` route is a separate product task; do not half-apply it.
- **Agents:** MCP tools must not delete tasks. New tools take `caller: Caller`, return `view::Brief` for lists and write results, and put a doc comment on every parameter field (it becomes the JSON schema).
- **Work tracking:** Changes that correspond to a Meshwork task go through the MCP server described in `.claude/skills/meshwork-tasks/SKILL.md`, not through edits to `TODO.md`.
- **Compose data:** Do not `docker compose down -v`. Do not enable AOF on a volume that only has `dump.rdb` (Redis then loads an empty dataset). Backup with `scripts/backup-falkordb.sh`.

## Anti-Patterns

### Interpolating values into Cypher

**What happens:** A handler or a new `db` function builds a query with `format!` and a task id, name, or actor string.
**Why it's wrong:** FalkorDB is reached with the Redis protocol; string-built queries are injection and break on quotes. Every current query uses `.with_param` (`meshwork/backend_rs/src/db.rs`).
**Do this instead:** Write the Cypher with `$name` placeholders and chain `.with_param("name", value)` before `.execute().await`. Map driver errors with `error::db_err`.

### Retrying a write, or depending on the handler being atomic

**What happens:** A handler loops a failed `db::update_task_props`, or assumes `set_dependencies` and `set_users` roll back together.
**Why it's wrong:** The socket reconnects only after a failed command. The middleware ping is the only retry (`connection::ensure_connection`, two attempts). A second write can assign the same task twice or duplicate an event. Several queries in one handler are not a transaction (stated at the top of `db.rs`).
**Do this instead:** Validate with `ensure_graph`, `ensure_tasks_in_graph`, `resolve_actors`, and `find_cycle` first. Then write. For a check that must be atomic with the mutation (claim), put the condition in one Cypher statement (`db::claim_task`: `TODO`, all deps `DONE`, no other assignee) and treat `false` as 409.

### Letting MCP talk to FalkorDB, or mirroring REST including delete

**What happens:** A tool opens `FALKORDB_URL`, or a `delete_task` tool is added because the HTTP API has DELETE.
**Why it's wrong:** `mcp_rs` is a client of `/v0`. Database rules (cycles, claim, events, actor resolution) live in the handlers. Agents are not allowed to destroy tasks (`meshwork/mcp_rs/src/tools.rs` module comment, `meshwork/mcp_rs/CLAUDE.md`).
**Do this instead:** Add the behavior in `backend_rs`, call it from `backend.rs`, and expose a workflow-shaped tool in `tools.rs` that takes `caller: Caller`. Put testable filtering in `graph.rs`.

### Fetching tasks from a view, or a second copy of the open graph

**What happens:** A new Board/Table/canvas component calls `api.getAllTasks` itself, or stores its own task array.
**Why it's wrong:** `graph/[id]/+layout.svelte` already loads and polls. A second list drifts from `graphStore` and fights `hold()` / `epoch`.
**Do this instead:** Read `graphStore.tasks`, `visible`, `byId`, `ready`, `dependents`. Mutate through `graphStore.addTask`, `updateTask`, `connect`, `disconnect`, `deleteTask`. Comments and events are the exception: they are per-task lists in `TaskComments.svelte` and `TaskActivity.svelte`, still via `api`, with their own `liveRefresh`. Graph list and actor admin are also outside the store; follow `routes/graphs/+page.svelte` and `routes/actors/+page.svelte` (local `$state`, `mergeById`, `api`).

### Svelte 4 syntax, or a server `load` for API data

**What happens:** A page uses `export let data`, `$:`, or `+page.server.ts` that calls the backend during SSR.
**Why it's wrong:** The app is Svelte 5 runes (`$state`, `$derived`, `$props`, `$effect`). The API base URL is a Vite client env (`import.meta.env.VITE_API_URL`). There is no server-side API proxy. `+page.ts` exists only to `redirect(307, '/graphs')`.
**Do this instead:** Client components, runes, and `lib/api.ts`. Tabs for formatting (`.prettierrc`).

## Error Handling

**Strategy:** Backend failures are `error::AppError`. Handlers return `Result<T>` (`std::result::Result<T, AppError>`). `IntoResponse` writes `{ "message": "..." }` with 400, 401, 404, 409, or 500. The UI throws `ApiError` and surfaces `message`. MCP turns that string into an `isError` tool result.

**Patterns:**
- `AppError::Database` logs the driver text at error level and returns the generic `"Database error occurred"` (no Cypher leaked). `NotFound`, `BadRequest`, `Conflict`, and `Unauthorized` return their message. `Unauthorized` also sets `WWW-Authenticate: Bearer`.
- 409 is the conflict status: dependency cycle, claim rejected, actor name taken, delete of an actor who still has tasks, delete of a non-empty space, delete of the default space.
- 400: blank names, `pr_url` that is neither empty nor `http://` / `https://` (`validate_pr_url`), non-finite layout coordinates, comment body blank or over 20 000 characters.
- 401: bad token on any `/v0/` request; missing token on claim, comment create, and `/v0/me*`.
- 404: unknown graph, task, space, actor, or token. Actor refs are resolved before writes so a bad assignee does not leave a half-created task.
- Frontend: `graphStore.fail` sets `graphStore.error` for the open graph. Background `refresh` only `console.warn`s. Layout save failure is a warning; the canvas still shows the new positions. A stored token that 401s is dropped and `session.expired` is set.
- Logging is `tracing` (`tracing_subscriber::fmt`, compact, no target on the backend). Use `info!` for creates and claims, `warn!` for expected HTTP errors (inside `AppError::into_response`). Do not add another logger.

## Cross-Cutting Concerns

**Logging:** `tracing` in both Rust binaries. Backend init is in `main.rs` (compact, `with_target(false)`). MCP uses `EnvFilter` from the environment, default `info`. No metrics, traces exporter, or error-tracking SaaS. Service logs are stdout. Product audit is the `(:Event)` nodes, not the log stream.

**Validation:** In the handler, before `db` mutations. Strings are trimmed for names. Status and priority are serde enums with `SCREAMING_SNAKE_CASE`; legacy `"InProgress"` is a serde alias on `Status::InProgress`. Priorities missing on old nodes read back as `NORMAL`. Empty `pr_url` is allowed. Actor identity is resolved with `db::resolve_actors` (id first, then unique name).

**Authentication:** Custom bearer tokens, not a third-party IdP. Token shape is `mw_` plus two UUID hex strings. Only SHA-256 is stored (`auth::hash_token`) on `(:Token {id, hash, label, created_at})-[:OF]->(:Actor)`. First token: CLI only. Later tokens: `POST /v0/me/tokens` as that actor. The UI keeps the secret in `localStorage` under `meshwork.token`. MCP checks the same token via `GET /v0/me` and forwards it; it stores nothing. Anonymous UI and anonymous REST still work for reads and most writes.

**Markdown:** Task descriptions and comments are rendered in the browser by `lib/components/Markdown.svelte` (`marked` GFM + `DOMPurify`). Links get `target=_blank` and `rel=noopener noreferrer`. Do not render unsanitized HTML.

**Realtime:** No websocket. Open graph, comments, and activity poll every 12 seconds while the tab is visible, and on focus (`lib/liveRefresh.ts`). Hidden tabs do not poll.

---

*Architecture analysis: 2026-12-10*
