---
origin: 4352
priority: P2
recorded: 2026-12-25
area: website
severity: medium
swimlane: engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md §5
deferred: off-path — which way the Reading view opens a link is the owner's call, and #4352 named the surfaces it covered
source: https://github.com/Laticent/lattice/pull/4352
---

# A link in the Reading view takes over the Studio's own tab

why now   — #4352 made every surface whose frame takes clicks open a web link one way (lib/core/link-open.mjs): a new tab, no opener, no referrer. The Reading view (Read · Article, `ReadArticle.tsx`) is not one of them. It draws the sanitized deck in the Studio's own page and leaves a click to the browser, so an allowed `https:` link (a Markdown link, or a Mermaid `click … href`) replaces the Studio in the same tab (whether it also sends the Studio's address as the referrer is not measured). Measured 2026-12-25 by `docs/e2e/read-article-beacons.spec.ts` "a Mermaid click link in the Reading view…": `the same tab (https://example.com/diagram-link)`, in desktop, gecko and webkit-tablet. The spec pins that same-tab behavior today, from its 2026-10-27 bare-page measurement.
where     — docs/src/components/studio/ReadArticle.tsx (no click handler on the article); lib/core/link-open.mjs (the shared opener).
done when — the owner picks the Reading view's way (the shared new-tab opener, or same tab on purpose); then the article routes clicks through `link-open.mjs`, or this note becomes a sentence in the 2026-08-17 note; and the spec's "where" assertion matches the pick.
evidence  — the spec's `a diagram link click goes to` annotation before and after.
verify    — `npx playwright test e2e/read-article-beacons.spec.ts --grep "Mermaid click"` on desktop, gecko and webkit-tablet.
