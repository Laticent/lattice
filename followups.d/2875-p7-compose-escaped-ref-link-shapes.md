---
origin: 2875
priority: P7
recorded: 2026-10-23
area: website
severity: low
swimlane: engineering/decisions/2026-10-21-compose-point-and-click.md §7
source: https://github.com/Laticent/lattice/pull/2882
---

# Compose: round trip changes link reference definitions on other slides

why now   — the checker on the `[x]: /u` fix found two cases that predate it and are off its path. (1) A slide that holds `[t]: /t` loses the definition on round trip, so a `See [t].` on another slide stops linking, and `hasLossyConstruct` does not lock it. (2) A `- \[x\] done` item on one slide becomes a live link to a `[x]: /def` defined on another slide, because the parser cannot tell `\[x\]` from `[x]`.
            Update (#4353): case (1) is closed. `hasLossyConstruct` now locks a slide that holds a reference definition in any shape markdown-it reads one (`definesReference`, docs/src/lib/compose/deck-source.ts), so Compose no longer writes the definition away. Case (2) and the deck-wide decision are still open.
where     — docs/src/lib/compose/deck-markdown.ts (the markdown-it reference handling), docs/src/lib/compose/deck-source.ts (`hasLossyConstruct`).
done when — the deck-wide case has a decision: an escaped `\[x\]` on one slide stays text when `[x]: /def` is defined on another.
evidence  — a unit arm rendering a two-slide deck through lib/engine before and after.
verify    — tier 1 checker.
