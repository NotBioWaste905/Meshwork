# Feature Research

**Domain:** Live shifts and per-actor token/time spend on an existing task
**Researched:** 2026-12-10
**Confidence:** MEDIUM

Scope is the shift ledger only. Boards, comments, dependencies, and claim-to-`IN_PROGRESS` already exist and are not re-litigated. Decisions already fixed: each actor has its own shift, task spend is the sum, a Cursor or Claude hook reports tokens and heartbeats, the spinner is not the status value, and a quiet shift warns and then closes while keeping what was counted.

## Feature Landscape

### Table Stakes (Users Expect These)

Features users assume exist. Missing these = product feels incomplete.

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Clock in and clock out per actor on one task | Jira worklogs are per author, including people who are not the assignee. Langfuse cost is per `userId`. A total with no owner is not a shift. | MEDIUM | One open shift per actor per task. A second clock-in while that actor's shift is open is the same shift, not a second ledger. Explicit clock-out seals it. People and agents use the same actor identity. |
| Task spend is the sum of its shifts | Jira's issue time-spent field is the sum of worklogs (`worklog.timeSpentSeconds.sum`). Langfuse sums generations into a session. Users look at the task and expect one total, then the breakdown. | LOW | Sum tokens and sum elapsed time separately. A shift with time and zero tokens still counts. The assignee's claim does not absorb anyone else's spend. |
| Spinner means fresh work heartbeats, and a warning means those heartbeats stopped | Devin's `SessionStart` fired when the TUI opened and drew a false Running spinner; the fix starts work at prompt submit and tool use, and treats Stop as done. Cursor's cloud agent API puts execution status on the run (`RUNNING` / `FINISHED`). Agent status `ACTIVE` also covers waiting on background work and a turn about to start, so it is a poor spinner. `IN_PROGRESS` is already the claim. | MEDIUM | Heartbeats are work events: prompt submit, tool start or finish, thought, assistant response, stop. Opening the editor is not one. Claude's status-line `refreshInterval` also runs while the session is idle, so a poll tick is not a heartbeat. Name the actor. One task can show a spinner and a warning at once, on different shifts. Graph, Board, and Table show the same marks, because they are one list. |
| Hook reports bind to the shift that registered that editor session, and each number is applied once | Cursor puts `conversation_id` on hook input. Claude puts `session_id` on hooks and on the status line. OpenTelemetry says to set a conversation id only when the client already has one, and not to invent one. LangSmith drops child cost from a thread when the child is missing the thread id. | MEDIUM | Clock-in registers the session id the hook will send, which is what "expect reports" means. A report for an unknown session does not attach to whichever shift happens to be open. Cursor turn totals, per a staff reply, repeat on `stop` and `afterAgentResponse` for the same `generation_id`; add that turn once. Claude's status-line cost is a running session total and resets when `/clear` starts a new session; keep the max for that session id, and treat a drop as a new counter rather than wiping the shift. `input_tokens` and Claude's `total_input_tokens` already include cache traffic; do not add cache again. |
| A hook-expecting shift warns, then closes itself, and keeps the tokens and time already counted | Toggl, Harvest, and Clockify warn after idle (default about 10 minutes) and keep the active portion when the idle tail is discarded. If the timer is stopped elsewhere, the review goes away and the logged time stays. An agent crash has nobody to click that dialog, and a spinner that never comes down is the bug agent UIs already had to fix. | MEDIUM | Two thresholds: a short quiet replaces that shift's spinner with a warning; a longer quiet closes the shift. Elapsed time ends at the last heartbeat, so the silent gap is not spend. Tokens already stored stay. Explicit clock-out during the warning seals the shift immediately. A usage report that arrives after the quiet close still updates that shift and does not bring the spinner back. Do not copy 10 minutes as the agent threshold: a long model call with no tool hook looks idle, so the warning has to be longer than a normal quiet stretch between tool events. A person's shift that never registered an editor session does not warn or auto-close. Meshwork cannot see a keyboard. |
| Clock-in, clock-out, and auto-close are part of what happened, and they do not change status | The product's promise is who holds the task and what happened to it. A quiet close that leaves no trace looks like vanished work. Jira worklogs are their own list; logging time is not a status transition. | LOW | The change log records the actor and the reason: explicit clock-out, or closed after heartbeats stopped. Status stays whatever claim and edit already set. |

### Differentiators (Competitive Advantage)

Features that set the product apart. Not required, but valuable.

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Estimated money, labeled as an estimate | Langfuse infers USD from a price table. Claude's status line already has a client-side session cost, and its docs say that figure can disagree with the invoice. People ask "what did this cost?" after they trust the token total. | MEDIUM | Cursor's published hook schema has no cost field, and staff said hooks do not receive cost. Cache pricing is not linear. Ship tokens first. A later estimate must be marked as an estimate, never as the bill. |
| Input, output, and cache shown separately | LangSmith and Langfuse break usage into those parts. The split explains a huge input number that was mostly cache. | LOW | Store the parts when the hook sends them. The card total does not need the split in the first version. |
| One actor's spend across tasks | Langfuse and LangSmith both have a users view (tokens, cost, trace count). Jira cannot do this in JQL; Atlassian documents summing worklogs through the API. Useful once a single task's sum is trusted. | MEDIUM | An actor page or a graph total. Not required to prove that a task card can show live shifts. |
| "Waiting on a person" distinct from "heartbeats stopped" | Orca maps a permission request to waiting, not working and not dead. Claude's Stop payload lists `background_tasks`, so "paused for background work" is not "session done". A permission prompt that looks like a crash trains people to ignore the warning. | MEDIUM | First version can keep the spinner up across tool hooks, which covers a long command. A third state needs a hook that actually means "blocked on the user". Cursor's Claude-hook compatibility does not map `PermissionRequest`. |
| Model name kept with each report | Both editors send a model on hook or status-line input. It is the key a later price table needs, and it explains two shifts with very different totals. | LOW | Persist it with the usage report. Showing it can wait. |
| Alert when a shift or task crosses a token threshold | Langfuse treats alerts as something you add once cost is tracked, not as the record itself. | MEDIUM | Easy to add after totals exist. Noisy if the threshold is a guess. |
| Correct a closed shift by hand | Jira lets you edit a worklog. Someone will dispute an auto-closed duration. | MEDIUM | The hook ledger stays append-only until that dispute exists. An edit belongs in the change log. |
| Roll subagent tokens into the parent shift | Parent totals undercount. Cursor staff say the parent turn excludes subagent tokens and `subagentStop` has no token fields. Claude's foreground Agent tool result covers the subagent's final request only, and the docs point at a separate counter for a real rollup. | HIGH | First version publishes exactly what the hook sent, and does not call that the full tree. Add child spend only when a hook report names it. |

### Anti-Features (Commonly Requested, Often Problematic)

Features that seem good but create problems.

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Server reads the chat or the transcript to compute usage | Claude's Stop payload has no token object, and `transcript_path` is right there. Parsing it feels like the shortest path. | The API and MCP server are not supposed to see the session. The transcript is a local file and can lag the turn, so a server-side read is both the wrong boundary and a stale one. | The editor hook sends counts it already has: Claude status-line cost and `current_usage`, and Cursor token fields when they are present. |
| Use the Cursor Admin API or the provider invoice as the task ledger | Staff describe the Admin API as the billing source, including subagents, with a `conversationId`. | It is not tied to a Meshwork task, it is not the hook, and it replaces the decision that the editor reports usage. | Keep the hook as the only writer. Accept that a parent session total can omit children until a hook can name them. |
| Set `IN_PROGRESS` on clock-in and clear it on clock-out | "Working" and "in progress" sound like the same fact. | Claim, live work, and done are three facts. Cursor already splits agent lifecycle from run status. Coupling them makes the spinner redundant and moves status on a crash. | Leave status to claim and edit. The spinner and the warning sit beside it. |
| Clock in, or show the spinner, on session open | `sessionStart` / `SessionStart` is the first event, so it looks like the start of work. | It fires when the UI opens, before any prompt. That is the false spinner Orca removed. Cursor's `sessionStart` payload has no token fields. | Clock-in is an explicit action that registers a session id. Heartbeats start at prompt or tool activity. |
| One running timer per actor across every task | Desktop trackers often keep a single active timer and stop the previous one. | Agents work in parallel. Stopping task A because task B clocked in deletes presence and splits spend for a reason the person did not choose. | One open shift per actor per task. Many tasks may be open at once. |
| Ask someone to classify the idle gap before the shift can close | Toggl, Harvest, and Clockify do this: discard, keep, or split. | Nobody is at the keyboard when the agent crashes, so the dialog never gets an answer and the spinner stays up. That is the failure mode already ruled out. | Warn, then close. Keep counted tokens and time. End the clock at the last heartbeat. |
| Auto-close a shift that was never going to send heartbeats | One timeout path for every actor is simpler. | A person does not run a Cursor or Claude hook. The quiet timer would close their shift as soon as it elapsed. | Only a shift that registered an editor session expects heartbeats. A manual shift waits for clock-out. |
| Invent token counts by tokenizing the prompt | Fills the hole when a hook omits usage. Cursor's published schema still does not list token fields. | Langfuse stopped estimating tokens from text. A made-up count mixed with Claude's cumulative cost, or with a later real Cursor payload, cannot be reconciled. | Store unknown until a report arrives. Say the total is hook-reported, not measured by Meshwork. |
| Add cache tokens on top of an inclusive input total, or add both `stop` and `afterAgentResponse` | The payload has more numbers, and both events fire, so summing them looks thorough. | Cursor staff say `input_tokens` already includes cache read and write, and the two events repeat one `generation_id`. OpenTelemetry warns that the same tokens show up on more than one span. The task total becomes fiction. | One applied value per generation. Cache is a subset, displayed only if the breakdown exists. A session cumulative updates by max, not by addition. |
| Show a dollar amount as what was billed | The status line already prints a USD figure. | Claude documents it as a list-price estimate that can disagree with the invoice. Cursor hooks do not include cost. Two editors would show different kinds of money. | Tokens in the first version. Money later, labeled as an estimate. |
| Store the prompt, the reply, or a session replay on the task | Langfuse's session view is how observability products debug a conversation. | It puts the chat into the API, which this milestone does not do, and it turns a task into a trace browser. | Persist actor, session id, timestamps, token counts, and model. Leave the text in the editor. |

## Feature Dependencies

```
Per-actor clock-in (session id registered for hook shifts)
    └──requires──> Hook report bound to that shift
                       └──requires──> Count each number once (delta once, or cumulative by max)
                                          └──requires──> Task spend = sum of shifts

Work heartbeats (not session open, not a status-line poll)
    └──requires──> Spinner while any such shift is fresh
                       └──requires──> Warning when a hook-expecting shift goes quiet
                                          └──requires──> Auto-close, clock ends at last heartbeat, tokens kept
                                                             └──enhances──> Late report updates the closed shift, spinner stays off

Explicit clock-out ──conflicts──> Idle dialog that blocks close
Explicit clock-out ──clears──> Warning

Human shift with no editor session ──conflicts──> Auto-close for missing heartbeats

Change log of clock-in, clock-out, auto-close ──enhances──> Auto-close
Task status ──conflicts──> Shift lifecycle (do not write status from a shift)

Estimated USD ──enhances──> Token totals
Estimated USD ──conflicts──> Presenting that figure as the invoice

Subagent rollup ──conflicts──> Calling the first-version sum a complete tree
Session open as clock-in or heartbeat ──conflicts──> Truthful spinner
Reading the transcript on the server ──conflicts──> Hook-reported usage
```

### Dependency Notes

- **Hook binding requires clock-in:** The hook knows a Cursor `conversation_id` or a Claude `session_id`. It does not know which Meshwork task that session is for until clock-in records the pair. OpenTelemetry's rule is the same: do not invent a conversation id when the client did not supply one.
- **A trustworthy sum requires idempotent reports:** Cursor can deliver the same turn total twice. Claude's status line delivers a running total that resets on `/clear`. Adding those reports as if each were a new delta double-counts or, after a reset, wipes the shift.
- **Warning and auto-close require a shift that expected heartbeats:** The quiet timer is the crash path for an editor session. A manual human shift has no heartbeats by design, so the same timer would close it every time.
- **Auto-close ends the clock at the last heartbeat:** Time trackers discard the idle tail rather than billing the silence. Closing at "now" would count the quiet period the warning exists to exclude. Tokens already stored stay; the close does not zero them.
- **A late report enhances the closed shift:** Cursor token totals arrive at turn end, which can be after a short quiet timer. Dropping that payload loses the turn. Applying it must not reopen the spinner, matching Toggl's rule that a timer stopped elsewhere stays stopped.
- **Explicit clock-out conflicts with a blocking idle dialog:** Clock-out is the person's answer. The shift seals, the warning clears, and no review step holds the spinner.
- **Status conflicts with shift lifecycle:** `IN_PROGRESS` means claimed. The spinner means heartbeats. Writing one from the other collapses the distinction cloud-agent UIs and the Devin hook fix both had to keep.
- **Estimated USD enhances tokens and conflicts with "this is the bill":** Price tables and Claude's status-line cost are estimates. They are only meaningful after the token total is stable, and they must not be labeled as invoice amounts.
- **Subagent rollup conflicts with a complete-looking first total:** Parent hook totals omit children today. Shipping a tree you cannot fill invites a total people will treat as the whole spend.

## MVP Definition

### Launch With (v1)

Minimum viable product — what's needed to validate the concept.

- [ ] Per-actor clock-in and clock-out, one open shift per actor per task — without this, several entities cannot spend on one task
- [ ] Task token total and task time total as the sums of those shifts, with each actor visible — the sum is the thing a person checks
- [ ] Hook reports accepted only for a registered editor session, applied once (turn delta or session max) — otherwise Cursor and Claude corrupt the same ledger
- [ ] Spinner while work heartbeats are fresh, warning when a hook-expecting shift goes quiet, actor named, same marks on Graph, Board, and Table — this is the live presence, and it is not `IN_PROGRESS`
- [ ] Auto-close after the longer quiet period, duration ended at the last heartbeat, tokens kept, a trailing usage report applied without reviving the spinner — a crash must not freeze the card or delete the spend
- [ ] Manual shifts with no editor session stay open until clock-out — people do not emit heartbeats
- [ ] Change-log entries for clock-in, clock-out, and auto-close, status left unchanged — who did it, and what happened, stay visible

### Add After Validation (v1.x)

Features to add once core is working.

- [ ] Show input, output, and cache separately — once people ask why an input total is large
- [ ] Show the model on a shift — once two models on one task need explaining
- [ ] Per-actor totals across tasks — once a single task's sum has been checked against the editor
- [ ] A waiting-on-a-person state — once real sessions show the warning firing during permission prompts rather than crashes
- [ ] An estimated USD labeled as an estimate — only after token totals match what the hooks send

### Future Consideration (v2+)

Features to defer until product-market fit is established.

- [ ] Subagent tokens inside the parent shift — blocked until a hook actually reports child usage; Cursor `subagentStop` does not
- [ ] Threshold alerts — useful after totals are trusted, noisy before
- [ ] Hand edits to a closed shift — wait for a real dispute
- [ ] Any comparison against provider billing — a check, never a second ledger

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| Per-actor clock-in / clock-out | HIGH | MEDIUM | P1 |
| Sum of tokens and time, per actor visible | HIGH | LOW | P1 |
| Idempotent hook reports bound to a session | HIGH | MEDIUM | P1 |
| Spinner and warning, named, on every view | HIGH | MEDIUM | P1 |
| Warn, then auto-close, keep counted spend | HIGH | MEDIUM | P1 |
| Human shifts exempt from the heartbeat timer | HIGH | LOW | P1 |
| Change log, status untouched | HIGH | LOW | P1 |
| Token breakdown and model on the shift | MEDIUM | LOW | P2 |
| Per-actor totals across tasks | MEDIUM | MEDIUM | P2 |
| Waiting state distinct from heartbeat loss | MEDIUM | MEDIUM | P2 |
| Estimated USD, labeled estimate | MEDIUM | MEDIUM | P2 |
| Subagent rollup | MEDIUM | HIGH | P3 |
| Threshold alerts | LOW | MEDIUM | P3 |
| Manual correction of a closed shift | LOW | MEDIUM | P3 |

**Priority key:**
- P1: Must have for launch
- P2: Should have, add when possible
- P3: Nice to have, future consideration

## Competitor Feature Analysis

| Feature | Jira and desktop timers | Cursor and Claude hooks | Langfuse and LangSmith | Our approach |
|---------|-------------------------|-------------------------|------------------------|--------------|
| Several people on one item | Jira: any permitted user logs work; the issue total is the sum; the assignee is irrelevant. Each worklog has an author and a start. | Not a task tracker. A conversation id is the grouping key. | `userId` plus `sessionId`. Several generations, and several users, roll into those totals. | One shift per actor per task. The task shows the sum and the actors. |
| Live "working now" | A running timer is not the issue status. Idle detection is keyboard activity, default warning near 10 minutes, then a human choice. | Cursor published hooks: `sessionStart` is lifecycle, `stop` is the turn ending, `sessionEnd` has `duration_ms`. Cloud agent `ACTIVE` also means waiting or about to start; run `RUNNING` is the execution. Claude Stop is end of response; status-line refresh also runs while idle. Devin hook UIs that mapped session open to Running grew a false spinner. | Traces and sessions are records, not a presence indicator. | Spinner follows work heartbeats only. Warning, then auto-close, because no person is there to answer an idle dialog. Status is unchanged. |
| Where the numbers come from | The desktop app, or a typed worklog. The server does not watch the screen. | The editor hook. Claude Stop has no usage object; the status line does. Cursor's published schema still omits token fields; staff say `stop` and `afterAgentResponse` carry optional turn totals and no cost. | The application submits usage. Langfuse no longer estimates tokens from text. | The hook submits usage. Meshwork does not read the chat, does not estimate, and does not pull a billing API. |
| What "total" means | Sum of entries. Stopping elsewhere keeps the time already logged. | A Cursor turn total must be counted once per `generation_id`. A Claude status-line cost is cumulative and resets on `/clear`. Parent totals omit subagents. | Sum of ingested generations. Missing usage means no cost. Child runs missing a thread id drop out of the thread total. | Deltas added once, cumulatives kept as a max. Cache not added on top of an inclusive input. The published total is what hooks reported, not a full subagent tree. |
| Money | Outside these trackers. | Claude status line: list-price estimate that can disagree with the invoice. Cursor hooks: no cost field. | Inferred from a price table, or ingested. Ingested wins. | Tokens first. Money later, and only as a labeled estimate. |

## Sources

- Cursor hooks reference (events, `conversation_id`, `stop` status, `sessionEnd.duration_ms`; no token fields in the published schema): https://cursor.com/docs/hooks — fetched 2026-12-10. Confidence MEDIUM for the published schema.
- Cursor staff on undocumented token fields and the absence of cost (`stop` / `afterAgentResponse`, same `generation_id`, cache included in `input_tokens`; Admin API is a different source): https://forum.cursor.com/t/how-to-obtain-token-usage-per-request/168317 (2026-08-13) and https://forum.cursor.com/t/real-time-cost-governance-using-cursor-hooks/178548 (2026-11-16). Field names are not in the hooks reference above, so treat them as MEDIUM at best and confirm against a live payload before locking a schema. An independent hook observer the same month listed the same four fields on `afterAgentResponse`: https://chrisnas.github.io/posts/2026-08-23_spying-on-cursor-hooks/
- Cursor third-party hook mapping (`SessionStart` to `sessionStart`, `Stop` to `stop`; `PermissionRequest` not mapped): https://cursor.com/docs/reference/third-party-hooks
- Cursor cloud agent versus run status (execution status lives on the run; agent `ACTIVE` also means waiting or about to start): https://cursor.com/docs/cloud-agent/api/endpoints
- Claude Code hooks (`Stop` input has no usage object; `SessionEnd` reasons; `transcript_path` may lag): https://code.claude.com/docs/en/hooks
- Claude Code status line (`cost.total_cost_usd`, `cost.total_duration_ms`, context-window totals, `refreshInterval` runs while idle): https://code.claude.com/docs/en/statusline
- False spinner from treating Devin `SessionStart` as working: https://github.com/stablyai/orca/pull/5731 (merged 2026-06-19)
- Langfuse sessions, users, and token/cost (usage must be ingested; no token estimation): https://langfuse.com/docs/observability/features/sessions , https://langfuse.com/docs/observability/features/users , https://langfuse.com/docs/observability/features/token-and-cost-tracking
- LangSmith users and cost (thread totals need the thread id on child runs): https://docs.langchain.com/langsmith/users , https://docs.langchain.com/langsmith/cost-tracking
- OpenTelemetry GenAI attributes (`gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.conversation.id` only when already known): https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/registry/attributes/gen-ai.md
- Jira worklogs (many authors, issue total is the sum): https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-worklogs/ and https://support.atlassian.com/automation/kb/how-to-get-total-time-logged-into-an-issue-using-automation-for-jira/ (updated 2025-09-25). Per-person totals across issues are not a JQL feature: https://support.atlassian.com/jira/kb/calculate-work-logged-by-a-specific-user-across-multiple-jira-cloud-issues/
- Idle warn-then-choose, and auto-stop only for sleep or lock: https://docs.toggl.com/toggl-2-0-desktop-app , https://support.getharvest.com/hc/en-us/articles/360048685231-How-does-the-idle-timer-work-for-the-Mac-and-Windows-apps , https://clockify.me/help/track-time-and-expenses/idle-detection-reminders
- Linear's own docs, in this pass, describe cycle time from status timestamps (https://linear.app/docs/insights), not per-person worklogs. A third-party claim of a native Linear log-time control was not confirmed. Do not copy Linear for this feature.

Context7 was not available in this session (`ctx7` was not installed). Docs questions were checked with WebSearch and WebFetch of the pages above. `classify-confidence --provider websearch --verified` returns MEDIUM.

---
*Feature research for: live agent shifts and per-actor token/time spend*
*Researched: 2026-12-10*
