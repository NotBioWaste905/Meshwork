# Requirements: Meshwork

**Defined:** 2026-12-10
**Core Value:** Dependencies stay visible by default. A person can see what blocks a task, who holds it, and what happened to it.

The open tasks below are the ones still not `DONE` in the graph "Finish the Meshwork MVP" (`3ea37679-5d8d-4cec-b282-07aff4a76628`) on 2026-12-10. The goal node of that name is the milestone, not a separate requirement. Shift requirements are the AI-centered scope added on top of that backlog.

## v1 Requirements

### Review

- [ ] **REV-01**: A task becomes `DONE` only when a reviewer approves it
- [ ] **REV-02**: An assignee can submit a task for review, and a reviewer can approve or reject it
- [ ] **REV-03**: Approve and reject are recorded in the task's change log
- [ ] **REV-04**: A task can hold the PR link, the commit links, and a short summary of the work

### Access

- [ ] **ACC-01**: An actor sees only the spaces and graphs that actor was granted
- [ ] **ACC-02**: A person can manage who has access to a space and to a graph
- [ ] **ACC-03**: The signed-in person can switch spaces and see the graphs in the current space
- [ ] **ACC-04**: MCP and API tokens are required for agent and API access, and a bad token is rejected

### MCP

- [ ] **MCP-01**: An agent can list and create graphs in a space through MCP
- [ ] **MCP-02**: Task context returned to an agent includes the results of the tasks that block it
- [ ] **MCP-03**: An agent can refer to a task by its human-readable number, such as `MW-12`

### Tasks

- [ ] **TASK-01**: Each task has a human-readable number, such as `MW-12`, that people and agents can use

### Operations

- [ ] **OPS-01**: FalkorDB is backed up once a day without someone starting the backup by hand

### Docs

- [ ] **DOCS-01**: CLAUDE.md tells an agent how to find, take, and hand in work on this repo

### Shifts

- [ ] **SHIFT-01**: An actor can clock in and clock out on a task. A second clock-in while that actor already has an open shift on that task returns the same shift
- [ ] **SHIFT-02**: The task shows a token total and a time total, each the sum of its shifts, and each actor's own tokens and time are visible. A shift with time and zero tokens still counts
- [ ] **SHIFT-03**: Clock-in and clock-out are written to the change log. A shift does not change the task's status

### Presence

- [ ] **LIVE-01**: While a shift is receiving work heartbeats, the task card shows a spinner for that shift. When those heartbeats stop, the card shows a warning instead of the spinner. Graph, Board, and Table show the same marks
- [ ] **LIVE-02**: A person's shift that never registered an editor session stays open until that person clocks out, and it does not warn for missing heartbeats

### Reports

- [ ] **REPORT-01**: A usage report that arrives after a shift's spinner has changed to a warning still updates that shift's tokens, and it does not turn the spinner back on
- [ ] **REPORT-02**: Each usage report stores the model name the editor sent

## v2 Requirements

Deferred. Not in the current roadmap.

### Presence

- **LIVE-03**: After a longer quiet period, a shift that was expecting heartbeats closes itself. Elapsed time ends at the last heartbeat. Tokens already counted stay
- **LIVE-04**: That self-close is written to the change log, and it does not change the task's status

### Reports

- **REPORT-03**: A hook report is stored only for the editor session that clock-in registered, and each reported number is applied once

### Operations

- **OPS-02**: The API and MCP server are served over TLS and rate-limited. The backlog task is tagged `post-mvp`

## Out of Scope

| Feature | Reason |
|---------|--------|
| Estimated money on a shift | Tokens come first. A dollar figure is easy to read as the invoice |
| Input, output, and cache shown separately on the card | The model name is enough for v1. The split can wait until someone asks why an input total is large |
| One actor's spend across every task | A single task's sum has to be trusted first |
| A "waiting on a person" state distinct from the warning | v1 keeps the spinner up through tool activity. A third state needs a hook that means "blocked on the user" |
| Subagent tokens rolled into the parent shift | Parent hook totals omit children today. v1 publishes what the hook sent |
| An alert when tokens cross a threshold | Noisy until the totals match the hooks |
| Hand-editing a closed shift | Nobody has disputed an auto-closed duration yet, and self-close itself is v2 |
| The server reading the chat or the transcript | The editor hook reports counts. The API does not see the session |
| Setting `IN_PROGRESS` from clock-in | Claim, live work, and done stay three separate facts |
| Clock-in or a spinner when the editor session merely opens | That fires before any prompt and draws a false spinner |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| REV-01 | — | Pending |
| REV-02 | — | Pending |
| REV-03 | — | Pending |
| REV-04 | — | Pending |
| ACC-01 | — | Pending |
| ACC-02 | — | Pending |
| ACC-03 | — | Pending |
| ACC-04 | — | Pending |
| MCP-01 | — | Pending |
| MCP-02 | — | Pending |
| MCP-03 | — | Pending |
| TASK-01 | — | Pending |
| OPS-01 | — | Pending |
| DOCS-01 | — | Pending |
| SHIFT-01 | — | Pending |
| SHIFT-02 | — | Pending |
| SHIFT-03 | — | Pending |
| LIVE-01 | — | Pending |
| LIVE-02 | — | Pending |
| REPORT-01 | — | Pending |
| REPORT-02 | — | Pending |

**Coverage:**
- v1 requirements: 21 total
- Mapped to phases: 0
- Unmapped: 21

---
*Requirements defined: 2026-12-10*
*Last updated: 2026-12-10 after initial definition*
