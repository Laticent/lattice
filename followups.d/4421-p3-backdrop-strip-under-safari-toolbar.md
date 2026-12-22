---
origin: 4421
priority: P3
recorded: 2026-12-22
area: website
severity: low
swimlane: docs/src/components/ui/SKILL.md
deferred: off-path — Safari draws it on older code too; #4421 makes it more frequent on a pinned page, two CSS fixes did not help, and the cause needs its own Simulator work
source: https://github.com/Laticent/lattice/pull/4421
---

# Find why the backdrop sometimes stops short under Safari's bottom toolbar

On a long page with a drawer or dialog open, Safari on iOS sometimes shows a strip of undimmed page under its bottom
toolbar. In the iOS Simulator (Mobile Safari, no keyboard) it showed on 28 of 90 opens with the page pinned
(`position: fixed` on the body, `ui/touch-overlay-phone.ts`) and on 1 of 20 without the pin.

#4421 pins the page once a field takes focus, because typing otherwise scrolled the page behind by 372px and left it
there (the owner's iPhone). So the strip can show after typing. That includes the site search, which focuses its field as
it opens. Whether a person sees it with the keyboard up, when the toolbar is hidden, is unknown.

- **Tried, no help:** the body's color on `html` (5 of 15), and a small nudge to the backdrop (5 of 15).
- **Not tried:** a backdrop taller than the window, or holding the page some other way than a fixed body.
- **Reproduce:** `PROBE=sheet-fit DEVICES=iPhone bash docs/scripts/ios-safari/run.sh` saves a whole-device screenshot at each
  open; look at the toolbar.

       done when — 90 pinned opens in the iOS Simulator show no strip.
