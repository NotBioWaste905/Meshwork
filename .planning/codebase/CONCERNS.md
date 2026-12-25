---
last_mapped_commit: 9912b98583ee71268bf60d8271d392faf7e5c740
last_mapped_at: 2026-12-10
---
# Codebase Concerns

**Analysis Date:** 2026-12-10

## Tech Debt

**Open API with identity bolted on afterwards:**
- Issue: `/v0/` requests without a bearer token are served as nobody (`Caller(None)`). A token is required only for `GET /v0/me`, `/v0/me/tokens`, claim, and comments. Creating and editing graphs, tasks, spaces, and actors, deleting tasks, saving layout, and merging actors do not check the caller. `meshwork/backend_rs/src/auth.rs` states that requiring a token is a separate step.
- Files: `meshwork/backend_rs/src/auth.rs`, `meshwork/backend_rs/src/lib.rs`
- Impact: The bearer scheme records who acted when a token is present, but it does not authorize. Spaces are documented as the future access boundary (`docs/architecture.md`) and are not enforced.
- Fix approach: Require a token on every mutating `/v0/` route (the same `require_actor` helper already used by token routes in `meshwork/backend_rs/src/lib.rs`). Then add per-space membership before treating spaces as tenants. Keep anonymous reads only if that is an explicit product decision.

**Handlers are several queries, and FalkorDB has no multi-query transaction:**
- Issue: Each `query()` is atomic; a handler is not. Create, edit, connect, comment, and merge run a sequence of queries. A failure after the first write leaves a partial row and returns 500. The project rule is "validate, then write" (`CLAUDE.md`), which prevents rejected requests from writing, and does not make a successful prefix roll back.
- Files: `meshwork/backend_rs/src/lib.rs` (`add_task`, `edit_task`, `connect_nodes`, `disconnect_nodes`, `add_comment`, `claim_task`, `create_graph`, `add_space`, `edit_graph`), `meshwork/backend_rs/src/db.rs` (`set_dependencies`, `set_users`, `set_reporter`, `merge_actor`)
- Impact: Retrying `add_task` after a mid-handler failure creates a second task (a new UUID each call). A failed `add_events` after `claim_task` leaves the task `IN_PROGRESS` while the client sees 500; the retry is 409. `merge_actor` documents that a partial merge can be repeated; intermediate states (assignments copied, tokens moved, source not yet deleted) are visible to other requests.
- Fix approach: Collapse each user-visible change into one Cypher statement (the claim query in `db::claim_task` is the pattern). Where one statement cannot express the change, make every step idempotent and return the stored task so the client can reconcile. Do not retry writes in the connection layer.

**Edge replacement deletes, then recreates:**
- Issue: `set_dependencies`, `set_users`, and `set_reporter` `DELETE` the existing edges in one query and `MERGE`/`CREATE` the new ones in a second.
- Files: `meshwork/backend_rs/src/db.rs` (`set_dependencies` around the `DELETE r` query, `set_users`, `set_reporter`)
- Impact: Between the two queries the task has no blockers and no assignees. A concurrent `claim_task` (one atomic query that requires `TODO`, zero open blockers, and no other assignee) can claim the task in that window. If the second query fails, the blockers or assignees are gone and the handler has already written properties in `edit_task`.
- Fix approach: Replace edges in the same query that writes the new set (`DELETE` the old relationship in a subquery, or `MERGE` the desired edges and delete the ones not in the parameter list, in one statement). Keep the cycle check in that same statement.

**Three hand-written copies of the API contract:**
- Issue: The HTTP contract lives in `meshwork/backend_rs/src/schemas.rs`, is mirrored by hand in `meshwork/mcp_rs/src/model.rs`, and again in `meshwork/frontend/webapp/src/lib/api.ts`. Nothing generates or diffs them. `createGraph` in `api.ts` types the response as `{ ID, name }` and drops `space`, which `CreateGraphResponse` returns.
- Files: `meshwork/backend_rs/src/schemas.rs`, `meshwork/mcp_rs/src/model.rs`, `meshwork/frontend/webapp/src/lib/api.ts`
- Impact: A field added on the backend compiles in Rust and is silently missing or mistyped in the MCP server and the UI.
- Fix approach: On every schema change, update all three files in the same change. Add a contract test that deserializes a backend response fixture into `mcp_rs::model` and a frontend type check against a shared fixture. Prefer one shared JSON Schema later; do not let the copies drift meanwhile.

**Stale architecture description and a stale canvas comment:**
- Issue: `docs/architecture.md` still describes the backend as moving to Rust and the board and table views as planned. Both views exist (`meshwork/frontend/webapp/src/routes/graph/[id]/board/+page.svelte`, `meshwork/frontend/webapp/src/routes/graph/[id]/table/+page.svelte`). `meshwork/frontend/webapp/src/routes/graph/[id]/+page.svelte` says "the backend does not store" node positions; `graphStore.saveLayout` persists them through `PUT /v0/:graph/layout`.
- Files: `docs/architecture.md`, `meshwork/frontend/webapp/src/routes/graph/[id]/+page.svelte`
- Impact: A later change can "fix" persistence that already exists, or plan a board that is already shipped.
- Fix approach: Update `docs/architecture.md` when the container diagram changes (the repo convention). Delete the module comment in `+page.svelte`; the session `savedPositions` map is only a tab cache on top of `Task.position`.

**Cypher fragments are built with `format!`:**
- Issue: Values go through `.with_param`. Query shape is still interpolated: property `SET` lists in `update_task_props` and `update_actor`, the label in `set_created_by`, and the optional `MATCH` in `add_events` and `list_tokens`.
- Files: `meshwork/backend_rs/src/db.rs`
- Impact: Safe today because every interpolated piece is a fixed `&str` chosen in code. A future change that interpolates a client string becomes an injection bug with no compiler help.
- Fix approach: Keep the rule "parameters for values, fixed strings for structure". When adding a field, extend the fixed `SET` fragment list; do not format a client-supplied key into the query.

**`#![recursion_limit = "256"]`:**
- Issue: `meshwork/backend_rs/src/lib.rs` raises the recursion limit because `falkordb` async futures blow the default 128 on current rustc.
- Files: `meshwork/backend_rs/src/lib.rs`
- Impact: A rustc upgrade or a deeper query future can fail the build until the limit is raised again. It is a standing workaround, not a local bug.
- Fix approach: Re-test the limit when bumping rustc or the `falkordb` crate. Do not add further nesting inside query futures if it can be split into a named async function.

## Known Bugs

**Dependency cycle check is not in the write:**
- Symptoms: Two concurrent connects can create a cycle the API claims to forbid (409). `ensure_no_cycle` runs `db::find_cycle`, then `db::connect` runs a separate `MERGE`.
- Files: `meshwork/backend_rs/src/lib.rs` (`connect_nodes`, `ensure_no_cycle`, `edit_task`), `meshwork/backend_rs/src/db.rs` (`find_cycle`, `connect`, `set_dependencies`)
- Trigger: Concurrent `POST /v0/:graph/connect_nodes/` (or a connect racing an `edit_task` that sets `depends_on`) where each check runs before either `MERGE` commits. A→B and B→A both see no path and both commit.
- Workaround: None at the API. Repair is a manual Cypher edit. The frontend `criticalPath` in `meshwork/frontend/webapp/src/lib/graphStore.svelte.ts` has a visiting-set guard so a cycle does not hang the canvas; the DAG invariant is still broken.

**Actor names are unique only by check-then-act:**
- Symptoms: Two concurrent `POST /v0/actors` with the same name can both pass `ensure_actor_name_free` and both `CREATE`. `resolve_actors` then builds a `BTreeMap` from name to id and keeps one of the duplicates with no error. Assignees and merge targets given by name bind to whichever row came back last.
- Files: `meshwork/backend_rs/src/db.rs` (`ensure_actor_name_free`, `create_actor`, `resolve_actors`), `meshwork/backend_rs/src/connection.rs` (index on `Actor.name` is not a uniqueness constraint)
- Trigger: Concurrent creates, or a rename racing a create, using the same name.
- Workaround: Resolve actors by id. Deduplicate by merging. There is no unique index to add in application code alone; the create must be a single query that `CREATE`s only when no other actor has that name or id.

**Layout save failure is silent:**
- Symptoms: Dragging a node or running auto-layout updates the canvas and the in-tab `savedPositions` map. If `PUT /v0/:graph/layout` fails, the user is not told. Another browser, or a reload after the tab cache is gone, shows the previous server layout.
- Files: `meshwork/frontend/webapp/src/lib/graphStore.svelte.ts` (`saveLayout`), `meshwork/frontend/webapp/src/routes/graph/[id]/+page.svelte` (`saveLayout`, `onNodeDragStop`, `autoLayout`)
- Trigger: Backend 500, FalkorDB down, or a 404 because a task id in the payload is not in the graph (the handler saves nothing if any id is missing).
- Workaround: Reload and see whether positions stuck. Surface `graphStore.error` from `saveLayout` the same way `updateTask` does.

**Claim or edit can succeed in the database and still return 500:**
- Symptoms: `claim_task` writes status and assignee in one query, then `add_events`. `add_task` creates the node, then dependencies, assignees, reporter, `CREATED_BY`, then events. `add_comment` inserts, then lists every comment to find the new id. Any later query error returns 500 after the earlier write.
- Files: `meshwork/backend_rs/src/lib.rs` (`claim_task`, `add_task`, `edit_task`, `add_comment`, `connect_nodes`, `disconnect_nodes`)
- Trigger: FalkorDB error, or the "vanished" `AppError::Internal` paths when a follow-up read cannot see the row just written.
- Workaround: Re-fetch the task before retrying a create. Do not retry `add_task` blindly.

**`/health` stays healthy while the database is down:**
- Symptoms: `GET /health` on the backend and the MCP server always returns `{status: healthy}`. A dead FalkorDB makes `/v0/` return 500 after the reconnect attempt (~10s, per the connection layer) and does not fail the process. Compose restarts the backend only on process failure (`restart: on-failure` in `compose.yaml`).
- Files: `meshwork/backend_rs/src/lib.rs` (`health`), `meshwork/mcp_rs/src/lib.rs`, `meshwork/backend_rs/src/connection.rs`, `compose.yaml`
- Trigger: FalkorDB stopped, loading, or the single socket stuck.
- Workaround: Probe `GET /v0/graphs` (or a dedicated ready endpoint that runs the same ping as `ensure_connection`). Do not use `/health` as a readiness check.

## Security Considerations

**Any client that can reach port 8000 can destroy or take over actors:**
- Risk: `DELETE /v0/actors/:id?unassign=true` deletes the actor and every `(:Token)-[:OF]->` it (`db::delete_actor`). `POST /v0/actors/:id/merge` with `{into}` moves that actor's tokens onto the target (`db::merge_actor`). A caller who already holds any token merges their own actor into another and that same secret now resolves as the target. No handler checks that the caller is the actor being merged or deleted. Task delete, graph rename, space move, and layout writes are also unauthenticated.
- Files: `meshwork/backend_rs/src/lib.rs` (`delete_actor`, `merge_actor`, `delete_task`, `edit_graph`, `edit_actor`, `add_actor`), `meshwork/backend_rs/src/db.rs` (`delete_actor`, `merge_actor`), `compose.yaml` (backend published as `8000:8000`)
- Current mitigation: Token secrets are not stored (SHA-256 only) and the first token is issued only by `meshwork-token`, not by an anonymous HTTP mint. MCP `/mcp` does require a bearer token (`meshwork/mcp_rs/src/auth.rs`) and compose binds it to `127.0.0.1:8080`. That does not protect the backend port. Unknown tokens are 401; missing tokens are not.
- Recommendations: Require `require_actor` on every mutation. Allow merge and delete only for the caller (or a future admin). Until then, do not publish `:8000` beyond localhost. Treat "spaces are the tenant boundary" as unimplemented.

**FalkorDB is published without authentication:**
- Risk: `compose.yaml` publishes Redis protocol `6379:6379` and the FalkorDB browser `3001:3000`. `REDIS_ARGS` sets AOF and does not set `requirepass`. Anyone who can open those ports can `GRAPH.QUERY` the `meshwork` graph, rewrite tasks, or insert a `(:Token {hash})-[:OF]->(:Actor)` for a hash they chose and then call the API as that actor.
- Files: `compose.yaml`, `docs/operations.md`
- Current mitigation: This is the development compose file. Token hashes are not reversible (244 bits, `meshwork/backend_rs/src/auth.rs`). The database file is the credential store.
- Recommendations: Keep `6379` and `3001` on localhost, or do not publish them. For any shared or deployed stack, set a Redis password and pass it through `FALKORDB_URL`. Do not put that password in git.

**Browser token in `localStorage`:**
- Risk: The actor token is stored under `meshwork.token` and sent as `Authorization: Bearer` (`meshwork/frontend/webapp/src/lib/session.svelte.ts`, `meshwork/frontend/webapp/src/lib/api.ts`). Any XSS that can run script can read it. There is no Content-Security-Policy (no `hooks.server` in the webapp).
- Files: `meshwork/frontend/webapp/src/lib/session.svelte.ts`, `meshwork/frontend/webapp/src/lib/components/Markdown.svelte`
- Current mitigation: Task descriptions and comments are rendered with `marked` and passed through DOMPurify before `{@html}`. Links get `rel="noopener noreferrer"`. The server render does not emit HTML; it prints the source as text. `pr_url` is restricted to `http://` or `https://` in `validate_pr_url` (`meshwork/backend_rs/src/lib.rs`) and rendered with `rel="noopener noreferrer"`.
- Recommendations: Keep every `{@html}` path on the DOMPurify hook in `Markdown.svelte`. Add a CSP that disallows inline script when the app is served for real use. Do not put the token in a cookie unless CSRF is handled; bearer-from-storage is the right shape once XSS is contained.

**`CORS_ALLOW_ORIGINS=*` is implemented:**
- Risk: `cors_layer` uses `allow_origin(Any)` plus `allow_methods(Any)` and `allow_headers(Any)` when the env value is `*`. The default in `meshwork/backend_rs/src/main.rs` is `http://localhost:3000,http://localhost:5173`. A bad origin string is dropped by `filter_map` with no log, which can silently allow a subset of the configured list.
- Files: `meshwork/backend_rs/src/lib.rs` (`cors_layer`), `meshwork/backend_rs/src/main.rs`
- Current mitigation: Compose sets the two local origins explicitly. The API does not use cookies, so a browser on another origin still needs the token. The open (no-token) mutations do not need CORS; `curl` is enough.
- Recommendations: Do not set `*` on a reachable backend. Log origins that fail `HeaderValue::parse`. Closing the anonymous mutations matters more than CORS.

**`AppError::Internal` returns its message to the client:**
- Risk: Database errors are replaced with `"Database error occurred"` and logged server-side. `AppError::Internal` is returned as the JSON `message`, including strings like `Bad status '…' in DB` from `row_to_task`.
- Files: `meshwork/backend_rs/src/error.rs`, `meshwork/backend_rs/src/db.rs` (`row_to_task`, event parsing)
- Current mitigation: Those messages are about stored data shape, not secrets. Token hashes are not included.
- Recommendations: Log the detail and return a fixed message, matching `AppError::Database`.

**No rate limit and no explicit body cap beyond the framework default:**
- Risk: Anonymous clients can create graphs, actors, tasks, and comments (comments cap at 20_000 characters; task `name`, `description`, and `tags` have no length check). Axum's default body limit applies; the app does not set `DefaultBodyLimit`. One slow query blocks the only database socket (see Performance).
- Files: `meshwork/backend_rs/src/lib.rs` (`MAX_COMMENT_CHARS`, `MAX_TOKEN_LABEL_CHARS` only), `meshwork/backend_rs/src/schemas.rs`
- Current mitigation: Comment and token-label caps. `pr_url` must be empty or `http(s)`.
- Recommendations: Cap `name`, `description`, and `tags` the same way as comments. Reject oversized JSON explicitly. Rate-limit writes once the API is reachable off-localhost.

**`.env.example` is present; do not commit real env files:**
- `meshwork/frontend/webapp/.env.example` exists for frontend configuration. Do not read or commit `.env` files. Tokens are issued by `meshwork-token` and stored as hashes.

## Performance Bottlenecks

**One multiplexed socket for the whole API:**
- Problem: `connect` sets `with_num_connections(NonZeroU8::MIN)` so the per-request ping and the handler queries share one Redis connection.
- Files: `meshwork/backend_rs/src/connection.rs`
- Cause: Intentional. The `ConnectionManager` reconnects only after a command fails, so the ping must use the same socket the write will use. Redis runs one command at a time on that connection. A long `DEPENDS_ON*1..` traversal or a large `get_all_tasks` stalls every other `/v0/` request.
- Improvement path: Keep the "do not retry writes" rule. If you add connections, pin each request to one connection for both the ping and the handler, or accept that a failed ping and the following write might not be the same socket. Do not add a second client that skips the ping.

**Ready tasks and claim errors load the whole graph:**
- Problem: `GET /v0/:graph/ready_tasks` calls `get_all_tasks` and filters in `frontier::ready_tasks`. The claim 409 path calls `get_all_tasks` again only to name open blockers.
- Files: `meshwork/backend_rs/src/lib.rs` (`get_ready_tasks`, `claim_task`), `meshwork/backend_rs/src/frontier.rs`, `meshwork/backend_rs/src/db.rs` (`get_all_tasks`)
- Cause: Frontier logic is pure Rust over the full `Vec<Task>`, which is easy to test and repeats the work the UI already does in `graphStore.ready`.
- Improvement path: Compute the frontier in Cypher (status `TODO`, no outgoing `DEPENDS_ON` to a non-`DONE` task, order by priority) and return that list. For the 409 message, query only the open dependency names.

**`TASK_RETURN` multiplies optional matches:**
- Problem: `get_all_tasks` and `get_task` optional-match dependencies, assignees, reporter, and creator, then `collect(DISTINCT …)`. The intermediate row count is the product of those degrees before aggregation.
- Files: `meshwork/backend_rs/src/db.rs` (`TASK_RETURN`, `get_all_tasks`)
- Cause: One `RETURN` row per task is correct; the engine still builds the product.
- Improvement path: Pattern-comprehensions or separate `CALL` subqueries that `collect` each list on its own, so a task with many blockers and assignees does not cross-join them.

**Unbounded variable-length path:**
- Problem: `find_cycle` uses `[:DEPENDS_ON*1..]` with no upper bound.
- Files: `meshwork/backend_rs/src/db.rs` (`find_cycle`)
- Cause: Cycle detection walks every path from each new dependency to the dependee.
- Improvement path: Put the check in the write query and cap the depth at a documented maximum, or maintain a topological order. A deep or cyclic graph (if one is ever stored) makes this the query that blocks the single socket.

**The UI polls the full task list:**
- Problem: While a graph is open, `liveRefresh` every 12s calls `getGraph`, `getAllTasks`, and `listActors` (actors are global). The graph list and actor list poll the same way. Hidden tabs stop. Layout drags also `PUT` every node's position, not the node that moved.
- Files: `meshwork/frontend/webapp/src/lib/liveRefresh.ts` (`POLL_INTERVAL_MS`), `meshwork/frontend/webapp/src/routes/graph/[id]/+layout.svelte`, `meshwork/frontend/webapp/src/lib/graphStore.svelte.ts` (`refresh`), `meshwork/frontend/webapp/src/routes/graph/[id]/+page.svelte` (`saveLayout`)
- Cause: There is no push channel. `mergeById` avoids re-rendering when nothing changed, and the HTTP and Cypher work still runs. The full-position write is deliberate so a partial save does not drop unsaved nodes.
- Improvement path: Poll `updated_at` (already on the graph) and skip `all_tasks` when it is unchanged. Send the full layout on drag-end only if a cheaper "changed ids" payload cannot be made correct. Do not poll `listActors` from every graph tab unless the assignee picker is open.

**Finding a new comment or token scans the whole list:**
- Problem: After insert, `add_comment` calls `list_comments` and searches for the id. `issue_own_token` lists the actor's tokens to build the response.
- Files: `meshwork/backend_rs/src/lib.rs` (`add_comment`, `issue_own_token`), `meshwork/backend_rs/src/db.rs` (`list_comments`, `list_tokens`)
- Cause: The write query does not `RETURN` the created row.
- Improvement path: `RETURN` the new comment or token info from the `CREATE` query.

## Fragile Areas

**`meshwork/backend_rs/src/db.rs` is the only query module:**
- Files: `meshwork/backend_rs/src/db.rs` (also the shared `TASK_RETURN` / `ACTOR_RETURN` fragments)
- Why fragile: Every read and write is Cypher in this file. A change to `TASK_RETURN` changes every task response. Several writes match `(:Task {id})` without the graph id (`update_task_props`, `set_dependencies`, `set_users`, `delete_task`, `touch_task`). That is safe only while task ids are server-generated UUIDs and globally unique. `claim_task` does scope the match with `-[:PART_OF]->(:Graph {id})`.
- Safe modification: Validate graph membership in the handler first (existing order). Put the graph id in the write `MATCH` when you touch a query. Add an integration test in `meshwork/backend_rs/tests/api.rs` for the route you change. Do not string-format user input into the query.
- Test coverage: HTTP coverage is broad and `#[ignore]`d unless FalkorDB is up. There is no test that two writes interleave.

**`graphStore` epoch and hold:**
- Files: `meshwork/frontend/webapp/src/lib/graphStore.svelte.ts`, `meshwork/frontend/webapp/src/routes/graph/[id]/+page.svelte` (the rebuild `$effect` and `hold()` while dragging or the context menu is open)
- Why fragile: Background refresh is dropped when `epoch` changes or a hold is set, so a poll cannot overwrite an in-flight edit or a drag. The canvas rebuild effect must read `graphId` and `tasks` together; a separate reset effect used to wipe nodes when returning from Board. `connect` updates `depends_on` locally and does not refresh `updated_at`.
- Safe modification: Change refresh and the canvas effect together. After a local edge edit, either apply the server task or call `load`. Run the graph, board, and table screens; they share this store.
- Test coverage: None. No frontend test runner is configured.

**Startup migration:**
- Files: `meshwork/backend_rs/src/connection.rs` (`migrate`), `meshwork/backend_rs/src/db.rs` (`migrate_users_to_actors`, `migrate_graphs_to_default_space`)
- Why fragile: Migrations run on every process start and must stay idempotent. They are the only place old `:User` nodes and graphs without a space are repaired. A non-idempotent step double-applies on the next boot.
- Safe modification: Add the next migration beside these two, make each step match only rows that still need it, and extend the migration test in `meshwork/backend_rs/tests/api.rs`.
- Test coverage: The user-to-actor and default-space migrations have integration tests. There is no automated check that a second boot is a no-op beyond those tests calling `migrate` twice.

**Integration tests clean up only on the success path:**
- Files: `meshwork/backend_rs/tests/api.rs` (`TestApp::cleanup` calls `graph.delete()`; each test calls it at the end)
- Why fragile: An assertion failure returns before `cleanup`. The throwaway `test_<uuid>` graph stays in the same FalkorDB instance as development data (a different graph key, not the `meshwork` graph). There is no `Drop` impl.
- Safe modification: Delete the graph in a `Drop` (or `tokio::spawn` guard) as well as at the end of the test. Do not point tests at `FALKORDB_GRAPH=meshwork`.
- Test coverage: The tests themselves are the coverage; the leak is in the harness.

**Canvas positions: three sources:**
- Files: `meshwork/frontend/webapp/src/routes/graph/[id]/+page.svelte` (`rebuild`: on-screen nodes, then `savedPositions`, then `task.position`, then dagre)
- Why fragile: The first non-empty source wins. A failed save still fills `savedPositions`, so the tab keeps showing positions the server does not have. Auto-layout writes every node.
- Safe modification: Treat `task.position` as the source of truth after a successful save. If `saveLayout` fails, set `graphStore.error` and do not pretend the tab cache is durable.
- Test coverage: None.

## Scaling Limits

**One FalkorDB graph key for every space:**
- Current capacity: All spaces, graphs, tasks, actors, tokens, comments, and events live in the single FalkorDB graph named by `FALKORDB_GRAPH` (default `meshwork`). Graph ids are globally unique, so routes omit the space. Actors are global, not per space.
- Limit: Memory is the FalkorDB process (the whole graph is in RAM; AOF is the durability log). A query that forgets a graph id filter scans every tenant. There is no pagination on `all_tasks`, `list_graphs`, `list_actors`, `list_events`, or `list_comments`.
- Scaling path: Keep filtering by `graph_id` inside Cypher, not after a full scan. Add limits before a graph is large enough to poll every 12s. Splitting databases per space is a later step; the API does not have the access checks that would make that split meaningful.

**Durability window:**
- Current capacity: AOF `appendfsync everysec` in `compose.yaml`. A crash can lose about one second of writes (`docs/operations.md`). Backups are manual: `scripts/backup-falkordb.sh` (BGSAVE, keep 14 by default).
- Limit: `docker compose down -v` deletes the `meshwork_falkordb_data` volume. Turning AOF on for a volume that only has `dump.rdb` loads an empty dataset (documented in `docs/operations.md`).
- Scaling path: Run the backup script on a schedule outside the repo. Do not use `down -v`. Follow the AOF enable steps in `docs/operations.md` before changing `REDIS_ARGS` on an existing volume.

**No graph delete:**
- Current capacity: Tasks can be deleted (`delete_task`). Spaces can be deleted only when empty and never the default space. There is no route that deletes a graph.
- Limit: Graphs and their tasks accumulate for the life of the volume. The only removal path is Cypher or a volume restore.
- Scaling path: Add a delete-graph operation that detaches the graph's tasks, comments, and events in one query, and test that other graphs are untouched. Do not add it as a loop of `delete_task` calls.

## Dependencies at Risk

**Two axum majors:**
- Risk: `meshwork/backend_rs/Cargo.toml` depends on axum 0.6 and tower 0.4. `meshwork/mcp_rs/Cargo.toml` depends on axum 0.8.9 because `rmcp` 3 needs it. `meshwork/mcp_rs/CLAUDE.md` says the MCP server is a separate crate for that reason. Axum 0.6 is not the line receiving new releases.
- Impact: Security fixes and API changes on axum 0.8 do not apply to the backend. The two servers cannot share a router. `hyper` 0.14 is a backend dev-dependency for the tests.
- Migration plan: Upgrade `backend_rs` to axum 0.8 (or whatever `rmcp` requires at the time) in one change: `Router`, `Server::bind` in `meshwork/backend_rs/src/main.rs`, middleware `Next<B>`, and the CORS layer. Keep the MCP crate thin over HTTP until that lands. Do not fork a second copy of the handlers into `mcp_rs`.

**`falkordb` crate and the pinned server image:**
- Risk: The backend uses `falkordb` 0.9 with the tokio feature. The server image is `falkordb/falkordb:v4.22.2` in both `compose.yaml` and `.github/workflows/ci.yml`. Those two pins must stay equal.
- Impact: A driver bump that speaks a newer GRAPH dialect, or an image bump in only one file, makes CI pass against a server production does not run (or the reverse).
- Migration plan: Change the image in both files together and re-run `cargo test -- --include-ignored`. Re-check `connection::ensure_indexes` syntax and the `*1..` cycle query against the new server.

**Frontend packages with no test runner, plus an unused `d3`:**
- Risk: `meshwork/frontend/webapp/package.json` depends on `d3` and no source file imports it. `tailwindcss` is listed under both `dependencies` (`^4.1.8`) and `devDependencies` (`^4.0.0`). `lightningcss` is a direct dependency. There is no Vitest, Playwright, or Testing Library script; CI runs `npm run check`, `lint`, and `build` only (`.github/workflows/ci.yml`).
- Impact: `d3` is install weight. The duplicate Tailwind range is resolved by the lockfile and is confusing when bumping. UI regressions are not caught by CI.
- Migration plan: Remove `d3` if a fresh install and `npm run build` still pass. Keep a single `tailwindcss` entry. Add tests only for logic that has already broken (`mergeById`, `criticalPath`, the canvas rebuild), not a blanket UI harness.

**Rust edition split:**
- Risk: `backend_rs` is edition 2021; `mcp_rs` is edition 2024.
- Impact: Low. They are separate crates. Copy-paste between them can fail to compile.
- Migration plan: Leave them split until a backend edition bump is done for its own sake.

## Missing Critical Features

**Authorization and per-space access:**
- Problem: Identity exists (actors, hashed tokens, `CREATED_BY`, event `BY`). Authorization does not. Spaces have CRUD and are not an access check.
- Blocks: More than one tenant on one deployment. Safe exposure of port 8000. Honest audit (anonymous edits are stored with no actor).

**Closing a task is not verified:**
- Problem: `edit_task` accepts `status: DONE` with no check that `pr_url` is set, that a reviewer approved, or that blockers are `DONE`. `pr_url` is an optional `http(s)` string. `docs/architecture.md` still lists artifact verification and a VCS integration as target, not as code.
- Blocks: Treating `DONE` as "reviewed". The UI and MCP copy can say to use `REVIEW` then `DONE`; the server will not enforce it.

**No delete for graphs, comments, or events:**
- Problem: Comments have create and list only. Events are append-only (appropriate for a log) and are removed only when the task is deleted. Graphs cannot be deleted through the API.
- Blocks: Removing a mistaken comment, retiring a graph, and bounding database growth without a volume restore.

**No push updates:**
- Problem: Other clients (another browser, an agent through MCP) show up on the next 12s poll, or when the tab becomes visible.
- Blocks: A reliable multi-user canvas. Polling is the current design; it is a scaling limit, not a broken feature.

**Observability beyond logs:**
- Problem: `tracing` / `tracing-subscriber` on the backend and MCP. No metrics, no error tracker, no request id. `docs/architecture.md` defers Loki/Grafana to after the MVP. `/health` does not report database readiness.
- Blocks: Knowing that the single socket is stuck, or that 500s climbed, without reading container logs.

## Test Coverage Gaps

**Frontend has no automated tests:**
- What's not tested: `graphStore` refresh/hold/epoch, `mergeById` and `sameValue` in `meshwork/frontend/webapp/src/lib/liveRefresh.ts`, `criticalPath` and `describeRelations` in `graphStore.svelte.ts`, canvas rebuild and layout save, markdown sanitization, session token expiry.
- Files: `meshwork/frontend/webapp/src/lib/graphStore.svelte.ts`, `meshwork/frontend/webapp/src/lib/liveRefresh.ts`, `meshwork/frontend/webapp/src/lib/components/Markdown.svelte`, `meshwork/frontend/webapp/src/routes/graph/[id]/+page.svelte`
- Risk: The canvas blank-on-return bug is the kind of regression CI cannot see. `npm run check` and `eslint` do not execute this logic.
- Priority: High for `mergeById`, `criticalPath`, and the refresh epoch. Medium for component markup.

**No concurrency tests:**
- What's not tested: Two claims, connect versus connect, claim versus `set_dependencies`, duplicate actor names, merge of tokens.
- Files: `meshwork/backend_rs/src/db.rs`, `meshwork/backend_rs/tests/api.rs`
- Risk: The cycle and edge-replace races stay green forever. Claim itself is one query and has HTTP tests for the sequential 409 cases only.
- Priority: High for cycle-on-concurrent-connect and claim-during-dependency-replace. Medium for actor name races.

**MCP is not tested against the backend:**
- What's not tested: `meshwork/mcp_rs/src/tools.rs` and `meshwork/mcp_rs/src/backend.rs`. Unit tests cover `graph.rs`, `view.rs`, token parsing in `auth.rs`, and JSON fixtures in `model.rs`. CI runs `cargo test` with no backend and no FalkorDB.
- Files: `meshwork/mcp_rs/src/tools.rs`, `meshwork/mcp_rs/src/backend.rs`, `.github/workflows/ci.yml`
- Risk: A schema drift (`model.rs` vs `schemas.rs`) or a wrong path shows up only when an agent calls the tool.
- Priority: Medium. A fixture-based deserialize test shared with the backend responses would catch drift without standing up MCP.

**Backend unit tests skip the query layer:**
- What's not tested: Cypher in `db.rs`. Unit tests cover `frontier.rs`, `events.rs` diff, token shape in `auth.rs`, and the loading-error string in `connection.rs`. Everything else is the ignored integration suite.
- Files: `meshwork/backend_rs/src/db.rs`, `meshwork/backend_rs/tests/api.rs`
- Risk: `cargo test` with no flags reports success and does not run the suite (`#[ignore = "needs FalkorDB"]`). CI does pass `--include-ignored`. A laptop run can look green and skip every HTTP test.
- Priority: Medium. Keep CI on `--include-ignored`. When adding a route, add the integration test in the same change; a pure function belongs next to `frontier.rs`, not only in `api.rs`.

**Query-string and partial-failure paths:**
- What's not tested: Handler behavior when the second query fails (dependencies already deleted, event missing after claim). CORS `*` and invalid origin entries. Readiness of `/health`.
- Files: `meshwork/backend_rs/src/lib.rs`, `meshwork/backend_rs/src/error.rs`
- Risk: Partial writes stay implicit. Callers learn them as "sometimes 500, data changed".
- Priority: Medium. A test that can fail the second query is hard without a fake graph; collapsing to one query removes the case instead of testing it.

---

*Concerns audit: 2026-12-10*
