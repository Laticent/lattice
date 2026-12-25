---
origin: 4352
priority: P1
recorded: 2026-12-21
area: engine
severity: medium
swimlane: engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md §5
deferred: large — the fix touches the Studio's eager sanitizer and the engine, and the Studio's startup code had 7 bytes left under its ceiling when #4352 was graded
source: https://github.com/Laticent/lattice/pull/4352
---

# A MathML element's `href` slips past the four-kinds link rule

why now   — #4352 lets a deck link go only to a slide, https, mailto or tel, but the rule (content-policy.js `LINK_TAGS`) covers only `a` and `area`. The slide sanitizer keeps `<math><mi href="http://x">m</mi></math>` with its `href` (the checker's probe through `createSlideSanitizer`, 2026-12-21), and the engine's `safeLinkTags` does the same. Firefox has treated `href` on MathML elements as a link, so this may be an http link the rule never sees. Older than #4352.
where     — lib/core/content-policy.js `LINK_TAGS`; lib/core/sanitize-slide-html.mjs `isRefusedLink`; lib/integrations/markdown-it/plugins.js `safeLinkTags`.
done when — an `href` on any MathML element is refused (or held to `linkHrefKind`) in the sanitizer and the engine, with a test for each that fails without the fix; and either Firefox is checked for whether it follows a MathML `href`, or the rule treats it as a link regardless.
evidence  — the sanitizer and engine output for `<math><mi href="http://x">` before and after.
verify    — unit tests through `createSlideSanitizer` and `engine.render`; the route budget on the Studio's eager code.
