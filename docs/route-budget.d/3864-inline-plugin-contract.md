studio: +869
playground: +816
The Studio stops naming the math plugin (#3666 S6): the font gate, the library loader and the warm-up ask each plugin's own
`detect` and `usedOutsideCode` query through the generated detector table, so the whole table ships where math's one detector
used to. Given back first: the output profiles moved out of the startup sanitizer chunk (lib/core/output-profiles.js), which
cut this PR's growth from +4,135 / +4,199 bytes to the numbers above.
The last 12 Studio bytes are the overflow probe's fix for MathML-only output (`:not(:only-child)`) and the display-math
marker read as `="math"` (card grader on 468c4f7, D1 and D2).
CI on 4d7babe, the merge of S8 (#3875), measured +869 / +816, up 110 and 5 bytes from the last measure; the numbers above
are CI's.
