---
origin: 2875
priority: P7
recorded: 2026-10-23
area: website
severity: low
swimlane: engineering/decisions/2026-10-21-compose-point-and-click.md §7
source: https://github.com/Laticent/lattice/pull/2882
---

# Compose: an escaped `\[x\]` becomes a live link to a definition on another slide

why now   — the checker on the `[x]: /u` fix found two cases that predate it and are off its path. (1) A slide that holds `[t]: /t` lost the definition on round trip, so a `See [t].` on another slide stopped linking: since the pane reference-link fix (#4338), `hasLossyConstruct` locks such a slide, so it is edited in Markdown and the definition stays; since #4353 it asks markdown-it's own block parse (`definesReference`, docs/src/lib/compose/deck-source.ts), so a definition in a quote, under a list item or with its address on the next line locks too. (2) Still open: a `- \[x\] done` item on one slide becomes a live link to a `[x]: /def` defined on another slide, because the parser cannot tell `\[x\]` from `[x]`.
where     — docs/src/lib/compose/deck-markdown.ts (the markdown-it reference handling), docs/src/lib/compose/deck-source.ts (`hasLossyConstruct`).
done when — the deck-wide case (2) has a decision: an escaped `\[x\]` stays text when `[x]` is defined elsewhere, or its slide locks. Case (1) locks today.
evidence  — a unit arm rendering a two-slide deck through lib/engine before and after.
verify    — tier 1 checker.
