---
marp: true
palette: concrete
pagination: true
header: "Lattice · Seam fixes"
meta: "Seam fixes · OLD label, journey chips, kanban keyline"
---

<!-- @meta{layout=title, header=""} -->

# Small words on tinted cards now clear 4.5:1

`Seam fixes · found by rendering every cell`

Three components put small words on a tinted card that ate their contrast. Each now clears 4.5:1 in every theme and mode.

---

<!-- @meta{layout=redline, class=split} -->

## The OLD label stays red and now reads on its card.

`MSA §9.2 Data Return · Vendor West draft 3 (2026)`

> Upon termination, Provider shall return Customer Data in an open, machine-readable format within thirty (30) days.

> Upon termination, Provider shall return Customer Data in Provider's standard export format within ninety (90) days.

---

<!-- @meta{layout=journey, class=heatmap} -->

## Each chip's words now read on its mood tint.

- Evaluate
  - Read case study `{who=prospect, mood=5}`
  - Book demo `{who=prospect, mood=4}`
- Trial
  - Trial signup `{who=prospect, mood=3}`
  - Workspace setup `{who=user, mood=1}`
- Activate
  - First report `{who=user, mood=3}`
  - Daily use `{who=user, mood=5}`

---

<!-- @meta{layout=journey, class=weighted} -->

## Weighted chips take the same heading ink.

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

<!-- @meta{layout=kanban, class=keyline} -->

## A keyline card's words now read on its dark face.

- Backlog
  - Draft the data-return clause `S`
- In progress
  - Legal review of the export format `M`
- Done
  - Shipped work `L`

---

<!-- @meta{layout=closing, header=""} -->

## Rendered cells found what the static gate could not see.

`Seam render · 7 fails down to 0 on redline, journey and kanban`
