---
origin: 4328
priority: P1
recorded: 2026-12-18
area: website
severity: high
swimlane: engineering/jank.md
deferred: off-path — the 〰️ Jank Desk's budget for 12-18 is spent
source: https://github.com/Laticent/lattice/pull/4328
---

# The Read-mode sample-deck pill stays over the slide until X or Edit

```text
why now   — the hint sweep on #4328 (item 1): "This sample deck is yours — tap Edit this slide to change it." floats
            over the slide's bottom-left. Leaving Read any other way does not retire it, so it comes back. It shares
            the strip note's spot (followup 4328-p5), so the two can stack. It is the first thing a new visitor sees.
where     — docs/src/components/studio/StudioShell.tsx (the Read hint, near :8803 on 2026-12-18);
            studio-store.ts `readHintSeen` (near :1618).
done when — any exit from Read or the first slide change retires it, and it no longer covers the slide (inline in
            the bar, or timed like the Present tip in #4317).
evidence  — 1440 and 390 shots before and after; the hint gone after one slide change.
verify    — an e2e that changes slide once and asserts the hint is gone and stays gone on reload; tier 1 checker.
```
