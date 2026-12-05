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

**A new rule ID needs a row in `rules.md`.** The rules belong to the linter, not
the spec (the spec holds only the protocol). Every rule ID that `lint-core`,
`review-core`, the flowchart or hub-spoke kernels, or `tools/lint-deck.js` can emit
is listed in `rules.md`, and
`test/unit/authoring/diagnostics-registry.test.js` fails until the new ID has a
row there (with its severity, whether it can autofix, and what it catches). An ID
generated at run time (`` `unknown-${key}` ``) gets one `<…>` family row instead.
The test also fails when the list names an ID the code no longer emits, or when
a row's Severity or Autofix cell disagrees with what the code can produce. It reads
the code statically: a rule ID set through a variable passes only where its
`SANCTIONED_RULE_PASSTHROUGHS` list says where the ID really comes from.
A rule that only catches a pre-1.0 form (a renamed key, an old directive comment) goes in
the file's last section, "Pre-1.0 migration rules", removed after 1.0. No spec names a
rule ID; the same test checks that. The linter's own conformance cases (the exact
findings for a deck) are in `test/fixtures/lint-cases/`.

**The fix API** (spec/diagnostics.md §4 states the contract these meet):

- `autofixNestedTitle(line)` — the inline shape `- **Title.** body` → `- Title` /
  `  - body`. Returns `null` for a shape with no unique fix (a bare title, an
  ambiguous non-bold split); that finding emits `autofixable: false`.
- `applyFix(source, finding, vocab)` — applies one autofixable finding, scoped to
  the finding's `---` chunk so an identical line on another slide is untouched;
  the rewrite is computed from the located line, so its indentation is kept.
  Returns `null` when the fix cannot apply cleanly.
- `fixAllDetailed(source, vocab)` — applies every autofixable finding through
  Squadra's fix driver (`squadra/bridge.js`, loaded on demand: `loadFixDriver()`
  in a browser). It batches fixes that do not overlap, re-lints between passes,
  and refuses a fix that changes the slide count, drops the front matter, edits
  inside a code fence or leaves its own finding. Returns
  `{ text, applied, skipped, passes }`; each `skipped` entry names the rule, slide
  and reason. Backs the Studio's "Fix all issues" and `lint:deck --fix`.
- `applyAllFixes(source, vocab)` — `fixAllDetailed(source, vocab).text`.

*(File lists here are a snapshot — `ls` is the truth if they ever disagree.)*
