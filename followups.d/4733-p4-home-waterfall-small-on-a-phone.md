---
origin: 4733
priority: P4
recorded: 2026-12-29
area: website
severity: low
swimlane: engineering/decisions/2026-12-04-home-story-plan.md §16.4
deferred: blocked — a bigger chart changes the look the owner picked on 2026-12-29; it was offered to them and not picked, so it waits for their word
source: https://github.com/Laticent/feybon/pull/4733
---

# The home page's waterfall fills about 60% of its slide, so its figures are tiny on a phone

why now   — the Thursday scene of the home page shows the engine's own waterfall slide. On a 390 px
            phone the slide is 316 px wide and the chart about 185 px of that, so its figures are
            about 5 px tall. The Expand button opens the slide, and two fingers zoom it.
where     — docs/src/components/landing/room-decks.ts (`DESIGN_LAYOUTS`, the `waterfall` slide) and
            how wide the engine draws a six-bar waterfall (lib/plugins/chart-family/kinds/waterfall/).
done when — the owner has asked for a bigger chart or said to leave it. If bigger: the chart uses
            more of its slide, in light and dark, and the owner has seen it beside today's.
evidence  — pictures of the scene at 390 px: https://claude.ai/artifact/65Jgb1YHDyrdUbkUE9jBFH, linked
            from https://github.com/Laticent/feybon/pull/4733#issuecomment-8173213834.
verify    — pictures at 1440, 820 and 390 px, light and dark; `design-slides.test.ts` still passes.
