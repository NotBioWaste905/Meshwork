# mcp_rs — Meshwork MCP server

Streamable-HTTP MCP server (`rmcp` 3.x, axum 0.8) for AI agents. A **thin layer over the REST
backend**: it never talks to FalkorDB, everything goes through the backend's `/v0/...`
(`BACKEND_URL`). Separate crate because `backend_rs` is on axum 0.6 and rmcp needs 0.8.

## Layout

```
src/main.rs      # env, startup
src/lib.rs       # app(): /health open, /mcp behind bearer auth
src/auth.rs      # actor tokens checked via backend GET /v0/me; Caller extractor for tools
src/tools.rs     # MCP tools (#[tool_router]) — add new ones here
src/backend.rs   # REST client; backend errors {message} -> Err(String)
src/graph.rs     # pure graph queries (ready_tasks, dependents) + unit tests
src/view.rs      # what tools return about tasks: Brief (no description), Neighbor
src/model.rs     # hand-written mirror of backend_rs/src/schemas.rs
```

## Commands

```bash
cd meshwork/mcp_rs
cargo run                           # :8080, backend defaults to http://localhost:8000; the backend requires a token on every /v0/ call
cargo clippy --all-targets -- -D warnings && cargo fmt
cargo test
```

Env: `BACKEND_URL`, `MCP_BIND` (default
`0.0.0.0:8080`), `MCP_ALLOWED_HOSTS` (extra Host headers; rmcp allows only loopback by
default — add the host name when deployed behind a domain or between compose containers).

Auth: clients send an actor token (`Authorization: Bearer mw_…`). Issue one with
`scripts/mcp-token.sh` (creates the actor with `--kind agent` if needed) or
`meshwork-token create <actor> --kind agent`. `auth::require_actor` checks it with `GET /v0/me`
on every request and puts a `Caller` — a `Backend` client carrying that token, plus the actor —
into the request; tools take `caller: Caller` and make all backend calls through
`caller.backend`, so the backend sees who acts. The backend requires that token on every `/v0/`
call, so a missing, unknown, revoked or expired token fails both at MCP and on the forwarded
request. There is no shared anonymous client in the tools.

Connecting a client: root `.mcp.json`, token in `MESHWORK_MCP_TOKEN` (issue it with
`scripts/mcp-token.sh`; setup and its pitfalls are in `docs/operations.md`). A bearer value without
the `mw_` prefix is refused here with a message naming the usual mistake, a token id.

## Rules

- **Tools fit the agent's workflow, not a mirror of REST.** The model reads names and
  descriptions: a description says *when* to call the tool.
- **No deletion.** Agents do not delete tasks; don't add `delete_*` without an explicit decision.
- Return backend errors as an `isError` result (`respond()`), not a protocol error, so the
  model sees them and can react.
- Tool parameters are structs with `JsonSchema` and a doc comment on every field (they go
  into the schema).
- Backend contract (`schemas.rs`) changed → update `model.rs` by hand.
- Logic testable without the network lives in `graph.rs` with unit tests; a new tool with
  non-trivial logic goes there too.
- **Responses are compact; every byte costs the agent tokens.** Lists and write results return
  `view::Brief` (no description, empty fields omitted), neighbours in `get_task_context`
  `view::Neighbor`; the full task only from `get_task_context` (or `list_tasks` with `full`).
  A new tool returning tasks follows the same rule.
- `list_ready_tasks` defaults to `for: me` — unassigned plus the caller's own ready tasks,
  filtered here with `caller.actor.id` (the frontier is computed here anyway, no backend param).
- Changing behaviour "in the DB" is done in `backend_rs`, not here.
- A new tool takes `caller: Caller` and calls the backend only through `caller.backend`.
