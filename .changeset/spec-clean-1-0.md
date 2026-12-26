---
"@laticent/feybon": patch
---

The published specs now describe Feybon 1.0 alone, as contracts: no pre-1.0 forms, no implementation detail, no Marp rules.

- Every spec drops its pre-1.0 forms (directive comments, renamed keys, the plot fence's pre-1.0 alias, Marp's `![bg]`,
  old note keys) and its pre-1.0 draft history; each history is one row, the first published version.
- FFM, the Diagnostic Protocol, FTT, EXTENDING, SEGNO and FEYBON-FILE say "a reader", not "the engine", and write
  their defaults and value lists into the spec.
- The Diagnostic Protocol holds the protocol only: the finding shape, severities, fix rules and how rule IDs stay
  stable. The list of rules moves to the linter's own `lib/authoring/rules.md`, and the linter's expected-finding
  cases move to `test/fixtures/lint-cases/`.
- Rules the specs had left open now have one answer: a slide tagged both ways in a lens is hidden; a chart's list
  and table are its data; an unknown theme renders as `cuoio` with a warning; a narrated player schedules from the
  timeline; an FTT file names its time unit and its time fields carry no unit; a `.feybon` file has no size limit.
