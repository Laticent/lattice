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

# The loader gate misreads split decks two ways

```text
  P3 · [no ticket] make tools/style-loader-gate.mjs read split decks the way the frame holds them
       why now   — the 411-deck run on PR 3722 read false diffs on split decks, each checked by hand:
                     - STATIC: the static page renders the CLI's unsplit HTML, but the frame holds the
                       split (a reflow table becomes cards). autosplit-coverage (111), read-across-carousel
                       (6) and split-decision (6) differ there and read 0 on the HTML the frame scanned.
                     - FLAKE: on split decks a session's frame often detaches mid-read ("Frame was
                       detached", or a live reading of N/1), so one sheet is partial: autosplit-coverage,
                       split-relationship, read-across-carousel, typography-categories, split-pricing.
       where     — tools/style-loader-gate.mjs `gateDeck` (static page from latticeEngine.render) and
                   `session` (frameOf after the frame is replaced).
       done when — the static page renders the HTML the frame's last scan read (or the frame's own
                   slides), and a session re-finds the frame and re-reads after a detach.
       evidence  — the five decks above read 0 / 0 on three runs each.
       verify    — tier 1 checker.
```
