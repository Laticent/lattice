---
origin: 4421
priority: P1
recorded: 2026-12-21
area: website
severity: medium
swimlane: docs/src/pages/proto/sheet.astro
deferred: blocked — the owner's choice (B, 2026-12-21): its own PR from main after #4421 merges, because main has no lifted sheet until then and a PR cut from #4421 would be a stack (#17)
source: https://github.com/Laticent/lattice/pull/4421
---

# Ship the sheet proof page and check claim 13 on a real iPhone

#4421 made the kit's bottom sheet fit a phone: it lifts above the keyboard, stops 54px below the top and scrolls
inside, and keeps room for the home indicator and 16px above the keyboard. `docs/e2e/sheet-phone-fit.spec.ts` proves
all of that in WebKit and Chromium with a simulated keyboard. The iOS Simulator cannot raise a keyboard
(engineering/gotchas/studio-playground.md), so a real iPhone is the only check left (claim 13 on #4421's card).

The proof page, /proto/sheet/, loads its sheet only in the end-to-end build: a shipped page that mounts the kit's sheet
regroups the Studio's shared chunks and adds about 885 B gz of eager JavaScript, and the Studio route sits near its
ceiling. The owner chose to pay that in its own PR:

1. From main after #4421 merges, drop the `__LATTICE_E2E_HOOKS__` gate in
   `docs/src/components/ui-proof/SheetProofIsland.tsx`, so the shipped page loads the proof.
2. Measure the Studio's eager JS with check-route-budget's `measure()` on main and on the branch, and raise the studio
   ceiling by that plus a small margin (`npm run route-budget:rebaseline -- --raise --ceiling --reason "..."`); the
   owner approved the raise (B).
3. The card carries the owner's iPhone steps: open the PR preview's /proto/sheet/ in Safari, upright; tap "Open the
   sheet", then tap the field. Look: the field sits above the keyboard with room under it, the sheet leaves a band of
   the page above it, and nothing touches the screen's sides. Reply "ok 13" or "bad 13: what you saw".

done when — the shipped /proto/sheet/ loads the proof sheet, the studio ceiling is raised by the measured bytes, and the
owner replied "ok 13" from a real iPhone on that PR.
