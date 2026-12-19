---
origin: 4328
priority: P4
recorded: 2026-12-18
area: website
severity: medium
swimlane: engineering/jank.md
deferred: off-path — the 〰️ Jank Desk's budget for 12-18 is spent
source: https://github.com/Laticent/lattice/pull/4328
---

# The strip-op note ("Added after …" + Undo) covers the slide

```text
why now   — the hint sweep on #4328 (item 5): after a strip operation a pill with Undo sits over the slide's
            bottom-left for 6 s, in the same spot as the Read hint (4328-p1), so the two can stack.
where     — docs/src/components/studio/StudioShell.tsx (the note near :8857, its 6 s timer near :1470 on 2026-12-18).
done when — the note never covers the slide (inline in the strip, or routed through the toaster) and never stacks
            with another pill.
evidence  — a 390 and 1440 shot right after Add slide, before and after.
verify    — an e2e that adds a slide and asserts the note's box does not meet the slide's; tier 1 checker.
```
