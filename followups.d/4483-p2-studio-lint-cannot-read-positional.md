---
origin: 4483
priority: P2
recorded: 2026-12-22
area: engine
severity: low
swimlane: engineering/decisions/2026-12-22-positional-css.md
deferred: large — needs a trace through the playground build's entry splitting and the lint core's own loader, plus a Studio e2e; the rule already warns in the CLI
source: https://github.com/Laticent/lattice/pull/4483
---

# The Studio's live lint cannot read the positional rewrite

```text
  P2 · [no ticket] `positional-css-as-written` reports in the CLI's lint, never in the Studio's
       why now   — the rule asks the rewrite (lib/core/positional-css.mjs) which rules it leaves as written,
                   through lib/core/positional-load.js. In the browser that loader is a stand-in the host
                   fills by loading `esm/positional.js` (docs/src/lib/ensure-charts.ts `ensurePositional`).
                   A Playwright probe on the Studio (2026-12-22, #4483) found the lint silent even for a deck
                   whose `section:nth-of-type(2)` rule made the engine load the rewrite, so the lint core
                   (`esm/lint.js`, loaded through docs/src/playground/authoring-door.js) does not see the
                   copy the engine's entry installed. Two copies of the stand-in, or a load order, is the
                   likely cause; not traced.
       where     — tools/build-playground.js (`positionalEsmPlugin`, `lintEntryPlugin`), lib/core/positional-load.js,
                   docs/src/playground/lint-core-source.js
       done when — a Studio e2e shows the warning for a deck whose only such rule is `section + section`
                   (the host gate then needs `section +`, `~` and `:has(` too: `positionalNeeded`)
```
