# Add character count and CLI to textstats (plus agent/dev setup)

## What
- `count(text)` now returns `chars`: non-whitespace characters counted as grapheme clusters
  (`Intl.Segmenter`), so `é` (precomposed or combining), emoji, skin-tone emoji, ZWJ sequences and
  flags are each 1.
- New CLI `node bin/textstats.js <file>` prints `lines words chars`, exit 0. Missing/unreadable file
  or no argument: message on stderr, exit 1.
- Setup commit: `AGENTS.md` (rules, layout, gotchas; `CLAUDE.md` points to it), `scripts/check.js`
  (syntax check + tests, built-ins only), git hooks in `.githooks/` (pre-commit: blocks commits on
  `main` and runs check; pre-push: runs check), `npm run setup` to enable them, `.gitignore`.

## Verification
`npm run check` passes (6 tests: whitespace variants, combining marks, emoji, skin tone, ZWJ, flag;
CLI success, missing file, no argument). Ran by hand on the branch.

## Decisions made without a human (please confirm)
- "Whitespace" = JS `\s` (includes NBSP, ideographic space). Zero-width characters that are not `\s`
  (e.g. U+200B) count as characters.
- A directory or unreadable path is treated like a missing file (exit 1); the existing `words`/`lines`
  semantics are unchanged.
- `chars` uses the runtime's Unicode tables; very old Node versions may segment new emoji differently
  (`engines` set to >=18, where `Intl.Segmenter` exists).
- No linter/formatter added (would need a dependency); the gate is `node --check` plus tests.
- Hooks need `npm run setup` once per clone (git does not version `core.hooksPath`).
