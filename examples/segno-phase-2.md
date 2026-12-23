---
marp: true
palette: indaco
pagination: true
header: "Lattice · one inline notation"
---

<!-- @meta{layout=title, class=silent} -->

# Every inline value is now one record.

`Lattice · Segno phase 2`

Braces hold the value, commas separate what describes it, and the order is free.

---

<!-- @meta{layout=list-tabular, footer=Pills and sparks: the modifiers moved inside the braces.} -->


## The release train, by workstream.

1. Settlement engine
   - Shipped and load-tested `{STABLE, c2}` `~{12 14 13 17 21 24, end}`
2. Ledger migration
   - Cutover paused for review `{PARTIAL, tag, c4}` `~{72/80, bullet, c4}`
3. Reconciliation
   - Design agreed, not started `{QUEUED, tag, c7}` `~{0 0 1 1 2 2, step}`

---

<!-- @meta{layout=quadrant, footer="A quadrant point is one record: `{2, 82}` is effort 2, reach 82."} -->


`[{Effort, 0..10}, {Reach, 0..100}]`

## Where to put the next dollar.

- Quick wins
  - Self-serve onboarding `{2, 82}`
  - Usage alerts `{3, 64}`
- Big bets
  - Partner marketplace `{8, 90}`
  - Data residency `{7, 68}`
- Fill-ins
  - Dark-mode emails `{2, 28}`
  - CSV import presets `{3, 16}`
- Time sinks
  - Custom audit UI `{8, 22}`
  - Bespoke board export `{7, 34}`

---

<!-- @meta{layout=gantt, footer="The axis line sets the window and today; a dependency is `after=`."} -->


`[{Timeline, 2026 Q1..2026 Q4, today=Q3}]`

## What ships in each phase.

- Framework
  - Signal taxonomy `Q1..Q2` `done`
  - Scoring model v2 `Q2..Q3` `live` `after=Signal taxonomy`
- Adoption
  - Pilot onboarding `Q1..Q2` `done`
  - Org-wide rollout `Q3..Q4` `after=Scoring model v2`
  - GA `Q4` `milestone`

---

<!-- @meta{layout=radar, footer="The scale is the axis line; the ring ticks print it."} -->


`[{Scale, 0..10}]`

## How we stack up across the buying criteria.

- Lattice
  - Performance `9`
  - Pricing `7`
  - Support `8`
  - Ecosystem `6`
- Rival North
  - Performance `7`
  - Pricing `8`
  - Support `6`
  - Ecosystem `8`

---

<!-- @meta{layout=journey, footer="A step is one record: who, how it felt, and how many."} -->


## Walking a new customer to their first report.

- Evaluate
  - Read case study `{who=prospect, mood=5}`
  - Live demo `{who=prospect, mood=4}` `{who=sales}`
- Trial
  - Workspace setup `{who=user, mood=1}` `{who=onboarding}`
  - First import `{who=user, mood=3}`
- Activate
  - First report `{who=user, mood=5}`

---

<!-- @meta{layout=state-chart, footer="A state's style is the flowchart's record: `\\{start, c1}` is the start, in palette slot 1."} -->


## A document moves from draft to published.

- Draft `{start, c1}`
  - -submit-> In review
- In review `at-risk`
  - -approve-> Published
  - -reject-> Draft `dashed`
- Published `end`

---

<!-- @meta{layout=flowchart, footer="A style is one record, or one bare word."} -->


## An incident pages a human only when it must.

- Alert fires `pill` => Triage
- Triage `{diamond, c2}`
  - -SEV1-> Page on-call
  - -SEV3-> Backlog `dotted`
- Page on-call -> Postmortem
- Postmortem `doc`

`[{"=>", Paging path}, {dotted, Waits for business hours}]`

---

<!-- @meta{layout=list, class=takeaway} -->

## One notation, one set of rules.

- A record is `{value, word, word}`; a named item is `name=value`.
- Quote a value that holds a comma: `{"Draft, v2", tag}`.
- Every deck in the repo is already written this way.
