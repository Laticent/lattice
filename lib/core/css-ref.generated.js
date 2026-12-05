// biome-ignore-all lint/suspicious/noControlCharactersInRegex: a generated character class; control characters are input like any other
// A CommonJS copy of docs/src/lib/segno-languages/css/parser.generated.ts (@laticent/segno-languages/css), written by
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
const T18 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
const T19 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0]);
const T20 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1]);
const T21 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T22 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T23 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T24 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T25 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T26 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1]);
const R0 = /[\u0000-\u002f\u003a-\uffff]/g;
const R1 = /[\u0022-\u0023\u0027-\u0029\u002d\u002f-\u0039\u003c\u0040-\u005d\u005f\u0061-\u007b\u007d\u0080-\uffff]/g;
const R2 = /[\u0000-\u0008\u000b\u000e-\u001f\u0021-\uffff]/g;
const R3 = /[\u0009-\u000a\u000c-\u000d\u0020\u0022-\u0023\u0027-\u0029\u002c-\u002d\u002f-\u003c\u0040-\u005d\u005f\u0061-\u007b\u007d\u0080-\uffff]/g;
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
    } else if (c30 === 35) {
      i++;
      if (!r_wideName()) return false;
    } else if (c30 >= 0 && c30 < 128 && T17[c30] === 1) {
      if (!e_0()) return false;
    } else if (c30 === 60) {
      {
        const c78 = c30;
        if (c78 === 60 && t_1()) {
        } else if (c78 === 60) {
          i++;
        } else return fail('"<!--" or "<"');
      }
    } else if (c30 >= 0 && c30 < 128 && T18[c30] === 1) {
      {
        const c79 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c79] = 3;
        buf[c79 + 1] = i;
        i++;
        buf[c79 + 2] = i;
        buf[c79 + 3] = top;
      }
    } else if (c30 >= 0 && c30 < 128 && T19[c30] === 1) {
      {
        const c80 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c80] = 4;
        buf[c80 + 1] = i;
        i++;
        buf[c80 + 2] = i;
        buf[c80 + 3] = top;
      }
    } else if (c30 >= 0 && c30 < 128 && T20[c30] === 1) {
      {
        const c82 = i;
        let c83 = i;
        const c84 = n;
        const c85 = s;
        const c86 = c83 + 16 < c84 ? c83 + 16 : c84;
        while (c83 < c86) {
          const c81 = c85.charCodeAt(c83);
          if (!(c81 >= 0 && c81 < 128 && T20[c81] === 1)) break;
          c83++;
        }
        if (c83 === c86 && c83 < c84) {
          if (c84 !== c85.length) {
            while (c83 < c84) {
              const c81 = c85.charCodeAt(c83);
              if (!(c81 >= 0 && c81 < 128 && T20[c81] === 1)) break;
              c83++;
            }
          } else {
            R1.lastIndex = c83;
            c83 = R1.test(c85) ? R1.lastIndex - 1 : c84;
          }
        }
        i = c83;
        if (i === c82) return fail("a character");
      }
    } else return fail(`"U", "u", "\\\\", "/", "\\"", "'", "@", a name start, "#", a digit, "<!--", "<", an opener, a closer or a character`);
  }
  return true;
}
function r_urlBody() {
  {
    const c87 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c87] = 5;
    buf[c87 + 1] = i;
    {
      let c90 = i;
      const c91 = n;
      const c92 = s;
      const c93 = c90 + 16 < c91 ? c90 + 16 : c91;
      while (c90 < c93) {
        const c88 = c92.charCodeAt(c90);
        if (!(c88 >= 0 && c88 < 128 && T2[c88] === 1)) break;
        c90++;
      }
      if (c90 === c93 && c90 < c91) {
        if (c91 !== c92.length) {
          while (c90 < c91) {
            const c88 = c92.charCodeAt(c90);
            if (!(c88 >= 0 && c88 < 128 && T2[c88] === 1)) break;
            c90++;
          }
        } else {
          R2.lastIndex = c90;
          c90 = R2.test(c92) ? R2.lastIndex - 1 : c91;
        }
      }
      i = c90;
    }
    {
      const c94 = i < n ? s.charCodeAt(i) : -1;
      if (c94 === 34 || c94 === 39) {
        {
          const c95 = c94;
          if (c95 === 34) {
            if (!r_stringDq()) return false;
          } else if (c95 === 39) {
            if (!r_stringSq()) return false;
          } else return fail(`"\\"" or "'"`);
        }
        {
          let c98 = i;
          const c99 = n;
          const c100 = s;
          const c101 = c98 + 16 < c99 ? c98 + 16 : c99;
          while (c98 < c101) {
            const c96 = c100.charCodeAt(c98);
            if (!(c96 >= 0 && c96 < 128 && T2[c96] === 1)) break;
            c98++;
          }
          if (c98 === c101 && c98 < c99) {
            if (c99 !== c100.length) {
              while (c98 < c99) {
                const c96 = c100.charCodeAt(c98);
                if (!(c96 >= 0 && c96 < 128 && T2[c96] === 1)) break;
                c98++;
              }
            } else {
              R2.lastIndex = c98;
              c98 = R2.test(c100) ? R2.lastIndex - 1 : c99;
            }
          }
          i = c98;
        }
        {
          const c102 = i < n ? s.charCodeAt(i) : -1;
          if (c102 === 41) {
            {
              const c103 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c103] = 6;
              buf[c103 + 1] = i;
              i++;
              buf[c103 + 2] = i;
              buf[c103 + 3] = top;
            }
          }
        }
      } else if (c94 >= 0 && c94 < 128 && T21[c94] === 1 || c94 >= 128 && c94 <= 65535) {
        {
          const c104 = top;
          if (top + 4 > buf.length) grow();
          top += 4;
          buf[c104] = 7;
          buf[c104 + 1] = i;
          {
            const c105 = c94;
            if (c105 >= 0 && c105 < 128 && T22[c105] === 1 || c105 >= 128 && c105 <= 65535) {
              {
                const c106 = c105;
                if (c106 === 92) {
                  if (!r_escape()) return false;
                } else if (c106 >= 0 && c106 < 128 && T23[c106] === 1 || c106 >= 128 && c106 <= 65535) {
                  i++;
                } else return fail('"\\\\" or a character');
              }
              for (let c107 = i < n ? s.charCodeAt(i) : -1; c107 >= 0 && c107 < 128 && T25[c107] === 1 || c107 >= 128 && c107 <= 65535; c107 = i < n ? s.charCodeAt(i) : -1) {
                {
                  const c108 = c107;
                  if (c108 === 92) {
                    if (!r_escape()) return false;
                  } else if (c108 >= 0 && c108 < 128 && T24[c108] === 1 || c108 >= 128 && c108 <= 65535) {
                    i++;
                  } else return fail('"\\\\" or a character');
                }
              }
              {
                const c109 = i < n ? s.charCodeAt(i) : -1;
                if (c109 === 41) {
                  {
                    const c110 = top;
                    if (top + 4 > buf.length) grow();
                    top += 4;
                    buf[c110] = 6;
                    buf[c110 + 1] = i;
                    i++;
                    buf[c110 + 2] = i;
                    buf[c110 + 3] = top;
                  }
                }
              }
            } else if (c105 === 41) {
              {
                const c111 = top;
                if (top + 4 > buf.length) grow();
                top += 4;
                buf[c111] = 6;
                buf[c111 + 1] = i;
                i++;
                buf[c111 + 2] = i;
                buf[c111 + 3] = top;
              }
            } else return fail('"\\\\", a character or ")"');
          }
          buf[c104 + 2] = i;
          buf[c104 + 3] = top;
        }
      } else {
      }
    }
    buf[c87 + 2] = i;
    buf[c87 + 3] = top;
    halted = true;
    n = i;
  }
  return true;
}
function r_sheet() {
  for (let c112 = i < n ? s.charCodeAt(i) : -1; c112 >= 0; c112 = i < n ? s.charCodeAt(i) : -1) {
    if (!r_sheetToken()) return false;
  }
  return true;
}
function r_sheetToken() {
  {
    const c113 = i < n ? s.charCodeAt(i) : -1;
    if (c113 >= 0 && c113 < 128 && T12[c113] === 1 && t_2()) {
    } else if (c113 === 47) {
      {
        const c143 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c143] = 8;
        buf[c143 + 1] = i;
        i++;
        {
          const c144 = i < n ? s.charCodeAt(i) : -1;
          if (c144 === 42) {
            i++;
            {
              const c145 = ux_0(i);
              if (c145 >= 0 && c145 + 2 <= n) i = c145 + 2;
              else {
                i = n;
              }
            }
          }
        }
        buf[c143 + 2] = i;
        buf[c143 + 3] = top;
      }
    } else if (c113 === 34) {
      if (!r_stringDq()) return false;
    } else if (c113 === 39) {
      if (!r_stringSq()) return false;
    } else if (c113 >= 0 && c113 < 128 && T2[c113] === 1) {
      {
        const c146 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c146] = 9;
        buf[c146 + 1] = i;
        {
          const c148 = i;
          let c149 = i;
          const c150 = n;
          const c151 = s;
          const c152 = c149 + 16 < c150 ? c149 + 16 : c150;
          while (c149 < c152) {
            const c147 = c151.charCodeAt(c149);
            if (!(c147 >= 0 && c147 < 128 && T2[c147] === 1)) break;
            c149++;
          }
          if (c149 === c152 && c149 < c150) {
            if (c150 !== c151.length) {
              while (c149 < c150) {
                const c147 = c151.charCodeAt(c149);
                if (!(c147 >= 0 && c147 < 128 && T2[c147] === 1)) break;
                c149++;
              }
            } else {
              R2.lastIndex = c149;
              c149 = R2.test(c151) ? R2.lastIndex - 1 : c150;
            }
          }
          i = c149;
          if (i === c148) return fail("a space");
        }
        buf[c146 + 2] = i;
        buf[c146 + 3] = top;
      }
    } else if (c113 === 64) {
      {
        const c153 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c153] = 2;
        buf[c153 + 1] = i;
        i++;
        {
          const c154 = i < n ? s.charCodeAt(i) : -1;
          if (c154 >= 0 && c154 < 128 && T15[c154] === 1 || c154 >= 128 && c154 <= 65535) {
            {
              const c155 = c154;
              if (c155 === 92) {
                if (!r_escape()) return false;
              } else if (c155 >= 0 && c155 < 128 && T16[c155] === 1 || c155 >= 128 && c155 <= 65535) {
                i++;
              } else return fail('"\\\\" or a name start');
            }
            if (!r_wideName()) return false;
          }
        }
        buf[c153 + 2] = i;
        buf[c153 + 3] = top;
      }
    } else if (c113 === 35) {
      {
        const c156 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c156] = 10;
        buf[c156 + 1] = i;
        i++;
        if (!r_wideName()) return false;
        buf[c156 + 2] = i;
        buf[c156 + 3] = top;
      }
    } else if (c113 >= 0 && c113 < 128 && T15[c113] === 1 || c113 >= 128 && c113 <= 65535) {
      {
        const c157 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c157] = 11;
        buf[c157 + 1] = i;
        {
          const c158 = c113;
          if (c158 === 92) {
            if (!r_escape()) return false;
          } else if (c158 >= 0 && c158 < 128 && T16[c158] === 1 || c158 >= 128 && c158 <= 65535) {
            i++;
          } else return fail('"\\\\" or a name start');
        }
        if (!r_wideName()) return false;
        buf[c157 + 2] = i;
        buf[c157 + 3] = top;
      }
      {
        const c159 = i < n ? s.charCodeAt(i) : -1;
        if (c159 === 40) {
          {
            const c160 = top;
            if (top + 4 > buf.length) grow();
            top += 4;
            buf[c160] = 3;
            buf[c160 + 1] = i;
            i++;
            buf[c160 + 2] = i;
            buf[c160 + 3] = top;
          }
        }
      }
    } else if (c113 >= 0 && c113 < 128 && T18[c113] === 1) {
      {
        const c161 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c161] = 3;
        buf[c161 + 1] = i;
        i++;
        buf[c161 + 2] = i;
        buf[c161 + 3] = top;
      }
    } else if (c113 >= 0 && c113 < 128 && T19[c113] === 1) {
      {
        const c162 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c162] = 4;
        buf[c162 + 1] = i;
        i++;
        buf[c162 + 2] = i;
        buf[c162 + 3] = top;
      }
    } else if (c113 === 59) {
      {
        const c163 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c163] = 12;
        buf[c163 + 1] = i;
        i++;
        buf[c163 + 2] = i;
        buf[c163 + 3] = top;
      }
    } else if (c113 === 58) {
      {
        const c164 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c164] = 13;
        buf[c164 + 1] = i;
        i++;
        buf[c164 + 2] = i;
        buf[c164 + 3] = top;
      }
    } else if (c113 === 44) {
      {
        const c165 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c165] = 14;
        buf[c165 + 1] = i;
        i++;
        buf[c165 + 2] = i;
        buf[c165 + 3] = top;
      }
    } else if (c113 >= 0 && c113 < 128 && T17[c113] === 1) {
      if (!e_0()) return false;
    } else if (c113 === 60) {
      {
        const c166 = c113;
        if (c166 === 60 && t_1()) {
        } else if (c166 === 60) {
          i++;
        } else return fail('"<!--" or "<"');
      }
    } else if (c113 >= 0 && c113 < 128 && T26[c113] === 1) {
      {
        const c168 = i;
        let c169 = i;
        const c170 = n;
        const c171 = s;
        const c172 = c169 + 16 < c170 ? c169 + 16 : c170;
        while (c169 < c172) {
          const c167 = c171.charCodeAt(c169);
          if (!(c167 >= 0 && c167 < 128 && T26[c167] === 1)) break;
          c169++;
        }
        if (c169 === c172 && c169 < c170) {
          if (c170 !== c171.length) {
            while (c169 < c170) {
              const c167 = c171.charCodeAt(c169);
              if (!(c167 >= 0 && c167 < 128 && T26[c167] === 1)) break;
              c169++;
            }
          } else {
            R3.lastIndex = c169;
            c169 = R3.test(c171) ? R3.lastIndex - 1 : c170;
          }
        }
        i = c169;
        if (i === c168) return fail("a character");
      }
    } else return fail(`"U", "u", "\\\\", "/", "\\"", "'", a space, "@", "#", a name start, an opener, a closer, ";", ":", ",", a digit, "<!--", "<" or a character`);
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
      if (!(c68 >= 0 && c68 < 128 && T17[c68] === 1)) break;
      c70++;
    }
    if (c70 === c73 && c70 < c71) {
      if (c71 !== c72.length) {
        while (c70 < c71) {
          const c68 = c72.charCodeAt(c70);
          if (!(c68 >= 0 && c68 < 128 && T17[c68] === 1)) break;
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
  n = Math.min(n0, i0 + 4);
  const ok = b_1();
  n = n0;
  if (ok && err === e0) {
    const c77 = i < n ? s.charCodeAt(i) : -1;
    if (c77 < 0 || c77 >= 0) {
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
  if (i + 4 > n || !s.startsWith("<!--", i)) return fail('"<!--"');
  i += 4;
  return true;
}
function t_2() {
  const i0 = i;
  const n0 = n;
  const top0 = top;
  const d0 = depth;
  const e0 = err;
  n = Math.min(n0, i0 + 32);
  const ok = b_2();
  n = n0;
  if (ok && err === e0) {
    const c114 = i < n ? s.charCodeAt(i) : -1;
    if (c114 < 0 || c114 >= 0) {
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
function b_2() {
  {
    const c115 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c115] = 1;
    buf[c115 + 1] = i;
    {
      const c116 = i < n ? s.charCodeAt(i) : -1;
      if (c116 === 85 || c116 === 117) {
        i++;
      } else if (c116 === 92) {
        i++;
        {
          const c117 = i < n ? s.charCodeAt(i) : -1;
          if (c117 === 85 || c117 === 117) {
            i++;
          } else if (c117 >= 0 && c117 < 128 && T13[c117] === 1) {
            {
              const c118 = c117;
              if (c118 === 48) {
                i++;
                {
                  const c119 = i < n ? s.charCodeAt(i) : -1;
                  if (c119 === 48) {
                    i++;
                    {
                      const c120 = i < n ? s.charCodeAt(i) : -1;
                      if (c120 === 48) {
                        i++;
                        {
                          const c121 = i < n ? s.charCodeAt(i) : -1;
                          if (c121 === 48) {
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
              const c122 = i < n ? s.charCodeAt(i) : -1;
              if (!(c122 === 53 || c122 === 55)) return fail('"5", "7"');
              i++;
            }
            {
              const c123 = i < n ? s.charCodeAt(i) : -1;
              if (!(c123 === 53)) return fail('"5"');
              i++;
            }
            {
              const c124 = i < n ? s.charCodeAt(i) : -1;
              if (c124 >= 0 && c124 < 128 && T2[c124] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"U", "u", "0" or "5", "7"');
        }
      } else return fail('"U", "u" or "\\\\"');
    }
    {
      const c125 = i < n ? s.charCodeAt(i) : -1;
      if (c125 === 82 || c125 === 114) {
        i++;
      } else if (c125 === 92) {
        i++;
        {
          const c126 = i < n ? s.charCodeAt(i) : -1;
          if (c126 === 82 || c126 === 114) {
            i++;
          } else if (c126 >= 0 && c126 < 128 && T13[c126] === 1) {
            {
              const c127 = c126;
              if (c127 === 48) {
                i++;
                {
                  const c128 = i < n ? s.charCodeAt(i) : -1;
                  if (c128 === 48) {
                    i++;
                    {
                      const c129 = i < n ? s.charCodeAt(i) : -1;
                      if (c129 === 48) {
                        i++;
                        {
                          const c130 = i < n ? s.charCodeAt(i) : -1;
                          if (c130 === 48) {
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
              const c131 = i < n ? s.charCodeAt(i) : -1;
              if (!(c131 === 53 || c131 === 55)) return fail('"5", "7"');
              i++;
            }
            {
              const c132 = i < n ? s.charCodeAt(i) : -1;
              if (!(c132 === 50)) return fail('"2"');
              i++;
            }
            {
              const c133 = i < n ? s.charCodeAt(i) : -1;
              if (c133 >= 0 && c133 < 128 && T2[c133] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"R", "r", "0" or "5", "7"');
        }
      } else return fail('"R", "r" or "\\\\"');
    }
    {
      const c134 = i < n ? s.charCodeAt(i) : -1;
      if (c134 === 76 || c134 === 108) {
        i++;
      } else if (c134 === 92) {
        i++;
        {
          const c135 = i < n ? s.charCodeAt(i) : -1;
          if (c135 === 76 || c135 === 108) {
            i++;
          } else if (c135 >= 0 && c135 < 128 && T14[c135] === 1) {
            {
              const c136 = c135;
              if (c136 === 48) {
                i++;
                {
                  const c137 = i < n ? s.charCodeAt(i) : -1;
                  if (c137 === 48) {
                    i++;
                    {
                      const c138 = i < n ? s.charCodeAt(i) : -1;
                      if (c138 === 48) {
                        i++;
                        {
                          const c139 = i < n ? s.charCodeAt(i) : -1;
                          if (c139 === 48) {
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
              const c140 = i < n ? s.charCodeAt(i) : -1;
              if (!(c140 === 52 || c140 === 54)) return fail('"4", "6"');
              i++;
            }
            {
              const c141 = i < n ? s.charCodeAt(i) : -1;
              if (!(c141 === 67 || c141 === 99)) return fail('"C", "c"');
              i++;
            }
            {
              const c142 = i < n ? s.charCodeAt(i) : -1;
              if (c142 >= 0 && c142 < 128 && T2[c142] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"L", "l", "0" or "4", "6"');
        }
      } else return fail('"L", "l" or "\\\\"');
    }
    if ((i < n ? s.charCodeAt(i) : -1) !== 40) return fail('"("');
    i++;
    buf[c115 + 2] = i;
    buf[c115 + 3] = top;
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
