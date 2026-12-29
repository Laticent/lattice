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

why now   — these pages ask for the whole screen (`viewport-fit=cover`) and keep 35 px or less at each side. An iPhone's
            cutout side takes about 59 px, so the first letters of a line or a button at the edge can sit under it.
where     — `/layouts/` (81 pages), the 19 library demo pages with their own `.wrap`, `/playground/`, `/studio/` and three
            `/proto/` pages. Also the shared panel (`PanelSheet`, `docs/src/components/ui/panel.tsx`), which on the home
            page is Send feedback and the Studio uses too. With touch it is a drawer as wide as the screen, so both sides
            reach into the inset; with a mouse it stands at the right edge (434 to 874 px on an 874 px screen).
done when — held sideways, no text or control on these pages sits inside the phone's side insets, and nothing moves at 1440,
            820 and 390 px upright.
evidence  — Chromium at 874x402 with 59 px side insets, counting only the visible part of each line and control.
verify    — add the routes and the panel to `docs/e2e/side-safe-area.spec.ts`, then one sideways iPhone Simulator run.
