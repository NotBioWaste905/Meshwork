# Phase 1: Clock in and clock out - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-12
**Phase:** 1-Clock in and clock out
**Areas discussed:** Where a person clocks in, Agents in this phase, Who can end a shift, What the task page shows besides the log

---

## Where a person clocks in

| Option | Description | Selected |
|--------|-------------|----------|
| Task page only | Clock control on the task page. Cards stay free of it until later phases. | ✓ |
| Also on Graph, Board, and Table | A control on every card. | |

**User's choice:** Task page only.
**Notes:** Phase 3 puts the spinner and the warning on the cards, not a clock control.

| Option | Description | Selected |
|--------|-------------|----------|
| Any status | TODO, in progress, blocked, review, or done. Status stays unchanged. | ✓ |
| Anything except done | A finished task does not pick up a new shift. | |
| Only to do and in progress | Blocked, review, and done stay closed to new shifts. | |
| You decide | | |

**User's choice:** Any status.
**Notes:** Clock-in and the task status stay separate.

| Option | Description | Selected |
|--------|-------------|----------|
| One button | Reads Clock in or Clock out. No confirmation. | ✓ |
| Two buttons | The one that does not apply is disabled. | |
| One button, and Clock out asks for confirmation | | |
| You decide | | |

**User's choice:** One button.
**Notes:** A second clock-in while a shift is open returns that same shift, so the control does not offer a second Clock in.

| Option | Description | Selected |
|--------|-------------|----------|
| Shifts card with the list | Button and open shifts in one card. | |
| Header next to the status pill | List is a separate card lower on the page. | |
| Details sidebar | Button with status and assignees. List stays in the main column. | ✓ |
| You decide | | |

**User's choice:** Details sidebar.

| Option | Description | Selected |
|--------|-------------|----------|
| A Sign in link, and no button | Link to `/me`. The open-shift list still shows. | ✓ |
| Nothing | No clock control until someone is signed in. | |
| The Clock in button anyway | A click without a token sends the person to sign in. | |
| You decide | | |

**User's choice:** A Sign in link, and no button.
**Notes:** Matches comments, which replace the box with "Sign in to comment."

---

## Agents in this phase

| Option | Description | Selected |
|--------|-------------|----------|
| Add MCP clock-in and clock-out | Agents reach Meshwork through MCP. | ✓ |
| HTTP API and the task page only | Agents wait. | |

**User's choice:** Add MCP.

| Option | Description | Selected |
|--------|-------------|----------|
| Two tools, `clock_in` and `clock_out` | Each takes the graph and the task. `clock_in` does not claim. | ✓ |
| One tool, `shift`, with an action of in or out | | |
| You decide | | |

**User's choice:** Two tools.
**Notes:** `claim_task` still assigns and sets in progress. Clock-in is a separate step.

| Option | Description | Selected |
|--------|-------------|----------|
| The shift | Id, task, actor, opened time, closed time if this call closed it. | ✓ |
| The task brief | Same shape `claim_task` returns. | |
| A short sentence only | No shift id. | |
| You decide | | |

**User's choice:** The shift.
**Notes:** A second `clock_in` returns that same open shift.

| Option | Description | Selected |
|--------|-------------|----------|
| An error the agent can read | No open shift. | ✓ |
| Quiet success | Repeat clock-out is safe. | |
| You decide | | |

**User's choice:** An error the agent can read.
**Notes:** The sidebar button only shows Clock out when a shift is open. The HTTP API uses the same error.

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, on `get_task_context` | Each open shift's id, actor, and when it opened. | ✓ |
| No, task page only | The agent learns by calling `clock_in` or `clock_out`. | |
| A separate list tool | `get_task_context` stays as it is. | |
| You decide | | |

**User's choice:** Yes, on `get_task_context`.
**Notes:** No token totals, no time totals, and no closed shifts in that payload. The page computes elapsed time from the opened time.

---

## Who can end a shift

| Option | Description | Selected |
|--------|-------------|----------|
| Only the actor who opened it | No Clock out on someone else's row. | ✓ |
| Anyone signed in can end any open shift | A person can close a stuck agent shift. | |
| You decide | | |

**User's choice:** Only the actor who opened it.
**Notes:** The user first asked for a shift to stop itself after 24 hours, optionally from config. That is deferred to v2 self-close. This phase keeps a manual clock-out by the owner only.

| Option | Description | Selected |
|--------|-------------|----------|
| "clocked in" and "clocked out" | Verb phrase beside the actor's name. | ✓ |
| "started a shift" and "ended a shift" | | |
| You decide | | |

**User's choice:** "clocked in" and "clocked out".

| Option | Description | Selected |
|--------|-------------|----------|
| Merge moves it. Delete closes it. | Offered before the user rejected merging people. | |
| Refuse the merge or the delete | They clock out first. | |
| Close on delete, do not move the shift | Shift stays with its actor. Delete closes it and logs a clock-out. | ✓ |
| You decide | | |

**User's choice:** Close on delete. Do not move the shift.
**Notes:** The user asked what merging actors means, then said actor merging should not be a thing: actors are atomic and you cannot merge humans. Removing Merge is deferred. This phase does not hand a shift to another actor.

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, any status | Status stays unchanged. | ✓ |
| No, not once the task is done | | |
| You decide | | |

**User's choice:** Yes, any status.

---

## What the task page shows besides the log

| Option | Description | Selected |
|--------|-------------|----------|
| Own control only | Sidebar button, no list. | |
| Both | Own control and who is clocked in. | ✓ |

**User's choice:** Both.

| Option | Description | Selected |
|--------|-------------|----------|
| Actor and when the shift opened | No elapsed time. | |
| Actor only | | |
| Actor, when it opened, and elapsed time | | ✓ |
| You decide | | |

**User's choice:** "The actor and when the shift opened and time passed since."
**Notes:** Elapsed time is for the current open shift. Token totals and summed time stay in phase 2.

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, you are a row | The list is every open shift. The sidebar button is still the only Clock out. | ✓ |
| No | The list is other people. | |
| You decide | | |

**User's choice:** Yes, you are a row.

| Option | Description | Selected |
|--------|-------------|----------|
| The section stays | A line that nobody is clocked in. | ✓ |
| The section is hidden | Until someone clocks in. | |
| You decide | | |

**User's choice:** The section stays.

| Option | Description | Selected |
|--------|-------------|----------|
| After Blocks, before Verification | Dependencies stay at the top. | ✓ |
| Right under the title | Before Blocked by. | |
| Just above the change log | After comments. | |
| You decide | | |

**User's choice:** After Blocks, before Verification.

---

## Claude's Discretion

No question was left as "you decide." Elapsed time is derived from when the shift opened, and the sidebar and MCP tools share one clock-in / clock-out behavior.

## Deferred Ideas

- A shift stops itself after 24 hours, and that limit is configurable. v2 self-close (LIVE-03, LIVE-04), not this phase.
- Remove actor merge. Actors are atomic; people are not merged. Not this phase.
