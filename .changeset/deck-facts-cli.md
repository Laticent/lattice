---
"@laticent/lattice": minor
"@laticent/lente": minor
---

Two new commands: `lattice facts` prints every fact about a deck under names that never change meaning (`--json` for scripts), and `lattice css` prints the exact CSS one deck, or one approved reader lens, uses. Behind them, `lib/core/deck-facts.mjs` answers every question about a deck from Lente's `Doc`: a versioned catalog with a lockfile, five answer states (value, absent, unrecognized, unknown, retired), deck, slide and pane facts, folds per lens, a host API with `watch()`, and a fail-closed CSS estimate. A deck with no `title:` is now named by its first shown slide in a `.lattice` file too, a `divider light` no longer opens an agenda section, and the linter reads `split:` the way the engine does (the last line wins). In `@laticent/lente`, `suggestMembership` now takes its class reader as a required argument: the default reader for the removed `_class` comment is gone.
