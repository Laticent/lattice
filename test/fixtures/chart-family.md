---
marp: true
palette: indaco
pagination: true
# This fixture pins the chart-frame DOM *skeleton* parity contract (progress-bars
# / wedges / timeline-spine). It used to carry `form: off` to isolate the
# section-class and flat-chrome assertions from the masthead hoist; Form is the
# composition model now and cannot be turned off, so the fixture renders as every
# real deck does. The skeleton itself is unchanged by Form — Form lifts the
# eyebrow+title into the masthead band and leaves the chart body alone — which is
# the claim the parity test makes, now against the composition authors actually get.
---

<!-- @meta{layout=progress} -->

`H1 2026 · Phase 1 readiness`

## Phase 1 readiness, by workstream.

Snapshot taken at 14:00 UTC, which is to say before the afternoon's bad news.

- Signal Intake `92%` `on-track`
- Scoring policy `68%` `at-risk`
- Decision Log `81%` `on-track`
- Calibration cadence `34%` `deferred`
- Adoption `12%` `blocked`

_Source: Linear · refreshed 2026-05-07_

---

<!-- @meta{layout=progress, class=dark minimal} -->

`Phase 1 readiness`

## Same data, dark + minimal.

- Signal Intake `92%` `on-track`
- Calibration cadence `34%` `deferred`

---

<!-- @meta{layout=timeline-list} -->

`Framework arc`

## How the framework arrived in production.

Four stages over eighteen months, or eighteen months over four stages.

1. `2024 Q3` Pre-framework prioritization
   - Decisions made in recurring meetings, and immediately renamed legacy.
2. `2025 Q1` Framework proposal `decision`
   - Architecture review accepts the calibration model after rejecting it twice.
3. `2025 Q3` Pilot `pilot`
   - One team, one decision class, one quarter, one very patient team.
4. `2026 Q1` Production `live`
   - Scoring policy live across all pilot teams. Both of them.

_Cross-functional sign-off · 2026-04-29 · two functions abstained_

---

<!-- @meta{layout=piechart, class=donut} -->

`H1 2026 · 1,840 person-hours`

## Where the engineering quarter went.

Wedges drawn proportionally; the toil slice is drawn optimistically.

- Signal Intake build `46%`
- Scoring policy work `22%`
- Decision Log integration `18%`
- Explaining the framework to stakeholders `9%`
- Toil and on-call `5%`
