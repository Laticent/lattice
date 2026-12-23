---
origin: 4509
priority: P2
recorded: 2026-12-23
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-11-lente-deck-state-machine.md §12
deferred: off-path — found while closing out the Lente line; reading a counter's value needs a new probe in the check (and the HTML and PDF paths already disagree on such counters), not the digit fold this PR fixed
source: https://github.com/Laticent/lattice/pull/4509
---

# The #2053 check cannot see a CSS counter that runs across slides

```text
  P2 · lib/export/lens-guard.js readSections: `getComputedStyle(el, '::after').content` returns `" #" counter(n)`,
       not the number drawn
       why now   — deck CSS `section { counter-increment: n } h1::after { content: " #" counter(n) }` draws
                   "Revenue #4" in the full deck's HTML export (measured 2026-12-23) and would draw #2 in a lens that
                   drops two slides; the check passes it, with the old fold and the new. In the PDF each slide sits
                   in its own subtree, so the same rule draws #1 on every page: the formats already disagree, as
                   positional rules did before #4468.
       repro     — a five-slide deck, lens `brief` dropping slides 2 and 3, the rule above:
                   `lattice deck.md out.html --lens brief` exports; open the full export, slide 4 reads #4
       where     — lib/export/lens-guard.js `readSections`; the positional rewrite's shapes, lib/core/positional-css.mjs
       done when — a cross-slide counter either lands alike in every format and lens (stamped as #4468 stamps
                   positional rules) or the check refuses it and the linter names it, with a test on the repro
```
