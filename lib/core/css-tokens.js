// A CommonJS copy of docs/src/lib/segno-languages/css/tokens.ts (@laticent/segno-languages/css), written by
// tools/build-segno-grammar.js: the source with its types stripped and its module lines rewritten. DO NOT EDIT —
// change the source and run `npm run segno-lib:build`. The documentation is in the source.
const cssGrammar = require("./css-ref.generated.js");
const tokenWork = { parses: 0, tokens: 0 };
const cssParser = cssGrammar;
const KIND = Object.fromEntries(cssGrammar.parse("", "sheet").tree.kinds.map((k, i) => [k, i]));
const PUNCT = { 123: "{", 125: "}", 40: "(", 41: ")", 91: "[", 93: "]" };
const NAMED = [];
NAMED[KIND.cmt] = "comment";
NAMED[KIND.str] = "string";
NAMED[KIND.ws] = "ws";
NAMED[KIND.hash] = "hash";
NAMED[KIND.at] = "at";
NAMED[KIND.semi] = ";";
NAMED[KIND.colon] = ":";
NAMED[KIND.comma] = ",";
function parse(s, rule, from) {
  tokenWork.parses++;
  const r = cssGrammar.parse(s, rule, from);
  if (!r.ok) throw new Error(`CSS tokenizer refused the input at ${r.error.at}: expected ${r.error.expected}`);
  return r.tree;
}
function eachCssToken(css, visit, from = 0, to) {
  const host = String(css ?? "");
  const end = to === void 0 ? host.length : Math.min(to, host.length);
  const start = Math.max(0, Math.min(from, end));
  const s = start === 0 && end === host.length ? host : host.slice(start, end);
  const n = s.length;
  const emit = (type, a, b) => {
    tokenWork.tokens++;
    visit(type, a + start, b + start);
  };
  let pos = 0;
  while (pos < n) {
    const tree = parse(s, "sheet", pos);
    const top = tree.top;
    const stoppedAt = tree.end;
    const buf = tree.buf.slice(0, top);
    let gap = pos;
    let urlAt = -1;
    for (let k = 0; k < top; k = buf[k + 3]) {
      const kind = buf[k];
      const a = buf[k + 1];
      const b = buf[k + 2];
      if (a > gap) emit("other", gap, a);
      gap = b;
      if (kind === KIND.url) {
        urlAt = a;
        break;
      }
      if (kind === KIND.open || kind === KIND.close) emit(PUNCT[s.charCodeAt(a)], a, b);
      else if (kind === KIND.ident) {
        const next = buf[k + 3];
        if (next < top && buf[next] === KIND.open && buf[next + 1] === b && s.charCodeAt(b) === 40) {
          emit("function", a, b + 1);
          gap = b + 1;
          k = next;
        } else emit("ident", a, b);
      } else if (kind === KIND.at || kind === KIND.hash) emit(b - a > 1 ? NAMED[kind] : "other", a, b);
      else if (kind === KIND.cmt) emit(b - a > 1 ? "comment" : "other", a, b);
      else emit(NAMED[kind], a, b);
    }
    if (urlAt < 0) {
      if (stoppedAt !== n) throw new Error(`CSS tokenizer stopped at ${stoppedAt} of ${n}`);
      if (gap < n) emit("other", gap, n);
      break;
    }
    const nameEnd = gap;
    const parsed = parse(s, "urlBody", nameEnd);
    const body = { top: parsed.top, buf: parsed.buf.slice(0, parsed.top) };
    const bodyEnd = body.top ? body.buf[2] : nameEnd;
    let quoted = false;
    for (let k = 0; k < body.top; k += 4) if (body.buf[k] === KIND.str) quoted = true;
    if (!quoted) {
      emit("url", urlAt, bodyEnd);
      pos = bodyEnd;
      continue;
    }
    emit("function", urlAt, nameEnd);
    let at = nameEnd;
    for (let k = 0; k < body.top; k += 4) {
      const kind = body.buf[k];
      const a = body.buf[k + 1];
      const b = body.buf[k + 2];
      if (kind !== KIND.str && kind !== KIND.rparen) continue;
      if (a > at) emit("ws", at, a);
      emit(kind === KIND.str ? "string" : ")", a, b);
      at = b;
    }
    if (bodyEnd > at) emit("ws", at, bodyEnd);
    pos = bodyEnd;
  }
}
function cssTokens(css, from = 0, to) {
  const out = [];
  eachCssToken(css, (type, a, b) => out.push({ type, from: a, to: b }), from, to);
  return out;
}
const isTrivia = (type) => type === "ws" || type === "comment";
const ESCAPE = /\\(?:(\r\n|[\n\r\f])|([0-9a-fA-F]{1,6})(?:\r\n|[ \t\n\r\f])?|([\s\S]))|\\$/g;
function cssUnescape(text) {
  if (!text.includes("\\")) return text;
  return text.replace(ESCAPE, (_m, newline, hex, ch) => {
    if (newline !== void 0) return "";
    if (hex !== void 0) {
      const cp = Number.parseInt(hex, 16);
      return cp === 0 || cp >= 55296 && cp <= 57343 || cp > 1114111 ? "\uFFFD" : String.fromCodePoint(cp);
    }
    return ch === void 0 ? "\uFFFD" : ch;
  });
}
function cssStringValue(css, from, to) {
  const q = css[from];
  let closed = false;
  if (to - from >= 2 && css[to - 1] === q) {
    let k = to - 2;
    while (k > from && css[k] === "\\") k--;
    closed = (to - 2 - k) % 2 === 0;
  }
  return { value: cssUnescape(css.slice(from + 1, closed ? to - 1 : to)), closed };
}
function cssImports(css) {
  const s = String(css ?? "");
  if (!s.includes("@")) return [];
  const toks = cssTokens(s);
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type !== "at" || cssUnescape(s.slice(t.from + 1, t.to)).toLowerCase() !== "import") continue;
    let j = i + 1;
    while (j < toks.length && isTrivia(toks[j].type)) j++;
    const tok = toks[j];
    if (!tok) {
      out.push({ from: t.from, to: toks[toks.length - 1].to, target: null });
      break;
    }
    let target;
    if (tok.type === "string") target = { type: "string", ...cssStringValue(s, tok.from, tok.to) };
    else if (tok.type === "ident") target = { type: "ident", value: cssUnescape(s.slice(tok.from, tok.to)), closed: true };
    else target = { type: tok.type, value: s.slice(tok.from, tok.to), closed: true };
    let k = j + 1;
    while (k < toks.length && isTrivia(toks[k].type)) k++;
    const to = toks[k]?.type === ";" ? toks[k].to : toks[k - 1].to;
    out.push({ from: t.from, to, target });
    i = j;
  }
  return out;
}
const isUrlSpace = (c) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12;
function badUrlBody(s, from, to) {
  let spaced = false;
  for (let i = from; i < to; i++) {
    const c = s.charCodeAt(i);
    if (isUrlSpace(c)) {
      spaced = true;
      continue;
    }
    if (spaced || c === 34 || c === 39 || c === 40 || c <= 8 || c === 11 || c >= 14 && c <= 31 || c === 127) return true;
    if (c === 92 && i + 1 < to && (s.charCodeAt(i + 1) === 10 || s.charCodeAt(i + 1) === 13 || s.charCodeAt(i + 1) === 12)) return true;
  }
  return false;
}
function cssBadUrls(css) {
  const s = String(css ?? "");
  const out = [];
  eachCssToken(s, (type, from, to) => {
    if (type === "url" && isBadUrlToken(s, from, to)) out.push({ from, to });
  });
  return out;
}
function isBadUrlToken(css, from, to) {
  let open = css.indexOf("(", from) + 1;
  const end = css[to - 1] === ")" ? to - 1 : to;
  while (open < end && isUrlSpace(css.charCodeAt(open))) open++;
  return badUrlBody(css, open, end);
}
function cssUrls(css, from = 0, to) {
  const s = String(css ?? "");
  const toks = cssTokens(s, from, to);
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === "url") {
      const open = s.indexOf("(", t.from) + 1;
      const close = s[t.to - 1] === ")" ? t.to - 1 : t.to;
      let rawFrom = open;
      let rawTo = close;
      while (rawFrom < rawTo && isWs(s[rawFrom])) rawFrom++;
      while (rawTo > rawFrom && isWs(s[rawTo - 1])) rawTo--;
      out.push({ from: t.from, to: t.to, value: cssUnescape(s.slice(rawFrom, rawTo)), quoted: false, rawFrom, rawTo });
    } else if (t.type === "function" && cssUnescape(s.slice(t.from, t.to - 1)).toLowerCase() === "url") {
      let j = i + 1;
      while (j < toks.length && toks[j].type === "ws") j++;
      if (toks[j]?.type !== "string") continue;
      const str = toks[j];
      let k = j + 1;
      while (k < toks.length && toks[k].type === "ws") k++;
      const end = toks[k]?.type === ")" ? toks[k].to : str.to;
      const { value, closed } = cssStringValue(s, str.from, str.to);
      out.push({ from: t.from, to: end, value, quoted: true, rawFrom: str.from + 1, rawTo: closed ? str.to - 1 : str.to });
      i = toks[k]?.type === ")" ? k : j;
    }
  }
  return out;
}
const isWs = (c) => c === " " || c === "	" || c === "\n" || c === "\r" || c === "\f";
function rewriteCssUrls(css, fn) {
  const s = String(css ?? "");
  let out = "";
  let at = 0;
  for (const u of cssUrls(s)) {
    const next = fn(s.slice(u.rawFrom, u.rawTo), u);
    if (typeof next !== "string") continue;
    out += s.slice(at, u.rawFrom) + next;
    at = u.rawTo;
  }
  return at ? out + s.slice(at) : s;
}
function cssCommaParts(css, from = 0, to) {
  const s = String(css ?? "");
  const end = to === void 0 ? s.length : to;
  const parts = [];
  let depth = 0;
  let at = from;
  eachCssToken(s, (type, a, b) => {
    if (type === "(" || type === "[" || type === "function") depth++;
    else if ((type === ")" || type === "]") && depth > 0) depth--;
    else if (type === "," && depth === 0) {
      parts.push([at, a]);
      at = b;
    }
  }, from, end);
  parts.push([at, end]);
  return parts;
}

module.exports = { tokenWork, cssParser, eachCssToken, cssTokens, isTrivia, cssUnescape, cssStringValue, cssImports, cssBadUrls, isBadUrlToken, cssUrls, rewriteCssUrls, cssCommaParts };
