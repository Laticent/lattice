---
origin: 4755
priority: P2
recorded: 2026-12-29
area: website
severity: medium
deferred: off-path — the home page fix changes the shared page padding; these pages set their own edges
swimlane: engineering/jank.md
source: https://github.com/Laticent/feybon/pull/4755
---

# On an iPhone held sideways, the cutout still covers the edge of the catalog, the library demos and three prototype pages

why now   — these pages ask for the whole screen (`viewport-fit=cover`) and keep 35 px or less at each side. An iPhone's
            cutout side takes about 62 px, so the first letters of a line or a button at the edge can sit under it.
where     — `/layouts/` (81 pages), the 19 library demo pages with their own `.wrap` and three `/proto/` pages. Send feedback
            and the Playground have the same fault and their own issue, #4762.
done when — held sideways, no text or control on these pages sits inside the phone's side insets, and nothing moves at 1440,
            820 and 390 px upright.
evidence  — Chromium at 874x402 with 59 px side insets, counting only the visible part of each line and control.
verify    — add the routes to `docs/e2e/side-safe-area.spec.ts`, then one sideways iPhone Simulator run.
