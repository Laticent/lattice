---
origin: 4751
priority: P1
recorded: 2026-12-29
area: website
severity: medium
deferred: off-path — the home page's closing scene, which this policy fix does not touch
swimlane: engineering/jank.md
source: https://github.com/Laticent/feybon/pull/4751
---

# The home page's closing scene grows while it loads and moves the email form under it

why now   — the email form sits right below the scene. If the page grows between mouse down and mouse up, the button moves
            away and the browser counts no click: the visitor presses "Email me" and nothing happens.
where     — `CloseScreensLive client:only` in `docs/src/pages/index.astro`. It draws only in the browser and nothing holds
            its space, so its section grows from 603 to 895 px at 1180 px wide, and from 522 to 651 px at 390 px.
done when — the section has its final height before the scene draws, at 1440, 820 and 390 px.
evidence  — in Chromium, growing the page 54 px mid-click gave no tab and no request; the same click on a still page gave
            both. On WebKit in CI under load, the form's test lost 1 click in 10 (run 52439870115, shard 5).
verify    — read the section's height at DOMContentLoaded and again once the scene is drawn: the same at each width.
