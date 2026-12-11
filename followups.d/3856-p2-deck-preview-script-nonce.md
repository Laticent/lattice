---
origin: 3856
priority: P2
recorded: 2026-12-06
area: website
severity: medium
swimlane: engineering/decisions/2026-12-06-site-analytics.md
deferred: off-path — buildSrcdoc has five callers, the Studio's exports among them (export bytes need the owner's sign-off), and every script it writes would need the nonce; its own branch, with renders
source: https://github.com/Laticent/lattice/pull/3856
---

# The Playground's deck-preview frames carry no script policy of their own

why now   — `docs/src/playground/deck-preview.js` (`buildSrcdoc`) calls `previewCspMeta` with no `scriptNonce`,
            so its srcdoc frames inherit the page's `script-src`. Since #3856 that admits any Google tag through
            `https://www.googletagmanager.com/gtag/`: the red team loaded `gtag/js?id=GTM-N5LT88` in a srcdoc frame
            on `/playground/` (2026-12-06). With a sanitizer bypass, a container of the injector's own runs there
            and can read deck sources or swap in its own OpenRouter key (decision 2026-12-06-site-analytics §5).
            The Studio stage and the single-slide frames already refuse it: nonce plus 'strict-dynamic'.
where     — docs/src/playground/deck-preview.js (buildSrcdoc, every `<script` it writes);
            docs/src/playground/single-slide-render.ts:1420-1470 is the pattern to copy.
done when — buildSrcdoc passes `scriptNonce` and stamps it on every script it writes; a srcdoc frame on
            /playground/ refuses an injected `gtag/js?id=GTM-…` (a browser test proves it, with its failing arm);
            the Playground, DeckPreview, print and export renders are unchanged (before/after renders).
