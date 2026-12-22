---
origin: 4421
priority: P3
recorded: 2026-12-22
area: website
severity: low
swimlane: docs/src/components/ui/SKILL.md
deferred: off-path — Safari draws it on older code too, rarely; two CSS fixes did not help, and the cause needs its own Simulator work
source: https://github.com/Laticent/lattice/pull/4421
---

# Find why the backdrop sometimes stops short under Safari's bottom toolbar

On a long page with a drawer or dialog open, Safari on iOS sometimes shows a strip of undimmed page under its bottom
toolbar. In the iOS Simulator (Mobile Safari, no keyboard) it showed on 28 of 90 opens with the page pinned
(`position: fixed` on the body) and on 1 of 20 without it.

An early version of #4421 pinned the page and made the strip common. The merged version does not pin it, so the strip is
back to about its old rate. Whether a person ever sees it is unknown.

- **Tried, no help:** the body's color on `html` (5 of 15), and a small nudge to the backdrop (5 of 15).
- **Not tried:** a backdrop taller than the window.
- **Reproduce:** `PROBE=sheet-fit DEVICES=iPhone bash docs/scripts/ios-safari/run.sh` saves a whole-device screenshot at each
  open; look at the toolbar.

       done when — 90 opens in the iOS Simulator show no strip.
