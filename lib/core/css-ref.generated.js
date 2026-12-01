// biome-ignore-all lint/suspicious/noControlCharactersInRegex: a generated character class; control characters are input like any other
// A CommonJS copy of docs/src/lib/segno-markdown/css/parser.generated.ts (@laticent/segno-languages/css), written by
// tools/build-segno-grammar.js: the source with its types stripped and its module lines rewritten. DO NOT EDIT —
// change the source and run `npm run segno-lib:build`. `cssRefSpans` in remote-ref.js reads its `top` entry, the tokenizer in css-tokens.js its `sheet` entry.
const T0 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T1 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T2 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T3 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
const T4 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
const T5 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T6 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T7 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T8 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T9 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T10 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T11 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T12 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T13 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T14 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T15 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
const T16 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
const T17 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T18 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T19 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
const T20 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0]);
const T21 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1]);
const T22 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T23 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T24 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T25 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T26 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T27 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1]);
const R0 = /[\u0000-\u002d\u002f\u003a-\uffff]/g;
const R1 = /[\u0022\u0027-\u0029\u002d\u002f-\u0039\u0040-\u005d\u005f\u0061-\u007b\u007d\u0080-\uffff]/g;
const R2 = /[\u0000-\u0008\u000b\u000e-\u001f\u0021-\uffff]/g;
const R3 = /[\u0009-\u000a\u000c-\u000d\u0020\u0022-\u0023\u0027-\u0029\u002c-\u002d\u002f-\u003b\u0040-\u005d\u005f\u0061-\u007b\u007d\u0080-\uffff]/g;
const KINDS = ["str", "url", "at", "open", "close", "body", "rparen", "unq", "cmt", "ws", "hash", "ident", "semi", "colon", "comma"];
let s = "";
let n = 0;
let i = 0;
let depth = 0;
let err = null;
let buf = new Int32Array(256);
let top = 0;
let uf_0 = 2147483647;
let uv_0 = -1;
function ux_0(from) {
  if (uf_0 <= from && (uv_0 < 0 || uv_0 >= from)) return uv_0;
  uf_0 = from;
  return uv_0 = s.indexOf("*/", from);
}
let halted = false;
function grow() {
  const next = new Int32Array(buf.length * 2);
  next.set(buf);
  buf = next;
}
function fail(expected) {
  if (!err) err = { at: i, expected, found: i < n ? s[i] : null };
  return false;
}
function r_wsUnit() {
  {
    const c0 = i < n ? s.charCodeAt(i) : -1;
    if (c0 === 13) {
      i++;
      {
        const c1 = i < n ? s.charCodeAt(i) : -1;
        if (c1 === 10) {
          i++;
        }
      }
    } else if (c0 >= 0 && c0 < 128 && T0[c0] === 1) {
      i++;
    } else return fail('"\\r" or a space');
  }
  return true;
}
function r_hexEscape() {
  {
    const c2 = i < n ? s.charCodeAt(i) : -1;
    if (!(c2 >= 0 && c2 < 128 && T1[c2] === 1)) return fail("a hex digit");
    i++;
  }
  {
    const c3 = i < n ? s.charCodeAt(i) : -1;
    if (c3 >= 0 && c3 < 128 && T1[c3] === 1) {
      i++;
      {
        const c4 = i < n ? s.charCodeAt(i) : -1;
        if (c4 >= 0 && c4 < 128 && T1[c4] === 1) {
          i++;
          {
            const c5 = i < n ? s.charCodeAt(i) : -1;
            if (c5 >= 0 && c5 < 128 && T1[c5] === 1) {
              i++;
              {
                const c6 = i < n ? s.charCodeAt(i) : -1;
                if (c6 >= 0 && c6 < 128 && T1[c6] === 1) {
                  i++;
                  {
                    const c7 = i < n ? s.charCodeAt(i) : -1;
                    if (c7 >= 0 && c7 < 128 && T1[c7] === 1) {
                      i++;
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  {
    const c8 = i < n ? s.charCodeAt(i) : -1;
    if (c8 >= 0 && c8 < 128 && T2[c8] === 1) {
      if (!r_wsUnit()) return false;
    }
  }
  return true;
}
function r_wideName() {
  for (let c9 = i < n ? s.charCodeAt(i) : -1; c9 >= 0 && c9 < 128 && T4[c9] === 1 || c9 >= 128 && c9 <= 65535; c9 = i < n ? s.charCodeAt(i) : -1) {
    {
      const c10 = c9;
      if (c10 === 92) {
        if (!r_escape()) return false;
      } else if (c10 >= 0 && c10 < 128 && T3[c10] === 1 || c10 >= 128 && c10 <= 65535) {
        i++;
      } else return fail('"\\\\" or a name character');
    }
  }
  return true;
}
function r_escape() {
  if ((i < n ? s.charCodeAt(i) : -1) !== 92) return fail('"\\\\"');
  i++;
  {
    const c11 = i < n ? s.charCodeAt(i) : -1;
    if (c11 >= 0 && c11 < 128 && T5[c11] === 1 || c11 >= 128 && c11 <= 65535) {
      {
        const c12 = c11;
        if (c12 >= 0 && c12 < 128 && T1[c12] === 1) {
          if (!r_hexEscape()) return false;
        } else if (c12 >= 0 && c12 < 128 && T6[c12] === 1 || c12 >= 128 && c12 <= 65535) {
          i++;
        } else return fail("a hex digit or an escaped character");
      }
    }
  }
  return true;
}
function r_stringDq() {
  {
    const c13 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c13] = 0;
    buf[c13 + 1] = i;
    if ((i < n ? s.charCodeAt(i) : -1) !== 34) return fail('"\\""');
    i++;
    for (let c14 = i < n ? s.charCodeAt(i) : -1; c14 >= 0 && c14 < 128 && T9[c14] === 1 || c14 >= 128 && c14 <= 65535; c14 = i < n ? s.charCodeAt(i) : -1) {
      {
        const c15 = c14;
        if (c15 === 92) {
          i++;
          {
            const c16 = i < n ? s.charCodeAt(i) : -1;
            if (c16 >= 0) {
              {
                const c17 = c16;
                if (c17 >= 0 && c17 < 128 && T7[c17] === 1) {
                  {
                    const c18 = c17;
                    if (c18 === 13) {
                      i++;
                      {
                        const c19 = i < n ? s.charCodeAt(i) : -1;
                        if (c19 === 10) {
                          i++;
                        }
                      }
                    } else if (c18 === 10 || c18 === 12) {
                      i++;
                    } else return fail('"\\r" or a newline');
                  }
                } else if (c17 >= 0 && c17 < 128 && T1[c17] === 1) {
                  if (!r_hexEscape()) return false;
                } else if (c17 >= 0 && c17 < 128 && T6[c17] === 1 || c17 >= 128 && c17 <= 65535) {
                  i++;
                } else return fail('"\\r", a newline, a hex digit or an escaped character');
              }
            }
          }
        } else if (c15 >= 0 && c15 < 128 && T8[c15] === 1 || c15 >= 128 && c15 <= 65535) {
          i++;
        } else return fail('"\\\\" or a string character');
      }
    }
    {
      const c20 = i < n ? s.charCodeAt(i) : -1;
      if (c20 === 34) {
        i++;
      }
    }
    buf[c13 + 2] = i;
    buf[c13 + 3] = top;
  }
  return true;
}
function r_stringSq() {
  {
    const c21 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c21] = 0;
    buf[c21 + 1] = i;
    if ((i < n ? s.charCodeAt(i) : -1) !== 39) return fail(`"'"`);
    i++;
    for (let c22 = i < n ? s.charCodeAt(i) : -1; c22 >= 0 && c22 < 128 && T11[c22] === 1 || c22 >= 128 && c22 <= 65535; c22 = i < n ? s.charCodeAt(i) : -1) {
      {
        const c23 = c22;
        if (c23 === 92) {
          i++;
          {
            const c24 = i < n ? s.charCodeAt(i) : -1;
            if (c24 >= 0) {
              {
                const c25 = c24;
                if (c25 >= 0 && c25 < 128 && T7[c25] === 1) {
                  {
                    const c26 = c25;
                    if (c26 === 13) {
                      i++;
                      {
                        const c27 = i < n ? s.charCodeAt(i) : -1;
                        if (c27 === 10) {
                          i++;
                        }
                      }
                    } else if (c26 === 10 || c26 === 12) {
                      i++;
                    } else return fail('"\\r" or a newline');
                  }
                } else if (c25 >= 0 && c25 < 128 && T1[c25] === 1) {
                  if (!r_hexEscape()) return false;
                } else if (c25 >= 0 && c25 < 128 && T6[c25] === 1 || c25 >= 128 && c25 <= 65535) {
                  i++;
                } else return fail('"\\r", a newline, a hex digit or an escaped character');
              }
            }
          }
        } else if (c23 >= 0 && c23 < 128 && T10[c23] === 1 || c23 >= 128 && c23 <= 65535) {
          i++;
        } else return fail('"\\\\" or a string character');
      }
    }
    {
      const c28 = i < n ? s.charCodeAt(i) : -1;
      if (c28 === 39) {
        i++;
      }
    }
    buf[c21 + 2] = i;
    buf[c21 + 3] = top;
  }
  return true;
}
function r_top() {
  for (let c29 = i < n ? s.charCodeAt(i) : -1; c29 >= 0; c29 = i < n ? s.charCodeAt(i) : -1) {
    if (!r_token()) return false;
  }
  return true;
}
function r_token() {
  {
    const c30 = i < n ? s.charCodeAt(i) : -1;
    if (c30 >= 0 && c30 < 128 && T12[c30] === 1 && t_0()) {
    } else if (c30 === 47) {
      i++;
      {
        const c60 = i < n ? s.charCodeAt(i) : -1;
        if (c60 === 42) {
          i++;
          {
            const c61 = ux_0(i);
            if (c61 >= 0 && c61 + 2 <= n) i = c61 + 2;
            else {
              i = n;
            }
          }
        }
      }
    } else if (c30 === 34) {
      if (!r_stringDq()) return false;
    } else if (c30 === 39) {
      if (!r_stringSq()) return false;
    } else if (c30 === 64) {
      {
        const c62 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c62] = 2;
        buf[c62 + 1] = i;
        i++;
        if (!r_wideName()) return false;
        buf[c62 + 2] = i;
        buf[c62 + 3] = top;
      }
    } else if (c30 >= 0 && c30 < 128 && T15[c30] === 1 || c30 >= 128 && c30 <= 65535) {
      {
        const c64 = c30;
        if (c64 === 92) {
          if (!r_escape()) return false;
        } else if (c64 >= 0 && c64 < 128 && T16[c64] === 1 || c64 >= 128 && c64 <= 65535) {
          i++;
        } else return fail('"\\\\" or a name start');
      }
      if (!r_wideName()) return false;
      {
        const c65 = i < n ? s.charCodeAt(i) : -1;
        if (c65 === 40) {
          {
            const c66 = top;
            if (top + 4 > buf.length) grow();
            top += 4;
            buf[c66] = 3;
            buf[c66 + 1] = i;
            i++;
            buf[c66 + 2] = i;
            buf[c66 + 3] = top;
          }
        }
      }
    } else if (c30 >= 0 && c30 < 128 && T17[c30] === 1) {
      if (!e_0()) return false;
    } else if (c30 >= 0 && c30 < 128 && T19[c30] === 1) {
      {
        const c76 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c76] = 3;
        buf[c76 + 1] = i;
        i++;
        buf[c76 + 2] = i;
        buf[c76 + 3] = top;
      }
    } else if (c30 >= 0 && c30 < 128 && T20[c30] === 1) {
      {
        const c77 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c77] = 4;
        buf[c77 + 1] = i;
        i++;
        buf[c77 + 2] = i;
        buf[c77 + 3] = top;
      }
    } else if (c30 >= 0 && c30 < 128 && T21[c30] === 1) {
      {
        const c79 = i;
        let c80 = i;
        const c81 = n;
        const c82 = s;
        const c83 = c80 + 16 < c81 ? c80 + 16 : c81;
        while (c80 < c83) {
          const c78 = c82.charCodeAt(c80);
          if (!(c78 >= 0 && c78 < 128 && T21[c78] === 1)) break;
          c80++;
        }
        if (c80 === c83 && c80 < c81) {
          if (c81 !== c82.length) {
            while (c80 < c81) {
              const c78 = c82.charCodeAt(c80);
              if (!(c78 >= 0 && c78 < 128 && T21[c78] === 1)) break;
              c80++;
            }
          } else {
            R1.lastIndex = c80;
            c80 = R1.test(c82) ? R1.lastIndex - 1 : c81;
          }
        }
        i = c80;
        if (i === c79) return fail("a character");
      }
    } else return fail(`"U", "u", "\\\\", "/", "\\"", "'", "@", a name start, a digit, an opener, a closer or a character`);
  }
  return true;
}
function r_urlBody() {
  {
    const c84 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c84] = 5;
    buf[c84 + 1] = i;
    {
      let c87 = i;
      const c88 = n;
      const c89 = s;
      const c90 = c87 + 16 < c88 ? c87 + 16 : c88;
      while (c87 < c90) {
        const c85 = c89.charCodeAt(c87);
        if (!(c85 >= 0 && c85 < 128 && T2[c85] === 1)) break;
        c87++;
      }
      if (c87 === c90 && c87 < c88) {
        if (c88 !== c89.length) {
          while (c87 < c88) {
            const c85 = c89.charCodeAt(c87);
            if (!(c85 >= 0 && c85 < 128 && T2[c85] === 1)) break;
            c87++;
          }
        } else {
          R2.lastIndex = c87;
          c87 = R2.test(c89) ? R2.lastIndex - 1 : c88;
        }
      }
      i = c87;
    }
    {
      const c91 = i < n ? s.charCodeAt(i) : -1;
      if (c91 === 34 || c91 === 39) {
        {
          const c92 = c91;
          if (c92 === 34) {
            if (!r_stringDq()) return false;
          } else if (c92 === 39) {
            if (!r_stringSq()) return false;
          } else return fail(`"\\"" or "'"`);
        }
        {
          let c95 = i;
          const c96 = n;
          const c97 = s;
          const c98 = c95 + 16 < c96 ? c95 + 16 : c96;
          while (c95 < c98) {
            const c93 = c97.charCodeAt(c95);
            if (!(c93 >= 0 && c93 < 128 && T2[c93] === 1)) break;
            c95++;
          }
          if (c95 === c98 && c95 < c96) {
            if (c96 !== c97.length) {
              while (c95 < c96) {
                const c93 = c97.charCodeAt(c95);
                if (!(c93 >= 0 && c93 < 128 && T2[c93] === 1)) break;
                c95++;
              }
            } else {
              R2.lastIndex = c95;
              c95 = R2.test(c97) ? R2.lastIndex - 1 : c96;
            }
          }
          i = c95;
        }
        {
          const c99 = i < n ? s.charCodeAt(i) : -1;
          if (c99 === 41) {
            {
              const c100 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c100] = 6;
              buf[c100 + 1] = i;
              i++;
              buf[c100 + 2] = i;
              buf[c100 + 3] = top;
            }
          }
        }
      } else if (c91 >= 0 && c91 < 128 && T22[c91] === 1 || c91 >= 128 && c91 <= 65535) {
        {
          const c101 = top;
          if (top + 4 > buf.length) grow();
          top += 4;
          buf[c101] = 7;
          buf[c101 + 1] = i;
          {
            const c102 = c91;
            if (c102 >= 0 && c102 < 128 && T23[c102] === 1 || c102 >= 128 && c102 <= 65535) {
              {
                const c103 = c102;
                if (c103 === 92) {
                  if (!r_escape()) return false;
                } else if (c103 >= 0 && c103 < 128 && T24[c103] === 1 || c103 >= 128 && c103 <= 65535) {
                  i++;
                } else return fail('"\\\\" or a character');
              }
              for (let c104 = i < n ? s.charCodeAt(i) : -1; c104 >= 0 && c104 < 128 && T26[c104] === 1 || c104 >= 128 && c104 <= 65535; c104 = i < n ? s.charCodeAt(i) : -1) {
                {
                  const c105 = c104;
                  if (c105 === 92) {
                    if (!r_escape()) return false;
                  } else if (c105 >= 0 && c105 < 128 && T25[c105] === 1 || c105 >= 128 && c105 <= 65535) {
                    i++;
                  } else return fail('"\\\\" or a character');
                }
              }
              {
                const c106 = i < n ? s.charCodeAt(i) : -1;
                if (c106 === 41) {
                  {
                    const c107 = top;
                    if (top + 4 > buf.length) grow();
                    top += 4;
                    buf[c107] = 6;
                    buf[c107 + 1] = i;
                    i++;
                    buf[c107 + 2] = i;
                    buf[c107 + 3] = top;
                  }
                }
              }
            } else if (c102 === 41) {
              {
                const c108 = top;
                if (top + 4 > buf.length) grow();
                top += 4;
                buf[c108] = 6;
                buf[c108 + 1] = i;
                i++;
                buf[c108 + 2] = i;
                buf[c108 + 3] = top;
              }
            } else return fail('"\\\\", a character or ")"');
          }
          buf[c101 + 2] = i;
          buf[c101 + 3] = top;
        }
      } else {
      }
    }
    buf[c84 + 2] = i;
    buf[c84 + 3] = top;
    halted = true;
    n = i;
  }
  return true;
}
function r_sheet() {
  for (let c109 = i < n ? s.charCodeAt(i) : -1; c109 >= 0; c109 = i < n ? s.charCodeAt(i) : -1) {
    if (!r_sheetToken()) return false;
  }
  return true;
}
function r_sheetToken() {
  {
    const c110 = i < n ? s.charCodeAt(i) : -1;
    if (c110 >= 0 && c110 < 128 && T12[c110] === 1 && t_1()) {
    } else if (c110 === 47) {
      {
        const c140 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c140] = 8;
        buf[c140 + 1] = i;
        i++;
        {
          const c141 = i < n ? s.charCodeAt(i) : -1;
          if (c141 === 42) {
            i++;
            {
              const c142 = ux_0(i);
              if (c142 >= 0 && c142 + 2 <= n) i = c142 + 2;
              else {
                i = n;
              }
            }
          }
        }
        buf[c140 + 2] = i;
        buf[c140 + 3] = top;
      }
    } else if (c110 === 34) {
      if (!r_stringDq()) return false;
    } else if (c110 === 39) {
      if (!r_stringSq()) return false;
    } else if (c110 >= 0 && c110 < 128 && T2[c110] === 1) {
      {
        const c143 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c143] = 9;
        buf[c143 + 1] = i;
        {
          const c145 = i;
          let c146 = i;
          const c147 = n;
          const c148 = s;
          const c149 = c146 + 16 < c147 ? c146 + 16 : c147;
          while (c146 < c149) {
            const c144 = c148.charCodeAt(c146);
            if (!(c144 >= 0 && c144 < 128 && T2[c144] === 1)) break;
            c146++;
          }
          if (c146 === c149 && c146 < c147) {
            if (c147 !== c148.length) {
              while (c146 < c147) {
                const c144 = c148.charCodeAt(c146);
                if (!(c144 >= 0 && c144 < 128 && T2[c144] === 1)) break;
                c146++;
              }
            } else {
              R2.lastIndex = c146;
              c146 = R2.test(c148) ? R2.lastIndex - 1 : c147;
            }
          }
          i = c146;
          if (i === c145) return fail("a space");
        }
        buf[c143 + 2] = i;
        buf[c143 + 3] = top;
      }
    } else if (c110 === 64) {
      {
        const c150 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c150] = 2;
        buf[c150 + 1] = i;
        i++;
        {
          const c151 = i < n ? s.charCodeAt(i) : -1;
          if (c151 >= 0 && c151 < 128 && T15[c151] === 1 || c151 >= 128 && c151 <= 65535) {
            {
              const c152 = c151;
              if (c152 === 92) {
                if (!r_escape()) return false;
              } else if (c152 >= 0 && c152 < 128 && T16[c152] === 1 || c152 >= 128 && c152 <= 65535) {
                i++;
              } else return fail('"\\\\" or a name start');
            }
            if (!r_wideName()) return false;
          }
        }
        buf[c150 + 2] = i;
        buf[c150 + 3] = top;
      }
    } else if (c110 === 35) {
      {
        const c153 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c153] = 10;
        buf[c153 + 1] = i;
        i++;
        if (!r_wideName()) return false;
        buf[c153 + 2] = i;
        buf[c153 + 3] = top;
      }
    } else if (c110 >= 0 && c110 < 128 && T15[c110] === 1 || c110 >= 128 && c110 <= 65535) {
      {
        const c154 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c154] = 11;
        buf[c154 + 1] = i;
        {
          const c155 = c110;
          if (c155 === 92) {
            if (!r_escape()) return false;
          } else if (c155 >= 0 && c155 < 128 && T16[c155] === 1 || c155 >= 128 && c155 <= 65535) {
            i++;
          } else return fail('"\\\\" or a name start');
        }
        if (!r_wideName()) return false;
        buf[c154 + 2] = i;
        buf[c154 + 3] = top;
      }
      {
        const c156 = i < n ? s.charCodeAt(i) : -1;
        if (c156 === 40) {
          {
            const c157 = top;
            if (top + 4 > buf.length) grow();
            top += 4;
            buf[c157] = 3;
            buf[c157 + 1] = i;
            i++;
            buf[c157 + 2] = i;
            buf[c157 + 3] = top;
          }
        }
      }
    } else if (c110 >= 0 && c110 < 128 && T19[c110] === 1) {
      {
        const c158 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c158] = 3;
        buf[c158 + 1] = i;
        i++;
        buf[c158 + 2] = i;
        buf[c158 + 3] = top;
      }
    } else if (c110 >= 0 && c110 < 128 && T20[c110] === 1) {
      {
        const c159 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c159] = 4;
        buf[c159 + 1] = i;
        i++;
        buf[c159 + 2] = i;
        buf[c159 + 3] = top;
      }
    } else if (c110 === 59) {
      {
        const c160 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c160] = 12;
        buf[c160 + 1] = i;
        i++;
        buf[c160 + 2] = i;
        buf[c160 + 3] = top;
      }
    } else if (c110 === 58) {
      {
        const c161 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c161] = 13;
        buf[c161 + 1] = i;
        i++;
        buf[c161 + 2] = i;
        buf[c161 + 3] = top;
      }
    } else if (c110 === 44) {
      {
        const c162 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c162] = 14;
        buf[c162 + 1] = i;
        i++;
        buf[c162 + 2] = i;
        buf[c162 + 3] = top;
      }
    } else if (c110 >= 0 && c110 < 128 && T17[c110] === 1) {
      if (!e_0()) return false;
    } else if (c110 >= 0 && c110 < 128 && T27[c110] === 1) {
      {
        const c164 = i;
        let c165 = i;
        const c166 = n;
        const c167 = s;
        const c168 = c165 + 16 < c166 ? c165 + 16 : c166;
        while (c165 < c168) {
          const c163 = c167.charCodeAt(c165);
          if (!(c163 >= 0 && c163 < 128 && T27[c163] === 1)) break;
          c165++;
        }
        if (c165 === c168 && c165 < c166) {
          if (c166 !== c167.length) {
            while (c165 < c166) {
              const c163 = c167.charCodeAt(c165);
              if (!(c163 >= 0 && c163 < 128 && T27[c163] === 1)) break;
              c165++;
            }
          } else {
            R3.lastIndex = c165;
            c165 = R3.test(c167) ? R3.lastIndex - 1 : c166;
          }
        }
        i = c165;
        if (i === c164) return fail("a character");
      }
    } else return fail(`"U", "u", "\\\\", "/", "\\"", "'", a space, "@", "#", a name start, an opener, a closer, ";", ":", ",", a digit or a character`);
  }
  return true;
}
function e_0() {
  {
    const c67 = i < n ? s.charCodeAt(i) : -1;
    if (!(c67 >= 0 && c67 < 128 && T17[c67] === 1)) return fail("a digit");
    i++;
  }
  {
    let c70 = i;
    const c71 = n;
    const c72 = s;
    const c73 = c70 + 16 < c71 ? c70 + 16 : c71;
    while (c70 < c73) {
      const c68 = c72.charCodeAt(c70);
      if (!(c68 >= 0 && c68 < 128 && T18[c68] === 1)) break;
      c70++;
    }
    if (c70 === c73 && c70 < c71) {
      if (c71 !== c72.length) {
        while (c70 < c71) {
          const c68 = c72.charCodeAt(c70);
          if (!(c68 >= 0 && c68 < 128 && T18[c68] === 1)) break;
          c70++;
        }
      } else {
        R0.lastIndex = c70;
        c70 = R0.test(c72) ? R0.lastIndex - 1 : c71;
      }
    }
    i = c70;
  }
  {
    const c74 = i < n ? s.charCodeAt(i) : -1;
    if (c74 >= 0 && c74 < 128 && T15[c74] === 1 || c74 >= 128 && c74 <= 65535) {
      {
        const c75 = c74;
        if (c75 === 92) {
          if (!r_escape()) return false;
        } else if (c75 >= 0 && c75 < 128 && T16[c75] === 1 || c75 >= 128 && c75 <= 65535) {
          i++;
        } else return fail('"\\\\" or a name start');
      }
      if (!r_wideName()) return false;
    }
  }
  return true;
}
function t_0() {
  const i0 = i;
  const n0 = n;
  const top0 = top;
  const d0 = depth;
  const e0 = err;
  n = Math.min(n0, i0 + 32);
  const ok = b_0();
  n = n0;
  if (ok && err === e0) {
    const c31 = i < n ? s.charCodeAt(i) : -1;
    if (c31 < 0 || c31 >= 0) {
      if (halted) n = i;
      return true;
    }
  }
  halted = false;
  i = i0;
  top = top0;
  depth = d0;
  err = e0;
  return false;
}
function b_0() {
  {
    const c32 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c32] = 1;
    buf[c32 + 1] = i;
    {
      const c33 = i < n ? s.charCodeAt(i) : -1;
      if (c33 === 85 || c33 === 117) {
        i++;
      } else if (c33 === 92) {
        i++;
        {
          const c34 = i < n ? s.charCodeAt(i) : -1;
          if (c34 === 85 || c34 === 117) {
            i++;
          } else if (c34 >= 0 && c34 < 128 && T13[c34] === 1) {
            {
              const c35 = c34;
              if (c35 === 48) {
                i++;
                {
                  const c36 = i < n ? s.charCodeAt(i) : -1;
                  if (c36 === 48) {
                    i++;
                    {
                      const c37 = i < n ? s.charCodeAt(i) : -1;
                      if (c37 === 48) {
                        i++;
                        {
                          const c38 = i < n ? s.charCodeAt(i) : -1;
                          if (c38 === 48) {
                            i++;
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
            {
              const c39 = i < n ? s.charCodeAt(i) : -1;
              if (!(c39 === 53 || c39 === 55)) return fail('"5", "7"');
              i++;
            }
            {
              const c40 = i < n ? s.charCodeAt(i) : -1;
              if (!(c40 === 53)) return fail('"5"');
              i++;
            }
            {
              const c41 = i < n ? s.charCodeAt(i) : -1;
              if (c41 >= 0 && c41 < 128 && T2[c41] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"U", "u", "0" or "5", "7"');
        }
      } else return fail('"U", "u" or "\\\\"');
    }
    {
      const c42 = i < n ? s.charCodeAt(i) : -1;
      if (c42 === 82 || c42 === 114) {
        i++;
      } else if (c42 === 92) {
        i++;
        {
          const c43 = i < n ? s.charCodeAt(i) : -1;
          if (c43 === 82 || c43 === 114) {
            i++;
          } else if (c43 >= 0 && c43 < 128 && T13[c43] === 1) {
            {
              const c44 = c43;
              if (c44 === 48) {
                i++;
                {
                  const c45 = i < n ? s.charCodeAt(i) : -1;
                  if (c45 === 48) {
                    i++;
                    {
                      const c46 = i < n ? s.charCodeAt(i) : -1;
                      if (c46 === 48) {
                        i++;
                        {
                          const c47 = i < n ? s.charCodeAt(i) : -1;
                          if (c47 === 48) {
                            i++;
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
            {
              const c48 = i < n ? s.charCodeAt(i) : -1;
              if (!(c48 === 53 || c48 === 55)) return fail('"5", "7"');
              i++;
            }
            {
              const c49 = i < n ? s.charCodeAt(i) : -1;
              if (!(c49 === 50)) return fail('"2"');
              i++;
            }
            {
              const c50 = i < n ? s.charCodeAt(i) : -1;
              if (c50 >= 0 && c50 < 128 && T2[c50] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"R", "r", "0" or "5", "7"');
        }
      } else return fail('"R", "r" or "\\\\"');
    }
    {
      const c51 = i < n ? s.charCodeAt(i) : -1;
      if (c51 === 76 || c51 === 108) {
        i++;
      } else if (c51 === 92) {
        i++;
        {
          const c52 = i < n ? s.charCodeAt(i) : -1;
          if (c52 === 76 || c52 === 108) {
            i++;
          } else if (c52 >= 0 && c52 < 128 && T14[c52] === 1) {
            {
              const c53 = c52;
              if (c53 === 48) {
                i++;
                {
                  const c54 = i < n ? s.charCodeAt(i) : -1;
                  if (c54 === 48) {
                    i++;
                    {
                      const c55 = i < n ? s.charCodeAt(i) : -1;
                      if (c55 === 48) {
                        i++;
                        {
                          const c56 = i < n ? s.charCodeAt(i) : -1;
                          if (c56 === 48) {
                            i++;
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
            {
              const c57 = i < n ? s.charCodeAt(i) : -1;
              if (!(c57 === 52 || c57 === 54)) return fail('"4", "6"');
              i++;
            }
            {
              const c58 = i < n ? s.charCodeAt(i) : -1;
              if (!(c58 === 67 || c58 === 99)) return fail('"C", "c"');
              i++;
            }
            {
              const c59 = i < n ? s.charCodeAt(i) : -1;
              if (c59 >= 0 && c59 < 128 && T2[c59] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"L", "l", "0" or "4", "6"');
        }
      } else return fail('"L", "l" or "\\\\"');
    }
    if ((i < n ? s.charCodeAt(i) : -1) !== 40) return fail('"("');
    i++;
    buf[c32 + 2] = i;
    buf[c32 + 3] = top;
    halted = true;
    n = i;
  }
  return true;
}
function t_1() {
  const i0 = i;
  const n0 = n;
  const top0 = top;
  const d0 = depth;
  const e0 = err;
  n = Math.min(n0, i0 + 32);
  const ok = b_1();
  n = n0;
  if (ok && err === e0) {
    const c111 = i < n ? s.charCodeAt(i) : -1;
    if (c111 < 0 || c111 >= 0) {
      if (halted) n = i;
      return true;
    }
  }
  halted = false;
  i = i0;
  top = top0;
  depth = d0;
  err = e0;
  return false;
}
function b_1() {
  {
    const c112 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c112] = 1;
    buf[c112 + 1] = i;
    {
      const c113 = i < n ? s.charCodeAt(i) : -1;
      if (c113 === 85 || c113 === 117) {
        i++;
      } else if (c113 === 92) {
        i++;
        {
          const c114 = i < n ? s.charCodeAt(i) : -1;
          if (c114 === 85 || c114 === 117) {
            i++;
          } else if (c114 >= 0 && c114 < 128 && T13[c114] === 1) {
            {
              const c115 = c114;
              if (c115 === 48) {
                i++;
                {
                  const c116 = i < n ? s.charCodeAt(i) : -1;
                  if (c116 === 48) {
                    i++;
                    {
                      const c117 = i < n ? s.charCodeAt(i) : -1;
                      if (c117 === 48) {
                        i++;
                        {
                          const c118 = i < n ? s.charCodeAt(i) : -1;
                          if (c118 === 48) {
                            i++;
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
            {
              const c119 = i < n ? s.charCodeAt(i) : -1;
              if (!(c119 === 53 || c119 === 55)) return fail('"5", "7"');
              i++;
            }
            {
              const c120 = i < n ? s.charCodeAt(i) : -1;
              if (!(c120 === 53)) return fail('"5"');
              i++;
            }
            {
              const c121 = i < n ? s.charCodeAt(i) : -1;
              if (c121 >= 0 && c121 < 128 && T2[c121] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"U", "u", "0" or "5", "7"');
        }
      } else return fail('"U", "u" or "\\\\"');
    }
    {
      const c122 = i < n ? s.charCodeAt(i) : -1;
      if (c122 === 82 || c122 === 114) {
        i++;
      } else if (c122 === 92) {
        i++;
        {
          const c123 = i < n ? s.charCodeAt(i) : -1;
          if (c123 === 82 || c123 === 114) {
            i++;
          } else if (c123 >= 0 && c123 < 128 && T13[c123] === 1) {
            {
              const c124 = c123;
              if (c124 === 48) {
                i++;
                {
                  const c125 = i < n ? s.charCodeAt(i) : -1;
                  if (c125 === 48) {
                    i++;
                    {
                      const c126 = i < n ? s.charCodeAt(i) : -1;
                      if (c126 === 48) {
                        i++;
                        {
                          const c127 = i < n ? s.charCodeAt(i) : -1;
                          if (c127 === 48) {
                            i++;
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
            {
              const c128 = i < n ? s.charCodeAt(i) : -1;
              if (!(c128 === 53 || c128 === 55)) return fail('"5", "7"');
              i++;
            }
            {
              const c129 = i < n ? s.charCodeAt(i) : -1;
              if (!(c129 === 50)) return fail('"2"');
              i++;
            }
            {
              const c130 = i < n ? s.charCodeAt(i) : -1;
              if (c130 >= 0 && c130 < 128 && T2[c130] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"R", "r", "0" or "5", "7"');
        }
      } else return fail('"R", "r" or "\\\\"');
    }
    {
      const c131 = i < n ? s.charCodeAt(i) : -1;
      if (c131 === 76 || c131 === 108) {
        i++;
      } else if (c131 === 92) {
        i++;
        {
          const c132 = i < n ? s.charCodeAt(i) : -1;
          if (c132 === 76 || c132 === 108) {
            i++;
          } else if (c132 >= 0 && c132 < 128 && T14[c132] === 1) {
            {
              const c133 = c132;
              if (c133 === 48) {
                i++;
                {
                  const c134 = i < n ? s.charCodeAt(i) : -1;
                  if (c134 === 48) {
                    i++;
                    {
                      const c135 = i < n ? s.charCodeAt(i) : -1;
                      if (c135 === 48) {
                        i++;
                        {
                          const c136 = i < n ? s.charCodeAt(i) : -1;
                          if (c136 === 48) {
                            i++;
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
            {
              const c137 = i < n ? s.charCodeAt(i) : -1;
              if (!(c137 === 52 || c137 === 54)) return fail('"4", "6"');
              i++;
            }
            {
              const c138 = i < n ? s.charCodeAt(i) : -1;
              if (!(c138 === 67 || c138 === 99)) return fail('"C", "c"');
              i++;
            }
            {
              const c139 = i < n ? s.charCodeAt(i) : -1;
              if (c139 >= 0 && c139 < 128 && T2[c139] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"L", "l", "0" or "4", "6"');
        }
      } else return fail('"L", "l" or "\\\\"');
    }
    if ((i < n ? s.charCodeAt(i) : -1) !== 40) return fail('"("');
    i++;
    buf[c112 + 2] = i;
    buf[c112 + 3] = top;
    halted = true;
    n = i;
  }
  return true;
}
const RULES = { "wsUnit": r_wsUnit, "hexEscape": r_hexEscape, "wideName": r_wideName, "escape": r_escape, "stringDq": r_stringDq, "stringSq": r_stringSq, "top": r_top, "token": r_token, "urlBody": r_urlBody, "sheet": r_sheet, "sheetToken": r_sheetToken };
const OK = { ok: true, tree: { buf, top: 0, kinds: KINDS, end: 0 } };
function parse(input, rule = "top", from = 0) {
  let start = r_top;
  if (rule !== "top") {
    const named = Object.hasOwn(RULES, rule) ? RULES[rule] : void 0;
    if (!named) throw new Error('segno: no rule "' + rule + '"');
    start = named;
  }
  if (input !== s) {
    uf_0 = 2147483647;
  }
  s = input;
  n = s.length;
  if (!(from >= 0 && from <= n && Number.isInteger(from))) throw new Error("segno: from must be a whole number from 0 to " + n + ", not " + from);
  i = from;
  halted = false;
  depth = 0;
  err = null;
  top = 0;
  if (buf.length > 65536) {
    buf = new Int32Array(256);
    OK.tree.buf = buf;
  }
  const ok = start();
  if (ok && i < n) fail("end of input");
  const e = err;
  if (!ok || e) return { ok: false, error: e ?? { at: i, expected: "a valid input", found: null } };
  OK.tree.buf = buf;
  OK.tree.top = top;
  OK.tree.end = n;
  return OK;
}

module.exports = { parse };
