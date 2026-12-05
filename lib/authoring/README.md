# lib/authoring — deck lint / review / scorecard cores

The pure "authoring intelligence" shared by the CLI and the in-browser
panels: what renders wrong (lint), what communicates poorly (review), how
board-ready the deck is (scorecard), and the note/non-note boundary.

- `lint-core.js` — pure footgun checks; the single source (HARD RULE #7:
  edit lint rules HERE, never duplicate them).
- `lint.js` — Node binding; builds the name/modifier vocabulary from live
  manifests, then delegates to `lint-core`.
- `review-core.js` — advisory presentation-trap suggestions.
- `prose-budgets.js` — word budgets per element (feeds `review-core`).
- `scorecard.js` — aggregates lint + review + structure into a grade.
- `notes-core.js` — the single speaker-note boundary.

**Gotcha:** these are bundled to the browser by
`tools/build-authoring-core.js` — keep them free of `fs` and Node-only
dependencies. The vocabulary is *injected* (Node builds it from manifests;
the browser passes a precomputed one) — never `require` the component
catalog from `lint-core`.

**A new rule ID needs a row in the spec.** Every rule ID that `lint-core`,
`review-core`, the flowchart or hub-spoke kernels, or `tools/lint-deck.js` can emit
is listed in `spec/diagnostics.md` §3, and
`test/unit/authoring/diagnostics-registry.test.js` fails until the new ID has a
row there (with its severity, whether it can autofix, and what it catches). An ID
generated at run time (`` `unknown-${key}` ``) gets one `<…>` family row instead.
A rule that only catches a pre-1.0 form (a renamed key, an old directive comment) goes in
`pre-1.0-migration.md` instead, never in a spec; that file is removed after 1.0.
Then run `npm run docs:spec` to refresh the site's copy.

*(File lists here are a snapshot — `ls` is the truth if they ever disagree.)*
