---
"@laticent/lattice": patch
---

A `divider light` now opens a section in the Studio's Present rail and in the Lente outline, as it already did in the agenda, the agenda lint and the numbered dividers. `light` and `dark` choose how a divider looks, never whether it starts a section. One rule, `lib/core/section-boundary.mjs`, now decides a section boundary for every reader, and a gate test fails on a boundary decided anywhere else. `lattice facts`' `sections` answer counts a light divider too, before the facts CLI's first release. Exported decks do not change.
