# Stack Research

**Domain:** Live agent shifts — editor-hook usage and presence on the existing Meshwork tracker
**Researched:** 2026-12-10
**Confidence:** MEDIUM

Meshwork already has the runtime. This note only covers what to add so a Cursor or Claude Code hook can report token counts and liveness for a shift the actor opened. Do not add a second service, a collector, or a client library.

## Recommended Stack

### Core Technologies

| Technology | Version | Purpose | Why Recommended | Confidence |
|------------|---------|---------|-----------------|------------|
| Existing Rust API (`axum`, `serde` / `serde_json`, `uuid`, `tokio`) | axum 0.6, serde_json 1, uuid 1.17, tokio 1 | Accept shift reports, store them in FalkorDB, close a quiet shift | The hook is on the editor's machine and the ledger is not. The API already authenticates the actor with `Authorization: Bearer mw_…` and already stores timestamps as milliseconds. A report is one more authenticated JSON route. No new crate: `serde_json` parses the whitelist, `uuid` 1.17 identifies the shift, and `tokio::time::interval` (already in tokio 1) is the quiet-period sweep. One Cypher statement closes due shifts. Do not add a scheduler crate. | MEDIUM |
| Existing MCP server (`rmcp`, `schemars`) | rmcp 3, schemars 1.2, axum 0.8.9 in `mcp_rs` only | `clock_in` / `clock_out` for the signed-in actor | The actor already calls Meshwork through MCP with its bearer token. Clock-in and clock-out are two more tools on that server, forwarded to the API like every other tool. Clock-in opens the one shift that later hook reports attach to. The MCP server still does not open FalkorDB and still does not see a model stream. | MEDIUM |
| Claude Code command hooks | Current CLI, hooks reference read 2026-12-10. Schema is settings JSON, not a package. | Liveness on each tool, token snapshot when a turn ends | Command hooks are the only handler type that can read the local transcript and then POST a small body. The same events fire in the terminal, IDE extensions, the Desktop app, and cloud sessions. `PostToolUse` is the liveness event. `Stop` is the usage event. | MEDIUM |
| Cursor command hooks | `hooks.json` schema version 1, reference read 2026-12-10 | Liveness on each tool, token snapshot from `stop` when the fields are present | Cursor's hook is also a subprocess with JSON on stdin. `postToolUse` is the liveness event. `stop` is the usage event, because it is the event that also runs in the CLI. Schema version stays `1`. | MEDIUM |
| Python 3 standard library (`json`, `urllib.request`) | Python 3 already on the machine. No pip package. | The two hook scripts | The script has to run inside the editor, drop every field that is conversation text, and POST what remains. Python 3 can do that with no install. macOS does not ship `jq`. An npm package would be a second toolchain for a script the API never imports. | MEDIUM |

### Supporting Libraries

None. Do not add a package for this feature.

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| — | — | — | The report body is a struct next to the existing API structs. The hook script uses the Python standard library. The card reads new fields on the task payload the UI already fetches. |

### Development Tools

| Tool | Purpose | Notes |
|------|---------|-------|
| Backend unit test of one pure function | Normalize a report into stored buckets | Feed it fixture JSON for both conventions below. This is the test that prevents Cursor cache tokens from being added twice. |
| A checked-in sample Claude JSONL snippet and a sample Cursor `stop` payload | Fixture for the hook script | Keep them free of real prompts. Assert the script's stdout is empty and the POST body has only the whitelist keys. |
| Existing `cargo test` and `npm run check` | Regression | No new test runner. |

## Report contract

The hook POSTs to the existing API, not to the MCP port. MCP is how the actor opens and closes a shift. The hook is how that editor session proves it is alive and what tokens it has already counted.

Suggested route: `POST /v0/shifts/report` with the same `Authorization: Bearer mw_…` the MCP client already uses. One open shift per actor. The bearer token selects it. The hook does not learn the shift id, and it does not send a task id.

```json
{
  "editor": "claude",
  "session_id": "abc123",
  "generation_id": null,
  "kind": "usage",
  "model": "claude-sonnet-4-6",
  "usage_convention": "anthropic_exclusive",
  "scope": "session",
  "usage": {
    "input_tokens": 120,
    "output_tokens": 40,
    "cache_read_tokens": 8000,
    "cache_write_tokens": 300
  }
}
```

| Field | Rule |
|-------|------|
| `editor` | `"claude"` or `"cursor"`. Required. |
| `session_id` | Claude `session_id`, or Cursor `conversation_id`. Required. The first accepted report binds the open shift to this id. A later report with a different id gets 409. The hook still exits 0. |
| `generation_id` | Required for Cursor `scope: "turn"`. Omit or null for Claude. |
| `kind` | `"heartbeat"` or `"usage"`. A heartbeat only moves `last_heartbeat_at`. It must not change token totals. A usage report with `usage` missing is stored as a heartbeat, never as zeros. |
| `model` | Model id string, or null. Not a price key. |
| `usage_convention` | `"anthropic_exclusive"` or `"cursor_inclusive"`. The API does not infer this from `editor` alone. |
| `scope` | `"session"` replaces that session's snapshot. `"turn"` upserts one generation and the shift total is the sum of generations. |
| `usage` | Four non-negative integers, or omitted. Names are Meshwork's, not the editor's. |

Stored buckets, computed only in the API:

- `anthropic_exclusive`: uncached input is `input_tokens`. Cache read and cache write are the other two fields. They are separate. Total tokens processed are the four fields added together.
- `cursor_inclusive`: `input_tokens` already includes cache read and cache write. Uncached input is `max(0, input_tokens - cache_read_tokens - cache_write_tokens)`. Total tokens processed are `input_tokens + output_tokens`, not the four fields added together.

`output_tokens` already includes reasoning tokens on both sides. Do not add a thinking-token field.

Shift time is not in this body. The API sets it from `opened_at` to `closed_at` (clock-out or the quiet-period sweep), in milliseconds, same as every other Meshwork timestamp. Heartbeats keep the shift open. They are not summed into the duration.

The API rejects a body that contains any of these keys, with 400 and nothing written: `prompt`, `text`, `last_assistant_message`, `tool_input`, `tool_output`, `tool_response`, `attachments`, `transcript_path`, `cwd`, `user_email`, `background_tasks`, `session_crons`, `command`, `content`. A usage report is idempotent (session snapshot replace, or upsert by `generation_id`), so the hook may retry a failed POST once. The handler itself must not retry a write.

Hook process rules, both editors: timeout 10 seconds, exit 0, write nothing to stdout, do not set a decision, do not set Claude `onFailure` to `"block"`, do not set Cursor `failClosed`. A down API must not stop the agent. Stdout that is not empty can be read as a stop decision or as extra conversation context.

## What each editor actually sends

### Claude Code

Configure a `type: "command"` hook. Do not use `http`, `mcp_tool`, `prompt`, or `agent` for this.

| Event | What the official input contains | What the script does |
|-------|----------------------------------|----------------------|
| `PostToolUse` | `session_id`, `tool_name`, optional `duration_ms`, plus `tool_input` and `tool_response` | POST `kind: "heartbeat"` with `session_id` and `editor`. Discard the tool arguments and the tool result, including `duration_ms`. |
| `Stop` | `session_id`, `transcript_path`, `last_assistant_message`, `stop_hook_active`, `background_tasks`. No usage object. Does not run on a user interrupt. The transcript file may not yet contain this turn. | Read `transcript_path` locally. Sum assistant `message.usage`. POST `kind: "usage"`, `scope: "session"`, `usage_convention: "anthropic_exclusive"`. The next Stop sends a fresh sum, which corrects a short transcript lag. |
| `SubagentStop` | `agent_transcript_path` for the subagent, separate from the parent `transcript_path` | Sum that file the same way and include it in the session snapshot. Skip the event if the file is missing. |
| `SessionEnd` | `reason` only, besides the common fields. Default budget is 1.5 seconds, shared by every SessionEnd hook. | Do not depend on it. A crash does not fire it. The quiet-period sweep is the crash path. |

Usage lines use the Messages API names: `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`. Map the cache fields onto `cache_write_tokens` and `cache_read_tokens` in the POST. One API response is often several JSONL lines with the same `message.id` (fallback `requestId`); keep the line with the largest `output_tokens` and drop the other copies. Skip a line that has no id or no `message.usage` object. If the file cannot be parsed, send a heartbeat and leave the previous snapshot in place.

That JSONL envelope is an internal Claude Code format and the sessions docs say a parser can break on any release. The four integers are the stable part: they are the documented Messages API usage object, the documented status-line `current_usage` object, and the documented `claude_code.api_request` event. Parse only those integers. Ignore every other key.

Do not count `PostToolUse` on the Agent tool. Its `tool_response.usage` and `totalTokens` are the subagent's final request only, which the hooks reference says is not the run total.

### Cursor

Configure `.cursor/hooks.json` or `~/.cursor/hooks.json` with `"version": 1` and a command hook. Project hooks run from the project root.

| Event | What the official schema lists | What the script does |
|-------|--------------------------------|----------------------|
| `postToolUse` | `duration`, `tool_name`, `tool_input`, `tool_output`, plus the common fields (`conversation_id`, `generation_id`, `model`) | POST a heartbeat. Send `conversation_id` as `session_id`. Discard tool input, tool output, and the thinking or response text. |
| `stop` | Documented input is `status` (`completed`, `aborted`, `error`) and `loop_count` | Read optional `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`. When all four are present, POST `kind: "usage"`, `scope: "turn"`, `usage_convention: "cursor_inclusive"`, and this event's `generation_id`. When any are missing, POST a heartbeat only. |
| `sessionEnd` | `duration_ms`, `reason`, `session_id` | Do not report it. That duration is the whole composer session, which started before clock-in. It also does not run for cloud agents. |

Cursor staff described the four token fields on desktop `stop` and `afterAgentResponse` in August and November 2026. They are turn totals for the parent agent, optional, and the same numbers on both events for one `generation_id`. They also said `input_tokens` includes the two cache figures, and that the Cursor transcript has no token counts. None of that is on the hooks schema page as of 2026-12-10, so the script treats the integers as optional. Do not also record `afterAgentResponse`: it repeats `stop` in the desktop app and does not fire in the headless CLI. Do not parse `transcript_path` for tokens.

`preCompact.context_tokens` is how full the window is. It is not spend.

### Heartbeats

Neither editor has an interval hook. Liveness is `PostToolUse` / `postToolUse`, plus `Stop` / `stop` when a turn ends. A long generation that calls no tool produces no hook until the turn ends. The spinner can drop to the warning during that gap. That is a property of the hook surface, not something a library fixes.

Do not start a background `sleep` loop from a hook. It outlives the shift and is not tied to clock-out.

Claude Code's status line has a separate `refreshInterval` (minimum 1 second) that re-runs a command on a timer. That command is not a hook, and a settings file has one status-line command. Use it only as an optional extra heartbeat if the tool-call gap is too coarse. The status-line payload's `context_window.total_input_tokens` is the current window from the latest response, and it is cleared by compaction. It is not session spend. `cost.total_duration_ms` is the whole Claude session, including time before clock-in.

The quiet warning and the later self-close are comparisons of `now` with `last_heartbeat_at` inside the API. The hook does not close the shift.

## Installation

```bash
# No new Cargo crates and no new npm packages.

# Hook scripts use Python 3, which is already present. No venv, no pip.
python3 -c 'import json, urllib.request'

# Claude Code: a command hook in .claude/settings.json or ~/.claude/settings.json
#   PostToolUse, Stop, SubagentStop
#   type "command", timeout 10, no onFailure "block"

# Cursor: .cursor/hooks.json or ~/.cursor/hooks.json
#   { "version": 1, "hooks": { "postToolUse": [...], "stop": [...] } }
#   timeout 10, failClosed left unset

# The script reads MESHWORK token from the environment it already uses for MCP
# and POSTs to the API (BACKEND), never to the MCP port.
```

## Alternatives Considered

| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|-------------------------|
| Command hook that POSTs a whitelist | Claude `type: "http"` hook pointed at the API | Never for this feature. An HTTP hook POSTs the whole event. `Stop` includes `last_assistant_message`. `PostToolUse` includes `tool_input` and `tool_response`. `UserPromptSubmit` includes the prompt. Header interpolation cannot strip the body. |
| Command hook that POSTs a whitelist | Claude `type: "mcp_tool"` hook calling a Meshwork tool | Never for usage. The tool would have to accept the event, which contains the conversation. `mcp_tool` hooks are also skipped for `SessionStart` at launch, and a call through MCP adds a hop the 1.5-second `SessionEnd` budget cannot afford. Clock-in stays an MCP tool because the actor invokes it and it carries no transcript. |
| Python 3 stdlib script in the repo | `jq`, or an npm CLI such as ccusage | A person who already has `jq` can prototype a sum with it. Do not make Meshwork depend on it, and do not shell out to ccusage. ccusage reads the same local JSONL; the API process cannot see that file. |
| Session snapshot from the Claude transcript, turn upsert from Cursor `stop` | Claude status-line `context_window.current_usage` or `cost.total_cost_usd` | Use the status line only as an optional heartbeat timer. `current_usage` is the latest response's window, not the sum of the shift. `total_cost_usd` is a client-side list-price estimate and resets on `/clear`. |
| Server-side `opened_at` to `closed_at` | Cursor `sessionEnd.duration_ms`, Claude `cost.total_duration_ms`, or `claude_code.active_time.total` | Those clocks include time outside the shift. `active_time` also counts typing and reading. Meshwork's clock is the shift. |
| In-process `tokio` interval, one Cypher update | A cron crate, a queue, or a second worker | The sweep is one query against data this process already owns. Another moving part would be a second source of "the shift closed" with no second database to justify it. |

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| Reading the model provider's chat or token stream from the API or the MCP server | The API never sees that session. This is an explicit product constraint, and neither process has the stream. | The editor hook reads local usage and POSTs counts. |
| Anthropic Admin or analytics usage APIs, and the Claude Console | They are the provider's account ledger. They are not scoped to a Meshwork actor or a shift, and they skip sessions that do not bill through that account. | The local hook report. |
| Cursor Admin API usage events, and Cloud Agents `GET /v1/agents/{id}/usage` | Enterprise billing APIs. They are per provider request, not per shift, and they require an admin credential the actor token is not. Staff point at them for parent-plus-subagent totals. That gap stays a gap. | Parent totals from `stop` when the fields are present. Record subagent tokens only when a later hook actually carries them. |
| An OpenTelemetry collector, the `opentelemetry` crate, or adopting `gen_ai.usage.*` as the stored schema | Claude Code's OTEL logs include `claude_code.user_prompt`. Tool-detail flags add command text. Metrics are not bound to a Meshwork shift. `gen_ai.usage.input_tokens` is still a Development-stability attribute and it includes cached tokens, which would erase the split the ledger needs. Cursor's export is an Enterprise collector path with the same binding problem. | The whitelist POST above. Claude's metric type names (`input`, `output`, `cacheRead`, `cacheCreation`) already match that split; copy the numbers, not the pipeline. |
| `prompt` and `agent` hook types | They call a model, so they spend tokens in order to count tokens, and they see the conversation. | `type: "command"` only. |
| Letting Cursor also execute the Claude Code hook via its third-party hook loader | Cursor maps `PostToolUse` to `postToolUse` and `Stop` to `stop`, then runs both configs. The Claude script would look for Anthropic usage objects in a Cursor transcript that has none, and two usage reports would double-count. | One script per editor. Each sends its own `usage_convention`. |
| Summing `afterAgentResponse` and `stop` | Staff say both events carry the same turn total for one `generation_id`. | `stop` only, upserted by `generation_id`. |
| Estimating tokens with tiktoken or by counting the transcript text | It is a different number from the billable usage object, and it requires the chat, which Meshwork refuses. | The provider usage object, from the hook, or nothing. |
| A pricing table inside the API | Rates change, cache writes bill differently from cache reads, and the product records tokens and time. A dollar figure will drift from the invoice and look more authoritative than it is. | Store the four buckets. Show their sum as tokens. |
| Forwarding `transcript_path` to the API so the server can read it | The path is on the editor's disk. The server cannot open it. Sending the path also tells the server where the conversation lives. | Sum on the machine that has the file. POST the integers. |
| A detached heartbeat daemon started by the hook | Nothing in clock-out or in a crash reliably kills it, so it keeps a dead shift looking alive. | Event hooks for liveness. The API's quiet timer for the warning and the self-close. |

## Stack Patterns by Variant

**If the report is from Claude Code:**

- Use `usage_convention: "anthropic_exclusive"` and `scope: "session"`.
- Because each Stop recomputes the whole session from per-request usage, and a replace is what makes transcript lag and hook retries safe.
- Total input is `input_tokens + cache_read_tokens + cache_write_tokens`. `input_tokens` alone is only the uncached tail after the last cache breakpoint.

**If the report is from Cursor:**

- Use `usage_convention: "cursor_inclusive"` and `scope: "turn"`.
- Because the numbers on `stop` are one turn, identified by `generation_id`, and `input_tokens` already contains the cache figures.
- Missing integers are a heartbeat. They are not a zero-token turn.

**If the actor has no open shift:**

- The API responds 404 and writes nothing.
- Because clock-in is what tells Meshwork to expect reports. A hook that fires for some other session must not open a shift by itself.

**If heartbeats stop and clock-out never comes:**

- The API sweep marks the shift quiet, then closes it, keeping the tokens and the time already stored.
- Because neither editor emits a reliable "process crashed" hook. `SessionEnd` and `sessionEnd` are best-effort and easy to miss.

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| Claude Code command hooks (current reference, 2026-12-10) | API whitelist above | `Stop` has no usage field. `transcript_path` can lag the turn. `SessionEnd` defaults to 1.5 seconds (a per-hook `timeout`, or `CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS`, can raise the shared budget, up to 60 seconds). Do not take that raise as the design. The JSONL line layout is internal; the usage integers match the documented Messages API object. |
| Cursor hooks schema version 1 | API whitelist above | Documented `stop` input is `status` and `loop_count`. Token fields, if a given Cursor build sends them, are an undocumented addition and must be optional. `afterAgentResponse` is not a second source. Cloud agents run `postToolUse` and `stop`; they do not run `sessionEnd`. |
| `anthropic_exclusive` four-field object | Messages API usage, status-line `current_usage`, `claude_code.api_request` | Same split in all three official places. Status-line totals and `prompt_cache.cache_write_tokens` are window or cache summaries, not this object summed over the session. |
| `cursor_inclusive` four-field object | Desktop `stop`, as described by Cursor staff | Not in the schema page. A build that omits the fields still heartbeats. Do not apply the Anthropic sum formula to these numbers. |
| Report route on backend axum 0.6 | Hook script | The MCP server is axum 0.8 because rmcp 3 requires it. The hook does not target that port. Adding the route does not force an axum upgrade. |
| SvelteKit 2 / Svelte 5 UI | Task payload fields for the open shift | No new client package. The card derives the spinner and the warning from `last_heartbeat_at` and shift status on the task it already loads. No WebSocket, SSE, or store library. |

## Sources

- https://code.claude.com/docs/en/hooks — Hook types, common input, `PostToolUse`, `Stop` (no usage field), `SubagentStop.agent_transcript_path`, Agent-tool `usage` / `totalTokens` limited to the final request, `SessionEnd` 1.5-second budget, HTTP body equals the event JSON. Read 2026-12-10. Confidence MEDIUM (official text, cross-checked with the hooks guide on the same site).
- https://code.claude.com/docs/en/hooks-guide — HTTP hook example and the `allowedEnvVars` header rule. Read 2026-12-10. Confidence MEDIUM.
- https://code.claude.com/docs/en/statusline — `refreshInterval` minimum 1 second; `current_usage` field names; `total_input_tokens` is the current window and includes cache; `cost.total_cost_usd` is a local estimate. Read 2026-12-10. Confidence MEDIUM.
- https://code.claude.com/docs/en/monitoring-usage — `claude_code.token.usage` types `input` / `output` / `cacheRead` / `cacheCreation`; `claude_code.api_request` token fields; `claude_code.user_prompt` on the logs exporter; transcript format called internal. Read 2026-12-10. Confidence MEDIUM.
- https://code.claude.com/docs/en/sessions (docs mirror of the same page) — JSONL path, and the statement that the entry format changes between versions so scripts should not depend on it. Confidence MEDIUM.
- https://platform.claude.com/docs/en/build-with-claude/prompt-caching — `input_tokens` excludes cache read and cache write; total input is the sum of the three. Read 2026-12-10. Confidence MEDIUM.
- https://cursor.com/docs/hooks — Schema version 1, event list, common fields including `conversation_id` and `generation_id`, documented `stop` and `afterAgentResponse` inputs, `postToolUse` tool payloads, `sessionEnd.duration_ms`, `preCompact.context_tokens`. Read 2026-12-10. Confidence MEDIUM. Corroborated by https://cursor.com/cn/docs/hooks.
- https://cursor.com/docs/reference/third-party-hooks — Claude event names map onto Cursor events and both configs run. Confidence MEDIUM.
- https://forum.cursor.com/t/how-to-obtain-token-usage-per-request/168317 — Staff description of optional turn token fields, inclusive `input_tokens`, duplicate `stop` / `afterAgentResponse`, no tokens on `subagentStop`, no tokens in the Cursor transcript (2026-08-13, follow-up 2026-08-17). Confidence MEDIUM for behavior, and explicitly not part of the published schema.
- https://forum.cursor.com/t/real-time-cost-governance-using-cursor-hooks/178548 — Staff confirmation that desktop `stop` carries the four token fields and that hooks do not carry a cost (2026-11-16). Confidence MEDIUM.
- https://forum.cursor.com/t/hooks-afteragentresponse-afteragentthought-not-firing-in-headless-cli/156220 — `afterAgentResponse` does not fire in the headless CLI; `stop` does (2026-03-30). Confidence MEDIUM.
- https://github.com/open-telemetry/semantic-conventions-genai — `gen_ai.usage.input_tokens` includes cached tokens and is Development stability. Confidence MEDIUM. Used only to justify refusing that schema.

---
*Stack research for: editor-hook token and presence reports on the existing Meshwork API*
*Researched: 2026-12-10*
