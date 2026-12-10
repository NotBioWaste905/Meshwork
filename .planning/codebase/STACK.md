---
last_mapped_commit: 9912b98583ee71268bf60d8271d392faf7e5c740
last_mapped_at: 2026-12-10
---
# Technology Stack

**Analysis Date:** 2026-12-10

## Languages

**Primary:**

- Rust (edition 2021) — HTTP API and FalkorDB access in `meshwork/backend_rs`. Crate `backend_rs` `0.1.0`, default binary `backend_rs`, plus `meshwork-token` at `meshwork/backend_rs/src/bin/meshwork-token.rs`.
- Rust (edition 2024) — MCP server in `meshwork/mcp_rs`. Crate `mcp_rs` `0.1.0`. Separate crate on purpose: the backend stays on axum 0.6 and the MCP server needs axum 0.8 (`meshwork/mcp_rs/CLAUDE.md`). There is no Cargo workspace; each crate has its own `Cargo.toml` and `Cargo.lock`.
- TypeScript (strict) — SvelteKit UI in `meshwork/frontend/webapp`. `tsconfig.json` sets `"strict": true`, `"moduleResolution": "bundler"`, and extends `./.svelte-kit/tsconfig.json`. Package name `webapp` `0.0.1`, `"type": "module"`.
- Svelte 5 — route and component markup (`*.svelte`) with runes (`$state`, `$props`). Do not write Svelte 4 stores or `export let` for new UI.

**Secondary:**

- POSIX shell — `scripts/backup-falkordb.sh`, `scripts/restore-falkordb.sh`, `scripts/mcp-token.sh` (`#!/bin/sh`).
- Cypher — graph queries live as string literals in `meshwork/backend_rs/src/db.rs` and index setup in `meshwork/backend_rs/src/connection.rs`. Pass values only through the FalkorDB driver's parameters; do not interpolate them into the query string.
- CSS — Tailwind 4 utilities in Svelte components. No separate CSS framework.

Python, Go, and Java are not part of this repo.

## Runtime

**Environment:**

- Backend and MCP containers build with `rust:1.99-trixie` (`meshwork/backend_rs/Dockerfile`) and `rust:1.99` (`meshwork/mcp_rs/Dockerfile`). Runtime images are `debian:trixie-slim` so glibc matches the build image. Keep those Debian releases aligned when bumping the Rust image.
- CI compiles with `dtolnay/rust-toolchain@stable` plus `rustfmt` and `clippy` (`.github/workflows/ci.yml`). There is no `rust-toolchain.toml`. Image builds are pinned to 1.99; CI follows stable. When they diverge, trust the Docker pin for what ships and the CI job for what must pass fmt/clippy.
- Backend source sets `#![recursion_limit = "256"]` in `meshwork/backend_rs/src/lib.rs`. Keep it: falkordb async futures exceed rustc's default 128.
- Frontend dev server is Vite (`npm run dev`, port 5173). The production image is `node:24-slim` (`meshwork/frontend/webapp/Dockerfile`, comment: Node 24 is the Active LTS line) and serves the build with `vite preview` on port 3000.
- CI frontend uses Node 22 via `actions/setup-node@v4` (`.github/workflows/ci.yml`). There is no `.nvmrc` or `.node-version`. Local `npm run check` / `lint` / `build` must pass on the CI Node (22); the Compose image is Node 24.
- FalkorDB `v4.22.2` (`falkordb/falkordb:v4.22.2` in `compose.yaml` and `.github/workflows/ci.yml`). Keep those two pins equal. It speaks the Redis protocol; the backend is not a Neo4j client.

**Package Manager:**

- Cargo for both Rust crates. Lockfiles: `meshwork/backend_rs/Cargo.lock`, `meshwork/mcp_rs/Cargo.lock` (lock version 4). Commit lockfile changes with dependency changes.
- npm for the frontend. Lockfile: `meshwork/frontend/webapp/package-lock.json` (`lockfileVersion` 3). Install with `npm ci`. `meshwork/frontend/webapp/.npmrc` exists and is copied into the image; do not commit registry credentials into it. If `npm ci` 404s, the machine npm config is pointing at another registry — the lockfile resolves from `registry.npmjs.org` (`CLAUDE.md`).
- No pnpm, Yarn, or Bun lockfile.

## Frameworks

**Core:**

- axum `0.6.20` (Cargo.toml range `0.6`) — backend HTTP router in `meshwork/backend_rs/src/lib.rs`. Server bootstrap uses `axum::Server::bind` in `meshwork/backend_rs/src/main.rs` (axum 0.6 style, not `axum::serve`).
- axum `0.8.9` — MCP HTTP router in `meshwork/mcp_rs/src/lib.rs`, served with `axum::serve` in `meshwork/mcp_rs/src/main.rs`.
- Tokio `1.54.0` (`features = ["full"]`) — async runtime for both crates. Binaries use `#[tokio::main]`.
- rmcp `3.6.0` (Cargo.toml `3` with features `server`, `macros`, `transport-streamable-http-server`, `schemars`) — Streamable HTTP MCP. Session manager is `LocalSessionManager` in `meshwork/mcp_rs/src/lib.rs`.
- SvelteKit `2.21.1` (`@sveltejs/kit`) with `@sveltejs/vite-plugin-svelte` `5` and `vitePreprocess` in `meshwork/frontend/webapp/svelte.config.js`.
- Svelte `5.33.13`.
- Vite `6.3.5` — dev, build, and (in Docker) preview. Config: `meshwork/frontend/webapp/vite.config.ts` plugins are `@tailwindcss/vite` then `sveltekit()`.
- Tailwind CSS `4.1.8` via `@tailwindcss/vite` `4.1.8`. `tailwindcss` is listed in both `dependencies` and `devDependencies` of `meshwork/frontend/webapp/package.json`; the lockfile resolves `4.1.8`. Plugins: `@tailwindcss/forms` `0.5.10`, `@tailwindcss/typography` `0.5.15` range / `0.5.16` locked.
- `@sveltejs/adapter-auto` `6.0.1` is configured in `svelte.config.js`. The Docker image does not run an adapter server; `CMD` is `npm run preview`. A new deploy target that is not `vite preview` must switch the adapter (`meshwork/frontend/webapp/svelte.config.js` comment) and the Dockerfile together.

**Testing:**

- Rust built-in `cargo test` for both crates. Backend integration tests live in `meshwork/backend_rs/tests/api.rs` and are run with `cargo test -- --include-ignored` against FalkorDB. Dev-dependency `hyper` `0.14.32` matches axum 0.6's HTTP stack (`meshwork/backend_rs/Cargo.toml`).
- MCP tests are `cargo test` with no database (`meshwork/mcp_rs`). Pure graph logic belongs in `meshwork/mcp_rs/src/graph.rs`.
- Frontend has no unit or browser test runner (no Vitest, Playwright, or Jest in `package.json`). Quality gate is `svelte-check` `4.2.1` (`npm run check`) and ESLint (`npm run lint`).

**Build/Dev:**

- Docker Compose project name `meshwork` (`compose.yaml`): services `backend`, `frontend`, `mcp`, `falkordb`.
- rustfmt and Clippy, warnings denied: `cargo clippy --all-targets -- -D warnings` and `cargo fmt --check`. No repo `rustfmt.toml` or `clippy.toml`; use rustfmt defaults (backend is edition 2021, MCP is edition 2024).
- ESLint 9 flat config `meshwork/frontend/webapp/eslint.config.js`: `@eslint/js` recommended, `typescript-eslint` recommended, `eslint-plugin-svelte` recommended, then `eslint-config-prettier`.
- Prettier `3.5.3` with `prettier-plugin-svelte` and `prettier-plugin-tailwindcss`. Settings in `meshwork/frontend/webapp/.prettierrc`: tabs, single quotes, no trailing commas, `printWidth` 100, Svelte parser override.
- TypeScript `5.8.3`.
- GitHub Actions on `ubuntu-latest` (`.github/workflows/ci.yml`): checkout `@v4`, Rust cache `Swatinem/rust-cache@v2` per crate workspace path.

## Key Dependencies

**Critical:**

- `falkordb` `0.9.0` with feature `tokio` — the only database client. It depends on `redis` `1.7.1`. Connect with `FalkorClientBuilder::new_async()` and one multiplexed connection (`with_num_connections(NonZeroU8::MIN)`) in `meshwork/backend_rs/src/connection.rs`. Do not add a second driver or an ORM.
- `serde` / `serde_json` — API bodies. Backend locked `serde` `1.0.219`, `serde_json` `1.0.141`. MCP locked `serde` `1.0.229`, `serde_json` `1.0.154`. The HTTP contract is `meshwork/backend_rs/src/schemas.rs`. The MCP crate mirrors it by hand in `meshwork/mcp_rs/src/model.rs`; a schema change must update both.
- `tower` `0.4.13` and `tower-http` `0.4.4` (features `trace`, `cors`) — backend CORS and `TraceLayer`. CORS is built in `cors_layer` (`meshwork/backend_rs/src/lib.rs`): comma-separated origins, or `*` for any origin. Methods and headers are `Any`.
- `sha2` `0.10.9` — SHA-256 of actor tokens (`meshwork/backend_rs/src/auth.rs`). Store the hex hash, never the raw token.
- `uuid` `1.17.0` with feature `v4` — task, graph, actor, and token ids. Tokens are `mw_` plus two simple v4 UUIDs (`meshwork/backend_rs/src/auth.rs`).
- `reqwest` `0.13.5` with feature `json` — MCP → backend REST in `meshwork/mcp_rs/src/backend.rs`. Lockfile pulls `hyper-rustls` and `rustls-platform-verifier` (rustls, not native-tls). The MCP image installs `ca-certificates` for that verifier.
- `schemars` `1.2.3` — JSON Schema for MCP tool arguments. Every tool field needs a doc comment; those comments become the schema (`meshwork/mcp_rs/CLAUDE.md`).
- `tracing` `0.1` and `tracing-subscriber` `0.3` — both servers. Backend uses a compact fmt subscriber with targets off and no `RUST_LOG` filter (`meshwork/backend_rs/src/main.rs`). MCP uses `EnvFilter::try_from_default_env()` defaulting to `info` (`meshwork/mcp_rs/src/main.rs`).
- `@xyflow/svelte` `1.0.2` — graph canvas (`meshwork/frontend/webapp/src/routes/graph/[id]/+page.svelte`, `TaskNode.svelte`).
- `@dagrejs/dagre` `1.1.4` — auto-layout. Dagre returns centers; convert to xyflow's top-left in the graph page.
- `marked` `18.1.1` and `dompurify` `3.4.17` — Markdown comments rendered in `meshwork/frontend/webapp/src/lib/components/Markdown.svelte`. Sanitize with DOMPurify after `marked`; do not inject raw HTML.
- `lightningcss` `1.30.1` — declared direct dependency; Tailwind 4 / Vite use it to compile CSS.
- `d3` `7.9.0` — declared in `package.json` `dependencies`. Application source does not import it. `@xyflow/system` depends on `d3-drag`, `d3-selection`, and `d3-zoom` on its own. Do not add a second graph layout stack beside xyflow and dagre unless a screen needs it.

**Infrastructure:**

- FalkorDB image `v4.22.2` with `REDIS_ARGS=--appendonly yes --appendfsync everysec` (`compose.yaml`). Data volume `falkordb_data` (Compose project `meshwork` → volume `meshwork_falkordb_data`), mount `/var/lib/falkordb/data`.
- `futures` `0.3.31` — backend async helpers.

## Configuration

**Environment:**

Backend (`meshwork/backend_rs/src/main.rs`, also read by `meshwork-token`):

| Variable | Default | Role |
|---|---|---|
| `FALKORDB_URL` | `falkor://falkordb:6379` | FalkorDB URI (`falkor://` scheme) |
| `FALKORDB_GRAPH` | `meshwork` | Graph name inside the FalkorDB instance. Tests use a throwaway `test_<uuid>` graph |
| `CORS_ALLOW_ORIGINS` | `http://localhost:3000,http://localhost:5173` | Comma-separated browser origins, or `*` |
| `PORT` | `8000` | Bind port. Compose publishes `8000:8000` |

MCP (`meshwork/mcp_rs/src/main.rs`):

| Variable | Default | Role |
|---|---|---|
| `BACKEND_URL` | `http://localhost:8000` | Backend origin, no trailing-slash requirement (`Backend::new` trims it) |
| `MCP_BIND` | `0.0.0.0:8080` | Listen address |
| `MCP_ALLOWED_HOSTS` | empty | Extra `Host` values. rmcp allows loopback only unless these are set |
| `MCP_TOKENS` | — | Ignored. Startup logs a warning. Clients use actor tokens |
| `RUST_LOG` | `info` | MCP tracing filter only |

Frontend (`meshwork/frontend/webapp/src/lib/api.ts`):

- `VITE_API_URL` — build-time API origin. Fallback `http://localhost:8000`. `meshwork/frontend/webapp/.env.example` exists; do not commit real `.env` files. Docker `ENV HOST=0.0.0.0` so `vite preview` listens outside the container.

Scripts:

- `MESHWORK_API_URL` (default `http://localhost:8000`) — `scripts/mcp-token.sh` checks `GET /v0/me`.
- `MESHWORK_MCP_TOKEN` — bearer value substituted by `.mcp.json` (`Authorization: Bearer ${MESHWORK_MCP_TOKEN}`). The script can `launchctl setenv` it on macOS so the Claude desktop app sees it.
- `MESHWORK_BACKUP_DIR` (default `~/meshwork-backups`), `MESHWORK_BACKUP_KEEP` (default `14`), `FALKORDB_CONTAINER` — `scripts/backup-falkordb.sh`.

Compose overrides `FALKORDB_URL`, `CORS_ALLOW_ORIGINS`, and `BACKEND_URL` (`compose.yaml`). MCP is published on `127.0.0.1:8080:8080` only.

**Build:**

- `meshwork/backend_rs/Dockerfile` — dependency-cache stub build, then `cargo build --release`. Copies `backend_rs` and `meshwork-token` into the runtime image. Runs as user `meshwork`. `EXPOSE 8000`.
- `meshwork/mcp_rs/Dockerfile` — single `cargo build --release`, binary `mcp_rs`.
- `meshwork/frontend/webapp/Dockerfile` — `npm ci` then `npm run build` on Node 24 (devDependencies stay installed because preview needs Vite). Runtime `CMD ["npm", "run", "preview", "--", "--port", "3000", "--host", "0.0.0.0"]` as user `node`.
- `meshwork/frontend/webapp/vite.config.ts`, `svelte.config.js`, `tsconfig.json`, `eslint.config.js`, `.prettierrc`.
- `.github/workflows/ci.yml` — on push and pull_request to `main` and `dev`.

Add a backend dependency in `meshwork/backend_rs/Cargo.toml` and refresh that crate's lockfile only. Add an MCP dependency in `meshwork/mcp_rs/Cargo.toml`. Add a UI dependency in `meshwork/frontend/webapp/package.json` and refresh `package-lock.json` with npm.

## Platform Requirements

**Development:**

- Docker with Compose, for FalkorDB at minimum (`docker compose up -d falkordb`) and for the full stack (`docker compose up -d --build`).
- Rust toolchain that can compile both edition 2021 and edition 2024 crates, with rustfmt and clippy. Image builds expect the 1.99 series; CI uses stable.
- Node.js and npm. CI is Node 22; the frontend image is Node 24. Either can run `npm run dev` on port 5173. Backend CORS already allows `http://localhost:5173` and `http://localhost:3000`.
- FalkorDB reachable at `falkor://localhost:6379` for local `cargo run` and for `cargo test -- --include-ignored`.
- For MCP against a local backend: `cargo run` in `meshwork/mcp_rs` (port 8080) and an actor token from `meshwork-token create <actor>` or `scripts/mcp-token.sh`.

Local process layout when not using Compose for the apps:

```bash
docker compose up -d falkordb
cd meshwork/backend_rs && FALKORDB_URL=falkor://localhost:6379 cargo run
cd meshwork/frontend/webapp && npm ci && npm run dev
cd meshwork/mcp_rs && cargo run
```

**Production:**

- No cloud host, Kubernetes manifest, or PaaS config is in the repo. The shipping shape is Docker Compose (`compose.yaml`).
- Published ports: web `3000`, API `8000`, FalkorDB Redis `6379`, FalkorDB browser UI `3001` (container port 3000), MCP loopback `8080`.
- Backend listens on `0.0.0.0:$PORT`. FalkorDB must be up before the API serves traffic: Compose uses `depends_on` with `service_healthy` (`redis-cli ping`), and the process calls `connection::wait_until_ready` (60s budget) before `ensure_indexes` and `migrate`.
- Persistence is the FalkorDB volume plus AOF. Operate backups with `scripts/backup-falkordb.sh` (`docs/operations.md`). Do not run `docker compose down -v`.
- Frontend production serving is Vite preview, not a dedicated Node adapter. Put TLS and a public hostname in front of Compose; the app does not terminate TLS itself.
- MCP behind a non-loopback host must set `MCP_ALLOWED_HOSTS` or rmcp rejects the `Host` header.

---

*Stack analysis: 2026-12-10*
