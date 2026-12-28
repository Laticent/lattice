NOT TO BE POSTED: case 1 in the PR body is a known defect. See comment 8159679017 on #4612.

**Worse than `main`:** a deck's first pane written offline, or just after a deploy, can draw without its layout styling. A first visit downloads 21 KB more, and a session without panes 159 KB more from the second palette on. Firefox holds 12 MB more after the first round of all 18 palettes. All 8 cases open the PR body. No palette is known to look different.

```
🚦 Pre-merge — #4612 fast palettes
reply: merge | hold

BOTTOM LINE
  ask
    squash-merge #4612?
  pick
    MERGE: 8 cases worse than main;
    see gaps
  confidence
    HIGH · limited by: evidence
  graded by
    checker agent, against the
    artifacts
  raise it
    a clean iPhone Simulator run
  raised
    none
  first grade
    HIGH
  code review
    checker agent; all its points
    fixed
  kinds
    engine, studio ui, docs site,
    workflow tooling
  ceiling why
    no Simulator run (desk relay 20:20
    UTC)
  ceiling takes
    the owner's go for that run
  ceiling who
    owner

CHANGE
  what
    any palette opens fast, same
    slides
  why
    the page built 1.5 MB of styles
    itself
  how
    the build does the shared part
    once

PROOF
  ran
    unit, build, lint; CI green on
    2ad4a237
  read by
    several checkers who built none of
    it
  not run
    a real iPhone, iPad or Android
    (UNVERIFIED); the iPhone Simulator
  gaps
    worse than main: 8 cases, in the
    PR body
  browsers
    pass 7 · fail 0 · UNVERIFIED 57;
    the table is under the card
  claim 1
    unit: every palette, light and
    dark, plain and panes; checker's
    4,000 random comparisons, 0 differ
  claim 2
    144 slides in 3 browsers, 0 styles
    differ; before the merge
  claim 3
    plain decks: Indaco 551 to 161 ms
    in Chromium, on Linux
  claim 4
    unit and browser tests
  claim 5
    browser: switch and mid-load
    switch, on the merge; Chromium
    only
  claim 6
    unit, and browser in Chromium;
    palette cases not run in Firefox
    or WebKit
  claim 7
    597 renders and 17 command-line
    files identical; Studio exports in
    Chromium only
  claim 8
    unit
  claim 9
    checker's 13 deliberate breaks
    each turned a test red
  claim 10
    partly: timed before #4601 changed
    the first visit, not since
  claim 11
    654 passed, 0 failed on ef818b5f;
    101 of 101 on the merge
  claim 12
    browser tests, and the page-size
    check on the merge
  claim 13
    partly: the probe's pattern
    matches a real sheet; the full
    probe was not run
  claim 14
    Firefox at 20 changes 438 to 335
    MB, WebKit 603 to 513 (main one
    run); before the merge
  claim 15
    not proven: no Simulator run
  claim 16
    paste 58.4 to 53.9 ms; launch
    timed on an older head
  claim 17
    unit, and browser in Chromium on
    the merge
  claim 18
    partly: never fetched under data
    saving only where the browser
    reports it (Chromium)
  claim 19
    partly: the benchmark ran here;
    the older tree was not run again
  claim 20
    both modes bake at 0 pixels off,
    on the merge
  claim 21
    docs-build in CI on 2ad4a237

RISK
  if wrong
    wrong styles in live previews, not
    exports
  revert
    one squash commit
  left behind
    none new; #4708 (theme edits still
    grow memory, as on main)

GROWTH — vs origin/main, from git
  kind         added  removed files
  docs           +58       −0     3
  code          +471     −313    32
  comments      +326     −288    42
  tests        +1044     −476    39
  total        +1899    −1077    74
```

**Browsers**, one column per claim:

| Browser | Claim 2 | Claim 3 | Claim 4 | Claim 5 | Claim 6 | Claim 7 | Claim 9 | Claim 10 | Claim 11 | Claim 12 | Claim 13 | Claim 14 | Claim 15 | Claim 16 | Claim 17 | Claim 18 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Chromium | [pass](https://github.com/Laticent/feybon/pull/4612#issuecomment-8159679017) | UNVERIFIED: plain decks are faster in the posted run; math, 1:1 and pane decks not timed there | UNVERIFIED: no log of this claim is posted for this browser | [pass](https://github.com/Laticent/feybon/pull/4612#issuecomment-8167001402) | UNVERIFIED: ran locally before the merge, log not posted | UNVERIFIED: bytes and broken themes compared on the command line only | UNVERIFIED: ran locally on an older head, log not posted | UNVERIFIED: not timed since #4601 changed the first visit | UNVERIFIED: ran locally on an older head, log not posted | UNVERIFIED: no log of this claim is posted for this browser | UNVERIFIED: the full leak probe was not run in a browser | UNVERIFIED: only the ten-palette total is posted | UNVERIFIED: a Simulator claim | UNVERIFIED: launch is not in the posted run | [pass](https://github.com/Laticent/feybon/pull/4612#issuecomment-8167001402) | UNVERIFIED: the data-saving part has only a unit test |
| Firefox | [pass](https://github.com/Laticent/feybon/pull/4612#issuecomment-8159679017) | UNVERIFIED: plain decks are faster in the posted run; math, 1:1 and pane decks not timed there | UNVERIFIED: no log of this claim is posted for this browser | UNVERIFIED: that test ran only in desktop Chromium | UNVERIFIED: the palette cases ran only in desktop Chromium | UNVERIFIED: Studio exports compared only in Chromium | UNVERIFIED: guards were broken on purpose only in unit tests and desktop Chromium | UNVERIFIED: not timed since #4601 changed the first visit | UNVERIFIED: ran locally on an older head, log not posted | UNVERIFIED: no log of this claim is posted for this browser | UNVERIFIED: the full leak probe was not run in a browser | [pass](https://github.com/Laticent/feybon/pull/4612#issuecomment-8159679017) | UNVERIFIED: a Simulator claim | UNVERIFIED: launch not measured there | UNVERIFIED: that test ran only in desktop Chromium | UNVERIFIED: that test ran only in desktop Chromium |
| WebKit (Linux, Playwright) | [pass](https://github.com/Laticent/feybon/pull/4612#issuecomment-8159679017) | UNVERIFIED: plain decks are faster in the posted run; math, 1:1 and pane decks not timed there | UNVERIFIED: no log of this claim is posted for this browser | UNVERIFIED: that test ran only in desktop Chromium | UNVERIFIED: the palette cases ran only in desktop Chromium | UNVERIFIED: Studio exports compared only in Chromium | UNVERIFIED: guards were broken on purpose only in unit tests and desktop Chromium | UNVERIFIED: not timed since #4601 changed the first visit | UNVERIFIED: ran locally on an older head, log not posted | UNVERIFIED: no log of this claim is posted for this browser | UNVERIFIED: the full leak probe was not run in a browser | [pass](https://github.com/Laticent/feybon/pull/4612#issuecomment-8159679017) | UNVERIFIED: a Simulator claim | UNVERIFIED: launch not measured there | UNVERIFIED: that test ran only in desktop Chromium | UNVERIFIED: that test ran only in desktop Chromium |
| iPhone Simulator | UNVERIFIED: no Simulator run; the desk relayed the owner's decision, 20:20 UTC | UNVERIFIED: a shared Mac cannot time it; measured on desktop Linux, not an iPhone | UNVERIFIED: no Simulator run; the desk relayed the owner's decision, 20:20 UTC | UNVERIFIED: no Simulator run; the desk relayed the owner's decision, 20:20 UTC | UNVERIFIED: no Simulator run; the desk relayed the owner's decision, 20:20 UTC | UNVERIFIED: no Simulator run; the desk relayed the owner's decision, 20:20 UTC | UNVERIFIED: desktop only, a phone cannot run the test suite or the probe | UNVERIFIED: a shared Mac cannot time it; measured on desktop Linux, not an iPhone | UNVERIFIED: no Simulator run; the desk relayed the owner's decision, 20:20 UTC | UNVERIFIED: no Simulator run; the desk relayed the owner's decision, 20:20 UTC | UNVERIFIED: desktop only, a phone cannot run the test suite or the probe | UNVERIFIED: no Simulator run; the desk relayed the owner's decision, 20:20 UTC | UNVERIFIED: no Simulator run; the desk relayed the owner's decision, 20:20 UTC | UNVERIFIED: a shared Mac cannot time it; measured on desktop Linux, not an iPhone | UNVERIFIED: no Simulator run; the desk relayed the owner's decision, 20:20 UTC | UNVERIFIED: no Simulator run; the desk relayed the owner's decision, 20:20 UTC |

— John Luke Picard · session_01DPMMjFLBC2nxaeZexYiU7B


---
_Generated by [Claude Code](https://claude.ai/code)_
