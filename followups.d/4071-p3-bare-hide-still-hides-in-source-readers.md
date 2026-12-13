---
origin: 4071
priority: P3
recorded: 2026-12-12
area: engine
severity: low
swimlane: engineering/decisions/2026-11-06-hidden-slides.md
deferred: off-path — `slideSourceHidden` feeds Present, Share, Print and the all-hidden export refusal; S7 fixed only the Lente outline's reader. Same on main
source: https://github.com/Laticent/lattice/pull/4071
---

# The source hide readers still honor a bare `<!-- hide -->`, which the engine no longer reads

```text
  P3 · [no ticket] read `hide` from a record only in `slideSourceHidden` and `everySlideHidden`
       seen      — lib/diagnostics/slice-equivalence-core.mjs `hideToken` (via lib/core/hide-directive.mjs
                   `tokensHide`) treats a top-level `<!-- hide -->` as hiding. Since the record cut the
                   engine blanks that comment: `createEngine().render('# S1\n\n---\n\n<!-- hide -->\n\n# S2\n')`
                   gives no `data-lattice-hidden`, and `lattice lint` reports `legacy-directive-comment`.
                   Found by the S7 checker on #4071. No committed deck uses the bare form today.
       why now   — Present, Share and Print would skip a slide the PDF shows.
       where     — lib/diagnostics/slice-equivalence-core.mjs `hideToken`; lib/core/hide-directive.mjs
                   `tokensHideState` (keep the engine's own caller in mind: it reads expanded records).
       done when — a bare `<!-- hide -->` hides nothing in every source reader, as in the engine and in
                   Lente's outline (lib/core/lente-host.mjs `settingsFrom`), with a test on each reader.
       evidence  — the unit tests; Present on a deck holding the bare comment shows the slide.
       verify    — tier 1: one checker.
```

# `resolveSplitMode` ignores `split: rule` under a leading BOM

```text
  P3 · [no ticket] strip a leading BOM before reading `split:` in lib/core/resolve-split.mjs
       seen      — `resolveSplitMode('﻿---\nsplit: rule\n---\n…')` returns `headings`; the engine drops
                   the BOM first (S0) and honors `split: rule`. So Lente's adapter cuts heading parts the
                   engine does not draw. Found by the S7 checker's fuzz on #4071. Same on main.
       where     — lib/core/resolve-split.mjs.
       done when — the BOM-led deck resolves `rule`, with a unit test beside the existing ones.
       verify    — tier 1: one checker.
```
