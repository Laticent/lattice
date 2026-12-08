---
origin: 4007
priority: P3
recorded: 2026-12-08
area: engine
severity: low
swimlane: engineering/workflow/performance.md
source: https://github.com/Laticent/lattice/pull/4007
deferred: off-path — the drift comes from earlier PRs on main, not from #4007's theme fix, and re-blessing every row would also rewrite every timing from one machine
---

# The bench baseline's filo and css-check rows drift on main

```text
  P3 · [no ticket] npm run bench:check reports 12 drift lines on main 9b8479dd2, none from #4007
       why now   — found while adding the theme tier in #4007. The baseline was last blessed at
                   24c41a5a8, and later PRs moved its work counts without re-blessing.
       what      — filo rows (6): the deck it reads, examples/system-design-foundations.md,
                   changed in #3944 and #3806 (deckChars 136081 → 136047, stored bytes move with it).
                   css-check rows (6): chart-family findings 410 → 435 and 387 → 396 (#3943,
                   #3937, #3827 changed chart CSS), and the sheet count went 168 → 169 (#3864),
                   so two rows are NEW and two MISSING.
       fix       — run npm run bench:bless on an idle machine and commit only these rows'
                   changes, with the PR naming the PRs above as the reason each one moved.
       done when — npm run bench:check on main prints no MOVED, NEW or MISSING line.
```
