# Meshwork

Task tracker where tasks are graph nodes and dependencies are visible by default.
Product vision: [MISSION.md](MISSION.md); architecture (C4): [docs/architecture.md](docs/architecture.md);
MVP plan: [TODO.md](TODO.md) (frozen; the live backlog is the Meshwork graph, see Conventions). Before changing the data model (node/edge types,
statuses) check MISSION.md § «Идея графа»: it fixes `BLOCKS` / `PART_OF` / `AFFECTS`,
`CHORE` nodes and no OR-dependencies.

## Layout

```
compose.yaml                 # backend + mcp + frontend + falkordb
scripts/                     # backup-falkordb.sh, restore-falkordb.sh, mcp-token.sh
meshwork/backend_rs/         # Backend: Rust, axum 0.6, falkordb crate
  src/main.rs                #   bootstrap: env, FalkorDB connection, server
  src/lib.rs                 #   router (app()), CORS, HTTP handlers
  src/connection.rs          #   FalkorDB client, per-request reconnect ping, index setup
  src/auth.rs                #   actor bearer tokens: issue/list/revoke, request -> Caller
  src/bin/meshwork-token.rs  #   CLI issuing tokens straight in FalkorDB
  src/db.rs                  #   all Cypher queries
  src/frontier.rs            #   ready_tasks: pure frontier logic + unit tests
  src/schemas.rs             #   API contract: Task, NewTask, TaskUpdate, Status
  src/error.rs               #   AppError -> HTTP response
  tests/api.rs               #   integration tests against a live FalkorDB
meshwork/frontend/webapp/    # SvelteKit 2 + Svelte 5 (runes), Tailwind 4, @xyflow/svelte + dagre, marked + DOMPurify
  src/lib/api.ts             #   the only HTTP client, mirrors schemas.rs
  src/lib/graphStore.svelte.ts #  tasks of the open graph, shared by all graph screens
  src/lib/session.svelte.ts  #   the UI's actor token (pasted on /me, kept in localStorage) and current actor
  src/routes/graphs/         #   graph list (GET /v0/graphs); new/: create a named graph
  src/routes/actors/         #   actor list: add, rename, kind, merge duplicates, delete
  src/routes/me/             #   "You": sign in with an actor token, sign out
  src/routes/graph/          #   +page.svelte: redirect to last/new graph
                             #   [id]/: graph view, board/, table/, task/[taskId]/
meshwork/mcp_rs/             # MCP server for AI agents (rmcp, axum 0.8), thin REST client of the backend
                             #   see meshwork/mcp_rs/AGENTS.md; clients connect via root .mcp.json
```

## Commands

```bash
docker compose up -d --build        # frontend :3000, backend :8000, MCP :8080, FalkorDB :6379, UI :3001

# backend (needs FalkorDB: docker compose up -d falkordb)
cd meshwork/backend_rs
FALKORDB_URL=falkor://localhost:6379 cargo run
FALKORDB_URL=falkor://localhost:6379 cargo run --bin meshwork-token -- create <actor> --kind human  # first token; --kind creates a missing actor
cargo clippy --all-targets -- -D warnings && cargo fmt
cargo test -- --include-ignored     # integration tests need FalkorDB on localhost:6379

# MCP server (needs the backend on :8000; every backend /v0/ call needs the client's actor token)
cd meshwork/mcp_rs
cargo run                           # :8080/mcp; clients send Authorization: Bearer mw_… (see Auth)
# Issue a token: scripts/mcp-token.sh [--launchctl] → .mcp-token
#   creates the actor if needed (--kind agent unless MESHWORK_ACTOR_KIND=human)
# Then set MESHWORK_MCP_TOKEN from that file and restart the client
#   (the desktop app reads launchd's env, not the shell's; docs/operations.md)
cargo clippy --all-targets -- -D warnings && cargo fmt && cargo test

# frontend
cd meshwork/frontend/webapp
npm ci && npm run dev               # :5173; backend allows CORS from :3000 and :5173
npm run check                       # svelte-check / TS
npm run lint                        # prettier --check + eslint
npm run format
```

Backend env: `FALKORDB_URL` (default `falkor://falkordb:6379`), `FALKORDB_GRAPH` (default
`meshwork`), `MESHWORK_ALLOW_ANONYMOUS` (default `false`: every `/v0/` request needs a token;
`true` serves requests without one as nobody, local dev only), `CORS_ALLOW_ORIGINS` (comma-separated or `*`, default
`http://localhost:3000,http://localhost:5173`), `PORT` (default `8000`). All user graphs live in one FalkorDB graph,
told apart by a `(:Graph {id})` node; tests use a throwaway FalkorDB graph `test_<uuid>`.

Frontend: `VITE_API_URL` (build time, default `http://localhost:8000`), see `.env.example`.

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)), on push and PR to `main`/`dev`:
backend `cargo fmt --check`, `clippy -D warnings`, integration tests against a FalkorDB
service container; mcp fmt, clippy, unit tests; frontend `npm run check`, `lint`, `build`. The FalkorDB version is pinned
in both `compose.yaml` and `ci.yml` — keep them equal.

## Data model (as in code)

```
(:Space {id, name, created_at, updated_at})  # top-level container of graphs; id "default" is the default one
(:Graph {id, name, created_at, updated_at})-[:IN]->(:Space)  # exactly one space; name is the goal, "" for unnamed/older graphs
(:Task {id, name, description, status, tags: [string], priority, pr_url, created_at, updated_at, x, y})-[:PART_OF]->(:Graph)
(:Task|:Graph|:Space)-[:CREATED_BY]->(:Actor)  # the token's actor at creation; none without a token
(:Task)-[:DEPENDS_ON]->(:Task)      # task depends on dep
(:Task)-[:ASSIGNED_TO]->(:Actor {id, name, kind})   # kind: human | agent
(:Task)-[:REPORTED_BY]->(:Actor)    # at most one: who asked for the task and checks the result
(:Token {id, hash, label, created_at, expires_at?})-[:OF]->(:Actor)  # hash = SHA-256; no expires_at = until revoked
(:Comment {id, body, created_at})-[:ON]->(:Task), (:Comment)-[:BY]->(:Actor)  # body is Markdown
(:Event {id, kind, field, from, to, at, seq})-[:ON]->(:Task), (:Event)-[:BY]->(:Actor)  # change log
```

**Auth.** Every `/v0/` request needs `Authorization: Bearer mw_…`, an actor token; the
backend resolves it to the calling actor (`auth::Caller` in the request extensions, always
`Some` unless `MESHWORK_ALLOW_ANONYMOUS=true`, the compat mode where no token → served as
nobody). No token, or an unknown, revoked, expired or malformed one → 401; `/` and `/health`
stay open. A first token is issued only by the `meshwork-token` CLI (`create <actor> [--kind
human|agent] [--expires-in <days>] [--label …]`, `--kind` creates a missing actor; `list
[actor]`, `revoke <id>`), never over HTTP; only hashes are stored, looked up by an index (no
secret comparison in Rust, so constant-time compare is moot). The web UI sends the token pasted on
/me; any 401 sends it there (`session.signInRequired`). Integration tests: `TestApp::new()` is
the compat mode, `TestApp::strict()` the default. Over HTTP
an actor manages only its own tokens (`/v0/me/tokens`, token required), so nobody gets an
identity they do not already hold. Merging
actors moves their tokens, deleting an actor deletes them. The MCP server keeps no tokens: it
checks the client's token with `GET /v0/me` and forwards it on every backend call. A missing,
unknown, revoked or expired token is a 401 from MCP as well, because the backend now requires
one. Connect a client with root `.mcp.json` and `MESHWORK_MCP_TOKEN` (see Commands).

Actors are global (not per graph). `name` is unique and never equal to another actor's `id`, so
task `users` resolve by id first, then by name. API-created actors get UUID ids; actors migrated
from the old free-text `(:User {id: <text>})` keep the text as id and name (`kind: agent` for
`claude`). The migration (`connection::migrate`, run at startup after `ensure_indexes`) is
idempotent; put future data migrations there too. It also puts every graph without a space into
the default space (`DEFAULT_SPACE_ID = "default"`, named "Default", created if missing).

Spaces are the tenant/access boundary (not MISSION.md's project node, which lives inside a
graph). Graph ids are globally unique, so `/v0/:graph/...` paths do not mention the space.

`status` is stored as the API string: `TODO`, `IN_PROGRESS`, `DONE`, `REVIEW`, `BLOCKED`
(`Status::as_str`); legacy `InProgress` is read via a serde alias. `priority` is `LOW`, `NORMAL`
or `HIGH` (`Priority::as_str`), `pr_url` an `http(s)` URL or `""`; tasks stored without them
read as `NORMAL` and `""`.

`DEPENDS_ON` is the blocking edge MISSION.md calls `BLOCKS`: `(a)-[:DEPENDS_ON]->(b)` means
"b blocks a". Keep the name `DEPENDS_ON`, do not rename it.

API (`/v0/...`):
- `POST create_graph` — optional body `{name, space?}` (no body / empty body = unnamed graph);
  `space` is a space id (unknown → 404), the default space when omitted (created on the way if
  missing); returns `{ID, name, space}`
- `GET graphs[?space=<id>]` — all graphs (or one space's, unknown space → 404), newest first:
  `[{id, name, task_count, done_count, blocked_count, created_at, updated_at, created_by, space}]`; a graph's `updated_at` is the latest of its own
  (rename, task deleted) and its tasks'. Timestamps are ms since the epoch, `null` on older data.
  Tasks carry `created_at`, `updated_at` (set by create, PUT, claim, and edge changes on the
  dependee) and `created_by`.
- `GET :graph` — one graph in the same shape; `PUT :graph` with `{name?, space?}` renames
  (blank → 400) and/or moves the graph to another space (unknown → 404, nothing changed)
- `GET spaces` — oldest first: `[{id, name, graph_count, created_at, updated_at, created_by}]`;
  `POST spaces` with `{name}` → 201 `Space` (blank → 400); `GET|PUT spaces/:id` (`{name}`
  renames); `GET spaces/:id/graphs` = `GET graphs?space=:id`; `DELETE spaces/:id` only for an
  empty space (409 while it has graphs, always 409 for the default space)
- `GET :graph/all_tasks`
- `GET :graph/ready_tasks[?unassigned_only=true]` — frontier: `TODO` with all deps `DONE`,
  highest priority first
- `POST :graph/task/add/` — body `NewTask`, only `name` required; returns the created `Task`, 201
- `POST :graph/task/:id/claim` — the caller (token required, else 401) takes the task: one
  query sets `IN_PROGRESS` and assigns them only if it is `TODO`, all deps `DONE` and nobody
  else is assigned; otherwise 409 with the reason. Returns the `Task`.
- `GET|PUT|DELETE :graph/task/:id` — PUT is a partial update, lists are replaced, unknown fields ignored;
  `pr_url` that is neither empty nor `http(s)://…` → 400
- Task `users` are actor ids in responses; in requests each entry is an actor id or name,
  unknown → 404 (validated before any write)
- Task `reporter` is an actor id or `null`; in requests an id or name. On create it defaults to
  the token's actor (none without a token); on update `""` removes it. Merging actors moves it,
  deleting the actor removes it.
- `GET me` — the actor of the request's token, 401 without one
- `GET me/tokens` — the caller's tokens (`TokenInfo` + `current`: the one in use; `expires_at`
  ms or `null`); `POST me/tokens` with `{label?, expires_in_days?}` (1–3650) → 201 `{token, info}`, the token shown once; `DELETE
  me/tokens/:id` revokes one of the caller's tokens (anyone else's → 404). All 401 without a token.
- `GET actors` (by name), `POST actors` with `{name, kind?}` → 201 `Actor` (409 if the name is
  taken, 400 if blank); `GET|PUT actors/:id` (partial `{name?, kind?}`). `Actor` carries
  `task_count` (assigned tasks across all graphs).
- `DELETE actors/:id[?unassign=true]` — 409 while the actor has tasks, unless `unassign` drops
  those assignments; `POST actors/:id/merge` with `{into}` (id or name) moves the tasks to `into`
  and deletes the actor, returns `into`. Future references to actors (reporter, tokens,
  created_by) must be moved by merge and handled by delete too.
- `GET :graph/task/:id/comments` — oldest first: `[{id, body, author, created_at}]`; `POST` with
  `{body}` (token required, else 401; blank or over 20 000 chars → 400) → 201 `Comment` by the
  caller. Deleting a task deletes its comments; merging actors moves authorship; deleting an
  actor keeps its comments with `author: null`.
- `GET :graph/task/:id/events` — the change log, oldest first: `[{id, kind, field, from, to,
  actor, at}]`. `kind`: `created`, `field` (`name`, `description`, `status`, `priority`,
  `pr_url`, `reporter`, `users`, `tags`; the description is logged as changed, without its
  text), `blocker_added` / `blocker_removed` (`to` = the blocking task). Written by create, PUT
  (a diff of the task before and after, `events::diff`), claim and the edge endpoints; a new
  write path that changes a task must log too. Deleted with the task.
- `PUT :graph/layout` with `{positions: {<task id>: {x, y}}}` — saves canvas positions (returned
  as `Task.position`, `null` until placed) in one query; a task outside the graph → 404 and
  nothing saved. Not a task change: `updated_at` stays. The canvas saves the whole layout on
  every drag, placement and auto-layout.
- `POST :graph/connect_nodes/`, `disconnect_nodes/` with `{node_dependency, node_dependee}` —
  dependency blocks dependee; on the canvas the edge goes dependency → dependee
- Errors are `{message}` with 400/401/404/500; 409 when a new dependency would close a
  `DEPENDS_ON` cycle (the dependency graph is always a DAG).

## Gotchas

- **FalkorDB data** lives in the `meshwork_falkordb_data` volume with AOF on. Backup/restore:
  `scripts/backup-falkordb.sh`, `scripts/restore-falkordb.sh`, see
  [docs/operations.md](docs/operations.md). Never run `docker compose down -v`, and never turn
  AOF on for a volume that only has `dump.rdb`: Redis loads an empty dataset.
- **FalkorDB, not Neo4j.** Cypher is nearly the same, the driver is `falkordb` (Redis protocol).
  No multi-query transactions: each `query()` is atomic, a handler as a whole is not.
- **Reconnect.** The client holds one multiplexed socket (redis `ConnectionManager`), which
  reconnects only after a command fails on it. So every `/v0/` request first runs a read-only
  ping (`connection::ensure_connection_layer`) that is retried once on a connection error;
  the handler's own queries, writes included, are never retried — don't add retries there
  (a retried write can apply twice). While FalkorDB is down, requests answer 500 after ~10 s.
- **AOF load race.** FalkorDB accepts a TCP connection before AOF/RDB is in memory; GRAPH
  commands then fail with "Redis is loading the dataset in memory". Startup calls
  `connection::wait_until_ready` (up to 60 s) before `ensure_indexes`. Compose waits on a
  FalkorDB `redis-cli ping` healthcheck and restarts the backend on failure.
- Indexes on `Task.id`, `Graph.id`, `Space.id` (and actor/token lookups) are created at startup (`connection::ensure_indexes`,
  idempotent). A new label looked up by `id` needs its index added there.
- Query values only via `.with_param(s)`; never format values into a Cypher string.
- Handlers that run several queries validate first (graph/tasks exist), then write, so a
  rejected request leaves no partial state. Keep that order.
- `#![recursion_limit = "256"]` in `lib.rs` and `src/bin/meshwork-token.rs` is required: on
  recent rustc the falkordb async futures exceed the default limit.
- `npm ci` 404s → the global npm config may point at a corporate registry; the lockfile uses
  `registry.npmjs.org`, so pass `--registry=https://registry.npmjs.org`.
- Frontend: Svelte 5 runes (`$state`, `$props`), not Svelte 4 syntax. Tabs (prettier).

## Conventions

- **Work is tracked in Meshwork itself**, graph "Finish the Meshwork MVP": find, take and hand
  in tasks through the Meshwork MCP server following the
  [meshwork-tasks skill](.claude/skills/meshwork-tasks/SKILL.md). TODO.md is frozen.
- Branches: `main` is stable, `dev` is the integration branch. Each task gets a short branch
  from `dev` (`feat/…`, `fix/…`, `ci/…`, `docs/…`), merged into `dev` by PR after green CI.
  `dev` → `main` when a milestone (tags `m0`–`m4` in the graph) is complete.
- Commit messages: short, English, imperative (`Add …`, `Fix …`).
- AGENTS.md files are in English; CLAUDE.md imports the matching AGENTS.md. Product docs (MISSION, architecture, TODO, operations) are in Russian.
- Update docs/architecture.md on significant architecture changes.
