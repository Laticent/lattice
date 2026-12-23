---
marp: true
size: 16:9
palette: indaco
pagination: true
header: "Chart finishes"
---

<!-- @meta{layout=title, header=""} -->


# Three chart finish fixes: roadmap discs, kanban code, etch slopes

`Charts · roadmap · finishes`

Roadmap status discs join the one status level, kanban inline code clears AA again, and etch draws a slope its own way.

---

<!-- @meta{layout=roadmap, class=chart-finish-etch, footer=etch · the discs take etch's pale status wash and keep their status-colored edge} -->


`Etch · roadmap`

## Etch draws each status as a wash with a colored edge.

| Workstream    | Foundation `{Q2 2026}` | Hardening `{Q3 2026}` | Scale `{Q4 2026}` |
| ------------- | ---------------------- | --------------------- | ----------------- |
| Signal Intake | [x] Connector v1       | [-] Dedupe pass       | [?] Auto-routing  |
| Scoring       | [x] Equal weights      | [-] Per-team weights  | [ ] Decision profiles |
| Decision Log  | [x] Append schema      | [!] Outcome pairing   | [/] Auditor export |

---

<!-- @meta{layout=gantt, class=chart-finish-etch, footer="etch · the gantt beside it, for the level the roadmap now matches"} -->


`[{Timeline, 2026 Q1 .. 2026 Q4}]`

## The same plan as a gantt, at the same status level

- Intake
  - Connector wiring `Q1..Q1` `done`
  - Source sweep `Q2..Q3` `at-risk`
- Scoring
  - Policy v1 `Q1..Q2` `done`
  - Weights `Q2..Q3` `blocked`
- Log
  - Pilot log `Q1..Q2` `live`
  - Org-wide log `Q3..Q4`

---

<!-- @meta{layout=roadmap, class=chart-finish-tone, footer="tone · the discs take tone's status step, the same as a tone gantt bar"} -->


`Tone · roadmap`

## Tone keeps each status hue, at one quiet step.

| Workstream    | Foundation `{Q2 2026}` | Hardening `{Q3 2026}` | Scale `{Q4 2026}` |
| ------------- | ---------------------- | --------------------- | ----------------- |
| Signal Intake | [x] Connector v1       | [-] Dedupe pass       | [?] Auto-routing  |
| Scoring       | [x] Equal weights      | [-] Per-team weights  | [ ] Decision profiles |
| Decision Log  | [x] Append schema      | [!] Outcome pairing   | [/] Auditor export |

---

<!-- @meta{layout=roadmap, class=status chart-finish-etch, footer="etch · status · the corner disc moves too; the cell ground and ribbon are unchanged"} -->


`Etch · roadmap status`

## Delivery state reads from the ground, not the disc.

| Workstream    | Foundation `{Q2 2026}` | Hardening `{Q3 2026}` | Scale `{Q4 2026}` |
| ------------- | ---------------------- | --------------------- | ----------------- |
| Signal Intake | [x] Connector v1       | [-] Dedupe pass       | [?] Auto-routing  |
| Scoring       | [x] Equal weights      | [-] Per-team weights  | [ ] Decision profiles |
| Decision Log  | [x] Append schema      | [!] Outcome pairing   | [/] Auditor export |

---

<!-- @meta{layout=roadmap, class=chart-finish-tone dark, footer="tone · dark · the dark ladder's status step, mixed toward the slide"} -->


`Tone · roadmap · dark`

## On a dark slide, the discs stand off the navy at one step.

| Workstream    | Foundation `{Q2 2026}` | Hardening `{Q3 2026}` | Scale `{Q4 2026}` |
| ------------- | ---------------------- | --------------------- | ----------------- |
| Signal Intake | [x] Connector v1       | [-] Dedupe pass       | [?] Auto-routing  |
| Scoring       | [x] Equal weights      | [-] Per-team weights  | [ ] Decision profiles |
| Decision Log  | [x] Append schema      | [!] Outcome pairing   | [/] Auditor export |

---

<!-- @meta{layout=roadmap, class=chart-finish-pigment, footer=pigment · the default is unchanged: its status level is the solid} -->


`Pigment · roadmap`

## The default finish keeps its solid discs.

| Workstream    | Foundation `{Q2 2026}` | Hardening `{Q3 2026}` | Scale `{Q4 2026}` |
| ------------- | ---------------------- | --------------------- | ----------------- |
| Signal Intake | [x] Connector v1       | [-] Dedupe pass       | [?] Auto-routing  |
| Scoring       | [x] Equal weights      | [-] Per-team weights  | [ ] Decision profiles |
| Decision Log  | [x] Append schema      | [!] Outcome pairing   | [/] Auditor export |

---

<!-- @meta{layout=kanban, class=chart-finish-etch, footer="etch · the card wash is capped at 8% on a light slide, so inline code clears 4.5:1 on every theme"} -->


`Etch · kanban`

## Inline code on a tinted card reads at AA again.

- Backlog
  - Wire the `ingest` hook
  - Retire `csv_v1` export
- Doing
  - Score with `weights.v2`
  - Dedupe on `source_id`
- Review
  - Ship `audit-log` view

---

<!-- @meta{layout=slope, class=chart-finish-etch, footer="etch · a status line keeps its color at etch's line weight, and each dot takes etch's wash and ink edge"} -->


`Etch · slope`

## Kestrel took the lead; Northwind gave it up.

- Northwind `fail`
  - 2023 `31%`
  - 2026 `24%`
- Kestrel Group `live`
  - 2023 `22%`
  - 2026 `29%`
- Vantage
  - 2023 `19%`
  - 2026 `21%`
- Everyone else
  - 2023 `11%`
  - 2026 `10%`

---

<!-- @meta{layout=slope, class=signal chart-finish-etch dark, footer="etch · dark · a signal line keeps the member's status ink, which clears 6:1 against the slide on every theme"} -->


`Etch · slope · dark`

## On a dark slide, the direction still reads at a glance.

- Northwind
  - 2023 `31%`
  - 2026 `24%`
- Kestrel Group
  - 2023 `22%`
  - 2026 `29%`
- Vantage
  - 2023 `19%`
  - 2026 `21%`
- Everyone else
  - 2023 `11%`
  - 2026 `10%`
