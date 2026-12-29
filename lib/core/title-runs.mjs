/**
 * lib/core/title-runs.mjs — A TITLE'S RUNS AND ITS TEXT, from one scan of its raw inline source
 * (engineering/decisions/2026-12-20-title-text-and-runs.md).
 *
 * A slide title or pane heading has two forms. `text` is the plain words: the title's identity, which lens matching,
 * search, PDF bookmarks, the browser tab, aria labels and the lint read. `runs` is the same words in pieces, each with
 * its marks, for display: `[{t:'Revenue grew; '},{t:'costs',m:['em']},{t:' grew faster'}]`. `text` is the runs joined,
 * so the two cannot disagree.
 *
 * Marks kept: em, s, code, u, sup, sub, mark. Bold is dropped: a heading is already bold. u, sup, sub and mark come
 * only from raw HTML (`<u>`); any other tag is dropped and its words stay. A link keeps its words, an image gives its
 * alt text, plain. A table pipe outside a code span reads as a space.
 *
 * It reads a title the way the engine's markdown-it does, rule for rule: escapes, code spans, autolinks, raw HTML,
 * links and images, then CommonMark's emphasis and GFM's strikethrough pairing (markdown-it's `balance_pairs`).
 * Segno's inline pass (`@laticent/segno-languages/markdown`) is the authority: test/unit/core/title-runs.test.js holds
 * these runs to Segno's on every heading in the repository. Segno's InlineParser is not used here because it costs the
 * lint core 7.4 KB gzipped and the Studio's eager chunk about 10 KB; the runs move onto it at P7.
 *
 * Linear on any line (HARD RULE #32): one pass, markdown-it's backtick cache so an unclosed code span never rescans,
 * a bracket stack instead of a label scan, the openers' floor in the pairing, a tag scan that only moves forward, and
 * markdown-it's stop after an unterminated comment, so a line of unclosed `<?` is read once. Pure and fs-free, so the lint core can carry it.
 */

import { defaultLinkOk, isEscapable, isWhiteSpace } from '@laticent/segno-languages/markdown';
import { flatCopy } from './meta-memo.mjs';

/**
 * Unicode punctuation or a symbol, for CommonMark's flanking rules. The engine's own `\p{P}` and `\p{S}`, as this kernel
 * always read them, not Segno's `isPunct`: that one carries uc.micro's table (about 1.7 KB gzipped on the lint core and
 * the Studio's eager chunk) so it matches markdown-it in every engine, and the two differ only at code points a newer
 * Unicode added, beside a `*` or `_` in a title.
 */
const PUNCT = /[\p{P}\p{S}]/u;
const isPunct = (c) => (c < 0x80 ? (c >= 0x21 && c <= 0x2f) || (c >= 0x3a && c <= 0x40) || (c >= 0x5b && c <= 0x60) || (c >= 0x7b && c <= 0x7e) : PUNCT.test(String.fromCodePoint(c)));

/** @typedef {{ readonly t: string, readonly m?: readonly string[] }} TitleRun  one run: its words and its marks */

/** The marks a run may carry, in the order a run lists them. */
export const TITLE_MARKS = Object.freeze(['em', 's', 'code', 'u', 'sup', 'sub', 'mark']);
const EM = 1;
const S = 2;
const CODE = 4;
/** A strong pair, which no run carries: only `pairs` records it, for the `title-marks` lint. */
const BOLD = 128;
/** The raw HTML tags that carry a mark, to the mark's bit. */
const TAG_BIT = { u: 8, sup: 16, sub: 32, mark: 64 };
/** A run's marks for each bit set, built once. */
const MARKS_OF = [];
for (let bits = 0; bits < 128; bits++) MARKS_OF.push(Object.freeze(TITLE_MARKS.filter((_, i) => bits & (1 << i))));

/**
 * The work this module did, for the bench and the linear-time test (HARD RULE #32: count the work, never time it):
 * `scans` titles read with the full scan, `tokens` and `delims` made, `steps` taken by the scan's loop and by the
 * pairing's walk over openers. A copy the helpers in test/helpers/work-count.js cannot see shows here.
 */
export const titleStats = { scans: 0, tokens: 0, delims: 0, steps: 0 };
const stats = titleStats;

const STAR = 0x2a;
const UNDER = 0x5f;
const TILDE = 0x7e;

/** A character that can start inline syntax. A title with none of them is one plain run. */
const SPECIAL = new Set(['*', '_', '~', '`', '<', '[', ']', '\\']);
function hasSpecial(s) {
  for (let i = 0; i < s.length; i++) if (SPECIAL.has(s[i])) return true;
  return false;
}

/** The code point before `i`, as markdown-it's `scanDelims` reads it: a space at the start. */
function charBefore(s, i) {
  if (i <= 0) return 0x20;
  const c = s.charCodeAt(i - 1);
  if (c >= 0xdc00 && c <= 0xdfff && i >= 2) {
    const h = s.charCodeAt(i - 2);
    if (h >= 0xd800 && h <= 0xdbff) return (h - 0xd800) * 0x400 + (c - 0xdc00) + 0x10000;
  }
  return c;
}
const charAt = (s, i) => (i < s.length ? s.codePointAt(i) : 0x20);

/** CommonMark's flanking rule for a run between `last` and `next` (markdown-it's `scanDelims`, its middle). */
function flanking(last, next) {
  const lastP = isPunct(last);
  const nextP = isPunct(next);
  const lastW = isWhiteSpace(last);
  const nextW = isWhiteSpace(next);
  return { left: !nextW && (!nextP || lastW || lastP), right: !lastW && (!lastP || nextW || nextP), lastP, nextP };
}

/** markdown-it's `scanDelims`: the run of `marker` at `start`, and whether it may open and close. */
function scanDelims(s, start, splitWord) {
  const marker = s.charCodeAt(start);
  let pos = start;
  while (pos < s.length && s.charCodeAt(pos) === marker) pos++;
  const f = flanking(charBefore(s, start), charAt(s, pos));
  return {
    count: pos - start,
    open: f.left && (splitWord || !f.right || f.lastP),
    close: f.right && (splitWord || !f.left || f.nextP),
  };
}

/** markdown-it's `parseLinkDestination` for `<…>`: where it ends, or -1. */
function bracketedDestination(s, start) {
  for (let pos = start + 1; pos < s.length; pos++) {
    const c = s.charCodeAt(pos);
    if (c === 0x0a || c === 0x3c) return -1;
    if (c === 0x3e) return pos + 1;
    if (c === 0x5c && pos + 1 < s.length) pos++;
  }
  return -1;
}

/** markdown-it's `parseLinkDestination` for a bare destination: balanced parentheses, no space or control. */
function bareDestination(s, start) {
  let pos = start;
  let level = 0;
  while (pos < s.length) {
    const c = s.charCodeAt(pos);
    if (c <= 0x20 || c === 0x7f) break;
    if (c === 0x5c && pos + 1 < s.length) {
      pos += s.charCodeAt(pos + 1) === 0x20 ? 1 : 2;
      continue;
    }
    if (c === 0x28 && ++level > 32) return -1;
    if (c === 0x29 && level-- === 0) break;
    pos++;
  }
  return pos === start || level > 0 ? -1 : pos;
}

/** markdown-it's `parseLinkDestination`: where a destination ends, or -1. */
const linkDestination = (s, start) => (s.charCodeAt(start) === 0x3c ? bracketedDestination(s, start) : bareDestination(s, start));

/** markdown-it's `parseLinkTitle`: where a link title ends, or -1. */
function linkTitle(s, start) {
  let marker = s.charCodeAt(start);
  if (marker !== 0x22 && marker !== 0x27 && marker !== 0x28) return -1;
  if (marker === 0x28) marker = 0x29;
  for (let pos = start + 1; pos < s.length; pos++) {
    const c = s.charCodeAt(pos);
    if (c === marker) return pos + 1;
    if (c === 0x28 && marker === 0x29) return -1;
    if (c === 0x5c) pos++;
  }
  return -1;
}

const isSpaceOrLF = (c) => c === 0x20 || c === 0x09 || c === 0x0a;
function skipSpaceOrLF(s, pos) {
  while (pos < s.length && isSpaceOrLF(s.charCodeAt(pos))) pos++;
  return pos;
}

/** After a destination ending at `pos`: an optional title (space first), then space. */
function afterDestination(s, pos) {
  const at = skipSpaceOrLF(s, pos);
  const titleEnd = at < s.length && at !== pos ? linkTitle(s, at) : -1;
  return titleEnd < 0 ? at : skipSpaceOrLF(s, titleEnd);
}

/** After a `]` at `close`: where an inline link's `(dest "title")` ends, or -1 when there is none. */
function inlineLinkEnd(s, close) {
  if (s.charCodeAt(close + 1) !== 0x28) return -1;
  let pos = skipSpaceOrLF(s, close + 2);
  if (pos >= s.length) return -1;
  const destEnd = linkDestination(s, pos);
  if (destEnd >= 0) {
    const raw = s.charCodeAt(pos) === 0x3c ? s.slice(pos + 1, destEnd - 1) : s.slice(pos, destEnd);
    // A destination markdown-it refuses (`javascript:`) is left unread, so the `)` must follow at once.
    pos = afterDestination(s, defaultLinkOk(raw) ? destEnd : pos);
  }
  return s.charCodeAt(pos) === 0x29 ? pos + 1 : -1;
}

/** An autolink's address (`<https://…>`, `<a@b.c>`) at `at`, as markdown-it's autolink rule reads it. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: markdown-it's pattern; an address holds no control character.
const AUTOLINK = /^[a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^<>\x00-\x20]*$/;
const EMAIL = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
function autolinkEnd(s, at) {
  for (let pos = at + 1; pos < s.length; pos++) {
    const c = s.charCodeAt(pos);
    if (c === 0x3c) return -1;
    if (c === 0x3e) {
      const url = s.slice(at + 1, pos);
      if (AUTOLINK.test(url)) return defaultLinkOk(url) ? pos + 1 : -1;
      return EMAIL.test(url) ? pos + 1 : -1;
    }
  }
  return -1;
}

const isTagSpace = (c) => c === 0x20 || (c >= 0x09 && c <= 0x0d) || (c > 0x7f && WS.test(String.fromCharCode(c)));
const isAlpha = (c) => (c | 0x20) >= 0x61 && (c | 0x20) <= 0x7a;
const isDigit = (c) => c >= 0x30 && c <= 0x39;
const isTagNameChar = (c) => isAlpha(c) || isDigit(c) || c === 0x2d;
/** markdown-it's attribute name: `[a-zA-Z_:][a-zA-Z0-9:._-]*`. */
const isNameStart = (c) => isAlpha(c) || c === 0x5f || c === 0x3a;
const isNameChar = (c) => isNameStart(c) || isDigit(c) || c === 0x2e || c === 0x2d;
/** markdown-it's unquoted attribute value: `[^"'=<>\`\x00-\x20]`. */
const isBareValue = (c) => c > 0x20 && c !== 0x22 && c !== 0x27 && c !== 0x3d && c !== 0x3c && c !== 0x3e && c !== 0x60;
function skipWhile(s, p, test) {
  while (p < s.length && test(s.charCodeAt(p))) p++;
  return p;
}

/** An attribute value at `v` (quoted, or bare): where it ends, or -1. */
function attributeValue(s, v) {
  const quote = s.charCodeAt(v);
  if (quote === 0x22 || quote === 0x27) {
    const end = s.indexOf(quote === 0x22 ? '"' : "'", v + 1);
    return end < 0 ? -1 : end + 1;
  }
  const end = skipWhile(s, v, isBareValue);
  return end === v ? -1 : end;
}

/** One attribute after `p`: where it ends; `p` itself when none starts there (it needs space first); -1 when one
 *  starts but its value is malformed, which fails the whole tag. */
function attribute(s, p) {
  const q = skipWhile(s, p, isTagSpace);
  if (q === p || !isNameStart(s.charCodeAt(q))) return p;
  const nameEnd = skipWhile(s, q + 1, isNameChar);
  const eq = skipWhile(s, nameEnd, isTagSpace);
  if (s.charCodeAt(eq) !== 0x3d) return nameEnd;
  return attributeValue(s, skipWhile(s, eq + 1, isTagSpace));
}

/**
 * An open or close tag at `at`, as markdown-it's `HTML_TAG_RE` reads one (`<name attr="v">`, `</name >`), or null. A
 * scan, not that pattern: recheck calls the pattern exponential, and each step here moves forward or stops.
 */
function htmlTag(s, at) {
  const close = s.charCodeAt(at + 1) === 0x2f;
  const nameStart = close ? at + 2 : at + 1;
  if (!isAlpha(s.charCodeAt(nameStart))) return null;
  const nameEnd = skipWhile(s, nameStart, isTagNameChar);
  let p = nameEnd;
  // A close tag takes no attributes; an open one takes any number, each after space.
  for (let next = close ? p : attribute(s, p); next !== p; next = attribute(s, p)) {
    if (next < 0) return null;
    p = next;
  }
  p = skipWhile(s, p, isTagSpace);
  if (!close && s.charCodeAt(p) === 0x2f) p++;
  return s.charCodeAt(p) === 0x3e ? { end: p + 1, name: s.slice(nameStart, nameEnd).toLowerCase(), close } : null;
}

/** What a comment, processing instruction, CDATA section or declaration at `at` must end with, and where its body
 *  starts; `{ end }` for the two empty comments; null for none of them. */
function specialOpener(s, at) {
  if (s.startsWith('<!--', at)) {
    if (s.startsWith('>', at + 4)) return { end: at + 5 };
    if (s.startsWith('->', at + 4)) return { end: at + 6 };
    return { from: at + 4, closer: '-->' };
  }
  if (s.startsWith('<![CDATA[', at)) return { from: at + 9, closer: ']]>' };
  if (s.charCodeAt(at + 1) === 0x3f) return { from: at + 2, closer: '?>' };
  if (s.charCodeAt(at + 1) === 0x21 && isAlpha(s.charCodeAt(at + 2))) return { from: at + 3, closer: '>' };
  return null;
}

/**
 * Raw HTML at `at`, as markdown-it's `html_inline` reads it: `{ end, name, close }` for a tag, `{ end }` for a comment,
 * processing instruction, declaration or CDATA, or null. Once one of the last four runs unterminated, `state.stop` turns
 * every later one away unread, as markdown-it's `skipHtmlSpecial` does, so a line of unclosed `<?` is scanned once.
 */
function rawHtml(s, at, state) {
  if (at + 2 >= s.length) return null;
  const c = s.charCodeAt(at + 1);
  if (isAlpha(c) || c === 0x2f) return htmlTag(s, at);
  const open = specialOpener(s, at);
  if (!open || open.end) return open;
  if (state.stop) return null;
  const e = s.indexOf(open.closer, open.from);
  if (e < 0) state.stop = true;
  return e < 0 ? null : { end: e + open.closer.length };
}

/** CommonMark's rule of three: a run that can both open and close never pairs with one whose lengths sum to a
 *  multiple of 3, unless both are multiples of 3. */
const oddMatch = (opener, closer) =>
  (opener.close || closer.open) && (opener.length + closer.length) % 3 === 0 && (opener.length % 3 !== 0 || closer.length % 3 !== 0);

/** The nearest opener below `from` that `closer` pairs with, never at or below `floor`, or -1. */
function findOpener(delims, closer, from, floor, jumps) {
  for (let oi = from; oi > floor; oi -= jumps[oi] + 1) {
    stats.steps++;
    const opener = delims[oi];
    if (opener.marker === closer.marker && opener.open && opener.end < 0 && !oddMatch(opener, closer)) return oi;
  }
  return -1;
}

/**
 * markdown-it's `balance_pairs` over one level's delimiters: each closer pairs with the nearest opener it may, by the
 * rule of three, never looking below the openers' floor twice. Sets `end` on each paired opener.
 */
function balancePairs(delims) {
  const bottom = new Map();
  const jumps = [];
  let header = 0;
  let lastToken = -2;
  for (let ci = 0; ci < delims.length; ci++) {
    const closer = delims[ci];
    jumps.push(0);
    if (delims[header].marker !== closer.marker || lastToken !== closer.token - 1) header = ci;
    lastToken = closer.token;
    if (!closer.close) continue;
    if (!bottom.has(closer.marker)) bottom.set(closer.marker, [-1, -1, -1, -1, -1, -1]);
    const floors = bottom.get(closer.marker);
    const slot = (closer.open ? 3 : 0) + (closer.length % 3);
    const from = header - jumps[header] - 1;
    const oi = findOpener(delims, closer, from, floors[slot], jumps);
    if (oi < 0) {
      floors[slot] = from;
      continue;
    }
    const lastJump = oi > 0 && !delims[oi - 1].open ? jumps[oi - 1] + 1 : 0;
    jumps[ci] = ci - oi + lastJump;
    jumps[oi] = lastJump;
    closer.open = false;
    delims[oi].end = ci;
    delims[oi].close = false;
    lastToken = -2;
  }
}

/** A `~~` pair: its markers become a strikethrough (none in alt text), and a lone `~` before the close moves after it. */
function markTilde(tokens, open, close, alt) {
  tokens[open.token].ev = alt ? 0 : S;
  tokens[close.token].ev = alt ? 0 : -S;
  tokens[open.token].pair = S;
  tokens[open.token].t = '';
  tokens[close.token].t = '';
  const prev = tokens[close.token - 1];
  if (prev?.lone && prev.t === '~') {
    tokens[close.token - 1] = tokens[close.token];
    tokens[close.token] = prev;
  }
}

/** Whether the pair at `i` sits inside the pair before it, run against run: markdown-it's strong. */
function isStrong(delims, i) {
  const open = delims[i];
  const before = delims[i - 1];
  return !!before && before.end === open.end + 1 && before.marker === open.marker && before.token === open.token - 1 && delims[open.end + 1].token === delims[open.end].token + 1;
}

/** A `*` or `_` pair: em, or strong (dropped: a heading is already bold); its markers carry no text. Returns how many
 *  delimiters it used. */
function markEmphasis(tokens, delims, i, alt) {
  const open = delims[i];
  const close = delims[open.end];
  const strong = isStrong(delims, i);
  tokens[open.token].ev = strong || alt ? 0 : EM;
  tokens[close.token].ev = strong || alt ? 0 : -EM;
  tokens[open.token].t = '';
  tokens[close.token].t = '';
  if (!strong) return 1;
  tokens[open.token].pair = BOLD;
  tokens[delims[i - 1].token].t = '';
  tokens[delims[open.end + 1].token].t = '';
  return 2;
}

/** markdown-it's emphasis and strikethrough post-processing over one level: each pair's tokens become marks. An
 *  image's alt text is plain: its pairs drop their markers and mark nothing. */
function pairUp(tokens, delims, alt = false) {
  stats.steps += delims.length;
  balancePairs(delims);
  for (let i = delims.length - 1; i >= 0; i--) {
    const open = delims[i];
    if (open.end < 0) continue;
    if (open.marker === TILDE) markTilde(tokens, open, delims[open.end], alt);
    else i -= markEmphasis(tokens, delims, i, alt) - 1;
  }
}

/** The scan's state over one title: its tokens, the one delimiter list, the open brackets, and the caches. */
class Scan {
  constructor(s) {
    this.s = s;
    this.i = 0;
    this.tokens = [];
    // ONE delimiter list, every delimiter in source order. An open bracket remembers where its own begin (`from`): a
    // link that closes pairs only those, then drops them, so each delimiter is paired once and copied once (#32).
    this.delims = [];
    this.brackets = []; // open `[` and `![`: { token, image, from, tagBits, tagDepth }
    // A link closes every `[` below it (CommonMark §6.3): the brackets below `floor` on the stack, images aside, are
    // inactive. Popping below the floor lowers it, so a bracket opened after never inherits it.
    this.floor = 0;
    this.backticks = new Map(); // markdown-it's backtick cache: run length → the last run of that length seen
    this.backticksScanned = false;
    this.html = { stop: false };
    this.tagDepth = { u: 0, sup: 0, sub: 0, mark: 0 }; // a tag nested in itself closes once per open
    this.tagBits = 0;
    this.text = '';
  }
  flush() {
    if (this.text) this.tokens.push({ t: this.text, bits: this.tagBits });
    this.text = '';
  }
  push(t, extra) {
    this.tokens.push({ t, bits: this.tagBits, ...extra });
    return this.tokens.length - 1;
  }
  /** Literal text from here to `end`. */
  take(end, text = this.s.slice(this.i, end)) {
    this.text += text;
    this.i = end;
    return true;
  }
  /** markdown-it's backtick search: the next run of exactly `len` after `from`, or -1; a failed search is remembered. */
  closer(len, from) {
    if (this.backticksScanned && (this.backticks.get(len) ?? 0) <= this.i) return -1;
    const s = this.s;
    for (let m = s.indexOf('`', from); m !== -1; m = s.indexOf('`', from)) {
      from = skipWhile(s, m + 1, (c) => c === 0x60);
      if (from - m === len) return m;
      this.backticks.set(from - m, m);
    }
    this.backticksScanned = true;
    return -1;
  }
  /** A raw tag's effect: u, sup, sub and mark open and close their mark (a token of their own, as markdown-it's
   *  html_inline is, so a delimiter run never reads through a tag); any other tag is a space. */
  tag(tag) {
    this.flush();
    const bit = tag.name ? TAG_BIT[tag.name] : 0;
    if (!bit) return this.push(' ');
    this.tagDepth[tag.name] = Math.max(0, this.tagDepth[tag.name] + (tag.close ? -1 : 1));
    this.tagBits = this.tagDepth[tag.name] ? this.tagBits | bit : this.tagBits & ~bit;
    return this.push('');
  }
  /** A link or image that closed at a `]` ending at `end`: pair its own delimiters, drop its brackets. */
  link(open, end) {
    pairUp(this.tokens, this.delims.slice(open.from), open.image);
    this.delims.length = open.from;
    this.tokens[open.token].t = '';
    if (open.image) {
      // An image gives its alt text, plain: no code, no tag marks, and a tag inside it marks nothing after it. The
      // range is marked at its ends and read once at the end, so nested images cost nothing extra.
      this.tokens[open.token].altOpen = (this.tokens[open.token].altOpen ?? 0) + 1;
      this.tokens.push({ t: '', bits: 0, altClose: 1 });
      this.tagBits = open.tagBits;
      Object.assign(this.tagDepth, open.tagDepth);
    } else this.floor = this.brackets.length;
    this.i = end;
    return true;
  }
  run() {
    while (this.i < this.s.length) {
      stats.steps++;
      const rule = RULES[this.s.charCodeAt(this.i)];
      if (!rule?.(this)) this.take(this.i + 1);
    }
    this.flush();
    // Brackets never closed leave their delimiters in the list: they pair at the top level.
    pairUp(this.tokens, this.delims);
    stats.tokens += this.tokens.length;
    stats.delims += this.delims.length;
    return this.tokens;
  }
}

/** `\`: an escaped character is literal, a line break is a space, anything else keeps the backslash. */
function escapeRule(sc) {
  const n = sc.s.charCodeAt(sc.i + 1);
  if (n === 0x0a) return sc.take(sc.i + 2, ' ');
  if (sc.i + 1 < sc.s.length && isEscapable(n)) return sc.take(sc.i + 2, sc.s[sc.i + 1]);
  return sc.take(sc.i + 1, '\\');
}

/** A code span: a run of backticks to the next run of the same length; unclosed, the run is text. */
function codeRule(sc) {
  const end = skipWhile(sc.s, sc.i, (c) => c === 0x60);
  const len = end - sc.i;
  const close = sc.closer(len, end);
  if (close < 0) return sc.take(end);
  sc.flush();
  let body = sc.s.slice(end, close).replace(/\n/g, ' ');
  if (body.length > 2 && body[0] === ' ' && body[body.length - 1] === ' ') body = body.slice(1, -1);
  sc.tokens.push({ t: body, bits: sc.tagBits | CODE });
  sc.i = close + len;
  return true;
}

/** `<`: an autolink shows its address; raw HTML is a tag's mark or a space; anything else is text. */
function angleRule(sc) {
  const auto = autolinkEnd(sc.s, sc.i);
  if (auto >= 0) return sc.take(auto, sc.s.slice(sc.i + 1, auto - 1));
  const tag = rawHtml(sc.s, sc.i, sc.html);
  if (!tag) return false;
  sc.tag(tag);
  sc.i = tag.end;
  return true;
}

/** `*`, `_` or `~`: a delimiter run, one delimiter per character (per pair for `~~`); a single `~` is text. */
function delimiterRule(sc) {
  const ch = sc.s.charCodeAt(sc.i);
  const run = scanDelims(sc.s, sc.i, ch !== UNDER);
  if (ch === TILDE && run.count < 2) return false;
  sc.flush();
  const tilde = ch === TILDE;
  if (tilde && run.count % 2) sc.push('~', { lone: true });
  const unit = tilde ? 2 : 1;
  for (let k = tilde ? run.count % 2 : 0; k < run.count; k += unit) {
    const token = sc.push(sc.s.slice(sc.i + k, sc.i + k + unit));
    sc.delims.push({ marker: ch, length: tilde ? 0 : run.count, token, end: -1, open: run.open, close: run.close });
  }
  sc.i += run.count;
  return true;
}

/** `[` or `![`: an open bracket. */
function bracketRule(sc) {
  const image = sc.s.charCodeAt(sc.i) === 0x21;
  if (image && sc.s.charCodeAt(sc.i + 1) !== 0x5b) return false;
  sc.flush();
  const token = sc.push(image ? '![' : '[');
  sc.brackets.push({ token, image, from: sc.delims.length, tagBits: sc.tagBits, tagDepth: { ...sc.tagDepth } });
  sc.i += image ? 2 : 1;
  return true;
}

/** `]`: closes the nearest open bracket as a link when an inline destination follows and it is active; else text. */
function closeRule(sc) {
  if (!sc.brackets.length) return false;
  sc.flush();
  const open = sc.brackets.pop();
  const active = open.image || sc.brackets.length >= sc.floor;
  sc.floor = Math.min(sc.floor, sc.brackets.length);
  const end = active ? inlineLinkEnd(sc.s, sc.i) : -1;
  if (end >= 0) return sc.link(open, end);
  // Not a link: its delimiters stay in the list for the level outside, and both brackets stay as text.
  sc.push(']');
  sc.i++;
  return true;
}

/** The rule for each character that can start inline syntax, by its code. */
const RULES = [];
RULES[0x5c] = escapeRule;
RULES[0x60] = codeRule;
RULES[0x3c] = angleRule;
RULES[STAR] = delimiterRule;
RULES[UNDER] = delimiterRule;
RULES[TILDE] = delimiterRule;
RULES[0x5b] = bracketRule;
RULES[0x21] = bracketRule;
RULES[0x5d] = closeRule;

/** JavaScript's whitespace, as `clean` always collapsed it. */
const WS = /\s/;

/** Writes runs: pipes outside code as spaces, whitespace collapsed across runs, neighbors with the same marks merged. */
class RunWriter {
  constructor() {
    this.out = [];
    this.space = true; // the last character written was a space (or nothing yet)
  }
  piece(t, code) {
    let piece = '';
    for (const c of t) {
      const blank = (c === '|' && !code) || ((c <= ' ' || c > '~') && WS.test(c));
      if (!blank) piece += c;
      else if (!this.space) piece += ' ';
      this.space = blank;
    }
    return piece;
  }
  write(t, bits) {
    const piece = this.piece(t, bits & CODE);
    if (!piece) return;
    const last = this.out[this.out.length - 1];
    if (last?.bits === bits) last.t += piece;
    else this.out.push({ t: piece, bits });
  }
  /** The runs, the last one's trailing space trimmed, each frozen. */
  done() {
    const last = this.out[this.out.length - 1];
    if (last?.t.endsWith(' ')) last.t = last.t.slice(0, -1);
    if (last && !last.t) this.out.pop();
    return this.out.map(({ t, bits }) => Object.freeze(bits ? { t, m: MARKS_OF[bits] } : { t }));
  }
}

/** The runs of `s`, read from its tokens: marks from the pairs (counted, so they nest) and the fixed bits. An image's
 *  alt text is plain: no pair around the image marks it either, as markdown-it renders alt text. */
function runsOf(s) {
  const w = new RunWriter();
  const depth = { [EM]: 0, [S]: 0 };
  let alt = 0;
  let pairs = 0;
  for (const tok of new Scan(s).run()) {
    pairs |= tok.pair ?? 0;
    alt += (tok.altOpen ?? 0) - (tok.altClose ?? 0);
    if (tok.ev) depth[Math.abs(tok.ev)] += Math.sign(tok.ev);
    else if (tok.t) w.write(tok.t, alt > 0 ? 0 : tok.bits | (depth[EM] > 0 ? EM : 0) | (depth[S] > 0 ? S : 0));
  }
  return { runs: w.done(), pairs };
}

/** Hold marks (U+E000, U+E001) an icon font's glyphs may leave: dropped first, as the player does. */
const HOLD_MARKS = /[\uE000\uE001]/g;

const CACHE_MAX = 4096;
const cache = new Map();

/**
 * One title's two forms, read once and cached on the raw string, and whether its source pairs `**`/`__` (`bold`, which
 * the runs drop) or `~~` (`strike`), alt text included, for the `title-marks` lint.
 * @param {string} raw  the title's raw inline source
 * @returns {{ text: string, runs: readonly TitleRun[], bold: boolean, strike: boolean }}
 */
export function titleForms(raw) {
  let hit = cache.get(String(raw ?? ''));
  if (hit) return hit;
  // The key and the words are read from a flat copy: a title is a slice of its slide, and a kept slice keeps the whole deck
  // alive, one per letter typed in a title (lib/core/meta-memo.mjs).
  const s = flatCopy(raw ?? '');
  // markdown-it's normalize: a `\r\n` or a lone `\r` is a line break.
  let src = s.replace(HOLD_MARKS, '');
  if (src.includes('\r')) src = src.split('\r\n').join('\n').split('\r').join('\n');
  let runs;
  let pairs = 0;
  if (!hasSpecial(src)) {
    const t = src.replace(/[\s|]+/g, ' ').trim();
    runs = t ? [Object.freeze({ t })] : [];
  } else {
    stats.scans++;
    ({ runs, pairs } = runsOf(src));
  }
  hit = Object.freeze({ text: runs.map((r) => r.t).join(''), runs: Object.freeze(runs), bold: !!(pairs & BOLD), strike: !!(pairs & S) });
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(s, hit);
  return hit;
}

/** A title's runs, for display. */
export const titleRuns = (raw) => titleForms(raw).runs;

/** A title's plain text, its identity: the runs joined. */
export const titleText = (raw) => titleForms(raw).text;
