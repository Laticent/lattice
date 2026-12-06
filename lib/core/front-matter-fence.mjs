// A copy of docs/src/lib/segno-languages/front-matter/fence.ts and its parser, fence.generated.ts
// (@laticent/segno-languages/front-matter), written by tools/build-segno-grammar.js as one ES module that imports
// nothing: CommonJS readers require it, and a required ES module that imports another fails under Playwright's
// loader. Types stripped, the import of the parser replaced by the parser itself. DO NOT EDIT — change the source and
// run `npm run segno-lib:build`. The documentation is in the source.

// biome-ignore format: generated
const fenceGrammar = (() => {
const KINDS = ["fence", "yaml"];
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
  return uv_0 = s.indexOf("\n---", from);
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
function r_fence() {
  {
    const c0 = top;
    if (top + 4 > buf.length) grow();
    top += 4;
    buf[c0] = 0;
    buf[c0 + 1] = i;
    if (i + 4 > n || !s.startsWith("---\n", i)) return fail('"---\\n"');
    i += 4;
    {
      const c1 = top;
      if (top + 4 > buf.length) grow();
      top += 4;
      buf[c1] = 1;
      buf[c1 + 1] = i;
      {
        const c2 = ux_0(i);
        if (c2 >= 0 && c2 + 4 <= n) i = c2 + 4;
        else {
          i = n;
          return fail('"\\n---"');
        }
      }
      buf[c1 + 2] = i;
      buf[c1 + 3] = top;
    }
    {
      const c3 = i < n ? s.charCodeAt(i) : -1;
      if (c3 === 10) {
        i++;
      }
    }
    buf[c0 + 2] = i;
    buf[c0 + 3] = top;
    halted = true;
    n = i;
  }
  return true;
}
const RULES = { "fence": r_fence };
const OK = { ok: true, tree: { buf, top: 0, kinds: KINDS, end: 0 } };
function parse(input, rule = "fence", from = 0) {
  let start = r_fence;
  if (rule !== "fence") {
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
return { parse };
})();

export const FRONT_MATTER_FENCE = /^---(?:\r\n|\r|\n)[\s\S]*?(?:\r\n|\r|\n)---(?:\r\n|\r|\n)?/;
function s0Fence(text) {
  const r = fenceGrammar.parse(text, "fence");
  if (!r.ok) return null;
  const { buf } = r.tree;
  const closeEnd = buf[6];
  return { end: buf[2], closeEnd, yamlFrom: 4, yamlTo: Math.max(4, closeEnd - 4) };
}
export function frontMatterFence(text) {
  if (!text.startsWith("---")) return null;
  if (!text.includes("\r")) return s0Fence(text);
  let folded = "";
  const at = [];
  for (let i = 0; i < text.length; i++) {
    at.push(i);
    if (text[i] === "\r") {
      folded += "\n";
      if (text[i + 1] === "\n") i++;
    } else folded += text[i];
  }
  at.push(text.length);
  const f = s0Fence(folded);
  return f && { end: at[f.end], closeEnd: at[f.closeEnd], yamlFrom: at[f.yamlFrom], yamlTo: at[f.yamlTo] };
}
export function frontMatterMatch(source) {
  const text = String(source ?? "");
  const f = frontMatterFence(text);
  return f ? [text.slice(0, f.end), text.slice(f.yamlFrom, f.yamlTo)] : null;
}
