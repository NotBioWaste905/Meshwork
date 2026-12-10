# Architecture Research

**Domain:** Live agent shifts (presence, heartbeats, append-only token and time ledger) added to an existing task API
**Researched:** 2026-12-10
**Confidence:** MEDIUM

Component boundaries and the build order below follow Meshwork as it runs today (browser and MCP both call the Rust API; only the API opens FalkorDB; the UI polls about every 12 seconds). Hook cadence and token fields are cross-checked against current editor docs and metering practice. The published Cursor hook schema and a Cursor staff reply disagree about token fields; the design treats those fields as optional. Numeric warn and close durations are a parameter of the phase function, chosen in the implementation phase after measuring real hook gaps.

## Standard Architecture

### System Overview

A shift is a new record beside the task. It is the live session and the spend ledger. Task status stays the claim. `IN_PROGRESS` means someone claimed the task. A spinner means a shift on that task is still receiving heartbeats.

The editor hook is a short-lived command the editor spawns on each event. It is a fifth client of the API, in the same sense the browser and the MCP server already are. It is a process only for the length of one event. It never opens FalkorDB and it never calls MCP.

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Editor sessions (Cursor, Claude Code)                                  │
│  Command hook, spawned per event, stdin JSON, exit 0                    │
│  postToolUse / PostToolUse  = heartbeat                                 │
│  stop / afterAgentResponse / Stop = heartbeat + token rows              │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ POST /v0/me/shift/report
                                │ Authorization: Bearer <actor token>
                                ▼
┌──────────────────────┐   ┌────────────────────┐   ┌─────────────────────┐
│  Browser UI          │   │  MCP :8080         │   │  Rust API :8000     │
│  existing 12s poll   │   │  clock_in          │   │  phase, ledger,     │
│  Graph / Board /     │   │  clock_out         │──►│  quiet close, sum   │
│  Table               │   │  REST client only  │   │                     │
└──────────┬───────────┘   └────────────────────┘   └──────────┬──────────┘
           │ GET /v0/:graph/all_tasks                         │
           └──────────────────────────────────────────────────┤
                                                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  FalkorDB (one graph)                                                   │
│  (:Shift)-[:ON]->(:Task)   (:Shift)-[:BY]->(:Actor)                     │
│  (:Usage)-[:OF]->(:Shift)                                               │
└─────────────────────────────────────────────────────────────────────────┘
```

Direction of talk:

| From | To | Carries |
|------|----|---------|
| Agent, through MCP | API | clock_in, clock_out |
| Editor hook | API | heartbeat, token rows, editor session id |
| Browser | API | read of the task list (presence and spend already on it) |
| API | FalkorDB | the only Cypher |
| Hook | MCP | nothing |
| MCP | FalkorDB | nothing |
| API | editor transcript or model provider | nothing |

Clock-in is what tells the API to expect reports. The hook posts on every matching event anyway. With no open shift the API answers 404, the hook exits 0, and the agent keeps working. Reports start landing once a shift is open.

### Component Responsibilities

| Component | Responsibility | Typical implementation |
|-----------|----------------|------------------------|
| Editor hook | Turn one hook event into one API report. Bind this editor session to the shift id returned by clock_in. Fail open. | A command script under `scripts/`, wired from `.cursor/hooks.json` and `.claude/settings.json`. Spawned per event. |
| MCP server | Let the agent open and close its own shift. Forward the caller’s bearer token. Stay a REST client. | Two tools in `meshwork/mcp_rs/src/tools.rs`, HTTP in `backend.rs`. |
| Rust API | Create and close shifts, accept reports, derive live vs warning, close a quiet shift, sum spend onto the task read. | Handlers in `lib.rs`, Cypher in `db.rs`, pure rules in a new `shifts.rs` (same role as `frontier.rs`). |
| Browser | Paint a spinner or a warning, and the spend sum, from fields on the task list the three views already share. | `api.ts` and `graphStore.svelte.ts`. The card reads the store. The 12s `liveRefresh` stays the transport. |
| FalkorDB | Store shifts and append-only usage rows. One query is one atomic transition. | New `Shift` and `Usage` labels in the existing graph. Indexes added in `connection.rs`. |

## Recommended Project Structure

```
meshwork/backend_rs/src/
├── shifts.rs                 # pure: phase, accounted time, spend sum, thresholds
├── schemas.rs                # Shift, report body, presence + spend on the task list
├── db.rs                     # clock in/out, report, quiet close, sums
├── lib.rs                    # routes and handler order: validate, then one write
└── connection.rs             # indexes for Shift.id and Usage.idempotency_key

meshwork/mcp_rs/src/
├── tools.rs                  # clock_in, clock_out
├── backend.rs                # POST the two routes, forward the bearer token
└── model.rs                  # clock response, kept in step with schemas.rs

meshwork/frontend/webapp/src/lib/
├── api.ts                    # task list fields: presence, spend
├── graphStore.svelte.ts      # same tasks Graph, Board, and Table already read
└── components/               # card reads presence; no new poll loop

scripts/
└── agent-shift-hook          # stdin hook JSON → POST /v0/me/shift/report

.cursor/hooks.json            # postToolUse, afterAgentResponse, stop → the script
.claude/settings.json         # PostToolUse, Stop → the script, async so the turn does not wait
```

### Structure Rationale

- **`shifts.rs`:** Live vs warning vs quiet-close is a pure function of timestamps and `now`, like the frontier. Unit tests lock it without FalkorDB. The handler, the task-list mapper, and the close query all use the same cutoffs.
- **`db.rs` plus `lib.rs`:** Matches the current split. Each transition is one parameterized Cypher statement, the same shape as `claim_task`: the condition and the write commit together. A handler that needs a second query has already finished the transition.
- **`scripts/agent-shift-hook`:** The hook is editor configuration, outside the four running processes. One script speaks one report body. Cursor and Claude Code differ in event names and where the token counts sit; the script normalizes that before the API sees it.
- **Task list payload:** Graph, Board, and Table share `graphStore`. Presence and spend belong on that payload so the card does not fetch shifts per task and does not grow a second timer.
- **Contract copies:** `schemas.rs`, `api.ts`, and `model.rs` stay in lockstep for anything the UI or MCP returns. The report body is an API type. The shell script is the fourth caller; its JSON matches `schemas.rs` and does not grow a new client crate.

## Architectural Patterns

### Pattern 1: One open shift per actor, many shifts per task

**What:** An actor has at most one open shift. A task has as many shifts as there were sessions, from as many actors as spent on it. The task’s spend is the sum of those shifts’ tokens and accounted time.

**When to use:** Clock-in. This is the same conditional write as claim: one query creates the shift only when that actor has no open shift.

**Trade-offs:** Two editors that share one actor token cannot both hold a live shift. That matches “one shift per actor per open session.” A second clock-in on another task is a 409 until clock-out. Clock-in again on the same task returns the open shift.

**Example:**

```rust
// One query. Redis runs it atomically, same as claim_task.
// Create (:Shift)-[:ON]->(:Task), (:Shift)-[:BY]->(:Actor)
// only when the actor has no Shift with closed_at IS NULL.
// last_heartbeat_at = opened_at. That is the first beat.
// Return the existing open shift when it is already on this task.
```

### Pattern 2: Session binding from the clock-in tool result

**What:** The hook learns the shift id from the clock_in MCP tool result in that same editor session, and remembers `editor_session_id → shift_id` in a local file. Later events in that session send the shift id. The API checks three things in the report query: the bearer actor owns the shift, the shift is open, and `editor_session_id` is either empty (then it is stored) or equal to this session.

**When to use:** Every report. The hook does not need the graph id or the task id. The shift already points at the task.

**Trade-offs:** A small local map is a routing cache. The ledger stays in FalkorDB. If the map is missing (hook process restarted), the report may omit the shift id. The API then attaches it only when the actor has exactly one open shift and the session id matches the one already stored, or none is stored yet. A different editor session is a 409 and is dropped. The hook still exits 0.

Claude names the tool `mcp__meshwork__clock_in` on `PostToolUse`. Cursor delivers MCP calls through `postToolUse` / `afterMCPExecution`; confirm the tool-name string from one payload when the hook is written. Official hook docs put `session_id` (Claude) and `conversation_id` (Cursor, equal to `session_id` on `sessionStart`) on the event. That value is `editor_session_id`.

### Pattern 3: Derived warning, persisted quiet close

**What:** Warning is computed at read time. Closing a quiet shift is a stored transition. There is no sweeper process. FalkorDB does not expire graph nodes.

**When to use:** Task-list reads, and the first statement of every report.

**Trade-offs:** While nobody reads and nobody reports, an open row can sit past the deadline. The next read or report closes it before anyone sees it as live, and a late report cannot append. Accounted time never uses “now” for a shift that has already gone quiet, so the idle gap does not inflate spend even before the close row is written.

**Example:**

```text
phase(shift, now):
  age = now - last_heartbeat_at
  closed                         → closed
  age < warn_after               → live
  age < close_after              → warning
  else                           → due for quiet close

accounted time:
  live                           → now - opened_at
  warning, or close_reason quiet → last_heartbeat_at - opened_at
  close_reason clock_out         → closed_at - opened_at
```

Quiet close, one query, run before the task list is mapped and before a report is accepted:

```text
MATCH open shifts WHERE last_heartbeat_at < now - close_after
SET closed_at = last_heartbeat_at, close_reason = 'quiet'
```

A report query updates `last_heartbeat_at` only when `closed_at` is null and the shift is still inside the window. Redis runs one Cypher at a time, so the close and the beat cannot tear a row. A beat that arrives after the close matches nothing and does not reopen the shift.

`warn_after` and `close_after` are inputs to `shifts.rs`. Chat presence systems use tens of seconds because the client has a timer. These editors do not. Hooks fire on a tool call or at the end of a turn, and a long generation with no tool call is silence. Lock the numbers only after measuring that gap. Keep `warn_after` shorter than `close_after`, and longer than one silent generation. The 12 second poll only limits how late the card paints a phase the API has already decided.

Clock-in sets `last_heartbeat_at = opened_at`, so the quiet clock starts at clock-in. The warn window has to cover the wait until the first hook event.

### Pattern 4: Append-only usage rows, summed for the task

**What:** A token report inserts a `(:Usage)` row keyed by `source + idempotency_key`. The shift total and the task total are sums. Heartbeats do not insert rows. The task change log does not receive them either. Clock-in does not change task fields, so it does not write an `(:Event)`.

**When to use:** `stop`, `afterAgentResponse`, and Claude `Stop`. `postToolUse` / `PostToolUse` / `afterAgentThought` are heartbeats: they refresh `last_heartbeat_at` and carry no counts.

**Trade-offs:** One row per turn (Cursor) or per assistant message (Claude), which is the right volume. A row per tool call would flood the graph and would not match where the editors actually put counts.

**Example:**

```text
POST /v0/me/shift/report
{
  editor_session_id,          // required
  shift_id,                   // from the local session map when the hook has it
  idempotency_key,            // required only when token buckets are present
  source,                     // "cursor" | "claude"
  input_tokens, output_tokens, cache_read_tokens, cache_write_tokens  // optional integers
}
```

One query touches the heartbeat and, when buckets and a key are present, `MERGE`s the usage row. A second POST with the same key is a no-op. Missing buckets mean “the editor did not send counts,” which is a heartbeat and not a zero row. A zero row under that key would block a later real report.

How the hook fills the buckets:

- **Cursor.** Official schema on `afterAgentResponse` is the assistant text, and on `stop` is `status` and `loop_count`. Token fields are absent from that schema. A staff reply and a payload write-up describe optional `input_tokens`, `output_tokens`, `cache_read_tokens`, and `cache_write_tokens` on desktop `stop` and `afterAgentResponse`: the parent turn only, cumulative for that turn, the same numbers on both events, and `input_tokens` already includes the cache counts. `generation_id` is the idempotency key. Sending both events is safe because the second merge does not add. `postToolUse` has no counts in the schema; it is the heartbeat during the turn. Subagent tokens are outside those fields.
- **Claude Code.** Common hook JSON has `session_id` and `transcript_path` and no session token total. Parent usage is on assistant records in the transcript (`input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`). The transcript can lag the turn that just finished, so a `Stop` hook that reads it should be prepared to send the same message ids again on a later event; the merge makes that safe. The idempotency key is the assistant message id. `PostToolUse` usage on an Agent tool result is the subagent’s final request only, so it is a heartbeat for the parent shift and a usage row only when the hook is deliberately recording that subagent. Summing parent transcript rows counts what that session’s transcript shows.

Store the four buckets. Spend in tokens is their sum, with cache reads and writes included, because those are tokens the editor reported. Do not also store a running cumulative on the shift and add it again. Compaction and replay are how cumulative counters get counted twice or reset; per-event keys make a repeated snapshot a merge and a new message a new row.

Time is not a usage row and the hook does not send a duration. Time comes from the shift timestamps in Pattern 3.

### Pattern 5: Card phase is an aggregate of the task’s shifts

**What:** The task list adds a presence and a spend block the card can read without another request.

**When to use:** Mapping `get_all_tasks` (and the single-task read, so the task page matches the card).

**Trade-offs:** The list query grows a sum over that task’s shifts. At the size of one Meshwork graph that is cheap. The three views stay projections of one list.

```text
presence:
  any shift live      → "live"      (spinner)
  else any warning    → "warning"
  else                → "idle"

spend:
  tokens = sum of usage buckets on every shift of the task
  time   = sum of accounted time on every shift of the task
```

A live shift hides a sibling’s warning. Closed shifts stay in the sum and drop off the card indicator.

## Data Flow

### Request Flow

```
clock_in
  Agent → MCP clock_in(graph, task) → POST /v0/:graph/task/:id/shift/clock_in
        → one Cypher creates or returns the actor's open shift
        → hook's PostToolUse/postToolUse on that tool call stores session → shift id

heartbeat
  Editor event (tool, thought) → hook → POST /v0/me/shift/report (no buckets)
        → quiet-close query, then one Cypher sets last_heartbeat_at if still open

token report
  Turn-end event → hook reads counts (Cursor fields if present, else Claude transcript)
        → POST /v0/me/shift/report (buckets + idempotency key)
        → same Cypher: touch heartbeat, MERGE usage

warning
  Browser poll → GET all_tasks → shifts.rs marks warning from age
        → card reads presence == "warning" (no write for the warning itself)

auto-close
  Start of that GET, and start of every report
        → one Cypher sets closed_at = last_heartbeat_at, close_reason = quiet
        → later report matches no open shift, appends nothing

spend sum
  Same GET → sum usage rows and accounted time per task → card and task page
```

### State Management

- **API.** `AppState` stays the FalkorDB handle. No in-memory session table. A restarted API loses nothing the graph still holds.
- **Shift row.** `id`, `opened_at`, `last_heartbeat_at`, `closed_at`, `close_reason` (`clock_out` or `quiet`), `editor_session_id`. Edges `ON` the task and `BY` the actor.
- **Usage row.** `idempotency_key`, `source`, four integer buckets, `at`. Edge `OF` the shift. No `updated_at`. A correction is another key, which these editors do not need if the key is the generation or the message.
- **UI.** `graphStore` keeps the task list. `liveRefresh` (12s, visible tabs only) refetches it. `mergeById` still skips a canvas rebuild when the new value matches. Presence and spend have to be part of that equality check so a spinner appears when the numbers change and the layout stays put when they do not.
- **Hook.** Local session→shift map only. The actor token stays in the environment (`MESHWORK_MCP_TOKEN` is already how the MCP client authenticates). The map file does not contain the token. The script talks to the API base URL, the same host the UI uses (`http://localhost:8000` by default), on `/v0/me/shift/report`.

### Key Data Flows

1. **clock_in:** MCP to API to FalkorDB. Caller required, same as claim. Unknown task is 404 before any write. The new shift does not change `status`, assignees, or `updated_at` on the task. Several actors on one task mean several open shifts.
2. **clock_out:** MCP to API. One query closes the caller’s open shift on that task, sets `closed_at` to now and `close_reason` to `clock_out`, and refreshes `last_heartbeat_at` so the clock-out moment counts. A second clock-out returns the closed shift. Clock-out of another actor’s shift is 404.
3. **heartbeat:** Hook to API. Refreshes liveness. Tool events during the turn are what keep the spinner up between turn-end reports.
4. **token report:** Hook to API. Appends one usage row per editor event id. Task spend changes on the next poll.
5. **warning:** API to browser, computed. The card switches from spinner to warning when every live shift has aged past `warn_after` and at least one is still inside `close_after`.
6. **auto-close:** API to FalkorDB, lazy, on read and on report. The shift keeps the tokens already merged and the time up to the last heartbeat.
7. **spend sum:** FalkorDB to API to the task list to every view. Includes closed shifts. An actor who never claimed the task still counts if they clocked in.

Actor merge moves `(:Shift)-[:BY]->`. Deleting an actor detaches that edge and keeps the rows, the same way comments keep `author: null`. Deleting a task deletes its shifts and usage rows, the same way it deletes comments and events. `connection.rs` gains indexes on `Shift.id` and the usage idempotency key. `Actor.id` is already indexed for the “open shift for this actor” lookup.

## Build Order

Each step depends on the one above it except steps 2 and 3, which can land together once step 1’s routes exist.

1. **Shift ledger and phase in the API.** Labels, clock-in, clock-out, report, quiet-close query, spend and presence on the task read, `shifts.rs` tests, HTTP tests against FalkorDB. This is the contract. Quiet-close belongs here, with timestamps injected in tests, so the UI never invents a second definition of “quiet.”
2. **MCP `clock_in` and `clock_out`.** Thin wrappers. After this, an agent can open and close a shift and time accrues between the two. Token sums stay 0 until reports arrive. Depends on step 1.
3. **Editor hook.** Session map from the clock_in tool result, heartbeats on tool events, token rows on the turn-end event, fail-open. Depends on step 1’s report route. Parallel with step 2.
4. **Card spinner, warning, and spend.** Reads the fields step 1 put on the task list. Ship it with step 3. A card shipped before any hook will show a clocked-in shift age from `opened_at` into warning and then quiet-close, because clock-in is the only beat.

**Research flag for step 3–4:** Measure the gap between `postToolUse` / `PostToolUse` events on a real generation, including a long call that uses no tool, before locking `warn_after` and `close_after`. Confirm whether this Cursor build sends the optional token fields; if it does not, the hook still heartbeats and stores no zero row. Claude parent totals come from the transcript, which can lag `Stop`.

**What step 1 must already include so step 3 does not change the API:** report accepts a shift id or falls back to the single open shift; buckets are optional; the idempotency key is required when buckets are present; a mismatched `editor_session_id` is 409; a closed shift does not reopen.

## Scaling Considerations

| Scale | Architecture adjustments |
|-------|--------------------------|
| One team, one graph (Meshwork now) | Sum usage in the task-list query. 12 second poll. No websocket, no worker, no second database. |
| Many long-lived graphs, tens of thousands of usage rows | The first cost is the list query joining every usage row on each poll. Keep the rows as the source of truth and add a total on the shift, updated in the same `MERGE` query, so the list sums shifts instead of rows. |
| A hosted multi-tenant service | Out of scope for this cycle. The boundary that would move is the hook’s API URL and token, not the ledger shape. |

### Scaling Priorities

1. **First bottleneck:** task-list poll recomputing sums. Fix by storing the sum on the shift inside the report query. Do not add a stream processor.
2. **Second bottleneck:** report rate. Tool-call heartbeats are one small update each. That is fine. Inserting a usage node per tool call is the write that would hurt, and the editors do not provide per-tool parent totals anyway.

## Anti-Patterns

### Anti-Pattern 1: Presence stored in task status

**What people do:** Treat `IN_PROGRESS` as “the agent is working right now,” or add a status for warning.
**Why it's wrong:** Claim and liveness are different facts. Several actors can spend on one claimed task. A quiet shift would force a status write on a timer the task model does not have.
**Do this instead:** Leave status as the claim. Put liveness on the shift and aggregate it for the card.

### Anti-Pattern 2: Heartbeats as change-log events

**What people do:** Append an `(:Event)` on every hook call, or stash token totals in a task field that gets overwritten.
**Why it's wrong:** The activity feed becomes a trace, and an overwritten total cannot tell a retry from a new turn.
**Do this instead:** Update `last_heartbeat_at` in place. Append a usage row keyed by the editor event. Leave `(:Event)` for task field changes.

### Anti-Pattern 3: The model reports its own pulse

**What people do:** Add MCP tools `heartbeat` and `report_tokens` and ask the agent to call them.
**Why it's wrong:** A crashed or stuck agent is exactly when the call stops. The hook exists so the editor reports after the model has stopped calling tools.
**Do this instead:** MCP exposes clock_in and clock_out. The hook posts reports straight to the API.

### Anti-Pattern 4: Point the editor’s HTTP hook at the task API

**What people do:** Configure Claude’s `type: "http"` hook URL as `/v0/me/shift/report`.
**Why it's wrong:** An HTTP hook posts the editor’s event JSON and must answer in the hook control format. Cursor’s hooks are stdio commands, so a URL would cover only one editor. The task API would have to understand both protocols.
**Do this instead:** A command script reads stdin, posts Meshwork’s report body, and exits 0. On Claude, set `async: true` so a slow API does not hold the turn. Do not set Cursor `failClosed`.

### Anti-Pattern 5: Summing cumulative snapshots

**What people do:** Add `afterAgentResponse` to `stop`, or add a session-cumulative counter on every event, or write 0 when the token fields are missing.
**Why it's wrong:** Those two Cursor events repeat one turn. A cumulative counter replays and can jump backward on compaction. A zero row occupies the idempotency key.
**Do this instead:** One usage row per `generation_id` or per Claude message id. Merge on retry. Skip the row when the counts are absent.

### Anti-Pattern 6: A quiet-close worker, or a websocket, as the first design

**What people do:** Add a fifth long-running process, or replace the 12 second poll, so the spinner updates early.
**Why it's wrong:** The poll is already faster than a tool-call heartbeat. A worker duplicates the close rule. FalkorDB has no multi-statement transaction to share with one.
**Do this instead:** Close in one idempotent query on the reads and reports that already happen. Revisit a worker only if shifts must close while the API receives no traffic at all and something outside the API is reading the graph directly. Nothing in this system does that.

## Integration Points

### External Services

| Service | Integration pattern | Notes |
|---------|---------------------|-------|
| Cursor hooks | Project `.cursor/hooks.json`, `version` 1, command script. Events: `postToolUse` (beat), `afterAgentResponse` and `stop` (beat, and tokens when the fields are present). | `conversation_id` is stable across turns. `generation_id` changes per user message and is the usage key. `session_id` on `sessionStart` equals `conversation_id`. Cloud agents run this file from the repo; they can report only if they can reach the API. Local Compose is the path this cycle. |
| Claude Code hooks | `.claude/settings.json` command hooks. `PostToolUse` (beat, and the clock_in result), `Stop` (read `transcript_path`, post message rows). | Common fields include `session_id` and `transcript_path`. The transcript can lag the current turn. `async: true` on these hooks. HTTP hook type stays unused. Cloud sessions do not load a developer’s local `~/.claude/settings.json`; put the hook in the project settings if a cloud session should report. |
| Actor token | The hook and the MCP client use the same `mw_…` bearer. | The API resolves it with the existing `identify` middleware. Reports without a token are 401. The hook ignores 401/404/409 and exits 0. |

Meshwork still does not call a model provider. Counts enter only through the hook.

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| Hook ↔ API | `POST /v0/me/shift/report` | One body for beats and token rows. The hook does not know graph or task ids. |
| MCP ↔ API | `POST /v0/:graph/task/:id/shift/clock_in` and `clock_out` | Same handlers the tests call. MCP adds no shift rules of its own. |
| UI ↔ API | Existing `GET /v0/:graph/all_tasks` and `GET /v0/:graph/task/:id` | Response gains `presence` and `spend`. Thresholds are applied in `shifts.rs` before JSON is written, so the client does not reimplement them. |
| API ↔ FalkorDB | One Cypher per transition | Validate the task and the caller first on clock-in. The conditional create is the write. Report and quiet-close are each one query. Do not retry those writes. |
| Shift ↔ task status, dependencies, layout | None | `DEPENDS_ON` stays the blocking edge. Layout saves stay free of `updated_at`. A shift does not move the frontier. |

## Sources

- Meshwork as mapped in `.planning/codebase/ARCHITECTURE.md` and `.planning/codebase/INTEGRATIONS.md` (2026-12-10): four processes, MCP as REST client, claim as one conditional query, `liveRefresh` at 12 seconds, `(:Event)` as the task change log. Repo evidence.
- Claude Code hooks reference, https://code.claude.com/docs/en/hooks — lifecycle (session, turn, tool), common fields `session_id` and `transcript_path`, transcript lag, HTTP hooks and their response format, Agent-tool `usage` limited to the subagent’s final request. Fetched 2026-12-10. Provider `webfetch` classifies as LOW even when verified; the same lifecycle is repeated in the hooks guide (https://code.claude.com/docs/en/hooks-guide) and in search summaries, so the lifecycle claims are used at MEDIUM.
- Claude Code monitoring, https://code.claude.com/docs/en/monitoring-usage — `claude_code.token.usage` is an OpenTelemetry metric with `input`, `output`, `cacheRead`, `cacheCreation`. That pipeline is a different client. This design uses the transcript the hook can already see, and does not add a collector.
- Cursor hooks reference, https://cursor.com/docs/hooks — fetched 2026-12-10. Events include `postToolUse`, `afterAgentResponse`, `stop`, `sessionStart`. Common input has `conversation_id` and `generation_id`. Documented `afterAgentResponse` input is `text`. Documented `stop` input is `status` and `loop_count`. `sessionStart.session_id` is the same identifier as `conversation_id`. Token fields are not in this schema.
- Cursor staff reply on token fields (forum, 2026-08-13) and an independent payload observer (2026-08-23, https://chrisnas.github.io/posts/2026-08-23_spying-on-cursor-hooks/): desktop `stop` and `afterAgentResponse` can carry the same parent-turn token totals, fields optional, `input_tokens` includes cache counts, subagent tokens excluded. MEDIUM. The hook must keep working when the fields are absent.
- Presence without a worker: lazy sweep on read (session expiry stored as an absolute timestamp, filtered and removed on read) and a separate active / idle / gone scale from heartbeat age (https://www.snugnut.dev/docs/services/presence). MEDIUM. Their default TTLs assume a periodic heartbeat; they are not the numbers to copy.
- Append-only metering: idempotency as `source` + `id` (https://openmeter.io/blog/usage-deduplication), unique request id and insert-only rows (https://sublimecoding.com/blog/metering-llm-usage-phoenix, 2026-08-13), cumulative counters that replay or reset (https://agent-island.dev/blog/codex-token-replay-guard/, 2026-07-17). MEDIUM. The design uses per-event keys so it does not implement the cumulative replay rule.

---
*Architecture research for: live agent shifts on Meshwork's existing task API*
*Researched: 2026-12-10*
