// biome-ignore-all lint/suspicious/noControlCharactersInRegex: a generated character class; control characters are input like any other
// A CommonJS copy of docs/src/lib/segno-markdown/css/parser.generated.ts (@laticent/segno-languages/css), written by
// tools/build-segno-grammar.js: the source with its types stripped and its module lines rewritten. DO NOT EDIT —
// change the source and run `npm run segno-lib:build`. `cssRefSpans` in remote-ref.js reads its `top` entry, the tokenizer in css-tokens.js its `sheet` entry.
const T0 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T1 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T2 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T3 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T4 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T5 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T6 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T7 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T8 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T9 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T10 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T11 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T12 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T13 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
const T14 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
const T15 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
const T16 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
const T17 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
const T18 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0]);
const T19 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1]);
const T20 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T21 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T22 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T23 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T24 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T25 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1]);
const R0 = /[\u0022\u0027-\u0029\u002d\u002f\u0040-\u005d\u005f\u0061-\u007b\u007d]/g;
const R1 = /[\u0000-\u0008\u000b\u000e-\u001f\u0021-\uffff]/g;
const R2 = /[\u0009-\u000a\u000c-\u000d\u0020\u0022-\u0023\u0027-\u0029\u002c-\u002d\u002f\u003a-\u003b\u0040-\u005d\u005f\u0061-\u007b\u007d\u0080-\uffff]/g;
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
function r_escape() {
  if ((i < n ? s.charCodeAt(i) : -1) !== 92) return fail('"\\\\"');
  i++;
  {
    const c9 = i < n ? s.charCodeAt(i) : -1;
    if (c9 >= 0 && c9 < 128 && T3[c9] === 1 || c9 >= 128 && c9 <= 65535) {
      {
        const c10 = c9;
        if (c10 >= 0 && c10 < 128 && T1[c10] === 1) {
          if (!r_hexEscape()) return false;
        } else if (c10 >= 0 && c10 < 128 && T4[c10] === 1 || c10 >= 128 && c10 <= 65535) {
          i++;
        } else return fail("a hex digit or an escaped character");
      }
    }
  }
  return true;
}
function r_stringDq() {
  {
    const c11 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c11] = 0;
    buf[c11 + 1] = i;
    if ((i < n ? s.charCodeAt(i) : -1) !== 34) return fail('"\\""');
    i++;
    for (let c12 = i < n ? s.charCodeAt(i) : -1; c12 >= 0 && c12 < 128 && T7[c12] === 1 || c12 >= 128 && c12 <= 65535; c12 = i < n ? s.charCodeAt(i) : -1) {
      {
        const c13 = c12;
        if (c13 === 92) {
          i++;
          {
            const c14 = i < n ? s.charCodeAt(i) : -1;
            if (c14 >= 0) {
              {
                const c15 = c14;
                if (c15 >= 0 && c15 < 128 && T5[c15] === 1) {
                  {
                    const c16 = c15;
                    if (c16 === 13) {
                      i++;
                      {
                        const c17 = i < n ? s.charCodeAt(i) : -1;
                        if (c17 === 10) {
                          i++;
                        }
                      }
                    } else if (c16 === 10 || c16 === 12) {
                      i++;
                    } else return fail('"\\r" or a newline');
                  }
                } else if (c15 >= 0 && c15 < 128 && T1[c15] === 1) {
                  if (!r_hexEscape()) return false;
                } else if (c15 >= 0 && c15 < 128 && T4[c15] === 1 || c15 >= 128 && c15 <= 65535) {
                  i++;
                } else return fail('"\\r", a newline, a hex digit or an escaped character');
              }
            }
          }
        } else if (c13 >= 0 && c13 < 128 && T6[c13] === 1 || c13 >= 128 && c13 <= 65535) {
          i++;
        } else return fail('"\\\\" or a string character');
      }
    }
    {
      const c18 = i < n ? s.charCodeAt(i) : -1;
      if (c18 === 34) {
        i++;
      }
    }
    buf[c11 + 2] = i;
    buf[c11 + 3] = top;
  }
  return true;
}
function r_stringSq() {
  {
    const c19 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c19] = 0;
    buf[c19 + 1] = i;
    if ((i < n ? s.charCodeAt(i) : -1) !== 39) return fail(`"'"`);
    i++;
    for (let c20 = i < n ? s.charCodeAt(i) : -1; c20 >= 0 && c20 < 128 && T9[c20] === 1 || c20 >= 128 && c20 <= 65535; c20 = i < n ? s.charCodeAt(i) : -1) {
      {
        const c21 = c20;
        if (c21 === 92) {
          i++;
          {
            const c22 = i < n ? s.charCodeAt(i) : -1;
            if (c22 >= 0) {
              {
                const c23 = c22;
                if (c23 >= 0 && c23 < 128 && T5[c23] === 1) {
                  {
                    const c24 = c23;
                    if (c24 === 13) {
                      i++;
                      {
                        const c25 = i < n ? s.charCodeAt(i) : -1;
                        if (c25 === 10) {
                          i++;
                        }
                      }
                    } else if (c24 === 10 || c24 === 12) {
                      i++;
                    } else return fail('"\\r" or a newline');
                  }
                } else if (c23 >= 0 && c23 < 128 && T1[c23] === 1) {
                  if (!r_hexEscape()) return false;
                } else if (c23 >= 0 && c23 < 128 && T4[c23] === 1 || c23 >= 128 && c23 <= 65535) {
                  i++;
                } else return fail('"\\r", a newline, a hex digit or an escaped character');
              }
            }
          }
        } else if (c21 >= 0 && c21 < 128 && T8[c21] === 1 || c21 >= 128 && c21 <= 65535) {
          i++;
        } else return fail('"\\\\" or a string character');
      }
    }
    {
      const c26 = i < n ? s.charCodeAt(i) : -1;
      if (c26 === 39) {
        i++;
      }
    }
    buf[c19 + 2] = i;
    buf[c19 + 3] = top;
  }
  return true;
}
function r_top() {
  for (let c27 = i < n ? s.charCodeAt(i) : -1; c27 >= 0; c27 = i < n ? s.charCodeAt(i) : -1) {
    if (!r_token()) return false;
  }
  return true;
}
function r_token() {
  {
    const c28 = i < n ? s.charCodeAt(i) : -1;
    if (c28 >= 0 && c28 < 128 && T10[c28] === 1 && t_0()) {
    } else if (c28 === 47) {
      i++;
      {
        const c58 = i < n ? s.charCodeAt(i) : -1;
        if (c58 === 42) {
          i++;
          {
            const c59 = ux_0(i);
            if (c59 >= 0 && c59 + 2 <= n) i = c59 + 2;
            else {
              i = n;
            }
          }
        }
      }
    } else if (c28 === 34) {
      if (!r_stringDq()) return false;
    } else if (c28 === 39) {
      if (!r_stringSq()) return false;
    } else if (c28 === 64) {
      {
        const c60 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c60] = 2;
        buf[c60 + 1] = i;
        i++;
        for (let c63 = i < n ? s.charCodeAt(i) : -1; c63 >= 0 && c63 < 128 && T14[c63] === 1; c63 = i < n ? s.charCodeAt(i) : -1) {
          {
            const c64 = c63;
            if (c64 === 92) {
              if (!r_escape()) return false;
            } else if (c64 >= 0 && c64 < 128 && T13[c64] === 1) {
              i++;
            } else return fail('"\\\\" or a name character');
          }
        }
        buf[c60 + 2] = i;
        buf[c60 + 3] = top;
      }
    } else if (c28 >= 0 && c28 < 128 && T15[c28] === 1) {
      {
        const c65 = c28;
        if (c65 === 92) {
          if (!r_escape()) return false;
        } else if (c65 >= 0 && c65 < 128 && T16[c65] === 1) {
          i++;
        } else return fail('"\\\\" or a name start');
      }
      for (let c66 = i < n ? s.charCodeAt(i) : -1; c66 >= 0 && c66 < 128 && T14[c66] === 1; c66 = i < n ? s.charCodeAt(i) : -1) {
        {
          const c67 = c66;
          if (c67 === 92) {
            if (!r_escape()) return false;
          } else if (c67 >= 0 && c67 < 128 && T13[c67] === 1) {
            i++;
          } else return fail('"\\\\" or a name character');
        }
      }
      {
        const c68 = i < n ? s.charCodeAt(i) : -1;
        if (c68 === 40) {
          {
            const c69 = top;
            if (top + 4 > buf.length) grow();
            top += 4;
            buf[c69] = 3;
            buf[c69 + 1] = i;
            i++;
            buf[c69 + 2] = i;
            buf[c69 + 3] = top;
          }
        }
      }
    } else if (c28 >= 0 && c28 < 128 && T17[c28] === 1) {
      {
        const c70 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c70] = 3;
        buf[c70 + 1] = i;
        i++;
        buf[c70 + 2] = i;
        buf[c70 + 3] = top;
      }
    } else if (c28 >= 0 && c28 < 128 && T18[c28] === 1) {
      {
        const c71 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c71] = 4;
        buf[c71 + 1] = i;
        i++;
        buf[c71 + 2] = i;
        buf[c71 + 3] = top;
      }
    } else if (c28 >= 0 && c28 < 128 && T19[c28] === 1 || c28 >= 128 && c28 <= 65535) {
      {
        const c73 = i;
        let c74 = i;
        const c75 = n;
        const c76 = s;
        const c77 = c74 + 16 < c75 ? c74 + 16 : c75;
        while (c74 < c77) {
          const c72 = c76.charCodeAt(c74);
          if (!(c72 >= 0 && c72 < 128 && T19[c72] === 1 || c72 >= 128 && c72 <= 65535)) break;
          c74++;
        }
        if (c74 === c77 && c74 < c75) {
          if (c75 !== c76.length) {
            while (c74 < c75) {
              const c72 = c76.charCodeAt(c74);
              if (!(c72 >= 0 && c72 < 128 && T19[c72] === 1 || c72 >= 128 && c72 <= 65535)) break;
              c74++;
            }
          } else {
            R0.lastIndex = c74;
            c74 = R0.test(c76) ? R0.lastIndex - 1 : c75;
          }
        }
        i = c74;
        if (i === c73) return fail("a character");
      }
    } else return fail(`"U", "u", "\\\\", "/", "\\"", "'", "@", a name start, an opener, a closer or a character`);
  }
  return true;
}
function r_urlBody() {
  {
    const c78 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c78] = 5;
    buf[c78 + 1] = i;
    {
      let c81 = i;
      const c82 = n;
      const c83 = s;
      const c84 = c81 + 16 < c82 ? c81 + 16 : c82;
      while (c81 < c84) {
        const c79 = c83.charCodeAt(c81);
        if (!(c79 >= 0 && c79 < 128 && T2[c79] === 1)) break;
        c81++;
      }
      if (c81 === c84 && c81 < c82) {
        if (c82 !== c83.length) {
          while (c81 < c82) {
            const c79 = c83.charCodeAt(c81);
            if (!(c79 >= 0 && c79 < 128 && T2[c79] === 1)) break;
            c81++;
          }
        } else {
          R1.lastIndex = c81;
          c81 = R1.test(c83) ? R1.lastIndex - 1 : c82;
        }
      }
      i = c81;
    }
    {
      const c85 = i < n ? s.charCodeAt(i) : -1;
      if (c85 === 34 || c85 === 39) {
        {
          const c86 = c85;
          if (c86 === 34) {
            if (!r_stringDq()) return false;
          } else if (c86 === 39) {
            if (!r_stringSq()) return false;
          } else return fail(`"\\"" or "'"`);
        }
        {
          let c89 = i;
          const c90 = n;
          const c91 = s;
          const c92 = c89 + 16 < c90 ? c89 + 16 : c90;
          while (c89 < c92) {
            const c87 = c91.charCodeAt(c89);
            if (!(c87 >= 0 && c87 < 128 && T2[c87] === 1)) break;
            c89++;
          }
          if (c89 === c92 && c89 < c90) {
            if (c90 !== c91.length) {
              while (c89 < c90) {
                const c87 = c91.charCodeAt(c89);
                if (!(c87 >= 0 && c87 < 128 && T2[c87] === 1)) break;
                c89++;
              }
            } else {
              R1.lastIndex = c89;
              c89 = R1.test(c91) ? R1.lastIndex - 1 : c90;
            }
          }
          i = c89;
        }
        {
          const c93 = i < n ? s.charCodeAt(i) : -1;
          if (c93 === 41) {
            {
              const c94 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c94] = 6;
              buf[c94 + 1] = i;
              i++;
              buf[c94 + 2] = i;
              buf[c94 + 3] = top;
            }
          }
        }
      } else if (c85 >= 0 && c85 < 128 && T20[c85] === 1 || c85 >= 128 && c85 <= 65535) {
        {
          const c95 = top;
          if (top + 4 > buf.length) grow();
          top += 4;
          buf[c95] = 7;
          buf[c95 + 1] = i;
          {
            const c96 = c85;
            if (c96 >= 0 && c96 < 128 && T21[c96] === 1 || c96 >= 128 && c96 <= 65535) {
              {
                const c97 = c96;
                if (c97 === 92) {
                  if (!r_escape()) return false;
                } else if (c97 >= 0 && c97 < 128 && T22[c97] === 1 || c97 >= 128 && c97 <= 65535) {
                  i++;
                } else return fail('"\\\\" or a character');
              }
              for (let c98 = i < n ? s.charCodeAt(i) : -1; c98 >= 0 && c98 < 128 && T24[c98] === 1 || c98 >= 128 && c98 <= 65535; c98 = i < n ? s.charCodeAt(i) : -1) {
                {
                  const c99 = c98;
                  if (c99 === 92) {
                    if (!r_escape()) return false;
                  } else if (c99 >= 0 && c99 < 128 && T23[c99] === 1 || c99 >= 128 && c99 <= 65535) {
                    i++;
                  } else return fail('"\\\\" or a character');
                }
              }
              {
                const c100 = i < n ? s.charCodeAt(i) : -1;
                if (c100 === 41) {
                  {
                    const c101 = top;
                    if (top + 4 > buf.length) grow();
                    top += 4;
                    buf[c101] = 6;
                    buf[c101 + 1] = i;
                    i++;
                    buf[c101 + 2] = i;
                    buf[c101 + 3] = top;
                  }
                }
              }
            } else if (c96 === 41) {
              {
                const c102 = top;
                if (top + 4 > buf.length) grow();
                top += 4;
                buf[c102] = 6;
                buf[c102 + 1] = i;
                i++;
                buf[c102 + 2] = i;
                buf[c102 + 3] = top;
              }
            } else return fail('"\\\\", a character or ")"');
          }
          buf[c95 + 2] = i;
          buf[c95 + 3] = top;
        }
      } else {
      }
    }
    buf[c78 + 2] = i;
    buf[c78 + 3] = top;
    halted = true;
    n = i;
  }
  return true;
}
function r_wideName() {
  for (let c103 = i < n ? s.charCodeAt(i) : -1; c103 >= 0 && c103 < 128 && T14[c103] === 1 || c103 >= 128 && c103 <= 65535; c103 = i < n ? s.charCodeAt(i) : -1) {
    {
      const c104 = c103;
      if (c104 === 92) {
        if (!r_escape()) return false;
      } else if (c104 >= 0 && c104 < 128 && T13[c104] === 1 || c104 >= 128 && c104 <= 65535) {
        i++;
      } else return fail('"\\\\" or a name character');
    }
  }
  return true;
}
function r_sheet() {
  for (let c105 = i < n ? s.charCodeAt(i) : -1; c105 >= 0; c105 = i < n ? s.charCodeAt(i) : -1) {
    if (!r_sheetToken()) return false;
  }
  return true;
}
function r_sheetToken() {
  {
    const c106 = i < n ? s.charCodeAt(i) : -1;
    if (c106 >= 0 && c106 < 128 && T10[c106] === 1 && t_1()) {
    } else if (c106 === 47) {
      {
        const c136 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c136] = 8;
        buf[c136 + 1] = i;
        i++;
        {
          const c137 = i < n ? s.charCodeAt(i) : -1;
          if (c137 === 42) {
            i++;
            {
              const c138 = ux_0(i);
              if (c138 >= 0 && c138 + 2 <= n) i = c138 + 2;
              else {
                i = n;
              }
            }
          }
        }
        buf[c136 + 2] = i;
        buf[c136 + 3] = top;
      }
    } else if (c106 === 34) {
      if (!r_stringDq()) return false;
    } else if (c106 === 39) {
      if (!r_stringSq()) return false;
    } else if (c106 >= 0 && c106 < 128 && T2[c106] === 1) {
      {
        const c139 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c139] = 9;
        buf[c139 + 1] = i;
        {
          const c141 = i;
          let c142 = i;
          const c143 = n;
          const c144 = s;
          const c145 = c142 + 16 < c143 ? c142 + 16 : c143;
          while (c142 < c145) {
            const c140 = c144.charCodeAt(c142);
            if (!(c140 >= 0 && c140 < 128 && T2[c140] === 1)) break;
            c142++;
          }
          if (c142 === c145 && c142 < c143) {
            if (c143 !== c144.length) {
              while (c142 < c143) {
                const c140 = c144.charCodeAt(c142);
                if (!(c140 >= 0 && c140 < 128 && T2[c140] === 1)) break;
                c142++;
              }
            } else {
              R1.lastIndex = c142;
              c142 = R1.test(c144) ? R1.lastIndex - 1 : c143;
            }
          }
          i = c142;
          if (i === c141) return fail("a space");
        }
        buf[c139 + 2] = i;
        buf[c139 + 3] = top;
      }
    } else if (c106 === 64) {
      {
        const c146 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c146] = 2;
        buf[c146 + 1] = i;
        i++;
        {
          const c147 = i < n ? s.charCodeAt(i) : -1;
          if (c147 >= 0 && c147 < 128 && T15[c147] === 1 || c147 >= 128 && c147 <= 65535) {
            {
              const c149 = c147;
              if (c149 === 92) {
                if (!r_escape()) return false;
              } else if (c149 >= 0 && c149 < 128 && T16[c149] === 1 || c149 >= 128 && c149 <= 65535) {
                i++;
              } else return fail('"\\\\" or a name start');
            }
            if (!r_wideName()) return false;
          }
        }
        buf[c146 + 2] = i;
        buf[c146 + 3] = top;
      }
    } else if (c106 === 35) {
      {
        const c150 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c150] = 10;
        buf[c150 + 1] = i;
        i++;
        if (!r_wideName()) return false;
        buf[c150 + 2] = i;
        buf[c150 + 3] = top;
      }
    } else if (c106 >= 0 && c106 < 128 && T15[c106] === 1 || c106 >= 128 && c106 <= 65535) {
      {
        const c151 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c151] = 11;
        buf[c151 + 1] = i;
        {
          const c152 = c106;
          if (c152 === 92) {
            if (!r_escape()) return false;
          } else if (c152 >= 0 && c152 < 128 && T16[c152] === 1 || c152 >= 128 && c152 <= 65535) {
            i++;
          } else return fail('"\\\\" or a name start');
        }
        if (!r_wideName()) return false;
        buf[c151 + 2] = i;
        buf[c151 + 3] = top;
      }
      {
        const c153 = i < n ? s.charCodeAt(i) : -1;
        if (c153 === 40) {
          {
            const c154 = top;
            if (top + 4 > buf.length) grow();
            top += 4;
            buf[c154] = 3;
            buf[c154 + 1] = i;
            i++;
            buf[c154 + 2] = i;
            buf[c154 + 3] = top;
          }
        }
      }
    } else if (c106 >= 0 && c106 < 128 && T17[c106] === 1) {
      {
        const c155 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c155] = 3;
        buf[c155 + 1] = i;
        i++;
        buf[c155 + 2] = i;
        buf[c155 + 3] = top;
      }
    } else if (c106 >= 0 && c106 < 128 && T18[c106] === 1) {
      {
        const c156 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c156] = 4;
        buf[c156 + 1] = i;
        i++;
        buf[c156 + 2] = i;
        buf[c156 + 3] = top;
      }
    } else if (c106 === 59) {
      {
        const c157 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c157] = 12;
        buf[c157 + 1] = i;
        i++;
        buf[c157 + 2] = i;
        buf[c157 + 3] = top;
      }
    } else if (c106 === 58) {
      {
        const c158 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c158] = 13;
        buf[c158 + 1] = i;
        i++;
        buf[c158 + 2] = i;
        buf[c158 + 3] = top;
      }
    } else if (c106 === 44) {
      {
        const c159 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c159] = 14;
        buf[c159 + 1] = i;
        i++;
        buf[c159 + 2] = i;
        buf[c159 + 3] = top;
      }
    } else if (c106 >= 0 && c106 < 128 && T25[c106] === 1) {
      {
        const c161 = i;
        let c162 = i;
        const c163 = n;
        const c164 = s;
        const c165 = c162 + 16 < c163 ? c162 + 16 : c163;
        while (c162 < c165) {
          const c160 = c164.charCodeAt(c162);
          if (!(c160 >= 0 && c160 < 128 && T25[c160] === 1)) break;
          c162++;
        }
        if (c162 === c165 && c162 < c163) {
          if (c163 !== c164.length) {
            while (c162 < c163) {
              const c160 = c164.charCodeAt(c162);
              if (!(c160 >= 0 && c160 < 128 && T25[c160] === 1)) break;
              c162++;
            }
          } else {
            R2.lastIndex = c162;
            c162 = R2.test(c164) ? R2.lastIndex - 1 : c163;
          }
        }
        i = c162;
        if (i === c161) return fail("a character");
      }
    } else return fail(`"U", "u", "\\\\", "/", "\\"", "'", a space, "@", "#", a name start, an opener, a closer, ";", ":", "," or a character`);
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
    const c29 = i < n ? s.charCodeAt(i) : -1;
    if (c29 < 0 || c29 >= 0) {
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
    const c30 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c30] = 1;
    buf[c30 + 1] = i;
    {
      const c31 = i < n ? s.charCodeAt(i) : -1;
      if (c31 === 85 || c31 === 117) {
        i++;
      } else if (c31 === 92) {
        i++;
        {
          const c32 = i < n ? s.charCodeAt(i) : -1;
          if (c32 === 85 || c32 === 117) {
            i++;
          } else if (c32 >= 0 && c32 < 128 && T11[c32] === 1) {
            {
              const c33 = c32;
              if (c33 === 48) {
                i++;
                {
                  const c34 = i < n ? s.charCodeAt(i) : -1;
                  if (c34 === 48) {
                    i++;
                    {
                      const c35 = i < n ? s.charCodeAt(i) : -1;
                      if (c35 === 48) {
                        i++;
                        {
                          const c36 = i < n ? s.charCodeAt(i) : -1;
                          if (c36 === 48) {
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
              const c37 = i < n ? s.charCodeAt(i) : -1;
              if (!(c37 === 53 || c37 === 55)) return fail('"5", "7"');
              i++;
            }
            {
              const c38 = i < n ? s.charCodeAt(i) : -1;
              if (!(c38 === 53)) return fail('"5"');
              i++;
            }
            {
              const c39 = i < n ? s.charCodeAt(i) : -1;
              if (c39 >= 0 && c39 < 128 && T2[c39] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"U", "u", "0" or "5", "7"');
        }
      } else return fail('"U", "u" or "\\\\"');
    }
    {
      const c40 = i < n ? s.charCodeAt(i) : -1;
      if (c40 === 82 || c40 === 114) {
        i++;
      } else if (c40 === 92) {
        i++;
        {
          const c41 = i < n ? s.charCodeAt(i) : -1;
          if (c41 === 82 || c41 === 114) {
            i++;
          } else if (c41 >= 0 && c41 < 128 && T11[c41] === 1) {
            {
              const c42 = c41;
              if (c42 === 48) {
                i++;
                {
                  const c43 = i < n ? s.charCodeAt(i) : -1;
                  if (c43 === 48) {
                    i++;
                    {
                      const c44 = i < n ? s.charCodeAt(i) : -1;
                      if (c44 === 48) {
                        i++;
                        {
                          const c45 = i < n ? s.charCodeAt(i) : -1;
                          if (c45 === 48) {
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
              const c46 = i < n ? s.charCodeAt(i) : -1;
              if (!(c46 === 53 || c46 === 55)) return fail('"5", "7"');
              i++;
            }
            {
              const c47 = i < n ? s.charCodeAt(i) : -1;
              if (!(c47 === 50)) return fail('"2"');
              i++;
            }
            {
              const c48 = i < n ? s.charCodeAt(i) : -1;
              if (c48 >= 0 && c48 < 128 && T2[c48] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"R", "r", "0" or "5", "7"');
        }
      } else return fail('"R", "r" or "\\\\"');
    }
    {
      const c49 = i < n ? s.charCodeAt(i) : -1;
      if (c49 === 76 || c49 === 108) {
        i++;
      } else if (c49 === 92) {
        i++;
        {
          const c50 = i < n ? s.charCodeAt(i) : -1;
          if (c50 === 76 || c50 === 108) {
            i++;
          } else if (c50 >= 0 && c50 < 128 && T12[c50] === 1) {
            {
              const c51 = c50;
              if (c51 === 48) {
                i++;
                {
                  const c52 = i < n ? s.charCodeAt(i) : -1;
                  if (c52 === 48) {
                    i++;
                    {
                      const c53 = i < n ? s.charCodeAt(i) : -1;
                      if (c53 === 48) {
                        i++;
                        {
                          const c54 = i < n ? s.charCodeAt(i) : -1;
                          if (c54 === 48) {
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
              const c55 = i < n ? s.charCodeAt(i) : -1;
              if (!(c55 === 52 || c55 === 54)) return fail('"4", "6"');
              i++;
            }
            {
              const c56 = i < n ? s.charCodeAt(i) : -1;
              if (!(c56 === 67 || c56 === 99)) return fail('"C", "c"');
              i++;
            }
            {
              const c57 = i < n ? s.charCodeAt(i) : -1;
              if (c57 >= 0 && c57 < 128 && T2[c57] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"L", "l", "0" or "4", "6"');
        }
      } else return fail('"L", "l" or "\\\\"');
    }
    if ((i < n ? s.charCodeAt(i) : -1) !== 40) return fail('"("');
    i++;
    buf[c30 + 2] = i;
    buf[c30 + 3] = top;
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
    const c107 = i < n ? s.charCodeAt(i) : -1;
    if (c107 < 0 || c107 >= 0) {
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
    const c108 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c108] = 1;
    buf[c108 + 1] = i;
    {
      const c109 = i < n ? s.charCodeAt(i) : -1;
      if (c109 === 85 || c109 === 117) {
        i++;
      } else if (c109 === 92) {
        i++;
        {
          const c110 = i < n ? s.charCodeAt(i) : -1;
          if (c110 === 85 || c110 === 117) {
            i++;
          } else if (c110 >= 0 && c110 < 128 && T11[c110] === 1) {
            {
              const c111 = c110;
              if (c111 === 48) {
                i++;
                {
                  const c112 = i < n ? s.charCodeAt(i) : -1;
                  if (c112 === 48) {
                    i++;
                    {
                      const c113 = i < n ? s.charCodeAt(i) : -1;
                      if (c113 === 48) {
                        i++;
                        {
                          const c114 = i < n ? s.charCodeAt(i) : -1;
                          if (c114 === 48) {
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
              const c115 = i < n ? s.charCodeAt(i) : -1;
              if (!(c115 === 53 || c115 === 55)) return fail('"5", "7"');
              i++;
            }
            {
              const c116 = i < n ? s.charCodeAt(i) : -1;
              if (!(c116 === 53)) return fail('"5"');
              i++;
            }
            {
              const c117 = i < n ? s.charCodeAt(i) : -1;
              if (c117 >= 0 && c117 < 128 && T2[c117] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"U", "u", "0" or "5", "7"');
        }
      } else return fail('"U", "u" or "\\\\"');
    }
    {
      const c118 = i < n ? s.charCodeAt(i) : -1;
      if (c118 === 82 || c118 === 114) {
        i++;
      } else if (c118 === 92) {
        i++;
        {
          const c119 = i < n ? s.charCodeAt(i) : -1;
          if (c119 === 82 || c119 === 114) {
            i++;
          } else if (c119 >= 0 && c119 < 128 && T11[c119] === 1) {
            {
              const c120 = c119;
              if (c120 === 48) {
                i++;
                {
                  const c121 = i < n ? s.charCodeAt(i) : -1;
                  if (c121 === 48) {
                    i++;
                    {
                      const c122 = i < n ? s.charCodeAt(i) : -1;
                      if (c122 === 48) {
                        i++;
                        {
                          const c123 = i < n ? s.charCodeAt(i) : -1;
                          if (c123 === 48) {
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
              const c124 = i < n ? s.charCodeAt(i) : -1;
              if (!(c124 === 53 || c124 === 55)) return fail('"5", "7"');
              i++;
            }
            {
              const c125 = i < n ? s.charCodeAt(i) : -1;
              if (!(c125 === 50)) return fail('"2"');
              i++;
            }
            {
              const c126 = i < n ? s.charCodeAt(i) : -1;
              if (c126 >= 0 && c126 < 128 && T2[c126] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"R", "r", "0" or "5", "7"');
        }
      } else return fail('"R", "r" or "\\\\"');
    }
    {
      const c127 = i < n ? s.charCodeAt(i) : -1;
      if (c127 === 76 || c127 === 108) {
        i++;
      } else if (c127 === 92) {
        i++;
        {
          const c128 = i < n ? s.charCodeAt(i) : -1;
          if (c128 === 76 || c128 === 108) {
            i++;
          } else if (c128 >= 0 && c128 < 128 && T12[c128] === 1) {
            {
              const c129 = c128;
              if (c129 === 48) {
                i++;
                {
                  const c130 = i < n ? s.charCodeAt(i) : -1;
                  if (c130 === 48) {
                    i++;
                    {
                      const c131 = i < n ? s.charCodeAt(i) : -1;
                      if (c131 === 48) {
                        i++;
                        {
                          const c132 = i < n ? s.charCodeAt(i) : -1;
                          if (c132 === 48) {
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
              const c133 = i < n ? s.charCodeAt(i) : -1;
              if (!(c133 === 52 || c133 === 54)) return fail('"4", "6"');
              i++;
            }
            {
              const c134 = i < n ? s.charCodeAt(i) : -1;
              if (!(c134 === 67 || c134 === 99)) return fail('"C", "c"');
              i++;
            }
            {
              const c135 = i < n ? s.charCodeAt(i) : -1;
              if (c135 >= 0 && c135 < 128 && T2[c135] === 1) {
                if (!r_wsUnit()) return false;
              }
            }
          } else return fail('"L", "l", "0" or "4", "6"');
        }
      } else return fail('"L", "l" or "\\\\"');
    }
    if ((i < n ? s.charCodeAt(i) : -1) !== 40) return fail('"("');
    i++;
    buf[c108 + 2] = i;
    buf[c108 + 3] = top;
    halted = true;
    n = i;
  }
  return true;
}
const RULES = { "wsUnit": r_wsUnit, "hexEscape": r_hexEscape, "escape": r_escape, "stringDq": r_stringDq, "stringSq": r_stringSq, "top": r_top, "token": r_token, "urlBody": r_urlBody, "wideName": r_wideName, "sheet": r_sheet, "sheetToken": r_sheetToken };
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
