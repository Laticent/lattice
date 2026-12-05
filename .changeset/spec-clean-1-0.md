---
"@laticent/lattice": patch
---

The published specs now describe Lattice 1.0 alone, with no retired keys, old spellings or pre-1.0 draft history.

LFM 1.0, the Diagnostic Protocol, LTT 1.0, THEME 1.0 and EXTENDING 1.0 drop every pre-1.0 form: directive comments,
renamed keys, the `latticeplot` alias, Marp's `![bg]` keywords, old note keys, and the change-log rows for the drafts
before 1.0. Each spec's history is one row, the first published version. The 1.x rules for retiring a key after 1.0
stay. The reference linter's 31 pre-1.0 migration rules still run, but the spec no longer lists them: they move to
`lib/authoring/pre-1.0-migration.md`, to be removed after 1.0, and a test keeps their IDs out of every spec.
