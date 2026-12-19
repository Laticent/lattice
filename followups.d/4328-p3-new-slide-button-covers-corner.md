---
origin: 4328
priority: P3
recorded: 2026-12-18
area: website
severity: medium
swimlane: engineering/jank.md
deferred: off-path — the 〰️ Jank Desk's budget for 12-18 is spent
source: https://github.com/Laticent/lattice/pull/4328
---

# The New slide button covers the preview's bottom-right corner

```text
why now   — the hint sweep on #4328 (item 4): the floating New slide button sits over the slide's bottom-right,
            where tags, footers and page numbers are. Visible in every #4328 shot.
where     — docs/src/components/studio/NewSlideButton.tsx; placed from StudioShell.tsx (near :8878 and :8584 on
            2026-12-18).
done when — no part of the slide is ever under the button (moved into the strip row, or the preview inset).
evidence  — 1440, 820 and 390 shots with a footer slide; the slide's corner box and the button's box do not meet.
verify    — an e2e asserting the two boxes do not overlap at the three widths; tier 1 checker.
```
