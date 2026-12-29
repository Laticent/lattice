---
origin: 4766
priority: P2
recorded: 2026-12-29
area: website
severity: medium
swimlane: engineering/decisions/2026-12-04-home-story-plan.md
deferred: off-path — an engine and export change, found while checking one sentence for a wording PR, on main too
source: https://github.com/Laticent/feybon/pull/4766
---

# A layout made in the Foundry does not get all of its own styling

why now   — found while checking the comparison page's line about the Foundry. Save the Foundry's own starter layout,
            `callout`, and use it in a deck: its heading should take the accent color, in the middle. It takes the
            heading color, on the left, in the deck and in the Foundry's own preview.
where     — `docs/src/components/studio/deck-render.ts` adds a saved layout's CSS last, as typed (`extraCss`,
            "studio-local-components"): `section.callout h2`. The engine's base rule is `article.feybon > section h2`,
            which is more specific and wins, as its `display: flex` does over the layout's `display: grid`. Only what the
            base does not set gets through (centered text, an outline). Exports take the same CSS.
done when — the starter layout's heading computes to the palette's accent, centered, in the Foundry's preview, in a deck
            and in a PDF, with a browser test that fails today. It changes exported slides, so the owner sees them first.
evidence  — read from the built Studio in Chromium on 2026-12-29: every rule that matches the section and its heading,
            and the computed values.
verify    — save the starter layout, use it, and read the heading's computed `color` and `text-align`.
