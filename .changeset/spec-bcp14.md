---
"@laticent/lattice": patch
---

Every 1.0 spec now uses BCP 14 key words: only a capitalized MUST, SHOULD or MAY states a rule. No rule changes.

- LFM, the Diagnostic Protocol, LTT, THEME, SEGNO, LATTICE-FILE and EXTENDING carry the RFC 2119 and RFC 8174
  boilerplate. Each lowercase must, should or may is now capitalized where it stated a rule, or reworded as plain
  prose ("can", "might") where it did not.
- LTT's sections are numbered (§1 The file … §14 Change log), and its cross-references point at the numbers.
- EXTENDING, LTT, SEGNO and the Diagnostic Protocol gain a Conformance section that names each party (reader, writer,
  producer, player, host) and the sections that bind it. LFM's names the writer too.
- A unit test fails any 1.0 spec that drops the boilerplate, uses a lowercase must, shall, should or may outside code,
  leaves a section unnumbered or out of order, or has no Conformance section.
