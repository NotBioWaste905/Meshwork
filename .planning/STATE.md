---
gsd_state_version: "1.0"
current_phase: 1
current_phase_name: Clock in and clock out
status: planning
stopped_at: Phase 1 context gathered
last_updated: "2026-12-12T20:24:16.896Z"
last_activity: 2026-12-10
last_activity_desc: Roadmap written for the seven shift requirements
state_head: c769edb388ba559b6353dd46aa169214e7ce5b18
progress:
  total_phases: 3
  completed_phases: 0
  total_plans: 0
  completed_plans: 0
  percent: 0
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-10)

**Core value:** Dependencies stay visible by default. If everything else fails, a person can still see what blocks a task, who holds it, and what happened to it.
**Current focus:** Phase 1 — Clock in and clock out

## Current Position

Phase: 1 of 3 (Clock in and clock out)
Plan: Not planned yet
Status: Ready to plan
Last activity: 2026-12-10 — Roadmap written for the seven shift requirements

Progress: [░░░░░░░░░░] 0%

## Performance Metrics

**Velocity:**
- Total plans completed: 0
- Average duration: —
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| — | — | — | — |

**Recent Trend:**
- Last 5 plans: —
- Trend: —

*Updated after each plan completion*

## Accumulated Context

### Decisions

- Backlog tasks stay in the Meshwork graph "Finish the Meshwork MVP" (`3ea37679-5d8d-4cec-b282-07aff4a76628`). This roadmap maps only SHIFT-01, SHIFT-02, SHIFT-03, LIVE-01, LIVE-02, REPORT-01, and REPORT-02.
- One open shift per actor per task. Task spend is the sum of shifts. A shift does not change task status.
- A person's shift with no editor session does not warn for missing heartbeats.
- v2, outside these phases: quiet self-close (LIVE-03, LIVE-04), apply-once reports bound to the clock-in session (REPORT-03), TLS and rate limiting (OPS-02).

### Pending Todos

None yet.

### Blockers/Concerns

- Phase 3: the warning is a mark on the card, not a closed shift. Self-close stays v2. How long heartbeats may pause before the warning shows should be set from real hook spacing when that phase is planned.

## Deferred Items

| Category | Item | Status | Deferred At | Milestone |
|----------|------|--------|-------------|-----------|
| Presence | Quiet shift closes itself (LIVE-03, LIVE-04) | Deferred | 2026-12-10 | v2 |
| Reports | Apply-once reports bound to the clock-in session (REPORT-03) | Deferred | 2026-12-10 | v2 |
| Operations | TLS and rate limiting (OPS-02) | Deferred | 2026-12-10 | v2 |

## Session Continuity

Last session: 2026-12-12T20:24:16.867Z
Stopped at: Phase 1 context gathered
Resume file: /Users/a.chirkin/Documents/personal/Meshwork/.planning/phases/01-clock-in-and-clock-out/01-CONTEXT.md
