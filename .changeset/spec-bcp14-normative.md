---
"@laticent/lattice": patch
---

Every rule in the 1.0 specs now carries a BCP 14 key word, at the level the old text implied. No rule is added or dropped.

- LFM, LTT, THEME, SEGNO, LATTICE-FILE, EXTENDING and the Diagnostic Protocol state each duty with MUST, MUST NOT,
  SHOULD, SHOULD NOT or MAY ("A reader MUST refuse…", not "A reader refuses…"). Plain present tense is left for
  definitions and descriptions.
- Sentences that only describe the reference implementation are marked *Informative*.
- The BCP 14 unit test now fails a spec sentence that opens with a party and a present-tense verb ("A writer keeps…")
  and carries no key word.
