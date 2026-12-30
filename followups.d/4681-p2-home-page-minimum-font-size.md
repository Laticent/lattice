---
origin: 4681
priority: P2
recorded: 2026-12-28
area: website
severity: medium
swimlane: engineering/decisions/2026-12-04-home-story-plan.md
deferred: large — the whole home page fails at this setting (header, close and every drawn sketch), so it is a page-wide pass with its own tests, not the drift picture's fix
source: https://github.com/Laticent/feybon/pull/4681
---

# The home page breaks at a raised browser minimum font size

why now   — a reader who sets Chrome's minimum font size to 24 px (Settings, Appearance, Customize
            fonts) gets a home page that scrolls sideways and a drift picture with no charts or
            lists. The Studio is tested at this setting (the `minfont` Playwright project, #1496);
            the home page is not.
where     — docs/src/pages/index.astro and docs/src/styles/landing.css. Measured on #4681's build
            with `--blink-settings=minimumFontSize=24,minimumLogicalFontSize=24`: at 1280 px the
            page is 1477 px wide (the header's `.sh-actions`); at 390 px it is 490 px wide (the
            close's `.st-quiet` and `.st-form`); the drift picture's titles are drawn at 24 px, so
            every chart and list is pushed out and two titles are cut.
done when — at that setting the home page has no sideways scroll at 1280 and 390, and every small
            slide of the drift picture shows its chart or list, held by a `@minfont` spec.
evidence  — the measurements above. One way for the picture: draw each small slide at a design
            width where its smallest text is 24 px or more, and scale the whole drawing down with a
            transform, which the minimum does not reach.
verify    — cd docs && npx playwright test --project=minfont on the new spec.
