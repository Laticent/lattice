studio: +747
playground: +811
The Studio stops naming the math plugin (#3666 S6): the font gate, the library loader and the warm-up ask each plugin's own
`detect` and `usedOutsideCode` query through the generated detector table, so the whole table ships where math's one detector
used to. Given back first: the output profiles moved out of the startup sanitizer chunk (lib/core/output-profiles.js), which
cut this PR's growth from +4,135 / +4,199 bytes to the numbers above.
