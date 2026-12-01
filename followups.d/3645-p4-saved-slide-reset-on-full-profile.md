---
origin: 3645
priority: P4
recorded: 2026-11-30
area: website
severity: medium
swimlane: engineering/decisions/2026-11-29-studio-startup-3644-findings.md
deferred: off-path — a pre-existing boot-order race on main, outside the startup slices this PR changes
source: https://github.com/Laticent/lattice/pull/3645
---

# A cold visit on a full profile can reopen the saved deck at slide 1

```text
  P4 · [no ticket] restore the saved slide on every cold visit
       why now   — On the #3662 harness's full-profile case (30 decks x 25 versions, 40 library photos, chat
                   threads, an image-heavy active deck saved at slide 3), 1 of 8 desktop cold visits on main
                   d4b5ed8c AND 1 of 8 on PR 3645's head opened slide 1 and rewrote lattice-studio-active to
                   {slideIndex: 0, line: "Image slide 1"}. Pre-existing, not caused by PR 3645; Codex's notes
                   on #3644 saw the same reset ("showed the saved slide and then reverted to slide 1") under
                   other conditions. The rewrite loses the author's place for good.
       where     — the active-deck restore at boot (studio-store.ts lattice-studio-active, StudioShell's
                   initial slide) racing whatever writes the active record before restore settles.
       done when — a repeatable reproduction (the full-profile case, cold, RUNS >= 30) shows 0 resets, and a
                   test pins the order: the saved slide wins over any write that lands before it is shown.
       evidence  — the harness JSONL row carries `seen.active` and `seen.slideLabel` on a wrong-slide timeout.
       verify    — tier 1: boot ordering in StudioShell is blast radius.
```
