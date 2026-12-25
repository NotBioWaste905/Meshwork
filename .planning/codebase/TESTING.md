---
last_mapped_commit: 9912b98583ee71268bf60d8271d392faf7e5c740
last_mapped_at: 2026-12-10
---
# Testing Patterns

**Analysis Date:** 2026-12-10

Tests exist for the two Rust crates. The SvelteKit app has typecheck, lint, and a production build in CI, and no test runner. Match that split: put behaviour that must not regress in a Rust `#[test]`, and do not invent a frontend test stack for a one-off.

## Test Framework

**Runner:**

- Rust built-in tests (`cargo test`) on edition 2021 (`meshwork/backend_rs`) and edition 2024 (`meshwork/mcp_rs`). Async tests use `#[tokio::test]` from `tokio` with the `full` feature (already on both crates). No `rstest`, `insta`, `proptest`, `mockall`, or `wiremock`.
- Backend integration tests are `#[ignore]`d so `cargo test` without a database stays green. CI passes `--include-ignored` and provides FalkorDB. See `.github/workflows/ci.yml` (`falkordb/falkordb:v4.22.2`, the same tag as `compose.yaml`).
- Frontend: no Vitest, Jest, Playwright, or Testing Library. `meshwork/frontend/webapp/package.json` scripts are `dev`, `build`, `preview`, `check`, `check:watch`, `format`, `lint`. There is no `test` script.

**Assertion library:**

- Rust `assert!`, `assert_eq!`, `assert_ne!`. Pass the response body as the assertion message when a status is wrong: `assert_eq!(status, StatusCode::CREATED, "{body}")`.
- JSON equality goes through `serde_json::json!` and `serde_json::to_value` / `from_value`, not string matching, except when the test is about a substring of `message` (`contains("someone else")` in `tests/api.rs`).

**Run commands:**

```bash
# Backend unit tests only (frontier, events, auth, connection). No database.
cd meshwork/backend_rs && cargo test

# Backend unit + HTTP tests. Needs FalkorDB on localhost:6379
# (docker compose up -d falkordb). CI uses the same flag.
cd meshwork/backend_rs && cargo test -- --include-ignored

# One integration test:
cd meshwork/backend_rs && cargo test -- --ignored claim_task_is_atomic

# MCP unit tests (no network).
cd meshwork/mcp_rs && cargo test

# Frontend gate (what CI runs). This is not a test suite.
cd meshwork/frontend/webapp && npm run check && npm run lint && npm run build

# Both crates, the local pre-push bar:
cd meshwork/backend_rs && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test -- --include-ignored
cd meshwork/mcp_rs && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
```

`FALKORDB_URL` defaults to `falkor://localhost:6379` inside `tests/api.rs` (`falkordb_url`). Override it when FalkorDB is not on that port. There is no watch mode and no coverage command.

## Test File Organization

**Location:**

- Unit tests sit in the source file, inside `#[cfg(test)] mod tests` at the bottom. `use super::*;`.
- HTTP tests are one integration crate: `meshwork/backend_rs/tests/api.rs` (~2200 lines). It is the only file under `backend_rs/tests/` and the only `tests/*.rs` in the repo. It links `backend_rs` as a library (`app`, `auth`, `connection`, `cors_layer`, `schemas`, `AppState`).
- MCP has no `tests/` directory and no test that binds a socket. Tool routing, `backend.rs`, and `auth::require_actor` are untested beyond `bearer()`.

**Naming:**

- Integration tests: one `async fn` per behaviour, `snake_case`, `#[tokio::test]` + `#[ignore = "needs FalkorDB"]`. The ignore string is the reason, not a feature flag.
- Unit tests: `#[test] fn behaviour_under_test`. Group them in `mod tests`. Do not split a second file until `api.rs`'s helper (`TestApp`) is the wrong place — a new HTTP case belongs in `api.rs`.

**Structure:**

```
meshwork/backend_rs/
├── src/
│   ├── frontier.rs    # #[cfg(test)] mod tests — ready_tasks
│   ├── events.rs      # diff: unchanged vs each field
│   ├── auth.rs        # token shape and hash
│   └── connection.rs  # looks_like_loading
└── tests/
    └── api.rs         # TestApp + every /v0 route

meshwork/mcp_rs/src/
├── graph.rs           # ready_tasks, dependents
├── view.rs            # Brief, Neighbor JSON
├── model.rs           # serde against backend samples
└── auth.rs            # bearer() parsing
```

Current integration cases in `meshwork/backend_rs/tests/api.rs` (all ignored, all `TestApp`):

| Test | What it locks |
|---|---|
| `create_task_with_minimal_body` | `POST task/add/` with only `name`; defaults `TODO`, empty lists |
| `full_task_roundtrip` | deps, tags, assignee id, `GET` task |
| `edit_task_partial_and_whole` | partial PUT, whole-task PUT, name-as-assignee, self-dep and blank name → 400 |
| `priority_and_pr_url` | default `NORMAL` / `""`, HIGH + https URL, bad URL → 400 |
| `connect_disconnect_and_delete` | edges and delete |
| `not_found_and_bad_requests` | 404 and 400 shapes |
| `cors_allows_frontend_origin` | `cors_layer("http://localhost:3000")` |
| `dependency_cycles_are_rejected` | 409, graph stays a DAG |
| `ready_tasks_follow_dependencies` | `GET ready_tasks`, including `unassigned_only` |
| `recovers_after_connection_loss` | ping retry; a write after a drop applies once |
| `ensure_indexes_is_idempotent` | second `ensure_indexes` is ok |
| `graph_metadata_and_listing` | names, counters, list order |
| `actors_crud` | create, rename, kind, duplicate name |
| `assignees_must_be_actors` | unknown user → 404, nothing written |
| `actors_delete_and_merge` | 409 while assigned, `unassign`, merge |
| `bearer_tokens_identify_actors` | `mw_` token, 401 on garbage, anonymous still works |
| `task_reporter` | default caller, set, clear with `""` |
| `claim_task_is_atomic` | 401, 409 reasons, winner of two claims |
| `free_text_users_migrate_to_actors` | `connection::migrate` idempotent |
| `task_comments` | auth, blank, order, delete-with-task |
| `own_tokens_self_service` | `/v0/me/tokens` only for the caller |
| `timestamps_and_creators` | `created_at` / `updated_at` / `created_by` |
| `layout_positions_persist` | `PUT layout` does not bump `updated_at` |
| `change_log_events` | kinds, description redaction, delete drops events |
| `spaces_hold_graphs` | space CRUD, default space, move |
| `graphs_migrate_into_default_space` | graphs without a space |

A new endpoint needs a case in this table's file, not a new crate. A new pure function needs `mod tests` in its own file.

## Test Structure

**Suite organization:**

Unit tests build the smallest value that hits the branch, then assert the output. No fixture crate.

```rust
// meshwork/backend_rs/src/frontier.rs
#[cfg(test)]
mod tests {
    use super::*;
    use crate::schemas::Priority;

    fn task(id: &str, status: Status, deps: &[&str], users: &[&str]) -> Task { /* ... */ }

    #[test]
    fn requires_todo_and_done_dependencies() {
        let tasks = vec![
            task("a", Status::Done, &[], &[]),
            task("b", Status::Todo, &["a"], &[]),
            task("c", Status::Todo, &["b"], &[]),
        ];
        assert_eq!(ids(ready_tasks(tasks, false)), vec!["b"]);
    }
}
```

MCP `graph.rs` uses the same factory shape (`fn task(...)`, `fn ids(...)`) against `crate::model::Task`. Copy that shape. Do not `include!` a shared factory across crates; the two `Task` types are separate.

Integration tests are arrange / act / assert against `TestApp`, and they always `cleanup().await` on the way out:

```rust
#[tokio::test]
#[ignore = "needs FalkorDB"]
async fn create_task_with_minimal_body() {
    let app = TestApp::new().await;
    let graph_id = app.create_graph().await;

    let task = app.add_task(&graph_id, json!({ "name": "New Task" })).await;
    assert_eq!(task.name, "New Task");
    assert_eq!(serde_json::to_value(task.status).unwrap(), json!("TODO"));
    assert_eq!(app.all_tasks(&graph_id).await, vec![task]);

    app.cleanup().await;
}
```

**Patterns:**

- **Setup.** `TestApp::new` connects with `connection::connect`, selects `test_<uuid-simple>` via `uuid::Uuid::new_v4()`, runs `connection::ensure_indexes`, and builds `app(state, cors_layer("http://localhost:3000"))`. Each test gets its own FalkorDB graph inside the shared server. Do not point a test at the `meshwork` graph.
- **Teardown.** `TestApp::cleanup` calls `self.graph.delete()` and ignores the error (`let _ = ...`). Call it at the end of every test, including early-failure paths you care about. It is not a `Drop`: a panic before `cleanup` leaks a `test_*` graph. That is acceptable; do not add a global sweeper.
- **Assertion.** Prefer `assert_eq!` on decoded `Task` / `Actor` / `json!` values. Decode with `serde_json::from_value::<Task>(body).unwrap()` so a contract drift fails in the test, not in production. For status enums compare the serde form (`json!("TODO")`, `json!("IN_PROGRESS")`) because that is the wire.
- **Auth cases.** Issue a real token with `auth::issue_token(&mut app.graph, "ann", "").await` and pass it to `call_as(Some(&token), ...)`. Do not hardcode `mw_` strings except in the pure `bearer` / `hash_token` unit tests.
- **Direct database checks** (orphan events, leftover `User` nodes) run Cypher on `app.graph` from the test. Keep those queries in the test, not in `db.rs`, unless production needs them. `count()` near the bottom of `api.rs` is the helper.

`TestApp` is the HTTP harness. Use it; do not `reqwest` against a running server.

```rust
struct TestApp {
    router: Router,
    graph: AsyncGraph,
}

impl TestApp {
    async fn call(&self, method: Method, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
        self.call_as(None, method, uri, body).await
    }

    async fn call_as(
        &self,
        token: Option<&str>,
        method: Method,
        uri: &str,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        // tower::ServiceExt::oneshot on a cloned Router.
        // Authorization: Bearer <token> when token is Some.
        // Empty body when body is None; JSON otherwise.
    }
}
```

Helpers on `TestApp` that already assert success: `create_graph` (expects 200 and returns `body["ID"]`), `add_task` (expects 201, returns `Task`), `add_actor` (expects 201, returns `Actor`), `all_tasks` (expects 200). A test for a failure status calls `call` / `call_as` itself and asserts the status. Do not loosen those helpers to return `Result`.

`recovers_after_connection_loss` is the exception to "no extra infrastructure": `CuttableProxy` in the same file binds `127.0.0.1:0`, proxies bytes to FalkorDB, and `cut()` aborts the accepted sockets. Use that only to test reconnect behaviour. New tests use `TestApp::new`, not the proxy.

Dev-dependencies of `backend_rs` are `hyper` 0.14 (body bytes) and `tower` with `util` (`oneshot`). Do not add a second HTTP stack.

## Mocking

**Framework:** none. Do not add `mockall` or a fake FalkorDB for a query you can run against the service container.

**Patterns:**

```rust
// Pure function: construct the struct, call it, compare. No mock.
let with = |id, priority| Task {
    priority,
    ..task(id, Status::Todo, &[], &[])
};
assert_eq!(ids(ready_tasks(tasks, false)), vec!["c", "b", "d", "a"]);
```

```rust
// I/O: real FalkorDB, throwaway graph, in-process Router.
let app = TestApp::new().await;
let (status, body) = app
    .call(Method::PUT, &uri, Some(json!({ "status": "REVIEW" })))
    .await;
assert_eq!(status, StatusCode::OK, "{body}");
```

Serde tests in `mcp_rs/src/model.rs` and `view.rs` lock the backend JSON with a string literal or `json!`. When `schemas.rs` changes, update the literal. That is the contract test the MCP crate has.

**What to mock:**

- Nothing on the backend. Time is FalkorDB `timestamp()`; tests assert ordering (`updated_at > created_at`) or `> 0`, not a fixed clock.
- Nothing on the MCP unit tests. They do not call `reqwest`.

**What NOT to mock:**

- FalkorDB in `tests/api.rs`. The bugs these tests catch (Cypher, indexes, the AOF-load error string, claim races, cycle detection) only show up on a real graph.
- `AppError::into_response`. Assert the HTTP status and `body["message"]` through `TestApp::call` instead of calling `into_response` directly.
- Svelte components. There is no jsdom harness. Cover a rule by moving it to a pure function (`ready` logic already has a Rust twin in `frontier.rs`; display rules in `activity.ts` / `time.ts` / `prLabel` have no tests — add a Rust or, if you introduce a runner, a colocated test, but do not add a runner only for one function).

## Fixtures and Factories

**Test data:**

Local factories, not files. `frontier.rs`, `events.rs`, and `mcp_rs/src/graph.rs` / `view.rs` each define `fn task(...) -> Task` that fills the required fields and lets the test override with struct update (`..task()`).

```rust
fn task(id: &str, status: Status, deps: &[&str], users: &[&str]) -> Task {
    Task {
        id: id.into(),
        name: id.into(),
        description: String::new(),
        depends_on: deps.iter().map(|s| s.to_string()).collect(),
        users: users.iter().map(|s| s.to_string()).collect(),
        reporter: None,
        created_at: None,
        updated_at: None,
        created_by: None,
        position: None,
        tags: vec![],
        status,
        priority: Priority::Normal,
        pr_url: String::new(),
        graph_id: "g".into(),
    }
}
```

HTTP bodies are `serde_json::json!({ ... })` inline. Names in tests are short and specific (`"Ann"`, `"bob"`, `"Backend"`, `"Integrate"`). Actor names must be unique inside one test graph; they are global in production but each test has its own FalkorDB graph, so reuse of `"ann"` across tests is safe.

**Location:**

- Factories live in the `mod tests` that uses them. Do not put them in `src/` outside `#[cfg(test)]`.
- No `tests/fixtures/`, no golden files, no snapshot directory.
- Sample JSON for MCP serde tests is a raw string in the test (`model.rs`: `actors_match_the_backend_contract`, `decodes_graph_list_from_backend`).

## Coverage

**Requirements:** none. No `cargo-llvm-cov`, tarpaulin, or coverage gate in `.github/workflows/ci.yml`. Clippy `-D warnings` and `cargo fmt --check` are the static gates. Frontend coverage is "does not exist"; `svelte-check` and `eslint` are the gate.

**View coverage:**

```bash
# Not configured. Do not block a change on a coverage number.
# To see what ran:
cd meshwork/backend_rs && cargo test -- --include-ignored --list
cd meshwork/mcp_rs && cargo test -- --list
```

When you add a branch that users can hit, add an assertion that fails if the branch is removed. The ignored integration tests are part of CI on `main` and `dev`; a unit test that only runs locally is not enough for a `/v0/` behaviour change.

## Test Types

**Unit tests:**

- Scope: pure functions and parsers. No socket, no FalkorDB.
- `frontier::ready_tasks`: TODO + all deps DONE, `unassigned_only`, priority order (input order kept inside a priority), unknown dependency is not done.
- `events::diff`: reversed `users` and a newer `updated_at` are not changes; each field name is recorded; description becomes `Null → "changed"`; list values are sorted.
- `auth::generate_token` / `hash_token`: prefix `mw_`, length `prefix + 64`, stable hash, distinct tokens. These functions are private; the test module is inside the same file so it can call them.
- `connection::looks_like_loading`: the Redis "loading the dataset" string matches; `"index already indexed"` and `"ConnectionDown"` do not.
- MCP `graph::ready_tasks`: same frontier, plus `Assigned::NobodyOr("me")` (unassigned and mine, not someone else's, not `IN_PROGRESS`). `dependents` finds tasks that list the id.
- MCP `view`: `Brief` drops description, timestamps, empty tags / `pr_url`; `Neighbor` is id, name, status, users.
- MCP `model`: `NewActor` serializes `kind: "agent"`; a backend actor object decodes `task_count`; a graph list decodes counts.
- MCP `auth::bearer`: `Bearer mw_abc`, surrounding spaces, missing prefix, empty, `None`.

Write the test next to the function. If the function needs `&mut AsyncGraph`, it is not a unit test — it belongs in `tests/api.rs`.

**Integration tests:**

- Scope: the Axum router from `app()`, real Cypher, real indexes, CORS layer fixed to `http://localhost:3000`.
- Transport: `tower::ServiceExt::oneshot`. The test does not bind a port, except `CuttableProxy` which binds only to simulate a dead FalkorDB socket.
- Each test is independent. Do not order tests and do not share a graph id.
- `cargo test -- --include-ignored` is the CI invocation (`working-directory: meshwork/backend_rs`, env `FALKORDB_URL=falkor://localhost:6379`). Locally, `docker compose up -d falkordb` first. The header comment in `api.rs` says `cargo test -- --ignored`; both `--ignored` and `--include-ignored` run these tests. CI uses `--include-ignored` so the unit tests run in the same command.
- Migrations are tested by writing the old shape, calling `connection::migrate` twice, and asserting the new shape (`free_text_users_migrate_to_actors`, `graphs_migrate_into_default_space`). A new startup migration gets the same idempotency test.

**E2E tests:**

- Not used. No browser runner, no `npm run test`, no Playwright config. UI behaviour is checked by `svelte-check` and by hand. Do not claim frontend coverage from the Rust suite: `api.ts`, `graphStore.svelte.ts`, and the routes have zero automated tests. A contract change still requires the Rust HTTP test plus a matching edit to `api.ts`; the typecheck will catch a renamed field only if some `.svelte` or `.ts` file reads it.

## Common Patterns

**Async testing:**

```rust
#[tokio::test]
#[ignore = "needs FalkorDB"]
async fn ready_tasks_follow_dependencies() {
    let app = TestApp::new().await;
    // ...
    app.cleanup().await;
}
```

`#[tokio::test]` only on the integration tests and on any new async unit test. Current unit tests are synchronous `#[test]` because `ready_tasks`, `diff`, `hash_token`, and the serde checks do not await. Keep them synchronous.

`call` is async and clones the `Router` per request (`self.router.clone().oneshot(request)`). Fire independent requests sequentially in one test unless the test is about a race (`claim_task_is_atomic` issues two tokens and claims). Do not spawn the server with `axum::Server`.

**Error testing:**

Assert status and message. Leave the success path on the helpers.

```rust
let (status, body) = app
    .call(Method::POST, "/v0/actors", Some(json!({ "name": " " })))
    .await;
assert_eq!(status, StatusCode::BAD_REQUEST);
assert!(body["message"].as_str().unwrap().contains("empty"));
```

Statuses the suite already pins and that a new test should reuse:

- 400 `BAD_REQUEST` — blank name, bad `pr_url`, self-dependency, bad comment.
- 401 `UNAUTHORIZED` — claim, comment, `/v0/me` without a token; a bearer that is not `mw_…`.
- 404 `NOT_FOUND` — unknown graph, task, actor; `body["message"]` is a string.
- 409 `CONFLICT` — cycle, claim lost, actor name taken, delete of a space that still has graphs.
- 201 `CREATED` — `add_task`, `add_actor`, comments, issued tokens.
- 200 `OK` — reads, updates, `create_graph` (graph create is 200, not 201; `create_graph` helper asserts `StatusCode::OK`).

For 401, also assert the handler did not write. The pattern in `assignees_must_be_actors` and `dependency_cycles_are_rejected` is: attempt the bad call, assert the status, then `all_tasks` and check the previous row is unchanged.

**Connection and index tests:**

- `ensure_indexes_is_idempotent` calls `connection::ensure_indexes` a second time on `app.graph` and expects `Ok`.
- `recovers_after_connection_loss` writes one task, cuts the proxy, writes another, cuts again, and asserts both ids exist once. A retry bug shows up as a duplicate task. Do not add a retry loop inside a handler to make this pass; the retry lives only in `connection::ensure_connection_layer`.

**What a change must add:**

| Change | Test |
|---|---|
| New `/v0/` route or new status code | `#[tokio::test] #[ignore = "needs FalkorDB"]` in `tests/api.rs`, success and the failure status |
| New task field that `PUT` can change | `events.rs` unit test that `diff` records it, plus an `api.rs` round-trip |
| New `ready_tasks` rule | `frontier.rs` and, if the MCP filter differs, `mcp_rs/src/graph.rs` |
| New MCP response shape | `view.rs` or `model.rs` serde `assert_eq` against `json!` |
| New startup migration | call `migrate` twice in `api.rs` and assert the old shape is gone |
| Frontend-only label or colour | no Rust test; `npm run check` and `npm run lint` must pass |

---

*Testing analysis: 2026-12-10*
