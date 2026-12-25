---
last_mapped_commit: 9912b98583ee71268bf60d8271d392faf7e5c740
last_mapped_at: 2026-12-10
---
# External Integrations

**Analysis Date:** 2026-12-10

## APIs & External Services

The running system calls one datastore (FalkorDB) and otherwise talks only to its own processes. No Stripe, OAuth provider, email, object-storage, or error-tracking SDK is imported.

**Meshwork HTTP API (internal, the only application API):**

- Service: backend crate `backend_rs`, axum 0.6, base path `/v0`.
- Process: `meshwork/backend_rs/src/main.rs`. Routes: `meshwork/backend_rs/src/lib.rs` (`app`).
- Contract types: `meshwork/backend_rs/src/schemas.rs`. Errors are JSON `{message}` (`meshwork/backend_rs/src/error.rs`).
- Liveness: `GET /health` and `GET /` on the same router.
- Callers:
  - Browser UI — `fetch` in `meshwork/frontend/webapp/src/lib/api.ts` (`MeshworkAPI`). Base URL is `import.meta.env.VITE_API_URL` or `http://localhost:8000`. This file is the only HTTP client in the frontend; new screens call `MeshworkAPI` instead of using `fetch` directly.
  - MCP server — `reqwest` in `meshwork/mcp_rs/src/backend.rs`. Every path is `{BACKEND_URL}/v0/...`. Success JSON is deserialized; a non-success body `{message}` becomes `Err(String)`.
- Auth header (optional on the backend, required on MCP): `Authorization: Bearer mw_…`.

**MCP for AI clients (inbound):**

- Server: `meshwork/mcp_rs`, rmcp 3.6 Streamable HTTP.
- Endpoint: `POST/GET` under `/mcp` (`StreamableHttpService` nested in `meshwork/mcp_rs/src/lib.rs`). `GET /health` is unauthenticated and returns `{ "status": "healthy", "service": "meshwork-mcp" }`.
- The server does not open FalkorDB. Tool handlers take `caller: Caller` and call the backend through `caller.backend` (`meshwork/mcp_rs/src/tools.rs`).
- Tools on server name `meshwork`: `whoami`, `list_actors`, `create_actor`, `list_graphs`, `create_graph`, `list_tasks`, `list_ready_tasks`, `get_task_context`, `claim_task`, `create_task`, `update_task`, `link_tasks`, `unlink_tasks`, `list_comments`, `add_comment`. Do not add delete tools without an explicit product decision (`meshwork/mcp_rs/CLAUDE.md`).
- Claude Code config: `.mcp.json` at the repo root.

```json
{
  "mcpServers": {
    "meshwork": {
      "type": "http",
      "url": "http://localhost:8080/mcp",
      "headers": { "Authorization": "Bearer ${MESHWORK_MCP_TOKEN}" }
    }
  }
}
```

- Issue the token with `scripts/mcp-token.sh` (writes gitignored `.mcp-token`, checks `GET /v0/me`). Compose publishes MCP on loopback only (`127.0.0.1:8080:8080` in `compose.yaml`). A non-loopback `Host` needs `MCP_ALLOWED_HOSTS`.

**GitHub (not an API client):**

- Git remote `origin` is `https://github.com/NotBioWaste905/Meshwork.git`.
- CI is GitHub Actions (below). The application never calls the GitHub API.
- Task field `pr_url` stores an `http(s)` URL (`meshwork/backend_rs` validates it). The UI parses `github.com/.../pull/N` for display in `meshwork/frontend/webapp/src/lib/priority.ts` and shows a placeholder in `meshwork/frontend/webapp/src/routes/graph/[id]/task/[taskId]/+page.svelte`. Adding a real GitHub integration means a new client; do not treat `pr_url` as one.

**FalkorDB browser:**

- The database image serves its own UI on container port 3000, published as host `3001` (`compose.yaml`). The Meshwork frontend does not call it.

## Data Storage

**Databases:**

- FalkorDB `v4.22.2` (Redis protocol, in-memory graph with AOF and RDB). One FalkorDB graph holds every user graph, distinguished by `(:Graph {id})` nodes. Default graph name `meshwork` (`FALKORDB_GRAPH`).
- Connection: `FALKORDB_URL` (Compose `falkor://falkordb:6379`, local dev `falkor://localhost:6379`).
- Client: `falkordb` `0.9.0` (`redis` `1.7.1` underneath) in `meshwork/backend_rs/src/connection.rs`. One multiplexed socket (`ConnectionManager`). There is no multi-statement transaction: each query is atomic, a handler that issues several queries is not. Validate, then write, so a rejected request leaves no partial state.
- Startup order in `meshwork/backend_rs/src/main.rs`: `connect` → `wait_until_ready` (retries loading/connection errors for 60s) → `ensure_indexes` → `migrate`.
- Indexes created idempotently (`meshwork/backend_rs/src/connection.rs`): `Task.id`, `Graph.id`, `Space.id`, `Actor.id`, `Actor.name`, `Token.hash`, `Token.id`. A new label looked up by id needs an index there.
- Per request, `ensure_connection` runs a read-only `RETURN 1` and may retry that ping once. Do not retry the handler's own writes.
- Queries belong in `meshwork/backend_rs/src/db.rs`. Cypher values go through the driver's parameters only.
- Tests must not use the `meshwork` graph name; they select `test_<uuid>` (`meshwork/backend_rs/tests/api.rs`).

**File Storage:**

- No object storage and no user-file upload API.
- Database files live in the Docker volume `meshwork_falkordb_data` at `/var/lib/falkordb/data` inside the container (`docs/operations.md`).
- AOF: `--appendonly yes --appendfsync everysec` (`compose.yaml`). RDB: Redis default save rules plus `BGSAVE` from `scripts/backup-falkordb.sh`, which copies `dump.rdb` to `falkordb-YYYYmmdd-HHMMSS.rdb`. Restore with `scripts/restore-falkordb.sh`. Turning AOF on against a volume that only has `dump.rdb` loads an empty dataset; follow `docs/operations.md`.

**Caching:**

- None. FalkorDB is the system of record and is already in memory. Do not add Redis as a second cache beside FalkorDB; FalkorDB is the Redis-protocol server.

**Browser storage (not a server store):**

- Actor token: `localStorage` key `meshwork.token` in `meshwork/frontend/webapp/src/lib/session.svelte.ts`.
- Last opened graph: `meshwork:lastGraphId` in `meshwork/frontend/webapp/src/routes/graph/lastGraph.ts`.

## Authentication & Identity

**Auth Provider:**

- Custom actor bearer tokens. No OAuth, OIDC, session cookies, or password login.
- Implementation: `meshwork/backend_rs/src/auth.rs`.
  - Token shape: `mw_` + 64 hex characters (two UUID v4s).
  - Stored as `(:Token {id, hash, label, created_at})-[:OF]->(:Actor)`. `hash` is SHA-256 hex (`sha2`). The raw token is shown once at issue time.
  - First token for an actor is issued only by the `meshwork-token` CLI (`meshwork/backend_rs/src/bin/meshwork-token.rs`: `create`, `list`, `revoke`), including `docker compose exec backend meshwork-token create <actor>`. The HTTP API does not mint a token for an anonymous caller.
  - With a token, `POST /v0/me/tokens` can issue another token for that same actor (`meshwork/backend_rs/src/lib.rs`).
  - Middleware `identify` runs on `/v0/` requests. Missing header → `Caller(None)` (anonymous). Malformed or unknown token → 401. A value that is not `mw_…` returns the `NOT_A_TOKEN` message (the usual mistake is sending the token id).
- MCP gate: `meshwork/mcp_rs/src/auth.rs` `require_actor` requires `Authorization: Bearer mw_…` and checks it with `GET /v0/me` on every request. The MCP process stores no tokens. It forwards the same bearer on backend calls (`Backend::with_token`).
- Frontend: the user pastes a token on the You page (`meshwork/frontend/webapp/src/routes/me/`). `MeshworkAPI` sends it as `Authorization: Bearer …` (`meshwork/frontend/webapp/src/lib/api.ts`). A stored token that fails the check is dropped.
- Actors are global (`kind` `human` or `agent`), not per graph. Merging actors moves tokens; deleting an actor deletes them (`CLAUDE.md`, `meshwork/backend_rs/src/db.rs`).

## Monitoring & Observability

**Error Tracking:**

- None. No Sentry, Datadog, OpenTelemetry, or Prometheus client in `Cargo.toml` or `package.json`. Failures are HTTP `{message}` bodies and process logs. Startup failures (FalkorDB connect, indexes, migration) log with `tracing::error` and `exit(1)` (`meshwork/backend_rs/src/main.rs`).

**Logs:**

- Backend: `tracing_subscriber::fmt().with_target(false).compact()` (`meshwork/backend_rs/src/main.rs`). HTTP tracing comes from `tower_http::trace::TraceLayer` on the router (`meshwork/backend_rs/src/lib.rs`). There is no `RUST_LOG` filter on the backend subscriber.
- MCP: `tracing_subscriber` fmt plus `EnvFilter` from `RUST_LOG`, default `info` (`meshwork/mcp_rs/src/main.rs`).
- Health checks for operators and Compose: backend `GET /health`, MCP `GET /health`, FalkorDB `redis-cli ping` (`compose.yaml` healthcheck: interval 2s, timeout 3s, retries 30).

**Metrics:**

- None exported. Graph list payloads include `task_count`, `done_count`, and `blocked_count` computed in Cypher (`meshwork/backend_rs/src/db.rs`); those are product fields, not a metrics pipeline.

## CI/CD & Deployment

**Hosting:**

- Docker Compose only (`compose.yaml`). No Terraform, Kubernetes, Fly, Railway, or Vercel config.
- Images: backend and MCP on Debian trixie, frontend on Node 24, FalkorDB official image. See `.planning/codebase/STACK.md` for pins.
- Frontend container command is `vite preview`, not `@sveltejs/adapter-auto`'s deploy adapter. `svelte.config.js` still sets `adapter-auto`; change both files together if the host changes.

**CI Pipeline:**

- GitHub Actions workflow `.github/workflows/ci.yml`, name `CI`. Triggers: push and pull_request to `main` and `dev`.
- Job `backend` (`meshwork/backend_rs`): service container `falkordb/falkordb:v4.22.2` on port 6379, `FALKORDB_URL=falkor://localhost:6379`, then `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test -- --include-ignored`.
- Job `mcp` (`meshwork/mcp_rs`): fmt, clippy `-D warnings`, `cargo test`. No FalkorDB service.
- Job `frontend` (`meshwork/frontend/webapp`): Node 22, `npm ci`, `npm run check`, `npm run lint`, `npm run build`.
- No deploy job and no release workflow. Merges do not publish images.

## Environment Configuration

**Required env vars:**

Nothing is required for a default Compose up: `compose.yaml` sets `FALKORDB_URL`, `CORS_ALLOW_ORIGINS`, and `BACKEND_URL`. Defaults in code cover the rest.

Set these when the process is not on the Compose network or the defaults are wrong:

- `FALKORDB_URL` — backend and `meshwork-token` (local: `falkor://localhost:6379`).
- `FALKORDB_GRAPH` — only to isolate data; leave `meshwork` for the app, never point tests at it.
- `CORS_ALLOW_ORIGINS` — any browser origin other than `http://localhost:3000` and `http://localhost:5173`.
- `PORT` — backend listen port if not 8000.
- `BACKEND_URL` — MCP, when the API is not `http://localhost:8000` (Compose: `http://backend:8000`).
- `MCP_BIND` — MCP listen address if not `0.0.0.0:8080`.
- `MCP_ALLOWED_HOSTS` — comma-separated hosts when MCP is reached by a non-loopback name.
- `VITE_API_URL` — frontend build, when the API is not `http://localhost:8000`. Rebuild after changing it; Vite inlines it.
- `MESHWORK_MCP_TOKEN` — client environment for `.mcp.json`, not read by the MCP server.
- `MESHWORK_API_URL` — `scripts/mcp-token.sh` only.
- `MESHWORK_BACKUP_DIR`, `MESHWORK_BACKUP_KEEP`, `FALKORDB_CONTAINER` — backup script only.
- `RUST_LOG` — MCP log filter only.

`MCP_TOKENS` is obsolete. If it is set, the MCP server logs that it is ignored and continues (`meshwork/mcp_rs/src/main.rs`).

**Secrets location:**

- Actor tokens: only SHA-256 hashes in FalkorDB (`:Token.hash`). Raw tokens are printed by `meshwork-token` or `POST /v0/me/tokens` once.
- MCP client secret file: `.mcp-token` at the repo root, written mode `600` by `scripts/mcp-token.sh` (gitignored). Do not commit it.
- Desktop Claude: `launchctl setenv MESHWORK_MCP_TOKEN` via `scripts/mcp-token.sh --launchctl` (`docs/operations.md`).
- Browser: `localStorage` key `meshwork.token`.
- `meshwork/frontend/webapp/.env.example` documents frontend build config. Do not put tokens in `VITE_*` variables; they are compiled into the client bundle.
- `meshwork/frontend/webapp/.npmrc` is present and copied by the frontend Dockerfile. Keep registry auth out of git.
- No cloud secret manager.

## Webhooks & Callbacks

**Incoming:**

- None. The backend accepts only the routes registered in `meshwork/backend_rs/src/lib.rs` (graphs, spaces, actors, tasks, comments, events, layout, dependency connect/disconnect, `/v0/me`). There is no `/webhook` route and no signature verification helper.

**Outgoing:**

- None. The backend does not make outbound HTTP calls. The MCP server's only outbound calls are to `BACKEND_URL`. The frontend's only outbound calls are to `VITE_API_URL`. `pr_url` is a stored link the user opens; the server does not fetch it.

---

*Integration audit: 2026-12-10*
