---
origin: 4085
priority: P2
recorded: 2026-12-12
area: engine
severity: medium
swimlane: engineering/decisions/2026-11-06-flaky-tests.md
source: https://github.com/Laticent/lattice/pull/4085
deferred: off-path — five other export and storage paths, none on this red test's path; each needs its own surface's check, not this PR's
---

# Five more loops where WebKit could bind a closure to an earlier pass

```text
  P2 · [no ticket] take the closure out of five async loops that await, as #4085 did for deckLtt
       why now   — #4085 found WebKit, under load, running a closure from deckLtt's per-slide loop
                   against the FIRST pass after the loop awaited: slide 1 collected the clips of
                   slides 14 to 30 (dumped in-page; never reproduced outside the Studio). The
                   independent checker found the same shape — an async function, a loop that
                   awaits, and a closure made in the loop body that reads a binding of that pass —
                   in five other places (read from the code, NOT reproduced):
                     - lib/core/pdf-compose/compose.mjs:325-328: `inked` filtered after the
                       bandIsClear awaits; a stale pass would keep edge-ink shapes (Studio PDF).
                     - docs/src/components/studio/export/deck-export.js:2806-2813: shootSection
                       reads sections[i] after `await progress(i)` (screen-capture Office export).
                     - docs/src/lib/calco/capture.ts:552-554 and :629: guard(i, …) and a findIndex
                       over the block-scoped `flat` (editable PowerPoint).
                     - docs/src/playground/narration-store.js:767-770: the vault move reads
                       clips.get(key) after awaits; a stale key would file one clip's bytes under
                       another, and the hash would not catch it (not an export).
                     - docs/src/components/studio/package-zip.ts:245-292: a prefix filter after
                       awaits (plugin import; only the notes text at risk).
       where     — the five sites above.
       done when — each loop body calls a function, or uses a plain loop, so no closure reads a
                   binding of one pass after an await; output unchanged.
       evidence  — the fix by construction (as #4085), plus that surface's own test green.
       verify    — tier 1 checker.
```
