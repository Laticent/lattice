studio: +4
playground: +4
home: +4

The CSS reference reader's error for a missing node kind named its grammar file, `css-ref-grammar.js`, which Segno P5a′
moved into `@laticent/segno-languages/css`; it now says "the CSS grammar". The new text is two characters shorter but
compresses 4 bytes worse in the `remote-ref` chunk every route loads (PR #3596). Nothing else in that chunk changed: the
parser copy is byte for byte the code it was.
