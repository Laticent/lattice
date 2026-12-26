---
origin: 4542
priority: P1
recorded: 2026-12-25
area: website
severity: medium
swimlane: engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md §5
deferred: blocked — the owner's decision on how the Reading view opens an SVG link; #4352 named the surfaces it covered
source: https://github.com/Laticent/lattice/pull/4542
---

# A diagram link in the Reading view takes over the Studio's own tab

why now   — #4352 made every surface whose frame takes clicks open a web link one way (lib/core/link-open.mjs): a new tab, no opener, no referrer. An HTML link gets the same from its attributes, which the engine and the sanitizer add (`linkSafeAttrs`, `target="_blank" rel="noopener noreferrer"`, HTML namespace only). An SVG link gets none of them: a Mermaid `click … href`, or a raw `<svg><a>`. The Reading view (Read · Article, `ReadArticle.tsx`) draws the sanitized deck in the Studio's own page and leaves a click to the browser, so an allowed `https:` Mermaid link replaces the Studio in the same tab. Measured 2026-12-25 by `docs/e2e/read-article-beacons.spec.ts` "a Mermaid click link in the Reading view…", whose `a diagram link click goes to` annotation reads `the same tab (https://example.com/diagram-link)` on desktop, gecko and webkit-tablet. The spec pins that same-tab behavior today, from its 2026-10-27 bare-page measurement. A Markdown link in the Reading view was not run; from the code it should already open a new tab.
where     — docs/src/components/studio/ReadArticle.tsx (no click handler on the article); lib/core/content-policy.js `linkSafeAttrs` and lib/core/sanitize-slide-html.mjs (HTML-namespace links only); lib/core/link-open.mjs (the shared opener).
done when — the owner picks the way (the shared new-tab opener for SVG links too, or same tab on purpose); then SVG links get it in the Reading view (and any other surface that leaves clicks to the browser), or this note becomes a sentence in the 2026-08-17 note; and the spec's "where" assertion matches the pick.
evidence  — the spec's annotation before and after; a Markdown-link arm beside the Mermaid one.
verify    — `npx playwright test e2e/read-article-beacons.spec.ts --grep "Mermaid click"` on desktop, gecko and webkit-tablet.
