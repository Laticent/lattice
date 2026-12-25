# Feybon's lint cases

The exact findings Feybon's linter emits for a deck: rule, severity and slide. Same format as the
spec's cases (`spec/conformance/ffm/README.md`), with one more level, `L2`: `findings` is the exact
set of findings, in any order, and an empty list means the deck must lint clean.

They live here, not in the spec, because rule IDs belong to the linter (`lib/authoring/rules.md`).
A case with no `.md` of its own reads the spec case's deck of the same name.
`tools/ffm-conformance.js` and `test/unit/spec/ffm-conformance.test.js` run them.
