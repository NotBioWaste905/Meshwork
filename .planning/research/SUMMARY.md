# Project Research Summary

**Project:** Meshwork
**Domain:** Live agent shifts — editor-hook presence and per-actor token/time spend on the existing task tracker
**Researched:** 2026-12-10
**Confidence:** MEDIUM

## Executive Summary

Meshwork already runs as four processes: a SvelteKit UI, a Rust API, an MCP server that only calls that API, and FalkorDB. This research covers the shift ledger added on top of that system. A shift is a per-actor session on a task. The task's spend is the sum of its shifts' tokens and time. A Cursor or Claude command hook reports heartbeats and token counts after clock-in. The card shows a spinner while heartbeats are fresh, a warning when they stop, and then closes that shift while keeping what was counted. `IN_PROGRESS` stays the claim. Graph, Board, and Table stay three views of one task list. The open Meshwork backlog is separate work; these findings do not re-plan dependencies, claim, comments, or the three views.

Build it inside the processes that already run. Clock-in and clock-out are API routes the MCP server forwards. The hook is a short-lived command script that POSTs a whitelisted body to the API with the actor's bearer token. Store four token buckets and the editor convention that produced them, and apply each editor event once. Derive live versus warning from server timestamps in a pure function. Close a quiet, hook-expecting shift in the API and end its duration at the last heartbeat. Use Python 3's standard library for the two hook scripts. Add no crate, collector, websocket, pricing table, or second service.

The failures that corrupt this product are double-counted turns, one integer that means uncached input in Claude and cache-inclusive input in Cursor, a later snapshot that shrinks the total, usage written only in a closing hook the crash skips, and a spinner stored as a flag or as task status. Put idempotent, monotonic, single-statement ingestion and a server-clock lease in the API before any hook is installed. Hooks fail open, print nothing, and never see a model call added just to count tokens. Confidence is MEDIUM on every file. Official hook pages were read on 2026-12-10. Cursor's published `stop` schema still omits the token fields a staff reply describes, so those fields stay optional. Five design points are disagreed across the research files and have to be locked in requirements before phase 1 is planned: open-shift cardinality, how a report names its shift, session-replace versus per-message rows, lazy close versus an in-process sweep, and whether a closed shift accepts a later usage report.

## Key Findings

### Recommended Stack

Stay on the stack in `PROJECT.md`. The hook is another client of the API that already runs. Details are in [STACK.md](STACK.md).

**Core technologies:**

- Existing Rust API (`axum` 0.6, `serde_json` 1, `uuid` 1.17, `tokio` 1): accept the report, store it in FalkorDB, authenticate with `Authorization: Bearer mw_…`. No new crate. The report body is a struct next to the existing API structs. Adding the route does not force an axum upgrade. The MCP crate tree stays on axum 0.8 because `rmcp` 3 requires it, and the hook does not call that port.
- Existing MCP server (`rmcp` 3, `schemars` 1.2): `clock_in` and `clock_out` only, forwarding the caller's bearer token. The MCP server still does not open FalkorDB and still does not see a model stream.
- Claude Code command hooks (current CLI reference, read 2026-12-10): `PostToolUse` is liveness, `Stop` is the usage event, `SubagentStop` can see the subagent transcript. `Stop` carries no usage object. The transcript is local and may lag the turn. `SessionEnd` is best-effort (default 1.5 second shared budget) and is not the crash path.
- Cursor command hooks (`hooks.json` schema version 1, read 2026-12-10): `postToolUse` is liveness, `stop` is the usage event when four optional integers are present. Documented `stop` input is `status` and `loop_count`. Token fields are a staff description, not the schema page. `sessionEnd` does not run for cloud agents and is not the shift clock.
- Python 3 standard library (`json`, `urllib.request`): two hook scripts, no pip package, no `jq`, no npm CLI. macOS does not ship `jq`. The API never imports these scripts.

**Supporting libraries:** none.

**Report shape STACK.md specifies** (other files disagree on binding and on replace-versus-rows; see Gaps): `editor` (`claude` or `cursor`), `session_id`, `generation_id` when Cursor scope is a turn, `kind` (`heartbeat` or `usage`), `model`, `usage_convention` (`anthropic_exclusive` or `cursor_inclusive`), `scope` (`session` or `turn`), and four non-negative integers named by Meshwork (`input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`). A heartbeat only moves the last heartbeat time. A usage body with the counts missing is a heartbeat, and it is stored as zeros under no circumstances. The API rejects a body that contains conversation text, tool payloads, `transcript_path`, `cwd`, `user_email`, or `command`, and writes nothing. Shift duration is computed on the server from `opened_at` to `closed_at` or to the last heartbeat. The hook does not send a duration.

**Convention formulas STACK.md locks, and PITFALLS.md agrees with the split:**

- `anthropic_exclusive`: `input_tokens` is the uncached remainder. Cache read and cache write are separate. Tokens processed are the four fields added together.
- `cursor_inclusive`: `input_tokens` already includes cache read and cache write. Uncached input is `max(0, input_tokens - cache_read_tokens - cache_write_tokens)`. Tokens processed are `input_tokens + output_tokens`. Adding the four fields double-counts cache.

`output_tokens` already includes reasoning tokens on both sides. There is no thinking-token field and no dollar field. `model` is stored as a label, not as a price key.

**Version constraints:** Claude JSONL layout is internal and can change; parse only the Messages API usage integers. Cursor schema stays at version 1, and missing token integers remain a legal heartbeat. Do not let Cursor's third-party hook loader also run the Claude script: the event names map and the payloads do not, so one script would double-count or look for Anthropic objects in a Cursor transcript.

### Expected Features

Scope is the shift ledger only. Boards, comments, dependencies, and claim already exist. Full landscape is in [FEATURES.md](FEATURES.md).

**Must have (table stakes) — v1:**

- Clock in and clock out per actor on a task. A second clock-in while that actor's shift on that task is open returns the same shift. People and agents use the same actor identity.
- Task token total and task time total are the sums of that task's shifts, with each actor visible. A shift with time and zero tokens still counts. The claim does not absorb anyone else's spend.
- Hook reports bind to the editor session clock-in registered, and each number is applied once (a Cursor turn once per `generation_id`; a Claude running total kept as a max for that session, with a drop treated as a new counter).
- Spinner while work heartbeats are fresh. Warning when a hook-expecting shift goes quiet. The actor is named. Graph, Board, and Table show the same marks. Opening the editor, and a status-line poll tick, are not heartbeats.
- Warn, then auto-close. Duration ends at the last heartbeat. Tokens already stored stay. Explicit clock-out during the warning seals the shift. A usage report that arrives after the quiet close still updates that shift and does not bring the spinner back.
- A shift that never registered an editor session waits for clock-out. Meshwork cannot see a keyboard, so the quiet timer does not apply to it.
- Clock-in, clock-out, and auto-close are visible as something that happened, with the actor and the reason. Task status stays whatever claim and edit already set.

**Should have (after the sum is trusted) — v1.x:**

- Show input, output, and cache separately. Store the parts in v1; the card total can be one number until someone asks why input is large.
- Show the model on a shift. Persist it with the usage report in v1.
- One actor's spend across tasks.
- A "waiting on a person" state distinct from "heartbeats stopped", once real sessions show the warning firing on permission prompts. Cursor's Claude-hook mapping does not include `PermissionRequest`.
- An estimated USD figure labeled as an estimate. Cursor hooks have no cost field. Claude's status-line cost is a client list-price estimate.

**Defer (v2+):**

- Subagent tokens inside the parent shift. v1 publishes what the parent hook sent and does not call that a full tree. Cursor `subagentStop` has no token fields in the published schema. Claude's Agent-tool result is the subagent's final request only.
- Threshold alerts.
- Hand edits to a closed shift.
- Any comparison against provider billing. A check, never a second ledger.

**Leave out:**

- The API or MCP server reading the chat, the transcript, or a provider stream.
- Cursor Admin API, Anthropic admin or analytics APIs, or an invoice as the task ledger.
- Setting `IN_PROGRESS` from clock-in or clearing it on clock-out.
- Clock-in or a spinner on session open.
- One running timer per actor that stops the previous task.
- An idle dialog that blocks close.
- Auto-close of a shift that was never going to send heartbeats.
- Inventing tokens by tokenizing text.
- Adding cache on top of an inclusive input total, or adding both `stop` and `afterAgentResponse`.
- A dollar amount presented as the bill.
- Storing the prompt, the reply, or a session replay on the task.

### Architecture Approach

A shift is a new record beside the task. The editor hook is a fifth client of the API, alive only for one event. It never opens FalkorDB and it never calls MCP. The browser keeps the existing ~12 second poll. Full patterns are in [ARCHITECTURE.md](ARCHITECTURE.md). Where this file disagrees with STACK.md, FEATURES.md, or PITFALLS.md, the disagreement is in Gaps; the component split below is shared.

**Major components:**

1. **Editor hook** (`scripts/`, wired from `.cursor/hooks.json` and `.claude/settings.json`) — one hook event becomes one API report. Fail open. Timeout 10 seconds. Exit 0. Empty stdout. No Cursor `failClosed`, no Claude `onFailure: "block"`, no `decision`, no `followup_message`.
2. **MCP server** — `clock_in` and `clock_out` in `meshwork/mcp_rs`, HTTP forwarded in `backend.rs`, response types kept in step with `schemas.rs`. No shift rules of its own.
3. **Rust API** — handlers in `lib.rs`, Cypher in `db.rs`, pure phase, accounted time, and spend rules in a new `shifts.rs` (same role as `frontier.rs`). Validate, then one write. Do not retry writes in the connection layer.
4. **Browser** — `api.ts` and `graphStore.svelte.ts`. Presence and spend are fields on the task list the three views already share. The card does not fetch shifts per task and does not grow a second timer. `mergeById` includes presence and spend so a spinner appears when the numbers change and the layout stays put when they do not.
5. **FalkorDB** — `(:Shift)-[:ON]->(:Task)`, `(:Shift)-[:BY]->(:Actor)`, `(:Usage)-[:OF]->(:Shift)`, in the existing graph. Indexes on `Shift.id` and the usage idempotency key, added in `connection.rs`. Actor merge moves the `BY` edge. Deleting an actor detaches it and keeps the rows. Deleting a task deletes its shifts and usage rows.

**Patterns to follow:**

- Clock-in is one conditional Cypher statement, the same shape as claim. Unknown task is 404 before any write. The new shift does not change task `status`, assignees, or `updated_at`.
- Clock-out closes the caller's open shift on that task, sets `close_reason` to `clock_out`, and counts time through the clock-out moment. A second clock-out returns the closed shift. Another actor's shift is 404.
- Warning is computed at read time from heartbeat age. Quiet close is a stored transition (`closed_at` set from the last heartbeat, `close_reason` `quiet`). Accounted time for a live shift runs to now; for a warning or a quiet close it runs to the last heartbeat; for an explicit clock-out it runs to `closed_at`.
- Token rows are append-only, keyed so a retry is a no-op. Heartbeats do not insert usage rows and do not append task `(:Event)` rows. Missing buckets are "the editor sent no counts", which must not occupy the idempotency key with a zero row.
- The task list carries a presence block and a spend block. Thresholds are applied in `shifts.rs` before JSON is written. Closed shifts stay in the sum.
- With no open shift the API answers 404, the hook exits 0, and the agent keeps working. A hook does not open a shift by itself.
- Reports without the owner's bearer token are 401. The hook ignores 401, 404, and 409 and exits 0. The token stays in the environment (`MESHWORK_MCP_TOKEN` or Claude `allowedEnvVars`). Committed hook config names the variable. The token is not in the JSON body, the repo, or hook stdout.

**Build order the architecture file gives:** (1) ledger, phase function, report route, quiet close, and spend on the task read, with HTTP tests; (2) MCP clock tools; (3) editor hook, parallel with (2) once the report route exists; (4) card, shipped with the hook. A card shipped before any hook will age a clocked-in shift from `opened_at` into warning and then close, because clock-in is the only beat that shift has had. Phase suggestions below split (1) so usage rules and the lease are each tested before a hook exists, and they keep the card after the hook.

**Scale for this cycle:** one team, one graph. Sum in the task-list query. The first later bottleneck is that poll joining every usage row; the fix is a total on the shift updated inside the same `MERGE`, still not a stream processor. A hosted multi-tenant boundary is out of scope. The hook's API URL and token would move; the ledger shape would not.

### Critical Pitfalls

Full list, warning signs, and the "looks done but isn't" checks are in [PITFALLS.md](PITFALLS.md). These five decide phase order.

1. **Overlapping usage snapshots** — Cursor `stop` and `afterAgentResponse` repeat one `generation_id`. Claude transcript lines that share a message id repeat one request. A resumed session total already includes earlier turns. Give every report an idempotency key and a declared shape. A second POST of the same key returns the same totals. Subscribe to Cursor `stop` only; keep the key so a duplicate event cannot add.
2. **One integer for two editor meanings, and a missing field stored as zero** — Claude `input_tokens` is the uncached remainder. Cursor staff describe `input_tokens` as already including cache. The published Cursor schema omits the four fields, so an event with no counts is common. Store four integers plus the convention. A follow-up event with no usage fields leaves buckets unchanged. Keep two hook readers. PITFALLS.md names the conventions `cursor_turn` and `anthropic_request`; STACK.md names the same split `cursor_inclusive` and `anthropic_exclusive`. Use the STACK.md names in the API.
3. **A later report shrinks or zeroes the total** — Transcript lag, compaction, `/clear`, a crash result with a zero cost, and a deleted transcript are all smaller than the true session. Committed buckets for a snapshot id may rise or accept a new key. A zero, an absent field, or an unreadable file is no update. On a new `session_id` or a counter reset, open a new snapshot so the old one stays. Per-step Claude `output_tokens` on assistant messages is a placeholder in the Agent SDK cost guide; prefer result usage for output when that message exists.
4. **Tokens saved only in the closing hook** — Claude `Stop` does not run on user interrupt. API errors fire `StopFailure`. A killed process runs neither. `SessionEnd` and Cursor `sessionEnd` are the wrong flush (short budget, missing file, no token fields, cloud agents skip `sessionEnd`, non-interactive CLI omits `stop`). Write a usage row on every event that actually carries counts, including `StopFailure`. Auto-close keeps accepted rows. A usage report after close may still raise totals and must leave the shift closed.
5. **Liveness stored as a flag, and the quiet gap billed** — The crash never reaches clock-out, so a `live` boolean or a reused `IN_PROGRESS` never clears. Client timestamps can sit in the future and pin the spinner. One `last_seen` on the task hides a dead shift behind a live sibling. Setting `closed_at` to the reaper's now bills the silence. Store the server receive time. Derive spinner and warning on read. Duration stops at the last heartbeat. Explicit clock-out ignores later heartbeats. Graph, Board, and Table render server fields. A heartbeat does not bump task `updated_at` and does not append a task event.

Also required in the same early phases, from the rest of that file: one Cypher statement for the report (a read-modify-write in Rust loses concurrent updates, and a retried delta applies twice); the hook must not block the agent or answer with a stop-hook decision; clock-in, heartbeat, usage, and clock-out require the shift owner's bearer token, because `/v0/` without a token is still served as nobody.

## Implications for Roadmap

Suggested phases below are the shift slice only. `PROJECT.md` also keeps the open Meshwork backlog in this cycle. Do not fold that backlog into these phases, and do not reopen `DEPENDS_ON`, claim, or the three views.

The four files agree on this order: the ledger and the ingestion rules exist before any hook is installed; the lease uses the same write; reporters come after the API will accept a safe report; display comes after the lease fields exist and is checked on every view. ARCHITECTURE.md's build order matches that, with MCP clock tools as soon as the clock routes exist, and the card shipped together with the hook rather than before it.

### Lock these in requirements before phase planning

These are disagreements, not gaps in reading. Each file is internally consistent. The roadmap should record one choice and point the dissenting file at it.

| Decision | Recommendation | Who disagrees |
|----------|----------------|---------------|
| How many shifts one actor may have open | One open shift per actor per task. Another task is another shift. A second clock-in on the same task returns the open shift. | STACK.md and ARCHITECTURE.md: at most one open shift per actor, and a second task is 409. That makes the bearer token enough to find the shift, and it forbids the parallel tasks FEATURES.md treats as table stakes. `PROJECT.md` forbids one shift per task and forbids spend only for the claimer; it does not require the global one-open rule. |
| How a report names its shift | Clock-in returns `shift_id` and registers `editor_session_id`. The hook sends both. An unknown session does not attach to whichever shift is open. Zero matches, or more than one candidate, writes nothing (404 or 409) and the hook exits 0. | STACK.md: the hook sends no shift id and no task id; the bearer selects the single open shift; the first report binds `session_id`. That route only works with the global one-open rule. ARCHITECTURE.md allows omitting `shift_id` when the actor has exactly one open shift. PITFALLS.md refuses a report with no `shift_id`. |
| Claude totals | Per assistant message id, convention `anthropic_exclusive`, four fields summed. A full-transcript re-read is a snapshot for that transcript id and may only raise the committed total. Deduplicate lines that share a message id. Do not use status-line `current_usage` or `total_cost_usd` as the ledger. | STACK.md replaces the whole session snapshot on each `Stop`. FEATURES.md keeps a status-line running total by max and, in one note, treats Claude `input_tokens` / `total_input_tokens` as already including cache. That note matches the status-line window, not the Messages API object STACK.md and PITFALLS.md use. |
| Cursor totals | `stop` only, upsert by `generation_id`, convention `cursor_inclusive`, total = `input_tokens + output_tokens`. Missing integers are a heartbeat. | ARCHITECTURE.md also subscribes to `afterAgentResponse` and relies on the merge. That is safe if the key is shared, and it misses the headless CLI, where `afterAgentResponse` does not fire. ARCHITECTURE.md also says spend is the sum of the four buckets including cache, which double-counts this convention. |
| After quiet close | A later usage report may raise buckets on that closed shift and must not reopen the spinner or move the heartbeat back into the live window. | ARCHITECTURE.md: the report matches no open shift and appends nothing. FEATURES.md and PITFALLS.md both keep the late raise, because Cursor totals arrive at turn end and a short quiet timer would otherwise drop the turn. |
| Who runs the quiet close | Lazy close: the next task-list read and the next report run one idempotent Cypher update. Warning stays derived. No scheduler crate and no fifth process. While nobody reads and nobody reports, a row may sit past the deadline; nothing outside the API reads this graph. | STACK.md wants an in-process `tokio::time::interval` sweep so the shift closes with no traffic. PITFALLS.md allows either a read or a sweeper query. |
| Which shifts the quiet timer applies to | Only a shift that registered an editor session. A manual shift waits for clock-out. | ARCHITECTURE.md starts `last_heartbeat_at` at `opened_at` for every shift, so a clock-in with no hook ages into warning and close. `PROJECT.md` says clock-in tells Meshwork to expect reports, which supports limiting the timer to shifts that actually registered a session. |
| Where clock-in, clock-out, and auto-close are recorded | On the shift: actor edge, timestamps, `close_reason`. Heartbeats and usage rows are not task events and do not change task `updated_at`. | FEATURES.md also wants those three lifecycle facts in the task change log (P1). ARCHITECTURE.md writes no `(:Event)` on clock-in because task fields do not change. PITFALLS.md keeps shift identity off the task change log. Requirements should say whether the activity feed shows the three lifecycle events. The shift row has to show them either way. |
| What the card shows when one shift is live and another is quiet | Per-shift state on the task payload, actor named, plus a task-level spinner while any shift is fresh. A live coworker does not hide a quiet one. Same fields on Graph, Board, and Table. | ARCHITECTURE.md collapses the task to one enum: any live, else any warning, else idle. That enum hides the sibling warning. |
| Heartbeats during a long tool-less generation | Accept the gap. Set the warning threshold longer than one silent generation, after measuring real hook spacing. Optional Claude status-line command as an extra heartbeat only, never as a token source. Do not start a background sleep from a hook. | PITFALLS.md wants a timer inside the hook process for the life of that process. A command hook is spawned per event and exits. A timer that outlives the event is the detached loop STACK.md rejects, because nothing in clock-out reliably kills it. |

Paths follow the cardinality choice. If the hook sends `shift_id`, ARCHITECTURE.md's `POST /v0/me/shift/report` and `POST /v0/:graph/task/:id/shift/clock_in` (and clock-out) match the rest of the API. STACK.md's `POST /v0/shifts/report` matches bearer-selected binding. Pick the path in requirements with the cardinality row, not during hook installation.

### Phase 1: Shift ledger

**Rationale:** Every later rule keys off a shift id, an actor, and a task. Installing a hook first has nowhere safe to write. This phase is the conditional write the codebase already uses for claim.
**Delivers:** `(:Shift)` linked to the task and the actor; clock-in and clock-out; the cardinality rule from the table above; owner bearer token required; `close_reason` stored; task `status`, assignees, `updated_at`, and the frontier unchanged by clock-in. MCP `clock_in` and `clock_out` land here, as thin wrappers, once the routes exist. Time can accrue between clock-in and clock-out with token sums still zero.
**Addresses:** Per-actor clock-in and clock-out; several shifts on one task; the sum's identity (who spent); manual shifts defined as shifts with no registered editor session; status left unchanged.
**Avoids:** Treating the editor session as the shift (Pitfall 4). Anonymous clock-in (Pitfall 8). Presence stored in task status (Architecture anti-pattern 1). A model-invoked MCP tool as the source of heartbeats.
**Uses:** Existing axum 0.6 API, FalkorDB, `uuid`, parameterized Cypher, MCP as a REST client. No new crate.
**Implements:** Shift row and clock routes. Indexes in `connection.rs`.

### Phase 2: Usage ingestion

**Rationale:** The hook will retry, both editors will omit fields, and the two conventions are not interchangeable. Those rules have to be true in one Cypher statement before a script sends a real payload. Token sums stay zero until this phase, which is acceptable.
**Delivers:** The report route and body from the locked contract. Four buckets, `usage_convention`, `model`, idempotency key. Cursor turn upsert and Claude message-id rows. Monotonic snapshots. Absent or zero-from-missing means no update. A closed shift can still accept a raising usage report and cannot return to live. Task spend on the task read is the sum of usage rows. One statement touches the heartbeat and, when buckets and a key are present, merges the usage row.
**Addresses:** Idempotent hook reports; task token total as a sum of shifts; store the breakdown and the model even if the card does not show them yet.
**Avoids:** Overlapping snapshots (Pitfall 1). Mixed `input_tokens` meanings and zero wipes (Pitfall 2). Shrinking totals (Pitfall 3). Read-modify-write across two queries (Pitfall 7). A pricing table, OTEL `gen_ai.usage.*` as the stored schema, and estimated tokens.
**Uses:** `serde_json` for the whitelist. Pure tests in `shifts.rs` with fixture JSON for both conventions, including a Cursor payload where cache is inside `input_tokens`.
**Implements:** `(:Usage)` and the report handler. The hook script is not in this phase. Tests can POST the body directly.

**Research flag:** yes. This is the phase that has to freeze the disagreed accounting rules against a sample Claude JSONL snippet and a sample Cursor `stop` payload, both free of real prompts.

### Phase 3: Live presence

**Rationale:** Spinner, warning, and duration are one function of server timestamps. The UI must not invent a second definition, and the hook must not close the shift. Ship the function with injected `now` and with `warn_after` and `close_after` as parameters. Do not treat the first chosen numbers as final.
**Delivers:** `shifts.rs` phase and accounted-time rules; lazy quiet close on task-list read and on report; server receive time as the only lease clock; duration that excludes the quiet gap; explicit clock-out that later heartbeats cannot reopen; the human-shift exemption; presence and spend fields on `GET all_tasks` and the single-task read. Threshold numbers are placeholders, longer than a demo's guess and explicitly temporary.
**Addresses:** Warning, auto-close, keep counted tokens and time, manual shifts exempt, same server fields for every view.
**Avoids:** A stored `live` flag, client clocks, billed silence, a sibling shift hidden by one task-level `last_seen` (Pitfall 6). A quiet-close worker as a fifth process (Architecture anti-pattern 6). Copying Toggl's 10 minutes or a chat-presence TTL of tens of seconds. Heartbeat rows in the change log and task `updated_at` churn.
**Uses:** The same single Cypher write as Phase 2. Unit tests with injected timestamps. No websocket.
**Implements:** Derived warning, persisted quiet close, presence aggregate that still lists each open shift.

**Research flag:** the lease pattern itself is settled enough to skip a research pass. The numeric thresholds are not. Leave them open until Phase 4 measures real gaps between tool hooks, including a long generation that calls no tool.

### Phase 4: Editor reporters

**Rationale:** Reporters come after the API rejects a bad report, ignores a duplicate, and refuses a shrink. Clock-in from Phase 1 is what tells Meshwork to expect these reports.
**Delivers:** Two Python 3 standard-library scripts, one per editor, checked in with sample payloads. Claude: `PostToolUse` heartbeat, `Stop` and `StopFailure` read the local transcript, sum usage integers, dedupe message ids, `SubagentStop` only when that file is present and the locked subagent rule says to record it. Cursor: `postToolUse` heartbeat, `stop` usage only when all four integers are present, `generation_id` as the key. Both: whitelist POST, bearer header from the environment, empty stdout, exit 0, timeout 10 seconds, one retry of a failed POST in the script, no write retry in the API. Project hook config, not a user-only config, if a cloud session should report. Cursor must not also load the Claude hook through third-party mapping. A non-interactive Cursor run that never emits usage events closes with an incomplete mark rather than an invented total.
**Addresses:** Hook reports of tokens and heartbeats; fail-open so a down API does not stop the agent; binding to the shift clock-in registered.
**Avoids:** Usage only at `sessionEnd` / `Stop` (Pitfall 5). The hook blocking or continuing the agent (Pitfall 7). Token in the body or in `hooks.json` (Pitfall 8). HTTP hooks, `mcp_tool` hooks, `prompt` and `agent` hooks. Forwarding `transcript_path`. A detached heartbeat daemon. ccusage, tiktoken, and the Admin APIs.
**Uses:** Python 3 already on the machine. Existing API base URL (`http://localhost:8000` by default), never the MCP port.
**Implements:** `scripts/` hook plus `.cursor/hooks.json` (`version` 1, `postToolUse` and `stop`) and `.claude/settings.json` (`PostToolUse`, `Stop`, `SubagentStop`, command type). Confirm the clock-in tool-name string from one real payload when the hook is written (`mcp__meshwork__clock_in` on Claude; Cursor MCP tool events via `postToolUse` / `afterMCPExecution`).

**Research flag:** yes. Confirm whether this Cursor build sends the optional token fields. Treat a build that omits them as a heartbeat. Measure hook gaps, including a silent generation, and only then replace Phase 3's placeholder thresholds. Claude's JSONL envelope is internal; keep the parser on the four integers. Cloud agents can report only if they can reach the API; local Compose is the path for this cycle.

### Phase 5: Shift display

**Rationale:** The card is a projection of fields Phases 1–3 already put on the task list. Shipping it before the hook makes every fresh clock-in look quiet. Shipping it in the same wave as the hook, once a real heartbeat can land, matches ARCHITECTURE.md.
**Delivers:** Spinner and warning from server fields, actor named, per-shift state plus a task-level spinner while any shift is fresh. Token sum and time sum on the card and the task page. Graph, Board, and Table stay on `graphStore`. The 12 second `liveRefresh` stays the transport. Closed-by-quiet still shows the tokens and the time up to the last heartbeat, and says reports stopped.
**Addresses:** Live presence on every view; the sum a person checks; warning distinct from `BLOCKED` and from `IN_PROGRESS`.
**Avoids:** A client `setTimeout` lease. A warning styled as `BLOCKED`. One spinner with no per-shift detail. A new poll loop, websocket, or store library.
**Uses:** Existing SvelteKit 2 / Svelte 5 UI. No new npm package.
**Implements:** Task payload fields already fetched. Equality check in `mergeById` includes presence and spend.

**Research flag:** no. Skip a research pass. Verify the same fixture on Graph, Board, and Table, and verify a heartbeat does not move the task in "recent" or append a task event.

### Phase Ordering Rationale

- Phases 1–3 are the API contract. They are independently testable against FalkorDB with no editor installed. Phase 2 depends on Phase 1's shift id. Phase 3 uses Phase 2's single report write so the lease and the ledger cannot tear.
- MCP clock tools sit in Phase 1 because they add no ledger rules. The hook sits in Phase 4 because it is the untrusted client those rules exist to contain.
- The card sits in Phase 5, with the hook available, so a clocked-in shift is not immediately aged into a warning by the only beat it has (`opened_at`).
- v1.x (breakdown on the card, model label, per-actor totals across tasks, waiting-on-a-person, labeled USD estimate) waits until a task sum has been checked against the editor. v2 (subagent rollup, threshold alerts, hand edit of a closed shift, billing comparison) waits on a hook that actually names child usage, or on a real dispute. Do not call the v1 sum a complete tree.
- Grouping matches the code boundaries: `shifts.rs` and `db.rs` in Phases 1–3, `mcp_rs` tools in Phase 1, `scripts/` plus editor settings in Phase 4, `api.ts` and `graphStore.svelte.ts` in Phase 5. `schemas.rs`, the MCP model, and `api.ts` change in the same phase as any field they share.

### Research Flags

Phases likely needing deeper research during planning:

- **Phase 2:** Accounting contract. The files disagree on session replace, per-message rows, and status-line totals. Cursor token fields are not in the published schema. Freeze fixtures before implementation.
- **Phase 4:** Live editor behavior. Confirm token fields on a current Cursor build, transcript lag on Claude `Stop`, the clock-in tool name on `postToolUse`, CLI and cloud gaps, and the real spacing of heartbeats. Feed the spacing back into Phase 3's thresholds.
- **Phase 3 (numbers only):** `warn_after` and `close_after` stay parameters until that measurement. The lease pattern does not need a research pass.

Phases with standard patterns (skip research-phase):

- **Phase 1:** Conditional Cypher create, bearer auth, and indexes already exist in this codebase. The open product decisions are in the table above; they are requirements choices, not missing domain research.
- **Phase 3 (mechanism):** Lazy close on read and on report, server clock, duration to the last heartbeat. Documented in ARCHITECTURE.md and PITFALLS.md. Skip further pattern research once requirements pick lazy close over the tokio sweep.
- **Phase 5:** Existing task-list poll and shared store. No new client stack.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | MEDIUM | Official Claude and Cursor hook pages were read 2026-12-10 and agree on event names, fail-open behavior, and Claude's lack of a usage object on `Stop`. Cursor token fields are staff forum text (August and November 2026), not the schema. Claude JSONL layout is documented as internal. No new-package recommendation is load-bearing. |
| Features | MEDIUM | Table stakes line up with Jira worklogs, Langfuse/LangSmith ingestion, and idle-timer products, cross-checked on 2026-12-10. Context7 was not available for that pass. One FEATURES.md note treats Claude `total_input_tokens` as cache-inclusive; that matches the status line, not the Messages API usage object used by STACK.md and PITFALLS.md. Linear worklogs were not confirmed and should not be copied. |
| Architecture | MEDIUM | Component boundaries are from the existing Meshwork codebase map (repo evidence). Hook field placement is the same MEDIUM editor docs. The lazy-close and append-only patterns cite metering and presence write-ups at MEDIUM, and they conflict with STACK.md's sweep and with the late-usage rule in FEATURES.md and PITFALLS.md. |
| Pitfalls | MEDIUM | Lifecycle, timeouts, and Claude usage rules match the official pages. The schema-versus-staff contradiction is explicit. The `SessionEnd` deleted-transcript case is a reported race, not guaranteed current behavior. Presence articles describe a lease; their browser-timer numbers do not apply to editor hooks. |

**Overall confidence:** MEDIUM

### Gaps to Address

- **Open-shift cardinality and report binding:** Lock the requirements table before writing the report route. The route in STACK.md and the route in ARCHITECTURE.md are different products.
- **Claude session replace versus per-message rows versus status-line max:** Phase 2 fixtures decide this. Until then, do not implement three writers.
- **Late usage after quiet close:** ARCHITECTURE.md drops it; FEATURES.md and PITFALLS.md apply it without reopening the shift. The recommendation is the latter. A Phase 2 test should POST usage after close and assert the spinner stays off and the total does not fall.
- **Quiet-close mechanism:** Recommendation is lazy close. If requirements choose the tokio interval, it still has to call the same `shifts.rs` cutoffs and the same one Cypher update. It must not be a second worker or a scheduler crate.
- **Manual shifts:** FEATURES.md exempts them. ARCHITECTURE.md's clock starts at clock-in for every shift. Encode the exemption in the phase function or every clocked-in person will auto-close.
- **Change log:** Decide in requirements whether clock-in, clock-out, and auto-close appear in the task activity feed. Heartbeats and token rows stay off that feed in every file that mentions them.
- **Card aggregate:** ARCHITECTURE.md's single presence enum hides a quiet shift behind a live one. FEATURES.md and PITFALLS.md require per-shift marks. Phase 5 should follow the per-shift payload.
- **Long generations:** The warning will fire during a tool-less turn if the threshold is short. That is a property of command hooks. Measure in Phase 4. Do not "fix" it with a detached sleep.
- **Subagents in v1:** Parent totals omit them (Cursor staff; Claude `usage` versus `modelUsage`). v1 must not label the sum as the full tree. A separate row only when a hook payload actually carries child usage.
- **Cursor CLI and cloud:** Non-interactive CLI omits the usage hooks (staff, 2026-08-21, MEDIUM). Cloud agents skip `sessionEnd` and may not reach a localhost API. Record an incomplete shift. Do not invent counts from a transcript the CLI may not have filled.
- **Threshold numbers:** Unset on purpose. `warn_after` shorter than `close_after`, both longer than one silent generation and longer than the 12 second poll only in the sense that the poll paints a phase the API already decided. The poll does not define the lease.
- **Convention enum spelling:** Implement `anthropic_exclusive` and `cursor_inclusive`. PITFALLS.md's `anthropic_request` and `cursor_turn` are the same split under other labels.

## Sources

### Primary (HIGH confidence)

None. Every research file rates its sources MEDIUM. Official pages were fetched, and the Cursor schema contradicts the staff reply on token fields, so those pages were not upgraded to HIGH. Repo evidence for the current four-process layout is in `.planning/codebase/ARCHITECTURE.md` and `.planning/codebase/INTEGRATIONS.md` (2026-12-10), cited by ARCHITECTURE.md.

### Secondary (MEDIUM confidence)

- https://code.claude.com/docs/en/hooks — command hooks, `PostToolUse`, `Stop` with no usage object, `Stop` skipped on user interrupt, `StopFailure`, `SubagentStop`, `SessionEnd` 1.5 second budget, transcript lag, HTTP hook body equals the event. Read 2026-12-10.
- https://code.claude.com/docs/en/hooks-guide — HTTP hook example, `allowedEnvVars`. Read 2026-12-10.
- https://code.claude.com/docs/en/statusline — `refreshInterval` runs while idle; `current_usage` and `total_input_tokens` are the current window; `cost.total_cost_usd` is a local estimate. Read 2026-12-10.
- https://code.claude.com/docs/en/monitoring-usage — metric types `input` / `output` / `cacheRead` / `cacheCreation`; logs can include `user_prompt`; transcript format called internal. Read 2026-12-10.
- https://code.claude.com/docs/en/sessions — JSONL path; entry format can change between versions. Read 2026-12-10.
- https://code.claude.com/docs/en/agent-sdk/cost-tracking — dedupe message ids, placeholder per-step output, `usage` versus `modelUsage`, resumed totals, crash result may be zero. Read 2026-12-10.
- https://platform.claude.com/docs/en/build-with-claude/prompt-caching — `input_tokens` excludes cache read and cache write. Read 2026-12-10.
- https://cursor.com/docs/hooks — schema version 1, `postToolUse`, `stop`, `afterAgentResponse`, `sessionEnd`, `conversation_id`, `generation_id`. Token fields absent from the schema. Read 2026-12-10.
- https://cursor.com/docs/reference/third-party-hooks — Claude event names map onto Cursor events and both configs run. `PermissionRequest` is not mapped. Read 2026-12-10.
- https://cursor.com/docs/cloud-agent/api/endpoints — run execution status versus agent `ACTIVE`. Read 2026-12-10.
- https://forum.cursor.com/t/how-to-obtain-token-usage-per-request/168317 — staff: optional turn totals, inclusive `input_tokens`, same numbers on `stop` and `afterAgentResponse`, no subagent tokens, no tokens in the Cursor transcript (2026-08-13, 2026-08-17).
- https://forum.cursor.com/t/real-time-cost-governance-using-cursor-hooks/178548 — staff: desktop `stop` carries the four fields; hooks do not carry cost (2026-11-16).
- https://forum.cursor.com/t/hooks-afteragentresponse-afteragentthought-not-firing-in-headless-cli/156220 — `afterAgentResponse` does not fire in the headless CLI (2026-03-30).
- https://forum.cursor.com/t/cursor-cli-omits-beforesubmitprompt-afteragentresponse-and-stop-hooks-loses-token-usage-and-emits-inconsistent-generation-id-values/169059 — non-interactive CLI omits the usage hooks (2026-08-21).
- Langfuse sessions, users, and token/cost (ingest usage; do not estimate tokens from text); LangSmith users and cost (child runs need the thread id); OpenTelemetry GenAI attributes (`gen_ai.usage.input_tokens` includes cached tokens and is Development stability; conversation id only when the client already has one).
- Jira issue worklogs (many authors, issue total is the sum). Per-person totals across issues are not a JQL feature.
- Toggl, Harvest, and Clockify idle detection (warn, then a person chooses; the idle tail is not billed). The 10 minute default is not the agent threshold.
- Meshwork `PROJECT.md` constraints: existing stack, hook-reported usage, bearer-token actor, one atomic Cypher statement, `DEPENDS_ON` unchanged, `IN_PROGRESS` means claimed.

### Tertiary (LOW confidence)

- https://chrisnas.github.io/posts/2026-08-23_spying-on-cursor-hooks/ and https://github.com/langfuse/cursor-observability-plugin — observers that match the staff field list. Not an independent billing measurement.
- https://github.com/anthropics/claude-code/issues/30217 — reported `SessionEnd` race where the transcript is already gone (2026-03-02). The published schema still includes `transcript_path`.
- https://github.com/stablyai/orca/pull/5731 — false Running spinner from treating session open as work (merged 2026-06-19). Single product's fix; used as a warning, not as a schema.
- https://agentminutes.dev/docs/token-comparison/ — agrees with the Claude cost page and the Cursor staff reply; search fetch.
- Presence write-ups (snugnut, seeitflow, real-time-websocket) and metering write-ups (openmeter idempotency, insert-only usage rows, cumulative counters that replay). MEDIUM for the pattern in the source files, and the wrong place to copy numeric TTLs. Listed here so the roadmap does not treat those TTLs as measured for Meshwork.
- Linear cycle time from status timestamps. A native Linear worklog control was not confirmed. Do not copy Linear for this feature.

---

*Research completed: 2026-12-10*
*Ready for roadmap: yes*
