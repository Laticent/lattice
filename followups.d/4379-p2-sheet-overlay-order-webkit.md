---
origin: 4379
priority: P2
recorded: 2026-12-19
area: website
severity: medium
swimlane: engineering/motion.md §4 rule 9
deferred: off-path — likely already on main (same 400/300 holds as the keyframe sheets); the fix couples two Radix portals and needs a WebKit-under-load repro first
source: https://github.com/Laticent/lattice/pull/4379
---
# WebKit can end a sheet's overlay before its box on a loaded main thread

**Found:** PR #4379 (motion contract, PR 2), `docs/e2e/sheet-reversal.spec.ts` "a closing sheet stays until its slide ends", WebKit phone project, 4 workers × 3 repeats: 3 of 3 failed the "overlay leaves last" assertion; Chromium passed every run.

**What:** a closing sheet's overlay holds 400 ms (`lx-hold_400ms`) and its box 300 ms, so Radix unmounts the box first, and the overlay never outlives a reopened box (the bug `ui/dialog.tsx` documents above `DialogOverlay`). When a stall makes both holds fall due in one frame, WebKit dispatched the overlay's `animationend` first. Main's keyframe sheets used the same 400/300 pair, so this is likely already true on main (not reproduced there).

**Why it matters:** if a sheet is reopened inside that gap on a loaded iPhone, the new overlay can mount after the old box, which is the dimming-over-the-dialog bug.

**Next:** reproduce on main under load in WebKit; if confirmed, tie the overlay's unmount to the box's (the overlay waits for the box's `animationend`), not to a longer timer. Owner: the motion line, or the 📱 devices desk for a real-iPhone check.

done when — `sheet-reversal.spec.ts` asserts "the overlay leaves last" on `webkit-phone` too, and it passes ×3 with 4 workers.
