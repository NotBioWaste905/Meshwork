# Meshwork

## What This Is

Meshwork is a task tracker where tasks are graph nodes and dependencies are visible by default. People and AI agents work the same graph: Graph, Board, and Table are three views of one task list. This cycle keeps building that product from the backlog already in the graph, and adds a way to see when an agent is actually working a task and what each entity spent on it.

## Core Value

Dependencies stay visible by default. If everything else fails, a person can still see what blocks a task, who holds it, and what happened to it.

## Requirements

### Validated

- ✓ A task is a node in a graph, and a blocking dependency is a `DEPENDS_ON` edge that must stay a DAG — existing
- ✓ Graph, Board, and Table show the same tasks for one graph — existing
- ✓ Spaces hold graphs, and a graph has a name that states its goal — existing
- ✓ A task has a name, description, status (`TODO`, `IN_PROGRESS`, `DONE`, `REVIEW`, `BLOCKED`), tags, priority, PR link, assignees, and a reporter — existing
- ✓ The frontier is every `TODO` task whose dependencies are all `DONE`, highest priority first — existing
- ✓ The signed-in actor can claim a ready, unassigned task, which sets it `IN_PROGRESS` and assigns them — existing
- ✓ Actors are people or agents, shared across graphs, and identified by bearer tokens — existing
- ✓ A task keeps markdown comments and an append-only change log of who changed what — existing
- ✓ An agent can list, claim, create, and update tasks, link dependencies, and comment through the MCP server — existing
- ✓ The canvas remembers task positions — existing

### Active

- [ ] This cycle's product work is the open tasks already written in the Meshwork backlog, plus the shift work below
- [ ] Any actor working a task can clock in and clock out, and each actor has its own shift
- [ ] Several shifts can belong to one task, and the task's spend is the sum of those shifts' tokens and time
- [ ] After clock-in, a Cursor or Claude hook reports that session's tokens and heartbeats; clock-in tells Meshwork to expect those reports
- [ ] The task card shows a spinner while any of its shifts is receiving heartbeats
- [ ] When a shift's heartbeats stop before clock-out, the card shows a warning instead of a spinner
- [ ] After a longer quiet period, that shift closes itself and keeps the tokens and time counted so far

### Out of Scope

- Meshwork reading the model provider's chat or token stream — the API and the MCP server never see that session; the editor hook reports usage
- One shift per task, or spend recorded only for the actor who claimed it — several entities can spend on the same task
- Leaving a dead session on the spinner until a person closes it — a quiet shift warns, then closes itself
- A new dependency model — `DEPENDS_ON` stays the blocking edge, and OR-dependencies stay out
- Replacing Graph, Board, or Table — they stay projections of one task list

## Context

Meshwork already runs as four processes: the SvelteKit UI, the Rust API, a thin MCP server that calls that API, and FalkorDB. The codebase map is in `.planning/codebase/`. Product intent lives in `MISSION.md`. `TODO.md` is frozen; the live backlog is the Meshwork graph "Finish the Meshwork MVP", worked through the MCP server.

`IN_PROGRESS` means the task was claimed. It does not mean an agent is producing work right now. Comments and the change log record what already happened. Neither one is a live shift or a spend ledger.

Agents reach Meshwork over MCP with an actor token. Current tools cover listing, claiming, creating, updating, linking, and commenting. There is no clock-in, clock-out, heartbeat, or usage report.

## Constraints

- **Stack**: Stay on the Rust API, FalkorDB, the SvelteKit UI, and the MCP server as a REST client of the API — that is the system that already runs
- **Usage source**: Token counts and heartbeats arrive from a Cursor or Claude hook — the backend cannot observe the chat
- **Identity**: A shift belongs to an actor, the same bearer-token actor that claims and comments
- **Data**: One FalkorDB query is atomic and a handler that runs several queries is not — validate, then write
- **Graph rules**: Do not rename `DEPENDS_ON`, and do not add OR-dependencies

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| This cycle follows the existing backlog | The tasks already written in the Meshwork graph are the plan; the shift work is added scope | — Pending |
| Each entity opens its own shift | Several people and agents can spend tokens and time on one task; the card reflects every live shift, and spend is the sum | — Pending |
| An editor hook reports usage | Clock-in tells Meshwork to expect reports. Cursor or Claude sends tokens and heartbeats. The API never reads the chat | — Pending |
| A quiet shift warns, then closes itself | A crash should not leave the spinner up. The warning shows when heartbeats stop before clock-out. After a longer quiet period the shift closes with the tokens and time already counted | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-10 after initialization*
