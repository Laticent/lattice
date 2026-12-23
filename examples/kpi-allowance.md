---
marp: true
palette: indaco
pagination: true
header: "Lattice · kpi allowance"
---

<!-- @meta{layout=title, class=silent} -->

`Feature demo · kpi stated allowance`

# How much a KPI ledger holds, and what it does when you ask for more.

The briefing grid used to demand three support rows whether you authored three or one, so an ordinary three-metric slide over-subscribed its own stage. It now sizes to the metrics you wrote, and yields to the stage instead of spilling past it.

---

<!-- @meta{layout=content} -->

## The allowance is a trade, not a single number.

A `kpi` slide is a hero metric spanning the stage and a column of supports beside it. The supports divide whatever room the title and eyebrow leave them.

- Three metrics is the allowance, up to a two-line title.
- A fourth needs everything terse: one pill, no eyebrow, one title line.
- A fifth never fits, at any label length.

---

<!-- @meta{layout=kpi} -->

`Outcomes · full year`

## Three metrics is the aim, and the shape most decks want.

1. 218
   - Adults enrolled
   - target 200 · +9% `{On plan}` `{Funder}`
2. 81%
   - Placement rate
   - target 75% · +6pp `{On plan}` `{Verified}`
3. 92%
   - Credential pass rate
   - target 85% `{On plan}` `{Audited}`

---

<!-- @meta{layout=kpi} -->

`Equity · full year`

## Three still fits when the headline runs to two lines, because the supports divide what is left.

1. 71%
   - Women enrolled
   - of 218 total `{On plan}` `{Verified}`
2. 58%
   - Parents of minors
   - supporting a household `{On plan}` `{Funder}`
3. 86%
   - Completion rate
   - of those enrolled `{On plan}` `{Audited}`

---

<!-- @meta{layout=kpi} -->

## A fourth metric fits, but only with the whole slide kept terse.

1. 4
   - Tiles per row
   - the ceiling `{On plan}`
2. 8
   - Words per tile
   - soft budget `{Board}`
3. 5s
   - Scan time
   - the target `{On plan}`
4. 0
   - Prose sentences
   - allowed here `{Audit}`

---

<!-- @meta{layout=stats} -->

`Findings · FY26`

## Past the allowance, drop the targets rather than shrinking the type.

1. 0
   - Open findings
2. 6
   - Frameworks tracked
3. 1
   - In remediation
4. 12
   - Controls sampled
5. 0
   - Repeat findings

---

<!-- @meta{layout=content} -->

## When you do exceed it, the slide says so — it never quietly shrinks.

The ledger yields down to the height its content genuinely needs and no further. Past that it spills over the stage edge, the stage clips it, and the export names the page in its overflow report rather than compressing rows until the metrics overprint each other.

- `npm run lint:deck` warns before you render, when a slide is past the stated budget.
- The export's overflow report names the clipped page, and tags it when a text line is actually cut.

---

<!-- @meta{layout=closing} -->

## Size the grid to the content you wrote.

A layout that reserves room for metrics nobody authored is not a fit problem, it is a contract problem — and the contract is now written down in `kpi.docs.md`.
