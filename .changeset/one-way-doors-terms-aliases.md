---
"@laticent/lattice": major
"@laticent/cadenza": minor
"@laticent/battuta": minor
---

**Breaking:** the deck keys `lexicon:` and `acronyms:` are gone; write `terms:`, and `lint:deck --fix` moves them for you.

`terms:` has been the one map for how a word is said, what it stands for and its glossary definition since 2026-11-16, and the two older names were read as aliases. The engine no longer reads either: each is now a `terms-key-renamed` error (it was a suggestion). The fix keeps what each entry meant. A plain `acronyms:` value becomes `{ expansion: … }`, a plain `lexicon:` value moves as written, and both join the deck's `terms:` block when it has one. The fix is refused, and the move left to you, where it would change what the deck says: a term `terms:` already sets, an entry the old reader skipped, or an old key written inline or twice.

Cadenza drops the `acronyms` and `lexicon` options from `buildTrack`, `toSpoken` and `toSpokenText`, the `.acronyms()` and `.lexicon()` verbs from `narration()`, and the `LexiconMap` type. Pass the one `terms` map. An LTT file's `inputs` now carries `terms` (a hash of the deck's `terms:` map) in place of `lexicon` and `acronyms`.
