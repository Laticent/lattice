---
origin: 4137
priority: P1
recorded: 2026-12-21
area: engine
severity: high
swimlane: engineering/decisions/2026-12-11-lente-deck-state-machine.md §12
source: https://github.com/Laticent/lattice/pull/4137
deferred: off-path — found by the red team on the Lente plan's PR 8 (approve a lens with its style differences); the digit folding is #4137's comparison, which PR 8 moved to lib/core/lens-drift.mjs unchanged
---

# The #2053 check folds every digit in `::before`/`::after`, so a changed number passes

```text
  P1 · lib/core/lens-drift.mjs readSections: `content.replace(/\d+/g, '#')` on every element's pseudo-elements
       why now   — the fold exists so a page number that moves from 7 to 3 is not a difference. It applies to every
                   element, so deck CSS that writes a number by position (`section:nth-of-type(3) h1::after
                   { content: "$1,200,000" }`) can put a different number on a kept slide once others are dropped,
                   and the check reads both as `$#,#,#`. The red team exported a view whose slide showed $9,800,000
                   where the full deck shows $1,200,000, with no approval of any difference.
       repro     — /tmp red-team deck (rt8/w/dig2.md): `section:nth-of-type(2|3|4) h1::after` set to three different
                   amounts; `lattice deck.md out.html --lens brief` exports
       where     — lib/core/lens-drift.mjs `readSections` (`draws`); the elements the engine numbers by position are
                   the pagination and progress chrome (`SKIP_SIZE`) and the divider marker (`CHROME_SELECTOR`)
       done when — digits are folded only on the elements the engine numbers by position, every other pseudo-element
                   is compared as written, and a test pins the repro (refused) beside a page-number change (passes)
```
