---
origin: 3596
priority: P3
recorded: 2026-12-01
area: engine
severity: low
swimlane: engineering/decisions/2026-10-22-segno-deck-pipeline.md
source: Segno P5c, slice 2 (test/unit/core/css-comments-differential.test.js)
deferred: off-path — the fix is in the Segno CSS grammar and its generated copies, which every P5 reader reads; this PR is the #22 live-hole fast-track and moves no grammar
---

# The CSS tokenizer reads a backslash before a newline as an escape inside a name

```text
  P3 · [no ticket] Segno CSS grammar: `\` + newline is not an escape outside a string
       why now   — CSS Syntax §4.3.8: a backslash followed by a newline is not a valid escape, so
                   `@imp\<newline>ort` is the at-keyword `@imp`, a delim `\` and the ident `ort`.
                   The tokenizer's name decoding (`cssUnescape`, @laticent/segno-languages/css)
                   drops the pair and reads `@import`. Found by the P5c gate differential, which
                   excludes these sheets (ORACLE_OVER_READS) so it tests the gate, not the oracle.
       measured  — Chromium fetched nothing on the three shapes the corpus found
                   (`@imp\<nl>ort url(…)`, `\<nl>url(…)`, `\<nl>u\72l("…")`), and the gate's
                   answer matched the browser on each. The token BOUNDARIES are right (the escape
                   consumes only the newline), so the comment walk that reads them is unaffected.
       risk      — the over-read is the safe direction for a gate (it sees an `@import` that is
                   not there); a reader that MATCHES names to allow something could be fooled.
                   No such reader exists today.
       done when — the grammar reads `\` + newline in a name as a delim, the copies are
                   regenerated, and ORACLE_OVER_READS is deleted from the differential.
```
