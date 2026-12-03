---
"@laticent/lattice": patch
---

On Node 24, loading the engine from source no longer throws `ERR_REQUIRE_ESM_RACE_CONDITION` when an ES module that
reads the CSS comment walk or the stylesheet sanitizer is still loading. Both are now CommonJS, so `require()` and
`import()` load them the same way, as the CSS tokenizer already does. The sanitizer's ES module entry,
`lib/core/sanitize-style-text.mjs`, still works and re-exports it.
