---
origin: 4105
priority: P2
recorded: 2026-12-12
area: website
severity: medium
swimlane: engineering/decisions/2026-11-20-present-keeps-playing.md
deferred: off-path — a product defect in PresentOverlay's tap rule; #4105 is a test-only fix to present-immersive.spec.ts
source: https://github.com/Laticent/lattice/pull/4105
---

# Present immersive: with focus in the dock, the first tap on folded chrome shows and hides it at once

```text
  P2 · [no ticket] a tap that moves focus out of the dock must not be read as a tap on shown chrome
       seen      — docs/src/components/studio/PresentOverlay.tsx. With focus on a dock button (the
                   Pause button after a Play tap), a tap on the slide moves focus out of the dock.
                   The dock's onBlurCapture (pinned = false; wake()) reveals the chrome just before
                   tapClick reads the gesture. tapClick then sees "shown" and hides it, so the tap
                   does nothing visible. The next tap works.
       measured  — probe, 2026-12-12: 5 of 5 on webkit-phone (Playwright WebKit), 0 of 5 on
                   mobile-touch (Chromium). The card grader on #4105 read why from the code:
                   Playwright's WebKit sends the tap as a click with no pointerdown or touchstart,
                   so gestureStart records nothing and tapClick falls back to revealedRef, which
                   the blur has just set. A browser that sends a touch or pointer start first
                   records "not shown" before the blur, which is what gestureStart is for.
       who       — real iPhone UNVERIFIED (#23): iOS Safari does not focus a tapped button, so a
                   touch user may never reach this. At risk: keyboard and VoiceOver users with
                   focus in the dock, and any input path that sends a click with no gesture start
                   (an a11y concern as much as a Studio one).
       why now   — present-immersive.spec.ts:10's old "second tap hides it" step passed on the
                   2.8 s fold timer even with the tap removed, so no test could catch this. #4105
                   bounds that step to 1 s and clears focus first to stay on its own claim.
       where     — PresentOverlay.tsx: tapClick, gestureStart, the dock's onBlurCapture
       done when — a tap on the slide with focus in a dock button shows folded chrome on the first
                   tap, on every engine, and a test drives it (focus Pause, let the chrome fold, tap
                   once, expect it shown) without clearing focus first
       verify    — the probe above on webkit-phone, mobile-touch and gecko; then a keyboard pass
                   (Tab to Pause, let it fold, click the slide) and a VoiceOver pass on a real iPhone
```
