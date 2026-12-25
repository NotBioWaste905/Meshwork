# Pitfalls Research

**Domain:** Live agent shifts — editor-hook heartbeats, session token totals, and time-on-task added to an existing task tracker
**Researched:** 2026-12-10
**Confidence:** MEDIUM

Confidence follows the research-store seam: cross-checked web findings are MEDIUM. Cursor's and Claude Code's own hook and cost pages were fetched and agree with those findings on lifecycle, timeouts, and Claude's usage rules. Cursor's published hook schema still omits the token fields a Cursor staff reply describes, so those fields stay MEDIUM, not settled API.

The roadmap has no phase numbers yet. The prevention phases named below are the phase topics this research says the roadmap should create, in this order:

1. **Shift ledger** — clock-in, clock-out, many shifts per task, spend as the sum of shifts, shift identity kept off task status and the change log
2. **Usage ingestion** — idempotent token reports, separate buckets per editor convention, a total that never shrinks
3. **Live presence** — server-side lease, warning, auto-close, quiet time kept out of the duration
4. **Editor reporters** — Cursor and Claude hooks, fail-open delivery, shift binding, subagents
5. **Shift display** — spinner and warning on Graph, Board, and Table from one server-derived lease

## Critical Pitfalls

### Pitfall 1: Adding overlapping usage snapshots

**What goes wrong:**
One agent turn is stored two or three times, so the task's spend climbs far above the editor's own usage view. The usual pairs are Cursor `stop` plus `afterAgentResponse` for the same `generation_id`, a Claude transcript summed without deduplicating assistant messages that share one message id (parallel tool calls), and a resumed Claude session whose result total already includes earlier turns, added again to a total that already counted those turns.

**Why it happens:**
Each hook looks like "the usage for this event." Cursor staff describe `stop` and `afterAgentResponse` as the same per-turn totals for one `generation_id` (input, output, cache read, cache write), and the published hooks page does not say that, so a collector subscribes to both "to be safe." Claude's Agent SDK cost guide says parallel tool-use messages repeat one id with the same usage, and a resumed call's totals already include the session's earlier spend. Snapshot fields (`usage` on a result, a re-sum of the whole transcript) are running pictures, and adding pictures double-counts.

**How to avoid:**
Give every report an idempotency key and a declared shape. For Cursor, key a turn by `generation_id` and insert that turn once, then sum distinct turns on the shift. For Claude, key API calls by message id and insert each id once. When the payload is a session-cumulative snapshot (a re-read of one transcript, or a result that includes restored session spend), store it as the current snapshot for that transcript id. Summing belongs to distinct new keys only. A second POST of the same key returns the same shift totals.

**Warning signs:**
A single prompt that uses tools moves the shift total by about twice the editor's turn usage. Two hook log lines with one `generation_id` both increase the stored total. Re-running the hook script against a finished session increases spend.

**Phase to address:**
Usage ingestion. Editor reporters must send the key; ingestion must enforce it.

---

### Pitfall 2: One integer called `tokens` for two different editor meanings

**What goes wrong:**
The same field name produces a tiny total on Claude and a huge total on Cursor for a warm cache, or the cache is added on top of a figure that already included it. Cost and "tokens spent" stop matching either vendor. A missing optional field stored as zero then wipes a real total on the next event that omits usage (Cursor staff: the four token fields are optional; the published `stop` schema is only `status` and `loop_count`, and the published `afterAgentResponse` schema is only `text`).

**Why it happens:**
Anthropic-style accounting (Claude Code transcripts and the Agent SDK) reports `input_tokens` as the uncached remainder. `cache_read_input_tokens` and `cache_creation_input_tokens` are extra disjoint fields. The last request's three-way sum is how full the context window is; the bill is the sum of those components across requests, at different rates. Cursor staff describe the opposite inclusion: `input_tokens` already contains `cache_read_tokens` and `cache_write_tokens` (their example leaves 14 uncached tokens inside a 1.18M `input_tokens`). A shared hook, including a Claude hook that Cursor loads through third-party hook mapping, sees one event name (`Stop` mapped to `stop`) and two payload shapes.

**How to avoid:**
Store four integers per turn or per snapshot, plus which convention produced them: `cursor_turn` (input inclusive of cache) or `anthropic_request` (input is the uncached remainder). Record `model` / `model_id` on the same row; a shift can change model, and a single blended integer cannot be priced later. Reject a write that would set a present bucket to zero because the field was absent. Keep the two hook scripts separate: the Claude script reads the transcript usage blocks; the Cursor script reads the optional turn fields and skips the event when they are absent.

**Warning signs:**
Cache-heavy turns show either a few dozen input tokens or the whole context, depending on which editor last wrote. After an `afterAgentThought` or a tool hook with no usage fields, a previously non-zero shift total becomes zero. One script is registered for both products.

**Phase to address:**
Usage ingestion defines the buckets and the absent-field rule. Editor reporters fill only the convention they actually observed.

---

### Pitfall 3: A later report shrinks or zeroes the total

**What goes wrong:**
Spend disappears after a compaction, a crash, a resume, or a hook that re-sums a transcript. The shift ends lower than an earlier heartbeat already showed. The work happened; the ledger forgot it.

**Why it happens:**
Several real payloads are smaller than the true session total, and a naive "replace with the latest number" trusts them:

- Claude's cost guide says per-step `output_tokens` on assistant messages is a placeholder; the accumulated output is on the result message. Summing per-step output undercounts.
- The same guide says the final result of a session crash may carry `total_cost_usd` zeroed, and a connection or process failure yields no result message at all.
- `Stop`'s transcript can lag the in-memory turn (hook reference: the file is written asynchronously and may omit the current turn). A re-sum at `Stop` misses the turn that just finished. `PreCompact` is the last reliable look at peak context before summarization.
- A resumed call's cumulative total includes earlier spend, then `/clear` starts a new running total. Replacing the shift with the post-clear snapshot drops the pre-clear work. Summing every result double-counts the pre-clear work (Pitfall 1). The safe operation on one monotonic snapshot is "keep the larger committed total, and start a new snapshot bucket when the editor says the counter reset."
- Reported separately from the current schema: some `SessionEnd` runs find the transcript already deleted, or receive no `transcript_path`. The published `SessionEnd` input still includes `transcript_path`. Treat "file missing" as "no new numbers," which must not overwrite numbers already stored.

**How to avoid:**
Committed token buckets on a shift are monotonic for a given snapshot id. A report may raise them or add a new idempotent key. It must not lower them. A zero, an absent field, or an unreadable transcript is "no update." On Claude `PreCompact`, checkpoint the current transcript sum onto the shift before the summary, then keep summing only new message ids after that checkpoint. On `/clear` or a new `session_id`, open a new snapshot id so the old checkpoint stays. Output tokens for Claude come from the result usage when that message exists; until it exists, keep the last non-placeholder output already stored.

**Warning signs:**
A shift total falls across two reports. The total is zero after an error result whose earlier tool calls had usage. The total drops on the first report after compaction. Tests only cover a rising sequence.

**Phase to address:**
Usage ingestion. Editor reporters should checkpoint at `PreCompact` and send the reset as a new snapshot id.

---

### Pitfall 4: The editor session is treated as one shift

**What goes wrong:**
Tokens and time from earlier tasks, idle conversation, and subagents land on the task that happens to be open, or subagent spend vanishes while the parent card looks almost idle. Two Cursor windows on the same task either overwrite each other (a `max()` of unrelated per-turn totals keeps the larger turn and drops the other) or merge into one live dot that cannot warn when one window dies.

**Why it happens:**
Cursor turn totals are per `generation_id` inside a `conversation_id`, and that conversation often outlives one Meshwork task. Claude `usage` on the result covers the main agent loop only; subagent tokens are in `modelUsage` / the subagent transcript (`agent_transcript_path` on Claude `SubagentStop`, and a separate path on Cursor `subagentStop`). Cursor's published `subagentStop` payload has `duration_ms`, message counts, and the transcript path, and no token fields; staff say the parent turn totals exclude subagents. `sessionEnd.duration_ms` is the whole composer session, and cloud agents do not fire `sessionEnd` at all. A hook that keys reports by actor plus task, or by "whatever task is selected in the UI," has no shift boundary.

**How to avoid:**
Clock-in returns a `shift_id`. The hook sends that id on every heartbeat and usage report. The binding lives in the hook environment or a local sidecar written at clock-in, so the model does not have to remember an MCP call before spend counts. A new task is a new shift, even inside one `conversation_id`: only generations that finish while that shift is the hook's current shift attach to it. A subagent is its own report stream (its own shift for its actor, or its own idempotent rows attributed to the parent shift). Parent totals are left unchanged when the subagent row is written. Two clock-ins (two windows, two actors) are two shifts; the task spend is the sum of shift totals. `sessionEnd.duration_ms` is a cross-check for a session that contained one shift, and it is the wrong duration for a session that contained several.

**Warning signs:**
Clock-in is only an MCP tool the agent may skip. Reports carry `task_id` and actor, and no `shift_id`. A subagent-heavy turn barely moves the parent total and creates no other row. Switching tasks inside one chat moves the entire conversation total onto the new task. Two windows show one spinner.

**Phase to address:**
Shift ledger issues `shift_id` and defines the sum. Editor reporters bind the hook to that id and emit subagent rows. Usage ingestion refuses a report with no shift.

---

### Pitfall 5: Tokens are saved only in the closing hook

**What goes wrong:**
A crash, a force-quit, a laptop sleep, or a user interrupt leaves the shift with almost none of the tokens the editor already consumed. The auto-close then "keeps what was counted," which is nearly nothing. The spinner is honest (the process is dead) and the ledger is not.

**Why it happens:**
The final event is the one most likely to be skipped:

- Claude `Stop` does not run when the user interrupts. API errors fire `StopFailure` instead of `Stop`. A killed process runs neither.
- Claude `SessionEnd` shares a 1.5 second budget (a per-hook timeout can raise it, capped at 60 seconds). A hook that re-reads a large transcript or waits on FalkorDB (requests fail after about 10 seconds while the database is down) is canceled, and its output is discarded.
- Cursor's published `sessionEnd` carries `duration_ms` and a reason (`completed`, `aborted`, `error`, `window_close`, `user_close`) and no token fields. Staff say it is not a stand-in for `stop`. Cloud agents do not fire it. Staff also say non-interactive CLI runs omit `beforeSubmitPrompt`, `afterAgentResponse`, and `stop`, so that hook stream has no token usage.
- There is no periodic usage event. Tool hooks and `afterAgentThought` are natural heartbeat sources and, on the published schemas, they do not carry the turn total. The turn total arrives at `stop` / `afterAgentResponse`, which is after the work, and which a crash skips.

**How to avoid:**
Heartbeats prove the process is alive. Token rows are written as soon as a payload actually contains usage (each finished Cursor turn; each new Claude message id once the transcript line exists; `StopFailure` as well as `Stop`). A heartbeat with no usage fields updates `received_at` only. Auto-close persists the rows already accepted and closes the lease. A usage report that arrives after auto-close still raises the monotonic totals and leaves the shift closed (see Pitfall 6). The hook process queues the POST locally and returns immediately so the editor's timeout cannot eat the only copy of the numbers. For CLI runs that never emit the usage hooks, record the gap (shift closed with whatever heartbeats arrived, totals flagged incomplete) rather than inventing a number from the transcript path the CLI may not have filled.

**Warning signs:**
The only usage write is in `sessionEnd` or `Stop`. A kill -9 test leaves tokens at the clock-in value. `StopFailure` is unhandled. The hook's HTTP call is synchronous against the API.

**Phase to address:**
Editor reporters write usage on every event that carries it and queue the POST. Live presence defines auto-close as "keep accepted rows." Usage ingestion accepts a late raise after auto-close.

---

### Pitfall 6: Liveness is a stored flag, and the quiet gap is billed

**What goes wrong:**
A dead agent spins until a person notices. Or the spinner returns after the shift already closed (a delayed hook, a laptop waking, a retry). Or the task's other shift is still working, so the dead one never warns. Or auto-close "succeeds" and the duration includes the whole silence, so a crash looks like a long work session. Graph, Board, and Table disagree because each client times the lease locally.

**Why it happens:**
`IN_PROGRESS` already means "claimed," and it is tempting to reuse it, or a boolean `live`, as the spinner. The crash is exactly the path that never reaches clock-out, so nothing clears the flag. Client timestamps in the hook payload can sit in the future and pin that flag. Presence systems that survive crashes store the server receive time and treat silence as the offline signal; a delayed packet from an older epoch must not revive a newer one. A single `last_seen` on the task, set to the max across shifts, hides a dead shift behind a live one. Setting `closed_at` to the reaper's "now" and using `closed_at - opened_at` bills the warning window and the auto-close window. Browser-tab timer throttling is the wrong analogy (these heartbeats come from an editor process), but the lease math is the same: the warning delay and the auto-close delay must both be longer than the heartbeat interval, or a healthy agent flaps.

**How to avoid:**
The spinner and the warning are derived when the shift is read. Store `received_at` from the API clock on each accepted heartbeat. While the shift is open: heartbeat younger than the warning threshold means spinning; older than that, and younger than the auto-close threshold, means warning; older than auto-close means the read (or a single sweeper query) closes it. Duration is `last_progress_at - opened_at`, where `last_progress_at` is the server time of the last heartbeat, capped so the quiet gap is excluded. Explicit clock-out sets a closed epoch. Later heartbeats for that epoch do not open it and do not move `received_at` back into the spinning window. A late usage report may still raise token buckets on that closed shift. Another actor's open shift on the same task spins on its own lease. Closing a shift leaves task `status` alone. Graph, Board, and Table render the same server fields (`live`, `warning`, or `closed` per shift) and do not run their own timers except to refetch.

**Warning signs:**
`live: true` is written on heartbeat and cleared only on clock-out. The payload's client timestamp is compared to the warning threshold. One `last_heartbeat` column sits on the task. Auto-close duration tests show the quiet threshold inside the billed time. A shift close sets `TODO` or `DONE`. After a simulated delayed POST, a closed shift spins again.

**Phase to address:**
Live presence owns the lease, the two thresholds, the duration rule, and the late-usage-versus-reopen rule. Shift display only renders the server fields, on every view of the task.

---

### Pitfall 7: The accounting write races itself, and the hook blocks the agent

**What goes wrong:**
Two heartbeats in flight lose one token update (the read-modify-write classic), or a retry applies a delta twice. Separately, the hook holds the agent loop until Meshwork answers. FalkorDB being down turns that into a multi-second stall; Claude then cancels the hook and discards the report. A hook that answers with Cursor `followup_message`, or Claude `decision: "block"`, does not record usage and instead starts another model turn (Claude caps consecutive stop-hook continuations at 8). Setting the hook fail-closed turns a ledger outage into a stuck agent.

**Why it happens:**
Meshwork commits one Cypher statement at a time. A handler that reads the total, adds a delta, and writes it back is two queries, and the connection layer must not retry writes. Hooks are the opposite kind of client: Cursor and Claude both fail open on crash and timeout (Cursor terminal hooks default to 5 seconds; Claude cancels at the hook timeout and, on most events, lets the action continue). Anything the user puts in front of the hook (a local queue, a wrapper that retries a timeout) will deliver the same body again. Official docs do not promise at-most-once delivery. `stop` is also a control hook: its output can continue the loop. People reuse a sample stop hook that blocks until a goal is met.

**How to avoid:**
One Cypher statement accepts the report: insert the idempotent key if absent, raise monotonic buckets, and set `received_at` only for an open epoch. A repeat is a successful no-op. The hook prints an empty success and exits 0, with the HTTP POST in a detached local queue (redirect its stdout and stderr so it cannot trip Claude's "stdio went quiet" failure). Leave `failClosed` / `onFailure: "block"` unset on usage and heartbeat hooks. Do not return `followup_message`, `decision`, or `reason`. Do not add a write retry in `connection.rs`. The queue may retry; the statement makes that safe.

**Warning signs:**
The handler reads the shift, computes a new total in Rust, and writes it in a second query. The hook script `curl`s the API and waits. The stop hook returns a follow-up "so the agent keeps the shift updated." A FalkorDB outage pauses the editor until the hook timeout, and the turn's tokens never appear.

**Phase to address:**
Usage ingestion and Live presence share that one conditional write. Editor reporters own the empty output, the detached queue, and the fail-open configuration.

---

### Pitfall 8: A heartbeat anyone can send

**What goes wrong:**
Another caller keeps a dead shift spinning (the quiet period never starts), posts a huge total, or posts zeros that an overwrite bug accepts. Spend and presence stop being evidence of the actor who clocked in. The bearer token leaks into hook logs or a committed `hooks.json`.

**Why it happens:**
Most `/v0/` mutations still run as nobody when the header is absent. A new heartbeat route that copies that pattern is open. The MCP server only forwards the caller's token and never sees the chat; a hook that reports through an MCP tool the model chooses to call is both optional and running as whatever token the model session has. Claude HTTP hooks interpolate header values only for names listed in `allowedEnvVars`; an unlisted reference becomes empty, and a hook that then omits `Authorization` hits the anonymous path. Stuffing the token into the JSON body puts it in transcripts and debug logs.

**How to avoid:**
Clock-in, heartbeat, usage, and clock-out require the shift owner's bearer token. The statement checks actor and shift id together; a mismatch is 404 and writes nothing. The hook sends `Authorization: Bearer` from the environment (`allowedEnvVars` on Claude HTTP hooks; Cursor `sessionStart` `env` or the existing `MESHWORK_MCP_TOKEN` pattern), and the body carries `shift_id` and usage only. Usage is posted to the REST API by the hook, not by a model-invoked MCP tool. Anonymous callers cannot open or refresh a lease.

**Warning signs:**
The new routes use the same optional-auth middleware as task edit. A request with no header returns 201. Hook fixtures and docs paste a raw `mw_` token. The agent prompt says "call the Meshwork tool to report your token usage."

**Phase to address:**
Shift ledger requires the owner on clock-in. Usage ingestion and Live presence require the same owner on every report. Editor reporters document the header and the local secret, and the committed hook config references the variable name only.

---

## Technical Debt Patterns

Shortcuts that seem reasonable while wiring the first hook.

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Store one `tokens` integer per shift | Small schema, easy card | Cursor and Claude numbers are not comparable; cache and output cannot be priced; a model switch is invisible | Never for the ledger. A display may sum a labeled breakdown |
| Heartbeat by polling "is the IDE open" or `workspaceOpen` | Some signal without a per-turn hook | The spinner stays up after the agent dies, which is the failure this milestone exists to avoid | Never |
| Derive the lease in each Svelte view with `setTimeout` | Works in one open tab during a demo | Board and Table drift from Graph; a background tab fires late and shows the wrong state | Never. Refetch server fields on an interval shorter than the warning threshold |
| Estimate tokens from MCP tool arguments | No hook to install | Misses the prompt, the cache, and thinking; counts tool output the model also sent; the API is not supposed to see the chat | Never |
| Clock-in only as an MCP tool the model should call | Reuses the existing MCP surface | The model skips it; a crash before the call records nothing; the hook still needs a `shift_id` | The person or the hook may clock in. The model prompt is the wrong source of truth |
| Bill `sessionEnd.duration_ms` as the shift | One number, already in the payload | Includes idle time and other tasks; cloud agents never send it; a crash skips it | Cross-check only when the session contained exactly one shift and the event actually arrived |
| Persist USD from `total_cost_usd` | Looks like a bill | Claude documents it as a client estimate from a bundled price table; a crash result may be zero | Never as the source of truth. Tokens stay canonical |

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| Cursor `stop` and `afterAgentResponse` | Sum both, or trust the published schema and conclude there is no usage | Dedupe by `generation_id`. Read optional token fields when present. An event without them is a heartbeat or a status, and it leaves totals unchanged |
| Cursor `sessionEnd` | Treat it as the usage flush and the clock-out | It carries reason and `duration_ms`. It has no token fields in the published schema, cloud agents do not fire it, and staff say it does not replace `stop` |
| Cursor CLI, non-interactive | Assume the IDE hook set | Staff: `beforeSubmitPrompt`, `afterAgentResponse`, and `stop` are omitted, and no other event on that path carries token usage. Mark the shift incomplete when the only events are session and tool hooks |
| Cursor `subagentStop` | Add the parent's turn total again, or expect token fields | Published payload has duration, counts, and `agent_transcript_path`, and no token fields. Record a separate row. Parent buckets stay as they were |
| Claude `Stop` | The only usage reader, and it assumes the transcript already has this turn | Also handle `StopFailure`. The transcript may lag. Checkpoint on `PreCompact`. Dedupe message ids. Per-step `output_tokens` is a placeholder; prefer result usage for output |
| Claude `SessionEnd` | Final synchronous re-sum of the transcript inside the default 1.5 second budget | Side effect only, detached, and it must no-op when the file is missing. Totals already accepted stay |
| Claude result `usage` vs `modelUsage` | Use `usage` as the whole tree | `usage` excludes subagents. `modelUsage` includes them and splits by model. A resumed result already contains earlier spend |
| Third-party hooks in Cursor | One Claude script on both products because event names map | Mapped names share a trigger. Payloads differ. Ship two readers |
| Meshwork HTTP from the hook | Call MCP and let the server "see" the session | MCP forwards the caller token and does not see the chat. POST usage to the REST shift route |
| Three hand-written API copies | Add lease fields in Rust only | `schemas.rs`, `mcp_rs` model, and `api.ts` drift. A client that drops `received_at` keeps its own idea of liveness. Update all three in the same change and cover them with a fixture |

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Re-reading the whole Claude JSONL inside the hook on every `Stop` | Hook timeouts, `SessionEnd` canceled at 1.5 seconds, the turn's report discarded | The hook tracks the last byte offset and the set of message ids it has already sent. The server stores those ids | Long sessions, and any session large enough that parse plus HTTP exceeds the hook timeout |
| A FalkorDB write plus a task `updated_at` bump on every tool call | Task jumps to the top of "recent," the change log fills with heartbeats, write latency stacks | Heartbeats touch the shift node only, in one statement. They follow the layout rule: not a task change, so task `updated_at` and events stay put | A few tool-heavy agents, immediately. This is a product bug before it is a scale bug |
| Warning threshold shorter than the heartbeat interval | Healthy agents flicker between spinner and warning | Pick the interval first (tool hooks are irregular; a local timer in the hook process is the steady signal). Set warning and auto-close as multiples of that interval, with room for one missed POST | As soon as the first real hook cadence is slower than the threshold chosen in a demo |
| UI poll slower than the warning window | The card spins through the whole quiet period, then jumps to closed | Poll faster than the warning threshold, and render server fields. The sweeper still closes the shift if no client is open | One open dashboard polled every minute with a 30 second warning |

Meshwork's expected scale is a few people and agents on one FalkorDB graph. The traps above break at that scale. They do not need a second database or a presence fan-out layer.

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| Anonymous heartbeat and usage routes | Anyone refreshes the lease (spinner never warns) or writes spend | Owner bearer token required. Actor and `shift_id` checked in the write statement |
| Token in the hook body, the repo, or debug stdout | Actor impersonation; the token is the identity | Header only, variable name in committed config, raw token in the environment or a gitignored file |
| `failClosed` / `onFailure: "block"` on the usage hook | A down API or a 401 stops the agent mid-task | Fail open. The local queue retries. The agent keeps working |
| Accepting a client-supplied `received_at` as the lease clock | A future timestamp pins the spinner; a past one force-closes a live shift | Server clock only. Client time may be stored as a diagnostic and must not drive the lease |
| Usage report allowed to lower buckets | A hostile or buggy client zeroes spend | Monotonic buckets; zero and absent mean no change |

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| Spinner tied to `IN_PROGRESS` | Every claimed task looks live, including ones nobody is running | Spinner means "a shift on this task has a fresh server heartbeat." Claim status stays what it is |
| Warning styled as `BLOCKED` | The task looks dependency-blocked because an agent went quiet | Warning is a property of one shift. Dependencies stay on the `DEPENDS_ON` edges |
| One spinner for the task, no per-shift detail | A live coworker hides a crashed agent, or one crash clears a live coworker | Task shows spinning if any shift is fresh. The task card lists each open shift with its own spinning, warning, or closed state, plus that shift's tokens and duration |
| Auto-close feels like the work was discarded | People re-open the task or distrust the total | Closed-by-quiet still shows the tokens and the time up to the last heartbeat, and says the shift closed because reports stopped |
| Quiet gap included in the duration | A crashed agent is credited with the full auto-close wait | Duration stops at the last accepted heartbeat |
| Heartbeats only from tool hooks | A long thinking stretch warns, then auto-closes, while the turn is still running; the late `stop` report has to repair the total | A timer in the hook process heartbeats on a fixed interval for the life of that process, and dies with it. Tool events can ride along. They are the wrong sole signal |

## "Looks Done But Isn't" Checklist

- [ ] **Idempotent turns:** Post the same Cursor `generation_id` twice, and post `stop` and `afterAgentResponse` with the same totals — verify the shift total changes once
- [ ] **Claude duplicates and snapshots:** Two transcript lines with one message id count once. A second full-transcript snapshot does not add itself on top. A smaller snapshot or a zeroed crash result leaves the stored total in place
- [ ] **Conventions:** A Cursor-shaped inclusive `input_tokens` and a Claude-shaped uncached `input_tokens` plus cache fields stay in separate buckets, with the model id
- [ ] **Subagents:** A parent turn and a `subagentStop` do not increase the parent buckets twice, and the subagent usage is visible on its own shift or row
- [ ] **Two shifts:** Two clock-ins on one task (two windows or two actors) sum. One window dying warns that shift while the other still spins
- [ ] **Crash:** Kill the hook process. The card moves from spinner to warning to closed without a person. Tokens stay. Duration excludes the quiet gap. Task `status` stays `IN_PROGRESS` if it was claimed
- [ ] **Late report:** A usage POST after auto-close raises tokens and does not spin the shift again. A heartbeat after explicit clock-out does not spin it either
- [ ] **Clock source:** A client timestamp an hour ahead does not keep the spinner up
- [ ] **Auth:** No header, and a different actor's header, leave the shift unchanged
- [ ] **Side effects:** A heartbeat does not append a task event and does not change task `updated_at`. Graph, Board, and Table show the same spinner or warning after one refetch
- [ ] **Hook behavior:** The usage hook exits 0 with no follow-up. With the API stopped, the editor keeps going and a later retry does not double the total
- [ ] **CLI / cloud gaps:** A non-interactive Cursor run, and a cloud agent with no `sessionEnd`, close honestly with an incomplete flag when usage events never arrived, and they do not spin forever

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Overlapping snapshots were added | HIGH if only a sum was stored; LOW if idempotent keys were stored | Recompute the shift from the key rows. A bare sum has no inverse; correct it from editor logs if they still exist, otherwise leave a note on the shift and stop adding |
| Total was replaced by a smaller re-sum or a zero | HIGH once the session is gone | Restore from the previous shift version or from the hook queue's last good body. If neither exists, the tokens are lost. Ship the monotonic rule before real use |
| Stuck spinner (`live` boolean) | LOW if `received_at` exists; HIGH if the only signal was the flag and it was never stamped | One query closes open shifts whose server `received_at` is older than the auto-close threshold. Keep their token buckets |
| Quiet gap billed as work | LOW if `opened_at` and last heartbeat time both exist | Recompute duration up to the last heartbeat. Leave token buckets alone |
| Whole conversation charged to one task | HIGH | Cannot be split without per-generation keys and shift ids. Freeze the bad shift, clock in clean shifts, and keep new reports off the blended total |
| Hook outage dropped the final turn | MEDIUM | Replay the local queue. Accept the replay onto a closed shift without reopening the lease |
| Anonymous or cross-actor writes | MEDIUM | Revoke the exposed token, attribute or delete the bad rows by actor, require the owner check before collecting again |

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| Overlapping snapshots (stop + afterAgentResponse, duplicate message ids, resumed cumulatives) | Usage ingestion | Same key twice; total unchanged. Two different generation ids; total is the sum |
| Cursor vs Claude `input_tokens`, absent fields stored as zero | Usage ingestion | Fixture for each convention. A follow-up event with no usage fields leaves buckets unchanged |
| Smaller or zero report shrinks the ledger; compaction drops the pre-compact sum | Usage ingestion | Lower snapshot ignored. `PreCompact` checkpoint plus later new message ids equals the sum of both |
| Session, task, and subagent collapsed onto one counter | Shift ledger, then Editor reporters | `shift_id` required. Subagent row does not change parent buckets. Two shifts on one task sum |
| Usage written only at session end; crash loses the turn | Editor reporters and Live presence | Kill the process after a turn report and before `sessionEnd`; tokens remain and the shift auto-closes |
| Stored live flag, client clocks, billed silence, sibling shift hidden | Live presence | Server `received_at` drives spinner, warning, and close. Duration excludes the gap. Explicit close ignores later heartbeats. Late usage still raises tokens |
| Multi-query read-modify-write; hook blocks or continues the agent | Usage ingestion and Editor reporters | One statement. Concurrent distinct keys both stick. Hook output is empty success. API down does not stop the agent; retry does not double |
| Anonymous or cross-actor heartbeat; token in the body | Shift ledger and Usage ingestion | Missing and foreign tokens write nothing. Committed hook config has no raw token |
| Views disagree; spinner confused with claim or with `BLOCKED` | Shift display | Graph, Board, and Table render the same fixture. Status and dependencies unchanged by heartbeats |
| Change log and `updated_at` churn | Live presence | Heartbeat leaves task events and task `updated_at` unchanged |

**Ordering:** the ledger and the ingestion rules come before any hook is installed. Presence uses the same write. Reporters come after the API will accept a safe report. Display comes after the lease fields exist, and it is verified on every view that shows the task.

## Sources

- Cursor hooks reference (schema for `stop`, `afterAgentResponse`, `sessionEnd`, `subagentStop`; cloud agents omit `sessionEnd`; fail-open; terminal default timeout 5 seconds): https://cursor.com/docs/hooks — fetched 2026-12-10. Confidence MEDIUM (official page, cross-checked against the staff thread below; the page itself does not document token fields).
- Cursor third-party hook mapping (`Stop` → `stop`, `SessionEnd` → `sessionEnd`): https://cursor.com/docs/reference/third-party-hooks — fetched 2026-12-10.
- Cursor staff on token fields, cache inclusion, `generation_id` dedupe, optional fields, subagents excluded, `sessionEnd` not a usage source: https://forum.cursor.com/t/how-to-obtain-token-usage-per-request/168317 — 2026-08-13 and 2026-08-17. Confidence MEDIUM (staff reply; contradicts the published schema by adding fields the schema omits).
- Cursor staff on non-interactive CLI omitting `beforeSubmitPrompt`, `afterAgentResponse`, and `stop`: https://forum.cursor.com/t/cursor-cli-omits-beforesubmitprompt-afteragentresponse-and-stop-hooks-loses-token-usage-and-emits-inconsistent-generation-id-values/169059 — 2026-08-21. Confidence MEDIUM.
- Claude Code hooks reference (`Stop` skipped on user interrupt, `StopFailure`, transcript lag, `SessionEnd` 1.5 second budget, timeout discards output): https://code.claude.com/docs/en/hooks — fetched 2026-12-10.
- Claude Agent SDK cost tracking (dedupe message ids, placeholder per-step output, `usage` vs `modelUsage`, resumed totals, crash result may be zero, `total_cost_usd` is an estimate): https://code.claude.com/docs/en/agent-sdk/cost-tracking — fetched 2026-12-10.
- Anthropic-style vs inclusive input accounting, and subagent transcripts as separate files: https://agentminutes.dev/docs/token-comparison/ — fetched via search 2026-12-10. Confidence MEDIUM (agrees with the Claude cost page and the Cursor staff reply).
- `SessionEnd` transcript already deleted, reported race (the published schema still includes `transcript_path`): https://github.com/anthropics/claude-code/issues/30217 — 2026-03-02. Confidence MEDIUM as a reported race, not as guaranteed current behavior.
- Lease, server clock, and stale epoch: https://seeitflow.com/core-concepts/realtime-systems/presence and https://www.real-time-websocket.com/scaling-real-time-infrastructure/presence-and-online-tracking/building-a-websocket-presence-system-with-redis/ — fetched via search 2026-12-10. Confidence MEDIUM for the lease pattern. The browser-timer throttle in the first article does not apply to editor hooks.
- Observer notes that match the staff token fields (not an independent measurement of billing): https://chrisnas.github.io/posts/2026-08-23_spying-on-cursor-hooks/ and https://github.com/langfuse/cursor-observability-plugin — 2026-08.

Meshwork constraints used when judging these pitfalls (existing system, not new research): one FalkorDB query is atomic and a handler is not; heartbeats must not be retried inside the connection layer; `/v0/` without a token is currently nobody; MCP forwards the caller token and does not see the chat; `IN_PROGRESS` means claimed.

---
*Pitfalls research for: live agent shifts, hook heartbeats, and token/time accounting*
*Researched: 2026-12-10*
