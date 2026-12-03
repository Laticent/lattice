/**
 * css-comments.mjs — the canonical CSS comment walk (lib/core/css-comments.mjs `eachCssRun`, `maskCssComments`) as it
 * was before Segno P5c read it with the one CSS tokenizer.
 *
 * Frozen verbatim from lib/core/css-comments.mjs at fc029555 (the walk only; the docblocks are in git history). It is
 * the failing arm of test/unit/core/css-comments-differential.test.js: it opened a comment at `\/*`, where CSS reads an
 * escaped `/`, and masked a live remote `url()` past the security gates. Nothing in lib/ may read it. Do not fix bugs
 * here. Delete it when nobody reads it.
 */
function urlTokenStart(text, i) {
  // `url` `(` — the ident is case-insensitive, and CSS allows no whitespace before `(`.
  if ((text.charCodeAt(i) | 0x20) !== 0x75) return -1; // u
  if ((text.charCodeAt(i + 1) | 0x20) !== 0x72) return -1; // r
  if ((text.charCodeAt(i + 2) | 0x20) !== 0x6c) return -1; // l
  if (text[i + 3] !== '(') return -1;
  // An IDENT can't start mid-word: `blur(`, `myurl(` must not match.
  const prev = i > 0 ? text.charCodeAt(i - 1) : 0;
  const isWordish = (c) => (c | 0x20) >= 0x61 && (c | 0x20) <= 0x7a || (c >= 0x30 && c <= 0x39) || c === 0x2d || c === 0x5f;
  if (i > 0 && isWordish(prev)) return -1;
  let j = i + 4;
  while (j < text.length && /\s/.test(text[j])) j++;
  // A quote here means `url( "…" )` — a function token, not a url-token. Let the string
  // branch take it, so the quoted form keeps its escape handling.
  if (text[j] === '"' || text[j] === "'") return -1;
  return i + 4;
}

// The characters a run can start on: a comment's `/`, either quote, a url-token's `u`.
// `lastIndex` is set before every search, so a nested walk from `onRun` cannot desync it.
const RUN_OPENER = /[/"'uU]/g;

/**
 * Walk a stylesheet as a sequence of typed RUNS — `code`, `comment`, `string`, `url` — in
 * source order, and hand each to `onRun(type, text)`. Concatenating every run in order
 * reproduces the input exactly.
 *
 * `url` is a run type because an UNQUOTED url-token is a third context where `/*` is not
 * a comment opener: `background: url(icons/*)` is valid CSS, and reading that `/*` as a
 * comment swallows the rest of the sheet. It was found by a Munger-inversion pass on the
 * change that first shared this walk with `flattenCssImports` — the walk resolved fewer
 * imports there than the naive regex it replaced, on valid input.
 *
 * A STRING ends at an unescaped matching quote OR at a newline (CSS Syntax §4.3.5 emits a
 * bad-string-token at a raw newline). Running a mistyped quote past the line end used to
 * let it swallow to the next quote anywhere in the file.
 */
export function eachCssRun(css, onRun) {
  const text = String(css || '');
  let i = 0;
  let codeStart = 0;
  const flushCode = (end) => { if (end > codeStart) onRun('code', text.slice(codeStart, end)); };
  while (i < text.length) {
    // Jump to the next character that can open a run. Every other character is plain
    // code and only advanced `i`, one call to `urlTokenStart` at a time: measured, that
    // per-character walk was ~4 ms of every cold render, over a 2.3 MB bundle.
    RUN_OPENER.lastIndex = i;
    if (!RUN_OPENER.exec(text)) break;
    i = RUN_OPENER.lastIndex - 1;
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '*') {
      flushCode(i);
      const close = text.indexOf('*/', i + 2);
      const end = close < 0 ? text.length : close + 2; // unterminated — runs to EOF
      onRun('comment', text.slice(i, end));
      i = end;
      codeStart = i;
      continue;
    }
    if (ch === '"' || ch === "'") {
      flushCode(i);
      let j = i + 1;
      for (; j < text.length; j++) {
        // bad-string-token: a RAW newline ends the string. CSS Syntax §3.3 preprocesses
        // CR, CRLF and **U+000C FORM FEED** to LF before tokenizing, so all three count —
        // omitting FF leaves the exact hole this rule closes, and a red-team pass proved
        // it: a bad-string opened before an FF ran past it, swallowed the comment after,
        // and a theme's PROSE `@import` resolved again (the #1696 defect, reopened).
        if (text[j] === '\n' || text[j] === '\r' || text[j] === '\f') break;
        if (text[j] === '\\') { j++; continue; } // an escaped char can't close the string
        if (text[j] === ch) { j++; break; }
      }
      onRun('string', text.slice(i, Math.min(j, text.length)));
      i = Math.min(j, text.length);
      codeStart = i;
      continue;
    }
    const u = urlTokenStart(text, i);
    if (u >= 0) {
      flushCode(i);
      const close = text.indexOf(')', u);
      const end = close < 0 ? text.length : close + 1; // unterminated — runs to EOF, as CSS does
      onRun('url', text.slice(i, end));
      i = end;
      codeStart = i;
      continue;
    }
    i++;
  }
  flushCode(text.length);
}

const SPACES = ' '.repeat(1 << 16);
const spaces = (n) => (n <= SPACES.length ? SPACES.slice(0, n) : ' '.repeat(n));

function blankKeepingNewlines(text) {
  let out = '';
  let from = 0;
  for (;;) {
    const nl = text.indexOf('\n', from);
    if (nl === -1) return out + spaces(text.length - from);
    out += `${spaces(nl - from)}\n`;
    from = nl + 1;
  }
}

export function maskCssComments(css) {
  let out = '';
  eachCssRun(css, (type, text) => { out += type === 'comment' ? blankKeepingNewlines(text) : text; });
  return out;
}
