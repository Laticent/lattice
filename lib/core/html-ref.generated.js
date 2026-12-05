// biome-ignore-all lint/suspicious/noControlCharactersInRegex: a generated character class; control characters are input like any other
// A CommonJS copy of docs/src/lib/segno-languages/html/parser.generated.ts (@laticent/segno-languages/html), written by
// tools/build-segno-grammar.js: the source with its types stripped and its module lines rewritten. DO NOT EDIT —
// change the source and run `npm run segno-lib:build`. `scanHtml` in remote-ref.js reads it, through html-ref-reader.js.
const T0 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T1 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
const T2 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
const T3 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
const T4 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T5 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T6 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1]);
const T7 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T8 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const T9 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T10 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T11 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T12 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const T13 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const R0 = /[\u0009-\u000a\u000c-\u000d\u0020\u002f\u003e]/g;
const R1 = /[\u0009-\u000a\u000c-\u000d\u0020\u002f\u003d-\u003e]/g;
const R2 = /[\u0000-\u0008\u000b\u000e-\u001f\u0021-\uffff]/g;
const R3 = /[\u0009-\u000a\u000c-\u000d\u0020\u003e]/g;
const KINDS = ["stag", "rtn", "tn", "etag", "copen", "cdo", "sl", "an", "av", "gt", "rgt", "cend", "cdx", "bog"];
let s = "";
let n = 0;
let i = 0;
let depth = 0;
let err = null;
let buf = new Int32Array(256);
let top = 0;
let nf_45 = 2147483647;
let nv_45 = -1;
function nx_45(from) {
  if (nf_45 <= from && (nv_45 < 0 || nv_45 >= from)) return nv_45;
  nf_45 = from;
  return nv_45 = s.indexOf("-", from);
}
let nf_60 = 2147483647;
let nv_60 = -1;
function nx_60(from) {
  if (nf_60 <= from && (nv_60 < 0 || nv_60 >= from)) return nv_60;
  nf_60 = from;
  return nv_60 = s.indexOf("<", from);
}
let uf_0 = 2147483647;
let uv_0 = -1;
function ux_0(from) {
  if (uf_0 <= from && (uv_0 < 0 || uv_0 >= from)) return uv_0;
  uf_0 = from;
  return uv_0 = s.indexOf(">", from);
}
let uf_1 = 2147483647;
let uv_1 = -1;
function ux_1(from) {
  if (uf_1 <= from && (uv_1 < 0 || uv_1 >= from)) return uv_1;
  uf_1 = from;
  return uv_1 = s.indexOf('"', from);
}
let uf_2 = 2147483647;
let uv_2 = -1;
function ux_2(from) {
  if (uf_2 <= from && (uv_2 < 0 || uv_2 >= from)) return uv_2;
  uf_2 = from;
  return uv_2 = s.indexOf("'", from);
}
let uf_3 = 2147483647;
let uv_3 = -1;
function ux_3(from) {
  if (uf_3 <= from && (uv_3 < 0 || uv_3 >= from)) return uv_3;
  uf_3 = from;
  return uv_3 = s.indexOf("]]>", from);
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
function r_top() {
  for (let c0 = i < n ? s.charCodeAt(i) : -1; c0 >= 0; c0 = i < n ? s.charCodeAt(i) : -1) {
    {
      const c1 = c0;
      if (c1 >= 0 && c1 < 128 && T0[c1] === 1 || c1 >= 128 && c1 <= 65535) {
        {
          const c3 = i;
          let c4 = i;
          let c7;
          if (i < n && s.charCodeAt(i) !== 60) {
            c4 = n;
            c7 = nx_60(i);
            if (c7 >= 0 && c7 < c4) c4 = c7;
          }
          i = c4;
          if (i === c3) return fail("a character");
        }
      } else if (c1 === 60) {
        if (!r_markup()) return false;
      } else return fail('a character or "<"');
    }
  }
  return true;
}
function r_markup() {
  if ((i < n ? s.charCodeAt(i) : -1) !== 60) return fail('"<"');
  i++;
  {
    const c8 = i < n ? s.charCodeAt(i) : -1;
    if (c8 >= 0 && c8 < 128 && T1[c8] === 1) {
      {
        const c9 = c8;
        if (c9 >= 0 && c9 < 128 && T2[c9] === 1) {
          {
            const c10 = top;
            if (top + 4 > buf.length) grow();
            top += 4;
            buf[c10] = 0;
            buf[c10 + 1] = i;
            {
              const c11 = c9;
              if (c11 >= 0 && c11 < 128 && T3[c11] === 1 && t_0()) {
              } else if (c11 >= 0 && c11 < 128 && T2[c11] === 1) {
                {
                  const c64 = top;
                  if (top + 4 > buf.length) grow();
                  top += 4;
                  buf[c64] = 2;
                  buf[c64 + 1] = i;
                  if (!e_0()) return false;
                  buf[c64 + 2] = i;
                  buf[c64 + 3] = top;
                }
              } else return fail('"S", "s", "X", "x", "I", "i", "N", "n", "T", "t", "P", "p" or a letter');
            }
            if (!r_tagEnd()) return false;
            buf[c10 + 2] = i;
            buf[c10 + 3] = top;
          }
        } else if (c9 === 47) {
          i++;
          {
            const c72 = i < n ? s.charCodeAt(i) : -1;
            if (c72 >= 0) {
              {
                const c73 = c72;
                if (c73 >= 0 && c73 < 128 && T2[c73] === 1) {
                  {
                    const c74 = top;
                    if (top + 4 > buf.length) grow();
                    top += 4;
                    buf[c74] = 3;
                    buf[c74 + 1] = i;
                    {
                      const c75 = top;
                      if (top + 4 > buf.length) grow();
                      top += 4;
                      buf[c75] = 2;
                      buf[c75 + 1] = i;
                      if (!e_0()) return false;
                      buf[c75 + 2] = i;
                      buf[c75 + 3] = top;
                    }
                    if (!r_tagEnd()) return false;
                    buf[c74 + 2] = i;
                    buf[c74 + 3] = top;
                  }
                } else if (c73 === 62) {
                  i++;
                } else if (c73 >= 0 && c73 < 128 && T6[c73] === 1 || c73 >= 128 && c73 <= 65535) {
                  i++;
                  {
                    const c76 = ux_0(i);
                    if (c76 >= 0 && c76 + 1 <= n) i = c76 + 1;
                    else {
                      i = n;
                    }
                  }
                } else return fail('a letter, ">" or a character');
              }
            }
          }
        } else if (c9 === 33) {
          i++;
          {
            const c77 = i < n ? s.charCodeAt(i) : -1;
            if (c77 >= 0) {
              {
                const c78 = c77;
                if (c78 === 45 && t_1()) {
                } else if (c78 === 91 && t_2()) {
                } else if (c78 === 62) {
                  i++;
                } else if (c78 >= 0 && c78 < 128 && T7[c78] === 1 || c78 >= 128 && c78 <= 65535) {
                  i++;
                  {
                    const c83 = ux_0(i);
                    if (c83 >= 0 && c83 + 1 <= n) i = c83 + 1;
                    else {
                      i = n;
                    }
                  }
                } else return fail('"--", "[CDATA[", ">" or a character');
              }
            }
          }
        } else if (c9 === 63) {
          i++;
          {
            const c84 = ux_0(i);
            if (c84 >= 0 && c84 + 1 <= n) i = c84 + 1;
            else {
              i = n;
            }
          }
        } else return fail('"S", "s", "X", "x", "I", "i", "N", "n", "T", "t", "P", "p", a letter, "/", "!" or "?"');
      }
    }
  }
  return true;
}
function r_attrs() {
  for (let c85 = i < n ? s.charCodeAt(i) : -1; c85 >= 0 && c85 < 128 && T7[c85] === 1 || c85 >= 128 && c85 <= 65535; c85 = i < n ? s.charCodeAt(i) : -1) {
    {
      const c86 = c85;
      if (c86 >= 0 && c86 < 128 && T8[c86] === 1) {
        i++;
      } else if (c86 === 47) {
        {
          const c87 = top;
          if (top + 4 > buf.length) grow();
          top += 4;
          buf[c87] = 6;
          buf[c87 + 1] = i;
          i++;
          buf[c87 + 2] = i;
          buf[c87 + 3] = top;
        }
      } else if (c86 >= 0 && c86 < 128 && T5[c86] === 1 || c86 >= 128 && c86 <= 65535) {
        {
          const c88 = top;
          if (top + 4 > buf.length) grow();
          top += 4;
          buf[c88] = 7;
          buf[c88 + 1] = i;
          i++;
          {
            let c91 = i;
            const c92 = n;
            const c93 = s;
            const c94 = c91 + 16 < c92 ? c91 + 16 : c92;
            while (c91 < c94) {
              const c89 = c93.charCodeAt(c91);
              if (!(c89 >= 0 && c89 < 128 && T9[c89] === 1 || c89 >= 128 && c89 <= 65535)) break;
              c91++;
            }
            if (c91 === c94 && c91 < c92) {
              if (c92 !== c93.length) {
                while (c91 < c92) {
                  const c89 = c93.charCodeAt(c91);
                  if (!(c89 >= 0 && c89 < 128 && T9[c89] === 1 || c89 >= 128 && c89 <= 65535)) break;
                  c91++;
                }
              } else {
                R1.lastIndex = c91;
                c91 = R1.test(c93) ? R1.lastIndex - 1 : c92;
              }
            }
            i = c91;
          }
          buf[c88 + 2] = i;
          buf[c88 + 3] = top;
        }
        {
          let c97 = i;
          const c98 = n;
          const c99 = s;
          const c100 = c97 + 16 < c98 ? c97 + 16 : c98;
          while (c97 < c100) {
            const c95 = c99.charCodeAt(c97);
            if (!(c95 >= 0 && c95 < 128 && T8[c95] === 1)) break;
            c97++;
          }
          if (c97 === c100 && c97 < c98) {
            if (c98 !== c99.length) {
              while (c97 < c98) {
                const c95 = c99.charCodeAt(c97);
                if (!(c95 >= 0 && c95 < 128 && T8[c95] === 1)) break;
                c97++;
              }
            } else {
              R2.lastIndex = c97;
              c97 = R2.test(c99) ? R2.lastIndex - 1 : c98;
            }
          }
          i = c97;
        }
        {
          const c101 = i < n ? s.charCodeAt(i) : -1;
          if (c101 === 61) {
            i++;
            {
              let c104 = i;
              const c105 = n;
              const c106 = s;
              const c107 = c104 + 16 < c105 ? c104 + 16 : c105;
              while (c104 < c107) {
                const c102 = c106.charCodeAt(c104);
                if (!(c102 >= 0 && c102 < 128 && T8[c102] === 1)) break;
                c104++;
              }
              if (c104 === c107 && c104 < c105) {
                if (c105 !== c106.length) {
                  while (c104 < c105) {
                    const c102 = c106.charCodeAt(c104);
                    if (!(c102 >= 0 && c102 < 128 && T8[c102] === 1)) break;
                    c104++;
                  }
                } else {
                  R2.lastIndex = c104;
                  c104 = R2.test(c106) ? R2.lastIndex - 1 : c105;
                }
              }
              i = c104;
            }
            {
              const c108 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c108] = 8;
              buf[c108 + 1] = i;
              {
                const c109 = i < n ? s.charCodeAt(i) : -1;
                if (c109 >= 0 && c109 < 128 && T10[c109] === 1 || c109 >= 128 && c109 <= 65535) {
                  {
                    const c110 = c109;
                    if (c110 === 34) {
                      i++;
                      {
                        const c111 = ux_1(i);
                        if (c111 >= 0 && c111 + 1 <= n) i = c111 + 1;
                        else {
                          i = n;
                        }
                      }
                    } else if (c110 === 39) {
                      i++;
                      {
                        const c112 = ux_2(i);
                        if (c112 >= 0 && c112 + 1 <= n) i = c112 + 1;
                        else {
                          i = n;
                        }
                      }
                    } else if (c110 >= 0 && c110 < 128 && T11[c110] === 1 || c110 >= 128 && c110 <= 65535) {
                      i++;
                      {
                        let c115 = i;
                        const c116 = n;
                        const c117 = s;
                        const c118 = c115 + 16 < c116 ? c115 + 16 : c116;
                        while (c115 < c118) {
                          const c113 = c117.charCodeAt(c115);
                          if (!(c113 >= 0 && c113 < 128 && T10[c113] === 1 || c113 >= 128 && c113 <= 65535)) break;
                          c115++;
                        }
                        if (c115 === c118 && c115 < c116) {
                          if (c116 !== c117.length) {
                            while (c115 < c116) {
                              const c113 = c117.charCodeAt(c115);
                              if (!(c113 >= 0 && c113 < 128 && T10[c113] === 1 || c113 >= 128 && c113 <= 65535)) break;
                              c115++;
                            }
                          } else {
                            R3.lastIndex = c115;
                            c115 = R3.test(c117) ? R3.lastIndex - 1 : c116;
                          }
                        }
                        i = c115;
                      }
                    } else return fail(`"\\"", "'" or a value character`);
                  }
                }
              }
              buf[c108 + 2] = i;
              buf[c108 + 3] = top;
            }
          }
        }
      } else return fail('a space, "/" or a name character');
    }
  }
  return true;
}
function r_tagEnd() {
  if (!r_attrs()) return false;
  {
    const c119 = i < n ? s.charCodeAt(i) : -1;
    if (c119 === 62) {
      {
        const c120 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c120] = 9;
        buf[c120 + 1] = i;
        i++;
        buf[c120 + 2] = i;
        buf[c120 + 3] = top;
      }
    }
  }
  return true;
}
function r_tagRest() {
  if (!r_attrs()) return false;
  {
    const c121 = i < n ? s.charCodeAt(i) : -1;
    if (c121 === 62) {
      {
        const c122 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c122] = 10;
        buf[c122 + 1] = i;
        i++;
        buf[c122 + 2] = i;
        buf[c122 + 3] = top;
        halted = true;
        n = i;
      }
    }
  }
  return true;
}
function r_comment() {
  {
    const c123 = i < n ? s.charCodeAt(i) : -1;
    if (c123 === 62) {
      {
        const c125 = top;
        if (top + 4 > buf.length) grow();
        top += 4;
        buf[c125] = 11;
        buf[c125 + 1] = i;
        i++;
        buf[c125 + 2] = i;
        buf[c125 + 3] = top;
        halted = true;
        n = i;
      }
    } else if (c123 === 45) {
      i++;
      {
        const c126 = i < n ? s.charCodeAt(i) : -1;
        if (c126 === 62) {
          {
            const c127 = top;
            if (top + 4 > buf.length) grow();
            top += 4;
            buf[c127] = 11;
            buf[c127 + 1] = i;
            i++;
            buf[c127 + 2] = i;
            buf[c127 + 3] = top;
            halted = true;
            n = i;
          }
        } else if (c126 === 45) {
          i++;
          for (let c128 = i < n ? s.charCodeAt(i) : -1; c128 === 45; c128 = i < n ? s.charCodeAt(i) : -1) {
            i++;
          }
          if (!e_1()) return false;
          if (!e_2()) return false;
        } else if (c126 >= 0 && c126 < 128 && T13[c126] === 1 || c126 >= 128 && c126 <= 65535) {
          i++;
          if (!e_2()) return false;
        } else {
        }
      }
    } else if (c123 >= 0 && c123 < 128 && T13[c123] === 1 || c123 >= 128 && c123 <= 65535) {
      i++;
      if (!e_2()) return false;
    } else {
    }
  }
  return true;
}
function r_cdata() {
  {
    const c144 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c144] = 12;
    buf[c144 + 1] = i;
    {
      const c145 = ux_3(i);
      if (c145 >= 0 && c145 + 3 <= n) i = c145 + 3;
      else {
        i = n;
      }
    }
    buf[c144 + 2] = i;
    buf[c144 + 3] = top;
    halted = true;
    n = i;
  }
  return true;
}
function r_bogusRest() {
  {
    const c146 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c146] = 13;
    buf[c146 + 1] = i;
    {
      const c147 = ux_0(i);
      if (c147 >= 0 && c147 + 1 <= n) i = c147 + 1;
      else {
        i = n;
      }
    }
    buf[c146 + 2] = i;
    buf[c146 + 3] = top;
    halted = true;
    n = i;
  }
  return true;
}
function e_0() {
  {
    const c65 = i < n ? s.charCodeAt(i) : -1;
    if (!(c65 >= 0 && c65 < 128 && T2[c65] === 1)) return fail("a letter");
    i++;
  }
  {
    let c68 = i;
    const c69 = n;
    const c70 = s;
    const c71 = c68 + 16 < c69 ? c68 + 16 : c69;
    while (c68 < c71) {
      const c66 = c70.charCodeAt(c68);
      if (!(c66 >= 0 && c66 < 128 && T5[c66] === 1 || c66 >= 128 && c66 <= 65535)) break;
      c68++;
    }
    if (c68 === c71 && c68 < c69) {
      if (c69 !== c70.length) {
        while (c68 < c69) {
          const c66 = c70.charCodeAt(c68);
          if (!(c66 >= 0 && c66 < 128 && T5[c66] === 1 || c66 >= 128 && c66 <= 65535)) break;
          c68++;
        }
      } else {
        R0.lastIndex = c68;
        c68 = R0.test(c70) ? R0.lastIndex - 1 : c69;
      }
    }
    i = c68;
  }
  return true;
}
function e_1() {
  {
    const c129 = i < n ? s.charCodeAt(i) : -1;
    if (c129 === 33 || c129 === 62) {
      {
        const c130 = c129;
        if (c130 === 62) {
          {
            const c131 = top;
            if (top + 4 > buf.length) grow();
            top += 4;
            buf[c131] = 11;
            buf[c131 + 1] = i;
            i++;
            buf[c131 + 2] = i;
            buf[c131 + 3] = top;
            halted = true;
            n = i;
          }
        } else if (c130 === 33) {
          i++;
          {
            const c132 = i < n ? s.charCodeAt(i) : -1;
            if (c132 === 62) {
              {
                const c133 = top;
                if (top + 4 > buf.length) grow();
                top += 4;
                buf[c133] = 11;
                buf[c133 + 1] = i;
                i++;
                buf[c133 + 2] = i;
                buf[c133 + 3] = top;
                halted = true;
                n = i;
              }
            }
          }
        } else return fail('">" or "!"');
      }
    }
  }
  return true;
}
function e_2() {
  for (let c134 = i < n ? s.charCodeAt(i) : -1; c134 >= 0; c134 = i < n ? s.charCodeAt(i) : -1) {
    {
      const c135 = c134;
      if (c135 >= 0 && c135 < 128 && T12[c135] === 1 || c135 >= 128 && c135 <= 65535) {
        {
          const c137 = i;
          let c138 = i;
          let c141;
          if (i < n && s.charCodeAt(i) !== 45) {
            c138 = n;
            c141 = nx_45(i);
            if (c141 >= 0 && c141 < c138) c138 = c141;
          }
          i = c138;
          if (i === c137) return fail("a comment character");
        }
      } else if (c135 === 45) {
        i++;
        {
          const c142 = i < n ? s.charCodeAt(i) : -1;
          if (c142 === 45) {
            i++;
            for (let c143 = i < n ? s.charCodeAt(i) : -1; c143 === 45; c143 = i < n ? s.charCodeAt(i) : -1) {
              i++;
            }
            if (!e_1()) return false;
          }
        }
      } else return fail('a comment character or "-"');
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
  n = Math.min(n0, i0 + 9);
  const ok = b_0();
  n = n0;
  if (ok && err === e0) {
    const c12 = i < n ? s.charCodeAt(i) : -1;
    if (c12 < 0 || c12 >= 0 && c12 < 128 && T4[c12] === 1) {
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
    const c13 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c13] = 1;
    buf[c13 + 1] = i;
    {
      const c14 = i < n ? s.charCodeAt(i) : -1;
      if (c14 === 83 || c14 === 115) {
        i++;
        {
          const c15 = i < n ? s.charCodeAt(i) : -1;
          if (c15 === 84 || c15 === 116) {
            i++;
            {
              const c16 = i < n ? s.charCodeAt(i) : -1;
              if (!(c16 === 89 || c16 === 121)) return fail('"Y", "y"');
              i++;
            }
            {
              const c17 = i < n ? s.charCodeAt(i) : -1;
              if (!(c17 === 76 || c17 === 108)) return fail('"L", "l"');
              i++;
            }
            {
              const c18 = i < n ? s.charCodeAt(i) : -1;
              if (!(c18 === 69 || c18 === 101)) return fail('"E", "e"');
              i++;
            }
          } else if (c15 === 67 || c15 === 99) {
            i++;
            {
              const c19 = i < n ? s.charCodeAt(i) : -1;
              if (!(c19 === 82 || c19 === 114)) return fail('"R", "r"');
              i++;
            }
            {
              const c20 = i < n ? s.charCodeAt(i) : -1;
              if (!(c20 === 73 || c20 === 105)) return fail('"I", "i"');
              i++;
            }
            {
              const c21 = i < n ? s.charCodeAt(i) : -1;
              if (!(c21 === 80 || c21 === 112)) return fail('"P", "p"');
              i++;
            }
            {
              const c22 = i < n ? s.charCodeAt(i) : -1;
              if (!(c22 === 84 || c22 === 116)) return fail('"T", "t"');
              i++;
            }
          } else return fail('"T", "t" or "C", "c"');
        }
      } else if (c14 === 88 || c14 === 120) {
        i++;
        {
          const c23 = i < n ? s.charCodeAt(i) : -1;
          if (!(c23 === 77 || c23 === 109)) return fail('"M", "m"');
          i++;
        }
        {
          const c24 = i < n ? s.charCodeAt(i) : -1;
          if (!(c24 === 80 || c24 === 112)) return fail('"P", "p"');
          i++;
        }
      } else if (c14 === 73 || c14 === 105) {
        i++;
        {
          const c25 = i < n ? s.charCodeAt(i) : -1;
          if (!(c25 === 70 || c25 === 102)) return fail('"F", "f"');
          i++;
        }
        {
          const c26 = i < n ? s.charCodeAt(i) : -1;
          if (!(c26 === 82 || c26 === 114)) return fail('"R", "r"');
          i++;
        }
        {
          const c27 = i < n ? s.charCodeAt(i) : -1;
          if (!(c27 === 65 || c27 === 97)) return fail('"A", "a"');
          i++;
        }
        {
          const c28 = i < n ? s.charCodeAt(i) : -1;
          if (!(c28 === 77 || c28 === 109)) return fail('"M", "m"');
          i++;
        }
        {
          const c29 = i < n ? s.charCodeAt(i) : -1;
          if (!(c29 === 69 || c29 === 101)) return fail('"E", "e"');
          i++;
        }
      } else if (c14 === 78 || c14 === 110) {
        i++;
        {
          const c30 = i < n ? s.charCodeAt(i) : -1;
          if (!(c30 === 79 || c30 === 111)) return fail('"O", "o"');
          i++;
        }
        {
          const c31 = i < n ? s.charCodeAt(i) : -1;
          if (c31 === 69 || c31 === 101) {
            i++;
            {
              const c32 = i < n ? s.charCodeAt(i) : -1;
              if (!(c32 === 77 || c32 === 109)) return fail('"M", "m"');
              i++;
            }
            {
              const c33 = i < n ? s.charCodeAt(i) : -1;
              if (!(c33 === 66 || c33 === 98)) return fail('"B", "b"');
              i++;
            }
            {
              const c34 = i < n ? s.charCodeAt(i) : -1;
              if (!(c34 === 69 || c34 === 101)) return fail('"E", "e"');
              i++;
            }
            {
              const c35 = i < n ? s.charCodeAt(i) : -1;
              if (!(c35 === 68 || c35 === 100)) return fail('"D", "d"');
              i++;
            }
          } else if (c31 === 70 || c31 === 102) {
            i++;
            {
              const c36 = i < n ? s.charCodeAt(i) : -1;
              if (!(c36 === 82 || c36 === 114)) return fail('"R", "r"');
              i++;
            }
            {
              const c37 = i < n ? s.charCodeAt(i) : -1;
              if (!(c37 === 65 || c37 === 97)) return fail('"A", "a"');
              i++;
            }
            {
              const c38 = i < n ? s.charCodeAt(i) : -1;
              if (!(c38 === 77 || c38 === 109)) return fail('"M", "m"');
              i++;
            }
            {
              const c39 = i < n ? s.charCodeAt(i) : -1;
              if (!(c39 === 69 || c39 === 101)) return fail('"E", "e"');
              i++;
            }
            {
              const c40 = i < n ? s.charCodeAt(i) : -1;
              if (!(c40 === 83 || c40 === 115)) return fail('"S", "s"');
              i++;
            }
          } else if (c31 === 83 || c31 === 115) {
            i++;
            {
              const c41 = i < n ? s.charCodeAt(i) : -1;
              if (!(c41 === 67 || c41 === 99)) return fail('"C", "c"');
              i++;
            }
            {
              const c42 = i < n ? s.charCodeAt(i) : -1;
              if (!(c42 === 82 || c42 === 114)) return fail('"R", "r"');
              i++;
            }
            {
              const c43 = i < n ? s.charCodeAt(i) : -1;
              if (!(c43 === 73 || c43 === 105)) return fail('"I", "i"');
              i++;
            }
            {
              const c44 = i < n ? s.charCodeAt(i) : -1;
              if (!(c44 === 80 || c44 === 112)) return fail('"P", "p"');
              i++;
            }
            {
              const c45 = i < n ? s.charCodeAt(i) : -1;
              if (!(c45 === 84 || c45 === 116)) return fail('"T", "t"');
              i++;
            }
          } else return fail('"E", "e", "F", "f" or "S", "s"');
        }
      } else if (c14 === 84 || c14 === 116) {
        i++;
        {
          const c46 = i < n ? s.charCodeAt(i) : -1;
          if (c46 === 69 || c46 === 101) {
            i++;
            {
              const c47 = i < n ? s.charCodeAt(i) : -1;
              if (!(c47 === 88 || c47 === 120)) return fail('"X", "x"');
              i++;
            }
            {
              const c48 = i < n ? s.charCodeAt(i) : -1;
              if (!(c48 === 84 || c48 === 116)) return fail('"T", "t"');
              i++;
            }
            {
              const c49 = i < n ? s.charCodeAt(i) : -1;
              if (!(c49 === 65 || c49 === 97)) return fail('"A", "a"');
              i++;
            }
            {
              const c50 = i < n ? s.charCodeAt(i) : -1;
              if (!(c50 === 82 || c50 === 114)) return fail('"R", "r"');
              i++;
            }
            {
              const c51 = i < n ? s.charCodeAt(i) : -1;
              if (!(c51 === 69 || c51 === 101)) return fail('"E", "e"');
              i++;
            }
            {
              const c52 = i < n ? s.charCodeAt(i) : -1;
              if (!(c52 === 65 || c52 === 97)) return fail('"A", "a"');
              i++;
            }
          } else if (c46 === 73 || c46 === 105) {
            i++;
            {
              const c53 = i < n ? s.charCodeAt(i) : -1;
              if (!(c53 === 84 || c53 === 116)) return fail('"T", "t"');
              i++;
            }
            {
              const c54 = i < n ? s.charCodeAt(i) : -1;
              if (!(c54 === 76 || c54 === 108)) return fail('"L", "l"');
              i++;
            }
            {
              const c55 = i < n ? s.charCodeAt(i) : -1;
              if (!(c55 === 69 || c55 === 101)) return fail('"E", "e"');
              i++;
            }
          } else return fail('"E", "e" or "I", "i"');
        }
      } else if (c14 === 80 || c14 === 112) {
        i++;
        {
          const c56 = i < n ? s.charCodeAt(i) : -1;
          if (!(c56 === 76 || c56 === 108)) return fail('"L", "l"');
          i++;
        }
        {
          const c57 = i < n ? s.charCodeAt(i) : -1;
          if (!(c57 === 65 || c57 === 97)) return fail('"A", "a"');
          i++;
        }
        {
          const c58 = i < n ? s.charCodeAt(i) : -1;
          if (!(c58 === 73 || c58 === 105)) return fail('"I", "i"');
          i++;
        }
        {
          const c59 = i < n ? s.charCodeAt(i) : -1;
          if (!(c59 === 78 || c59 === 110)) return fail('"N", "n"');
          i++;
        }
        {
          const c60 = i < n ? s.charCodeAt(i) : -1;
          if (!(c60 === 84 || c60 === 116)) return fail('"T", "t"');
          i++;
        }
        {
          const c61 = i < n ? s.charCodeAt(i) : -1;
          if (!(c61 === 69 || c61 === 101)) return fail('"E", "e"');
          i++;
        }
        {
          const c62 = i < n ? s.charCodeAt(i) : -1;
          if (!(c62 === 88 || c62 === 120)) return fail('"X", "x"');
          i++;
        }
        {
          const c63 = i < n ? s.charCodeAt(i) : -1;
          if (!(c63 === 84 || c63 === 116)) return fail('"T", "t"');
          i++;
        }
      } else return fail('"S", "s", "X", "x", "I", "i", "N", "n", "T", "t" or "P", "p"');
    }
    buf[c13 + 2] = i;
    buf[c13 + 3] = top;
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
  n = Math.min(n0, i0 + 2);
  const ok = b_1();
  n = n0;
  if (ok && err === e0) {
    const c79 = i < n ? s.charCodeAt(i) : -1;
    if (c79 < 0 || c79 >= 0) {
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
    const c80 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c80] = 4;
    buf[c80 + 1] = i;
    if (i + 2 > n || !s.startsWith("--", i)) return fail('"--"');
    i += 2;
    buf[c80 + 2] = i;
    buf[c80 + 3] = top;
    halted = true;
    n = i;
  }
  return true;
}
function t_2() {
  const i0 = i;
  const n0 = n;
  const top0 = top;
  const d0 = depth;
  const e0 = err;
  n = Math.min(n0, i0 + 7);
  const ok = b_2();
  n = n0;
  if (ok && err === e0) {
    const c81 = i < n ? s.charCodeAt(i) : -1;
    if (c81 < 0 || c81 >= 0) {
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
    const c82 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c82] = 5;
    buf[c82 + 1] = i;
    if (i + 7 > n || !s.startsWith("[CDATA[", i)) return fail('"[CDATA["');
    i += 7;
    buf[c82 + 2] = i;
    buf[c82 + 3] = top;
    halted = true;
    n = i;
  }
  return true;
}
const RULES = { "top": r_top, "markup": r_markup, "attrs": r_attrs, "tagEnd": r_tagEnd, "tagRest": r_tagRest, "comment": r_comment, "cdata": r_cdata, "bogusRest": r_bogusRest };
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
    uf_1 = 2147483647;
    uf_2 = 2147483647;
    uf_3 = 2147483647;
  }
  s = input;
  n = s.length;
  if (!(from >= 0 && from <= n && Number.isInteger(from))) throw new Error("segno: from must be a whole number from 0 to " + n + ", not " + from);
  i = from;
  halted = false;
  depth = 0;
  err = null;
  top = 0;
  nf_45 = 2147483647;
  nf_60 = 2147483647;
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
