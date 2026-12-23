---
marp: true
palette: indaco
pagination: true
color-mode: dark
footer: "Laticent · chart narration parity"
---

<!-- @meta{layout=title, class=silent} -->

# Charts read themselves aloud — the same way live and in the export.

`Feature · chart narration parity`

A chart's real insight is a number the render computes — a conversion rate, an axis scale, an inferred start state. Those now narrate identically in Studio Present and in the exported `.vtt`.

<!-- @note{Welcome. This deck is about chart narration parity: the computed facts a chart shows now speak the same way live in Present and in the exported captions.} -->

---

<!-- @meta{layout=divider} -->

## The insight isn't in the words — it's in the picture.

A funnel slide lists stage counts, but the number that matters — how much of each stage carries to the next — is computed at render time and drawn into the chart. A caption built from the slide's prose alone never sees it.

<!-- @note{The key idea: a chart's most important number is often one it computes and draws, not one you typed. Prose-only captions miss it entirely.} -->

---

<!-- @meta{layout=funnel} -->

## Where the flow drops off.

- Visitors `12,000`
- Signups `4,800`
- Activated `2,160`

---

<!-- @meta{layout=journey, class=weighted} -->

## weighted sizes each step by its share of the whole.

- Discover
  - Search `{who=prospect, mood=4, volume=45}`
  - Referral `{who=prospect, mood=5, volume=18}`
- Convert
  - Pricing page `{who=prospect, mood=3, volume=12}`
  - Checkout `{who=prospect, mood=2, volume=10}`
- Support
  - Settings `{who=user, mood=3, volume=8}`
  - Help docs `{who=user, mood=4, volume=7}`

---

<!-- @meta{layout=radar} -->

## How we stack up across the buying criteria.

- Lattice
  - Performance `9`
  - Pricing `7`
  - Support `8`
- Rival North
  - Performance `7`
  - Pricing `8`
  - Support `6`

---

<!-- @meta{layout=quadrant} -->

## Where to put the next dollar.

- Strategic Bets
  - Scoring model v2 `{3, 70}`
  - Per-team calibration `{5, 85}`
- Quick Wins
  - Weekly signal brief `{8, 80}`

---

<!-- @meta{layout=state-chart} -->

## The approval flow, and where it starts and ends.

- Draft
  - -submit-> In Review
- In Review
  - -approve-> Published
  - -revise-> In Review
- Published

---

<!-- @meta{class=light} -->

## One kernel, two surfaces — no drift.

The narrators live once in `lib/core`; live Present and the `--captions` export both call the same kernel. The slide's own `<!-- @say{…} -->` still wins — the chart narrator only speaks when the author has not overridden the slide.

<!-- @say{That's the whole feature: charts narrate their computed facts, identically live and in the export, because both surfaces read from one shared kernel.} -->
