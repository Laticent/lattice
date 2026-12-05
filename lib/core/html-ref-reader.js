// A CommonJS copy of docs/src/lib/segno-languages/html/reader.ts (@laticent/segno-languages/html), written by
// tools/build-segno-grammar.js: the source with its types stripped and its module lines rewritten. DO NOT EDIT —
// change the source and run `npm run segno-lib:build`. The documentation is in the source.
const isHtmlSpace = (c) => c === " " || c === "	" || c === "\n" || c === "\f" || c === "\r";
const RAW_TEXT = /* @__PURE__ */ new Set(["style", "script", "xmp", "iframe", "noembed", "noframes", "noscript", "textarea", "title"]);
const INTEGRATION_POINTS = /* @__PURE__ */ new Set(["foreignobject", "desc", "title", "mi", "mo", "mn", "ms", "mtext", "annotation-xml"]);
const FOREIGN_RISK = /* @__PURE__ */ new Set([
  "style",
  "script",
  "xmp",
  "iframe",
  "noembed",
  "noframes",
  "noscript",
  "textarea",
  "plaintext",
  "template",
  "foreignobject",
  "annotation-xml",
  "math",
  "b",
  "big",
  "blockquote",
  "body",
  "br",
  "center",
  "code",
  "dd",
  "div",
  "dl",
  "dt",
  "em",
  "embed",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "head",
  "hr",
  "i",
  "img",
  "li",
  "listing",
  "menu",
  "meta",
  "nobr",
  "ol",
  "p",
  "pre",
  "ruby",
  "s",
  "small",
  "span",
  "strong",
  "strike",
  "sub",
  "sup",
  "table",
  "tt",
  "u",
  "ul",
  "var",
  "font"
]);
const NEEDED = ["stag", "etag", "tn", "rtn", "an", "av", "sl", "gt", "copen", "cdo", "cend", "cdx", "bog", "rgt"];
function rawTextEnd(html, name, from) {
  for (let k = html.indexOf("</", from); k >= 0; k = html.indexOf("</", k + 2)) {
    if (html.slice(k + 2, k + 2 + name.length).toLowerCase() !== name) continue;
    const c = html[k + 2 + name.length];
    if (c === void 0 || c === ">" || c === "/" || isHtmlSpace(c)) return k;
  }
  return -1;
}
function readHtml(P, K, src) {
  const html = String(src ?? "");
  const n = html.length;
  const tags = [];
  const unsure = [];
  const comments = [];
  const foreign = [];
  const flag = (from, to, why) => unsure.push({ from, to, why });
  const read = (rule, from) => {
    const r = P.parse(html, rule, from);
    if (!r.ok) throw new Error(`HTML reference parser refused the input at ${r.error.at}: expected ${r.error.expected}`);
    return r.tree;
  };
  const tagFrom = (buf, k, stop, lt, closing, tag) => {
    const t = tag || { from: lt, end: 0, nameEnd: buf[k + 2], name: html.slice(buf[k + 1], buf[k + 2]).toLowerCase(), closing, attrs: [], selfClosing: false };
    let slashAt = -1;
    for (let j = tag ? k : k + 4; j < stop; j += 4) {
      const kind = buf[j];
      const from = buf[j + 1];
      const to = buf[j + 2];
      if (kind === K.an) {
        const c = html[from - 1];
        t.attrs.push({ name: html.slice(from, to).toLowerCase(), sep: isHtmlSpace(c) || c === "/" ? from - 1 : from, from, to, vq: -1, vFrom: -1, vTo: -1, quote: "" });
      } else if (kind === K.av) {
        const a = t.attrs[t.attrs.length - 1];
        const q = html[from];
        if (to > from && (q === '"' || q === "'")) Object.assign(a, { vq: from, quote: q, vFrom: from + 1, vTo: to - 1, to });
        else Object.assign(a, { vq: from, vFrom: from, vTo: to, to });
      } else if (kind === K.sl) slashAt = to;
      else if (kind === K.gt || kind === K.rgt) {
        t.selfClosing = slashAt === from;
        t.end = to;
        return t;
      }
    }
    return null;
  };
  let noCommentEnd = false;
  let pos = 0;
  scan: for (; ; ) {
    const { buf, top } = read("top", pos);
    let next = -1;
    for (let k = 0; k < top; k = buf[k + 3]) {
      const kind = buf[k];
      const from = buf[k + 1];
      const to = buf[k + 2];
      if (kind === K.copen) {
        const lt2 = from - 2;
        let closed = -1;
        if (!noCommentEnd) {
          const c = read("comment", to);
          for (let j = 0; j < c.top; j += 4) if (c.buf[j] === K.cend) closed = c.buf[j + 2];
          noCommentEnd = closed < 0;
        }
        if (closed >= 0) {
          comments.push({ from: lt2, to: closed });
          next = closed;
        } else {
          flag(lt2, n, "comment-unterminated");
          next = to;
        }
        break;
      }
      if (kind === K.cdo) {
        const bogus = read("bogusRest", from);
        const bogusEnd = bogus.top ? bogus.buf[2] : from;
        const sawGt = bogusEnd > from && html.startsWith(">", bogusEnd - 1);
        if (!foreign.length) {
          if (!sawGt) break scan;
          next = bogusEnd;
          break;
        }
        const c = read("cdata", to);
        const end = c.top ? c.buf[2] : to;
        const closed = end - 3 >= to && html.startsWith("]]>", end - 3);
        if (!closed) {
          if (!sawGt) break scan;
          flag(from - 2, n, "foreign-cdata");
          next = to;
          break;
        }
        if (bogusEnd < end) flag(from - 2, end, "foreign-cdata");
        next = end;
        break;
      }
      if (kind !== K.stag && kind !== K.etag) continue;
      const lt = buf[k + 1] - (kind === K.etag ? 2 : 1);
      const closing = kind === K.etag;
      const nameAt = k + 4;
      let t;
      let raw = false;
      if (buf[nameAt] === K.rtn) {
        raw = true;
        const shell = { from: lt, end: 0, nameEnd: buf[nameAt + 2], name: html.slice(buf[nameAt + 1], buf[nameAt + 2]).toLowerCase(), closing, attrs: [], selfClosing: false };
        const rest = read("tagRest", buf[nameAt + 2]);
        t = tagFrom(rest.buf, 0, rest.top, lt, closing, shell);
      } else t = tagFrom(buf, nameAt, buf[k + 3], lt, closing, null);
      if (!t) break scan;
      if (foreign.length) {
        const frame = foreign[foreign.length - 1];
        const fTop = frame.name;
        if (t.closing) {
          if (t.name === "p" || t.name === "br") flag(t.from, t.end, "foreign-breakout");
          if ((t.name === "svg" || t.name === "math") && frame.points.length) flag(t.from, t.end, "integration-point");
          if (frame.points.length && frame.points[frame.points.length - 1] === t.name) frame.points.pop();
          else if (t.name === fTop) foreign.pop();
          if (raw) {
            next = t.end;
            break;
          }
          continue;
        }
        tags.push(t);
        if (FOREIGN_RISK.has(t.name) || t.name === "svg" && fTop === "math") flag(t.from, t.end, "foreign-content");
        if (frame.points.length) flag(t.from, t.end, "integration-point");
        if ((t.name === "svg" || t.name === "math") && !t.selfClosing) foreign.push({ name: t.name, points: [] });
        else if (INTEGRATION_POINTS.has(t.name) && !t.selfClosing) frame.points.push(t.name);
        if (raw) {
          next = t.end;
          break;
        }
        continue;
      }
      if (t.closing) {
        if (raw) {
          next = t.end;
          break;
        }
        continue;
      }
      tags.push(t);
      if (t.name === "select") flag(t.from, t.end, "select");
      if (t.name === "noscript") flag(t.from, t.end, "noscript");
      if ((t.name === "svg" || t.name === "math") && !t.selfClosing) foreign.push({ name: t.name, points: [] });
      else if (t.name === "plaintext") break scan;
      else if (RAW_TEXT.has(t.name)) {
        const close = rawTextEnd(html, t.name, t.end);
        t.body = [t.end, close < 0 ? n : close];
        if (t.name === "script" && html.slice(t.end, t.body[1]).includes("<!--")) flag(t.end, t.body[1], "escaped-script");
        if (close < 0) break scan;
        next = close;
        break;
      }
      if (raw) {
        next = t.end;
        break;
      }
    }
    if (next < 0) break;
    pos = next;
  }
  P.parse("");
  return { tags, unsure, comments };
}
function makeScanHtml(parser) {
  const empty = parser.parse("");
  if (!empty.ok) throw new Error("the HTML reference parser refused an empty input");
  const kinds = Object.fromEntries(empty.tree.kinds.map((k, i) => [k, i]));
  for (const k of NEEDED) if (!Number.isInteger(kinds[k])) throw new Error(`the HTML grammar (html/grammar.ts) has no node kind "${k}", which the HTML reference reader needs`);
  return (html) => readHtml(parser, kinds, html);
}

module.exports = { RAW_TEXT, FOREIGN_RISK, NEEDED, rawTextEnd, makeScanHtml };
