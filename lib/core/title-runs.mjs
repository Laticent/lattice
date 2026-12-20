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

/** markdown-it's `scanDelims`: the run of `marker` at `start`, and whether it may open and close. */
function scanDelims(s, start, splitWord) {
  const marker = s.charCodeAt(start);
  let pos = start;
  while (pos < s.length && s.charCodeAt(pos) === marker) pos++;
  const last = charBefore(s, start);
  const next = charAt(s, pos);
  const lastP = isPunct(last);
  const nextP = isPunct(next);
  const lastW = isWhiteSpace(last);
  const nextW = isWhiteSpace(next);
  const left = !nextW && (!nextP || lastW || lastP);
  const right = !lastW && (!lastP || nextW || nextP);
  return {
    count: pos - start,
    open: left && (splitWord || !right || lastP),
    close: right && (splitWord || !left || nextP),
  };
}

/** markdown-it's `parseLinkDestination`: where a destination ends, or -1. */
function linkDestination(s, start) {
  let pos = start;
  const max = s.length;
  if (s.charCodeAt(pos) === 0x3c) {
    for (pos++; pos < max; pos++) {
      const c = s.charCodeAt(pos);
      if (c === 0x0a || c === 0x3c) return -1;
      if (c === 0x3e) return pos + 1;
      if (c === 0x5c && pos + 1 < max) pos++;
    }
    return -1;
  }
  let level = 0;
  while (pos < max) {
    const c = s.charCodeAt(pos);
    if (c === 0x20 || c < 0x20 || c === 0x7f) break;
    if (c === 0x5c && pos + 1 < max) {
      pos += s.charCodeAt(pos + 1) === 0x20 ? 1 : 2;
      continue;
    }
    if (c === 0x28 && ++level > 32) return -1;
    if (c === 0x29) {
      if (level === 0) break;
      level--;
    }
    pos++;
  }
  return pos === start || level !== 0 ? -1 : pos;
}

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

/** After a `]` at `close`: where an inline link's `(dest "title")` ends, or -1 when there is none. */
function inlineLinkEnd(s, close) {
  let pos = close + 1;
  if (s.charCodeAt(pos) !== 0x28) return -1;
  pos++;
  while (pos < s.length && isSpaceOrLF(s.charCodeAt(pos))) pos++;
  if (pos >= s.length) return -1;
  const destEnd = linkDestination(s, pos);
  if (destEnd >= 0) {
    const raw = s.charCodeAt(pos) === 0x3c ? s.slice(pos + 1, destEnd - 1) : s.slice(pos, destEnd);
    if (defaultLinkOk(raw)) pos = destEnd;
    const start = pos;
    while (pos < s.length && isSpaceOrLF(s.charCodeAt(pos))) pos++;
    const titleEnd = pos < s.length && start !== pos ? linkTitle(s, pos) : -1;
    if (titleEnd >= 0) {
      pos = titleEnd;
      while (pos < s.length && isSpaceOrLF(s.charCodeAt(pos))) pos++;
    }
  }
  return pos < s.length && s.charCodeAt(pos) === 0x29 ? pos + 1 : -1;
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
/** markdown-it's attribute name: `[a-zA-Z_:][a-zA-Z0-9:._-]*`. */
const isNameStart = (c) => isAlpha(c) || c === 0x5f || c === 0x3a;
const isNameChar = (c) => isNameStart(c) || isDigit(c) || c === 0x2e || c === 0x2d;
/** markdown-it's unquoted attribute value: `[^"'=<>\`\x00-\x20]`. */
const isBareValue = (c) => c > 0x20 && c !== 0x22 && c !== 0x27 && c !== 0x3d && c !== 0x3c && c !== 0x3e && c !== 0x60;

/**
 * An open or close tag at `at`, as markdown-it's `HTML_TAG_RE` reads one (`<name attr="v">`, `</name >`), or null. A
 * scan, not that pattern: recheck calls the pattern exponential, and each step here moves forward or stops.
 */
function htmlTag(s, at) {
  let p = at + 1;
  const close = s.charCodeAt(p) === 0x2f;
  if (close) p++;
  if (!isAlpha(s.charCodeAt(p))) return null;
  const nameStart = p;
  while (isAlpha(s.charCodeAt(p)) || isDigit(s.charCodeAt(p)) || s.charCodeAt(p) === 0x2d) p++;
  const name = s.slice(nameStart, p).toLowerCase();
  if (close) {
    while (isTagSpace(s.charCodeAt(p))) p++;
    return s.charCodeAt(p) === 0x3e ? { end: p + 1, name, close: true } : null;
  }
  for (;;) {
    let q = p;
    while (isTagSpace(s.charCodeAt(q))) q++;
    // An attribute needs space before its name.
    if (q === p || !isNameStart(s.charCodeAt(q))) break;
    q++;
    while (isNameChar(s.charCodeAt(q))) q++;
    let v = q;
    while (isTagSpace(s.charCodeAt(v))) v++;
    if (s.charCodeAt(v) === 0x3d) {
      v++;
      while (isTagSpace(s.charCodeAt(v))) v++;
      const quote = s.charCodeAt(v);
      if (quote === 0x22 || quote === 0x27) {
        const end = s.indexOf(quote === 0x22 ? '"' : "'", v + 1);
        if (end < 0) return null;
        q = end + 1;
      } else {
        const from = v;
        while (v < s.length && isBareValue(s.charCodeAt(v))) v++;
        if (v === from) return null;
        q = v;
      }
    }
    p = q;
  }
  while (isTagSpace(s.charCodeAt(p))) p++;
  if (s.charCodeAt(p) === 0x2f) p++;
  return s.charCodeAt(p) === 0x3e ? { end: p + 1, name, close: false } : null;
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
  if (c !== 0x21 && c !== 0x3f) return null;
  let from;
  let closer;
  if (s.startsWith('<!--', at)) {
    if (s.startsWith('>', at + 4)) return { end: at + 5 };
    if (s.startsWith('->', at + 4)) return { end: at + 6 };
    from = at + 4;
    closer = '-->';
  } else if (s.startsWith('<![CDATA[', at)) {
    from = at + 9;
    closer = ']]>';
  } else if (c === 0x3f) {
    from = at + 2;
    closer = '?>';
  } else if (isAlpha(s.charCodeAt(at + 2))) {
    from = at + 3;
    closer = '>';
  } else return null;
  if (state.stop) return null;
  const e = s.indexOf(closer, from);
  if (e < 0) {
    state.stop = true;
    return null;
  }
  return { end: e + closer.length };
}

/**
 * markdown-it's `balance_pairs` over one level's delimiters: each closer pairs with the nearest opener it may, by the
 * rule of three, never looking below the openers' floor twice. Sets `end` on each paired opener.
 */
function balancePairs(delims) {
  const max = delims.length;
  if (!max) return;
  const bottom = new Map();
  const jumps = [];
  let header = 0;
  let lastToken = -2;
  for (let ci = 0; ci < max; ci++) {
    const closer = delims[ci];
    jumps.push(0);
    if (delims[header].marker !== closer.marker || lastToken !== closer.token - 1) header = ci;
    lastToken = closer.token;
    if (!closer.close) continue;
    if (!bottom.has(closer.marker)) bottom.set(closer.marker, [-1, -1, -1, -1, -1, -1]);
    const floors = bottom.get(closer.marker);
    const slot = (closer.open ? 3 : 0) + (closer.length % 3);
    let oi = header - jumps[header] - 1;
    let newMin = oi;
    for (; oi > floors[slot]; oi -= jumps[oi] + 1) {
      stats.steps++;
      const opener = delims[oi];
      if (opener.marker !== closer.marker || !opener.open || opener.end >= 0) continue;
      const odd = (opener.close || closer.open) && (opener.length + closer.length) % 3 === 0 && (opener.length % 3 !== 0 || closer.length % 3 !== 0);
      if (odd) continue;
      const lastJump = oi > 0 && !delims[oi - 1].open ? jumps[oi - 1] + 1 : 0;
      jumps[ci] = ci - oi + lastJump;
      jumps[oi] = lastJump;
      closer.open = false;
      opener.end = ci;
      opener.close = false;
      newMin = -1;
      lastToken = -2;
      break;
    }
    if (newMin !== -1) floors[slot] = newMin;
  }
}

/** markdown-it's emphasis and strikethrough post-processing over one level: each pair's tokens become marks. */
function pairUp(tokens, delims, alt = false) {
  stats.steps += delims.length;
  balancePairs(delims);
  for (let i = delims.length - 1; i >= 0; i--) {
    const open = delims[i];
    if (open.end < 0) continue;
    const close = delims[open.end];
    if (open.marker === TILDE) {
      tokens[open.token].ev = alt ? 0 : S;
      tokens[close.token].ev = alt ? 0 : -S;
      tokens[open.token].t = '';
      tokens[close.token].t = '';
      // A lone `~` from an odd run sits before the close; markdown-it moves it after.
      const prev = tokens[close.token - 1];
      if (prev && prev.t === '~' && prev.lone) {
        tokens[close.token - 1] = tokens[close.token];
        tokens[close.token] = prev;
      }
      continue;
    }
    const strong =
      i > 0 &&
      delims[i - 1].end === open.end + 1 &&
      delims[i - 1].marker === open.marker &&
      delims[i - 1].token === open.token - 1 &&
      delims[open.end + 1].token === close.token + 1;
    // Strong is dropped: its tokens carry no text and no mark.
    // An image's alt text is plain: its pairs drop their markers and mark nothing.
    tokens[open.token].ev = strong || alt ? 0 : EM;
    tokens[close.token].ev = strong || alt ? 0 : -EM;
    tokens[open.token].t = '';
    tokens[close.token].t = '';
    if (strong) {
      tokens[delims[i - 1].token].t = '';
      tokens[delims[open.end + 1].token].t = '';
      i--;
    }
  }
}

/** One title's tokens: text pieces with their fixed bits, delimiters paired, links and tags resolved. */
function tokenize(s) {
  const tokens = [];
  // ONE delimiter list, every delimiter in source order. An open bracket remembers where its own begin (`from`): a
  // link that closes pairs only those, then drops them, so each delimiter is paired once and copied once (#32).
  const delims = [];
  const brackets = []; // open `[` and `![`: { token, image, from, tagBits, tagDepth }
  // A link closes every `[` below it (CommonMark §6.3): the brackets below `floor` on the stack, images aside, are
  // inactive. Popping below the floor lowers it, so a bracket opened after never inherits it.
  let floor = 0;
  const backticks = new Map(); // markdown-it's backtick cache: run length → the last run of that length seen
  let backticksScanned = false;
  const htmlState = { stop: false };
  const tagDepth = { u: 0, sup: 0, sub: 0, mark: 0 }; // a tag nested in itself closes once per open
  let tagBits = 0;
  let text = '';
  const flush = () => {
    if (text) tokens.push({ t: text, bits: tagBits });
    text = '';
  };
  let i = 0;
  while (i < s.length) {
    stats.steps++;
    const ch = s.charCodeAt(i);
    if (ch === 0x5c) {
      const n = s.charCodeAt(i + 1);
      if (n === 0x0a) {
        // A hard break: a space.
        text += ' ';
        i += 2;
      } else if (i + 1 < s.length && isEscapable(n)) {
        text += s[i + 1];
        i += 2;
      } else {
        text += '\\';
        i++;
      }
      continue;
    }
    if (ch === 0x60) {
      let end = i;
      while (s.charCodeAt(end) === 0x60) end++;
      const len = end - i;
      let close = -1;
      if (!(backticksScanned && (backticks.get(len) ?? 0) <= i)) {
        let at = end;
        for (let m = s.indexOf('`', at); m !== -1; m = s.indexOf('`', at)) {
          at = m + 1;
          while (s.charCodeAt(at) === 0x60) at++;
          if (at - m === len) {
            close = m;
            break;
          }
          backticks.set(at - m, m);
        }
        if (close < 0) backticksScanned = true;
      }
      if (close < 0) {
        text += s.slice(i, end);
        i = end;
        continue;
      }
      flush();
      let body = s.slice(end, close).replace(/\n/g, ' ');
      if (body.length > 2 && body[0] === ' ' && body[body.length - 1] === ' ') body = body.slice(1, -1);
      tokens.push({ t: body, bits: tagBits | CODE, code: true });
      i = close + len;
      continue;
    }
    if (ch === 0x3c) {
      const auto = autolinkEnd(s, i);
      if (auto >= 0) {
        text += s.slice(i + 1, auto - 1);
        i = auto;
        continue;
      }
      const tag = rawHtml(s, i, htmlState);
      if (tag) {
        flush();
        const bit = tag.name ? TAG_BIT[tag.name] : 0;
        if (bit) {
          tagDepth[tag.name] = Math.max(0, tagDepth[tag.name] + (tag.close ? -1 : 1));
          tagBits = tagDepth[tag.name] ? tagBits | bit : tagBits & ~bit;
          // A token of its own, as markdown-it's html_inline is: a delimiter run never reads through a tag.
          tokens.push({ t: '', bits: tagBits });
        }
        else tokens.push({ t: ' ', bits: tagBits });
        i = tag.end;
        continue;
      }
      text += '<';
      i++;
      continue;
    }
    if (ch === STAR || ch === UNDER || ch === TILDE) {
      const run = scanDelims(s, i, ch !== UNDER);
      if (ch === TILDE && run.count < 2) {
        text += '~';
        i++;
        continue;
      }
      flush();
      const list = delims;
      if (ch === TILDE) {
        let n = run.count;
        if (n % 2) {
          tokens.push({ t: '~', bits: tagBits, lone: true });
          n--;
        }
        for (let k = 0; k < n; k += 2) {
          tokens.push({ t: '~~', bits: tagBits });
          list.push({ marker: TILDE, length: 0, token: tokens.length - 1, end: -1, open: run.open, close: run.close });
        }
      } else {
        for (let k = 0; k < run.count; k++) {
          tokens.push({ t: s[i], bits: tagBits });
          list.push({ marker: ch, length: run.count, token: tokens.length - 1, end: -1, open: run.open, close: run.close });
        }
      }
      i += run.count;
      continue;
    }
    if (ch === 0x5b || (ch === 0x21 && s.charCodeAt(i + 1) === 0x5b)) {
      flush();
      const image = ch === 0x21;
      tokens.push({ t: image ? '![' : '[', bits: tagBits });
      brackets.push({ token: tokens.length - 1, image, from: delims.length, tagBits, tagDepth: { ...tagDepth } });
      i += image ? 2 : 1;
      continue;
    }
    if (ch === 0x5d && brackets.length) {
      flush();
      const open = brackets.pop();
      const active = open.image || brackets.length >= floor;
      if (brackets.length < floor) floor = brackets.length;
      const end = active ? inlineLinkEnd(s, i) : -1;
      if (end < 0) {
        // Not a link: its delimiters stay in the list for the level outside, and both brackets stay as text.
        tokens.push({ t: ']', bits: tagBits });
        i++;
        continue;
      }
      pairUp(tokens, delims.slice(open.from), open.image);
      delims.length = open.from;
      tokens[open.token].t = '';
      if (open.image) {
        // An image gives its alt text, plain: no code, no tag marks, and a tag inside it marks nothing after it. The
        // range is marked at its ends and read once at the end, so nested images cost nothing extra.
        tokens[open.token].altOpen = (tokens[open.token].altOpen ?? 0) + 1;
        tokens.push({ t: '', bits: 0, altClose: 1 });
        tagBits = open.tagBits;
        Object.assign(tagDepth, open.tagDepth);
      } else floor = brackets.length;
      i = end;
      continue;
    }
    text += s[i];
    i++;
  }
  flush();
  // Brackets never closed leave their delimiters in the list: they pair at the top level.
  pairUp(tokens, delims);
  stats.tokens += tokens.length;
  stats.delims += delims.length;
  return tokens;
}

/** JavaScript's whitespace, as `clean` always collapsed it. */
const WS = /\s/;

/** The runs of `s`, read from its tokens: marks from the pairs and the fixed bits, pipes outside code as spaces,
 *  whitespace collapsed across runs, the ends trimmed, neighbors with the same marks merged. */
function runsOf(s) {
  const out = [];
  let em = 0;
  let st = 0;
  let space = true; // the last character written was a space (or nothing yet)
  const write = (t, bits) => {
    let piece = '';
    for (let k = 0; k < t.length; k++) {
      const c = t[k];
      const blank = (c === '|' && !(bits & CODE)) || ((c <= ' ' || c > '~') && WS.test(c));
      if (blank) {
        if (!space) piece += ' ';
        space = true;
      } else {
        piece += c;
        space = false;
      }
    }
    if (!piece) return;
    const last = out[out.length - 1];
    if (last && last.bits === bits) last.t += piece;
    else out.push({ t: piece, bits });
  };
  let alt = 0;
  for (const tok of tokenize(s)) {
    if (tok.altOpen) alt += tok.altOpen;
    if (tok.altClose) alt -= tok.altClose;
    if (tok.ev) {
      if (tok.ev === EM) em++;
      else if (tok.ev === -EM) em--;
      else if (tok.ev === S) st++;
      else if (tok.ev === -S) st--;
      continue;
    }
    if (!tok.t) continue;
    write(tok.t, (alt > 0 ? 0 : tok.bits) | (em > 0 ? EM : 0) | (st > 0 ? S : 0));
  }
  if (out.length) {
    const last = out[out.length - 1];
    if (last.t.endsWith(' ')) last.t = last.t.slice(0, -1);
    if (!last.t) out.pop();
  }
  return out.map(({ t, bits }) => Object.freeze(bits ? { t, m: MARKS_OF[bits] } : { t }));
}

/** Hold marks (U+E000, U+E001) an icon font's glyphs may leave: dropped first, as the player does. */
const HOLD_MARKS = /[\uE000\uE001]/g;

const CACHE_MAX = 4096;
const cache = new Map();

/**
 * One title's two forms, read once and cached on the raw string.
 * @param {string} raw  the title's raw inline source
 * @returns {{ text: string, runs: readonly TitleRun[] }}
 */
export function titleForms(raw) {
  const s = String(raw ?? '');
  let hit = cache.get(s);
  if (hit) return hit;
  // markdown-it's normalize: a `\r\n` or a lone `\r` is a line break.
  let src = s.replace(HOLD_MARKS, '');
  if (src.includes('\r')) src = src.split('\r\n').join('\n').split('\r').join('\n');
  let runs;
  if (!hasSpecial(src)) {
    const t = src.replace(/[\s|]+/g, ' ').trim();
    runs = t ? [Object.freeze({ t })] : [];
  } else {
    stats.scans++;
    runs = runsOf(src);
  }
  hit = Object.freeze({ text: runs.map((r) => r.t).join(''), runs: Object.freeze(runs) });
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(s, hit);
  return hit;
}

/** A title's runs, for display. */
export const titleRuns = (raw) => titleForms(raw).runs;

/** A title's plain text, its identity: the runs joined. */
export const titleText = (raw) => titleForms(raw).text;
