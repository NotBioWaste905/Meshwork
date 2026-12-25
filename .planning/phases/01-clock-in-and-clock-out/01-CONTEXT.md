# Phase 1: Clock in and clock out - Context

**Gathered:** 2026-12-12
**Status:** Ready for planning

<domain>
## Phase Boundary

Any actor can clock in and clock out on a task. The task page records both, and the task status stays as it was. One open shift per actor per task. A second clock-in while that shift is open returns the same shift. Another actor on the same task has its own shift. After clock-out, the next clock-in is a new shift.

This phase does not show token totals or summed time, a spinner, or a quiet-shift warning. It does not close a shift by itself.

</domain>

<decisions>
## Implementation Decisions

### Where a person clocks in
- **D-01:** The clock control is on the task page only. Graph, Board, and Table cards do not get one.
- **D-02:** A person can clock in or clock out on a task in any status (`TODO`, `IN_PROGRESS`, `BLOCKED`, `REVIEW`, `DONE`). Neither call changes the status.
- **D-03:** One button in the Details sidebar, with status and assignees. It reads Clock in or Clock out based on whether the signed-in actor has an open shift. Clock out does not ask for confirmation.
- **D-04:** When nobody is signed in, the sidebar shows a Sign in link to `/me` and no clock button. The open-shift list in the main column still shows. Same idea as comments, which say "Sign in to comment."

### Agents in this phase
- **D-05:** This phase adds MCP tools `clock_in` and `clock_out`. Each takes the graph and the task, like `claim_task`. `clock_in` does not claim the task and does not change its status. — **Reversibility:** costly — agents will call these tool names; renaming them strands existing sessions.
- **D-06:** Both tools return the shift: its id, the task, the actor, when it opened, and when it closed if this call closed it. A second `clock_in` returns that same open shift. They do not return the task brief. — **Reversibility:** costly — the return shape is the contract `get_task_context` and the task page also read.
- **D-07:** `clock_out` with no open shift for that actor on that task is an error the caller can read. The HTTP API uses the same rule. The sidebar button only offers Clock out when that actor has an open shift.
- **D-08:** `get_task_context` includes each open shift's id, actor, and when it opened. No token totals, no summed time, and no closed shifts.

### Who can end a shift
- **D-09:** Only the actor who opened a shift can end it. The sidebar button and `clock_out` close that actor's own shift. Another person's row has no Clock out.
- **D-10:** The change log says "clocked in" and "clocked out", next to the actor's name, in the same verb-phrase style as "created the task".
- **D-11:** A shift stays with its actor for its whole life. This phase does not hand a shift to another actor, including when two actors are merged. — **Reversibility:** costly — ownership is stored on the shift; moving shifts later is a data migration.
- **D-12:** Deleting an actor closes their open shifts. The change log records a clock-out. The shifts are not given to anyone else. — **Reversibility:** costly — closed shifts are part of the append-only change log.

### What the task page shows besides the log
- **D-13:** The main column has an open-shift section after Blocks and before Verification. Dependencies stay above it.
- **D-14:** The list is every open shift on the task, including the signed-in actor. Each row shows the actor, when the shift opened, and how long it has been open. No token count and no summed time. Closed shifts stay in the change log.
- **D-15:** The section stays when nobody is clocked in, with a line that says so.

### Claude's Discretion
The user decided each question. Two inferences follow from those decisions:
- Elapsed time on a row is derived from when the shift opened. Do not store a separate duration.
- The sidebar button and the MCP tools are two clients of one clock-in / clock-out behavior.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase scope
- `.planning/ROADMAP.md` — Phase 1 goal, success criteria, and what later phases own (spend, spinner, warning)
- `.planning/REQUIREMENTS.md` — SHIFT-01 and SHIFT-03; v2 self-close is LIVE-03 and LIVE-04
- `.planning/PROJECT.md` — a shift belongs to the bearer-token actor; `IN_PROGRESS` is claim, not live work
- `.planning/STATE.md` — one open shift per actor per task; v2 items already deferred

### How to build it
- `CLAUDE.md` — labels and edges, event logging on every new task write, validate-then-write, auth
- `meshwork/mcp_rs/CLAUDE.md` — tools are workflow-shaped, take `caller`, and do not open FalkorDB
- `.planning/codebase/ARCHITECTURE.md` — task page, change log, MCP tool list, actor merge and delete
- `.planning/codebase/CONVENTIONS.md` — where a route, a Cypher query, a JSON field, and an MCP tool go

No external specs — requirements are captured in the decisions above and in REQUIREMENTS.md.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `meshwork/frontend/webapp/src/routes/graph/[id]/task/[taskId]/+page.svelte` — Details sidebar (status, assignees) and the main column order: title, Blocked by, Blocks, Verification, comments, activity
- `meshwork/frontend/webapp/src/lib/components/TaskActivity.svelte` and `meshwork/frontend/webapp/src/lib/activity.ts` — change log sentences; `describe` returns a verb phrase and the row already shows the actor
- `meshwork/frontend/webapp/src/lib/components/TaskComments.svelte` — signed-out state is a link to `/me` ("Sign in to comment.")
- `ActorAvatar` — actor identity already rendered on the task page
- `meshwork/backend_rs/src/events.rs` and `db::add_events` — append-only `(:Event)` rows; current kinds are `created`, `field`, `blocker_added`, `blocker_removed`
- `claim_task` in `meshwork/mcp_rs/src/tools.rs` — tool shape to copy (graph id, task id, `caller`), not the claim behavior

### Established Patterns
- Comments and the change log are not in `graphStore`. They fetch on the task page and poll with `liveRefresh` (12s). The open-shift list belongs with them, not in a second copy of the task list.
- A new JSON field is written in `meshwork/backend_rs/src/schemas.rs`, then `meshwork/frontend/webapp/src/lib/api.ts`, then `meshwork/mcp_rs/src/model.rs` if a tool returns it.
- Validate, then write. One FalkorDB query is atomic. A new label looked up by id needs an index in `connection::ensure_indexes`.
- A missing token is nobody. Claim, comments, and clock-in require an actor. MCP has no anonymous caller.
- MCP write tools return compact results. Errors are `{message}` and become `isError` tool results the agent can read.

### Integration Points
- New clock-in and clock-out handlers on the backend, called by the task page and by the two MCP tools.
- `get_task_context` gains the open shifts. Today it returns the task, `blocked_by`, and `blocks`.
- Actor delete (`meshwork/frontend/webapp/src/routes/actors/+page.svelte`) must close that actor's open shifts. Do not add a path that moves a shift onto the survivor of a merge.

</code_context>

<specifics>
## Specific Ideas

- The clock button lives in the Details sidebar, not in a new card with the list. The list is in the main column.
- Row contents the user asked for in their own words: "The actor and when the shift opened and time passed since."
- Actors are atomic. "You cannot merge humans." A shift is not combined into another actor.
- Change-log wording matches the existing activity lines: "clocked in" and "clocked out".

</specifics>

<deferred>
## Deferred Ideas

- A shift stops itself after 24 hours, and that limit is configurable. Noted for v2 self-close (LIVE-03, LIVE-04). Not this phase. Until then, a stuck shift stays open until its actor clocks out, or until that actor is deleted.
- Remove actor merge. Actors are atomic; people are not merged. The Actors page still has Merge today. This phase does not move shifts through it. Removing Merge is its own later change.

</deferred>

---

*Phase: 1-Clock in and clock out*
*Context gathered: 2026-12-12*
