---
origin: 4755
priority: P2
recorded: 2026-12-29
area: website
severity: medium
deferred: off-path — the home page fix changes the shared page padding; these pages and the shared panel set their own edges
swimlane: engineering/jank.md
source: https://github.com/Laticent/feybon/pull/4755
---

# On an iPhone held sideways, the cutout still covers the edge of the catalog, library demos, Playground and Studio

why now   — these pages ask for the whole screen (`viewport-fit=cover`) and keep 16 to 35 px at each side. An iPhone's
            cutout side takes about 59 px, so the first letters of a line or a button at the edge can sit under it.
where     — `/layouts/` (81 pages), the 19 library demo pages with their own `.wrap`, `/playground/`, `/studio/` and three
            `/proto/` pages. Also the right-hand panel (`PanelSheet`, `docs/src/components/ui/panel.tsx`): on the home page
            it is Send feedback, 434 to 874 px on an 874 px screen, and the Studio uses the same one.
done when — held sideways, no text or control on these pages sits inside the phone's side insets, and nothing moves at 1440,
            820 and 390 px upright.
evidence  — Chromium at 874x402 with 59 px side insets, counting only the visible part of each line and control.
verify    — add the routes and the panel to `docs/e2e/side-safe-area.spec.ts`, then one sideways iPhone Simulator run.
