# Roadmap: Meshwork

## Overview

Meshwork already shows one task list on Graph, Board, and Table, with claim, comments, and a change log. These phases add shifts on that list. An actor clocks in and out, the task shows the sum of tokens and time, and the card shows a spinner while work heartbeats arrive and a warning when they stop.

Individual backlog tasks are tracked in the Meshwork graph "Finish the Meshwork MVP" (`3ea37679-5d8d-4cec-b282-07aff4a76628`), with their current statuses. They are not phases here.

One open shift per actor per task. A task's spend is the sum of its shifts. Clock-in leaves the task status unchanged, and the spinner and the warning are separate from `IN_PROGRESS`. A person's shift with no editor session does not warn for missing heartbeats. v2 stays outside this roadmap: a quiet shift closing itself, apply-once reports bound to the clock-in session, and TLS with rate limiting.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [ ] **Phase 1: Clock in and clock out** - An actor can clock in and clock out, and the task page records it without a status change
- [ ] **Phase 2: See what a task spent** - The task shows each actor's tokens and time, and the totals are the sums
- [ ] **Phase 3: See when work is arriving** - Graph, Board, and Table show a spinner while heartbeats arrive and a warning when they stop

## Phase Details

### Phase 1: Clock in and clock out
**Goal:** Any actor can clock in and clock out on a task, and the task page records that without changing the task's status.
**Mode:** mvp
**Depends on**: Nothing (first phase)
**Requirements**: SHIFT-01, SHIFT-03
**Success Criteria** (what must be TRUE):
  1. An actor can clock in on a task and clock out.
  2. A second clock-in while that actor already has an open shift on that task returns the same shift, and another actor on the same task has its own shift.
  3. The task page change log shows the clock-in and the clock-out.
  4. Clock-in and clock-out leave the task's status unchanged.
**Plans**: TBD
**UI hint**: yes

### Phase 2: See what a task spent
**Goal:** A person can see what each actor spent on a task, and the task totals are the sums of those shifts.
**Mode:** mvp
**Depends on**: Phase 1
**Requirements**: SHIFT-02, REPORT-02
**Success Criteria** (what must be TRUE):
  1. The task shows a token total and a time total, and each total is the sum of that task's shifts.
  2. Each actor's own tokens and time are visible on the task.
  3. A shift with time and zero tokens still adds its time to the task total.
  4. Each usage report stores the model name the editor sent, and a person can see that name with the shift.
**Plans**: TBD
**UI hint**: yes

### Phase 3: See when work is arriving
**Goal:** A person can see which shifts are receiving work heartbeats and which have gone quiet, on every view of the task.
**Mode:** mvp
**Depends on**: Phase 2
**Requirements**: LIVE-01, LIVE-02, REPORT-01
**Success Criteria** (what must be TRUE):
  1. While a shift is receiving work heartbeats, the task card shows a spinner for that shift on Graph, Board, and Table.
  2. When those heartbeats stop, the same cards show a warning instead of the spinner.
  3. A person's shift that never registered an editor session stays open until that person clocks out, and it shows no warning for missing heartbeats.
  4. A usage report that arrives after the spinner has changed to a warning updates that shift's tokens and leaves the card on the warning.
**Plans**: TBD
**UI hint**: yes

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Clock in and clock out | 0/TBD | Not started | - |
| 2. See what a task spent | 0/TBD | Not started | - |
| 3. See when work is arriving | 0/TBD | Not started | - |
