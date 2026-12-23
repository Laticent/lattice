---
marp: true
palette: indaco
pagination: true
---

<!-- @meta{layout=title} -->

# A pill in a label stays in the label

An inline pill, check or bold word in the middle of a list item no longer splits the item into stacked pieces. Eight layouts, one sentence each.

---

<!-- @meta{layout=list-steps} -->

## Step titles keep the pill in the sentence.

1. Pilot in the EU region `{LIVE, c3}` and collect feedback
   - Weekly review with the field team `[x]` before each wave.
2. Expand to the US region `{BETA, c4}` once the pilot clears
   - Budget approved `[x]` and hiring `[-]` still open.
3. Open APAC `{PLANNED, c6}` after the second wave
   - Needs legal sign-off `[?]` on data residency.

---

<!-- @meta{layout=checklist} -->

## A status tag in the middle of a row stays in the row.

- [x] Signal taxonomy `{RATIFIED, c3}` agreed in workshop four of three
- [x] Scoring weights agreed by the steering committee `{SIGNED}`
- [-] Pilot teams trained, `{AT RISK, c5}` two still "circling back"
- [ ] Exec sponsor confirmed for the **launch comms** `{OPEN, c6}`

---

<!-- @meta{layout=pricing} -->

## Plan names keep their pills, and the price keeps its slot.

- Vendor North `{PILOT, c4}` quote `$38 / seat / mo`
  - [x] Signal-intake connectors
  - [/] Calibration weights exposed
  - For teams that enjoy renewals.
- Vendor West `{NEW, c3}` quote `$52 / seat / mo` *Most popular*
  - [x] Signal-intake connectors
  - [x] Calibration weights exposed
  - For teams that enjoy nicer renewals.
- Build in-house `4 engineers`
  - [x] Signal-intake connectors
  - [x] Exit without repricing
  - For us, apparently, again.

---

<!-- @meta{layout=verdict-grid} -->

## A verdict title can carry a pill without stretching it.

- Path A `{LEGACY, c6}` · The spreadsheet
  - [x] Speed
  - [!] Auditability
  - Open everywhere, version unknown. No trace.
- Path B `{BETA, c4}` · Vendor North
  - [x] Speed
  - [x] Auditability
  - Clean intake, real audit trail.
- Path C `{NEW, c3}` · Vendor West
  - [x] Speed
  - [x] Auditability
  - The better demo, by some distance.
- Path D `{PLAN, c5}` · Build in-house
  - [x] Speed
  - [x] Auditability
  - All criteria, inside the budget. Recommended.

---

<!-- @meta{layout=matrix-2x2} -->

## Quadrant titles hold a pill and a slash on one line.

`Coverage · Cost`

- High coverage `{BEST, c3}` / Low cost
  - In-house build, cheapest once the slide omits the engineers.
- High coverage / `{HOLD, c5}` High cost
  - Vendor West, premium seats; the roadmap is mostly our logo.
- Low coverage `{OLD, c6}` / Low cost
  - The spreadsheet, two criteria, no cost, popular anyway.
- Low coverage / High cost
  - Vendor North, narrower than the demo, once connectors were priced.

---

<!-- @meta{layout=cards-grid} -->

## Card titles take a mid-title pill and a bold word.

- Signal `{v2, c4}` Intake
  - Weekly structured collection across customer conversations and market data.
- Scoring Model `{NEW, c3}`
  - Each signal scored on **three dimensions**: confidence, recency and strategic relevance.
- Decision `{LIVE, c3}` Log
  - Every decision recorded with the signals that informed it, `audit-ready`.
- Calibration Loop
  - Monthly retrospective that compares predicted outcomes to actual ones.

---

<!-- @meta{layout=list} -->

## Plain lists flow around inline code and bold words.

- It does **not make decisions**, it structures the information that humans use to decide.
- It does not replace customer discovery, it scores and routes what `discovery` surfaces.
- It does not work without the `Decision Log` `{REQUIRED, c1}` because calibration needs outcome data.
- It does not scale down to individual features, it is built for prioritization above **P2**.
