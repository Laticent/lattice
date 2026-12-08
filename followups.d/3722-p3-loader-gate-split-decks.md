---
origin: 3722
priority: P3
recorded: 2026-12-01
area: infra
severity: low
swimlane: engineering/decisions/2026-10-18-on-demand-styles.md
source: https://github.com/Laticent/lattice/pull/3722
deferred: off-path — the gate harness is not part of this change; each misread on PR 3722 was checked by hand against the HTML the frame scanned
---

# The loader gate's static pass misreads split decks

```text
  P3 · [no ticket] make tools/style-loader-gate.mjs read split decks the way the frame holds them
       why now   — the 411-deck run on PR 3722 read false diffs on split decks, each checked by hand.
                   The static page renders the CLI's unsplit HTML, but the frame holds the split (a
                   reflow table becomes cards). autosplit-coverage (111) and read-across-carousel (6)
                   still differ there on every run (PR 3930, 3 of 3) and read 0 on the HTML the frame
                   scanned; split-decision (6) did on PR 3722. The frame that detached mid-read on
                   split decks was the gate reading a short-lived helper frame; PR 3930 fixed it.
       where     — tools/style-loader-gate.mjs `gateDeck` (static page from latticeEngine.render).
       done when — the static page renders the HTML the frame's last scan read (or the frame's own
                   slides).
       evidence  — autosplit-coverage, read-across-carousel and split-decision read 0 on three runs
                   each.
       verify    — tier 1 checker.
```
