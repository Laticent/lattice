/**
 * lib/core/css-comments.js — "what is a comment in this stylesheet?", answered once.
 *
 * ONE state machine (`eachCssRun`) and two projections of it (`stripCssComments`,
 * `maskCssComments`). Every consumer in the repo that needs to read CSS comment-blind
 * takes one of the two from here.
 *
 * WHY IT IS ITS OWN FILE, AND WHY IT IS COMMONJS. The walk was born inside
 * `lib/core/leading-is.js`, which re-exports it for its CommonJS callers. It was an ES module
 * while the engine, the theme parser, the CSS scan and the build tools all loaded it as
 * CommonJS. An ES module that CommonJS also loads has two load paths, and Node 24
 * refuses the CommonJS load of it while an `import()` of it is still loading
 * (ERR_REQUIRE_ESM_RACE_CONDITION): importing the walk and then loading the engine
 * threw, and the merge queue's node 24 leg went red on it. A CommonJS module loads synchronously
 * on both paths, so neither can race the other. The CSS tokenizer it reads made the same move
 * (lib/core/css-tokens.js); test/unit/core/css-tokens-load-race.test.js holds both.
 *
 * PURE AND FS-FREE, so both a browser bundle and a Node tool can hold it.
 *
 * THE DEFECT THIS EXISTS TO PREVENT, stated once for all consumers. Comments and
 * strings are not independent layers: `/*` inside a string is not a comment, and a
 * quote inside a comment is not a string. A regex that splits on comments first and
 * tracks quotes second makes the two layers disagree, so
 *
 *     section::after { content: "/*" }
 *
 * pairs that opener with the NEXT real closer and swallows everything between them.
 * Every consumer here has been bitten by it in its own dialect:
 *
 *   - `tools/check-css-values.js` — where the masking projection was born — reported a
 *     stylesheet CLEAN because the invalid value never reached the oracle. A
 *     verification tool that can blind itself this way is worse than no tool.
 *   - `ThemeStore.resolveThemeImports` (lib/engine/themes.js) hit it from the other
 *     side: a theme's own prose mentioning `@import 'onyx';` RESOLVED, splicing a
 *     palette into a theme that declared no parent (#1696).
 *   - `fontAssetsFor` (lib/export/marp-bundle.js) derives the Marp bundle's font supply
 *     from `url(fonts/…)` refs; a ref sitting in a comment is not a ref. It reads them
 *     through the CSS tokenizer now (`cssUrls`, Segno P5b).
 *   - `flattenCssImports` (lib/palette/chain.mjs) resolved a caller-supplied `--css`
 *     sheet's imports, and a swallowed range silently dropped every import inside it.
 *     It reads them through the CSS tokenizer now (lib/core/css-tokens.js, Segno P5),
 *     which also knows escapes. This walk reads that tokenizer too, since Segno P5c
 *     (`eachCssRun`, below).
 *
 * An UNTERMINATED opener runs to end-of-input, which is what CSS itself does with it.
 */

const cssTokens = require('./css-tokens.js');

const RUN_OF = { comment: 'comment', string: 'string', url: 'url' };

/**
 * Walk a stylesheet as a sequence of typed RUNS — `code`, `comment`, `string`, `url` — in
 * source order, and hand each to `onRun(type, text)`. Concatenating every run in order
 * reproduces the input exactly.
 *
 * THE RUNS ARE THE CSS TOKENIZER'S TOKENS (Segno P5c): a comment, string or unquoted url
 * token is its own run, and everything between them is code. Until P5c this was a
 * hand-written state machine, and it read two constructs differently from CSS, both live
 * bypasses of every gate that masks comments with it (css-scan, theme/gate, layout/gate):
 *
 *   - an ESCAPE outside a string: `\/*` is an escaped `/` and a `*`, not a comment opener.
 *     The walk opened a comment there and masked the rest of the sheet, so
 *     `.x\/*{} section{background:url(https://evil.example/leak.png)}` passed `gateCss`
 *     with no finding, and Chromium fetched the beacon.
 *   - an ESCAPED url token: `u\72l(a/*)` is one url token, whose `/*` is text. The walk
 *     looked for the literal letters `url(` and read that `/*` as a comment.
 *
 * The tokenizer follows CSS Syntax 3 on both, and on the cases the walk already handled:
 * `/*` inside a string or an unquoted url is text, a string ends at a raw newline (CR, LF
 * or form feed) as a bad string, and an unterminated comment, string or url runs to the
 * end of the input. The walk this replaced is frozen in tools/segno-legacy/css-comments.mjs;
 * test/unit/core/css-comments-differential.test.js holds the gates to the tokenizer's
 * reading of the sheet, with that walk as the failing arm.
 */
function eachCssRun(css, onRun) {
  const text = String(css || '');
  let codeStart = 0;
  cssTokens.eachCssToken(text, (type, from, to) => {
    const run = RUN_OF[type];
    if (!run) return;
    if (from > codeStart) onRun('code', text.slice(codeStart, from));
    onRun(run, text.slice(from, to));
    codeStart = to;
  });
  if (text.length > codeStart) onRun('code', text.slice(codeStart));
}

/** A stylesheet with its `/* … *​/` comments REMOVED. */
function stripCssComments(css) {
  let out = '';
  eachCssRun(css, (type, text) => { if (type !== 'comment') out += text; });
  return out;
}

/** Longest run of spaces handed out in one slice; anything longer falls back to `repeat`. */
const SPACES = ' '.repeat(1 << 16);
const spaces = (n) => (n <= SPACES.length ? SPACES.slice(0, n) : ' '.repeat(n));

/**
 * Same bytes as `text.replace(/[^\n]/g, ' ')`, ~50x cheaper: whole runs, not a callback
 * per char. The cost is not cosmetic — the naive form is 132 ms on the 1.5 MB base sheet
 * against 2.6 ms here, on a path the Studio pays per keystroke (#1696).
 */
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

/**
 * The same stylesheet with its comments BLANKED to spaces rather than deleted — newlines
 * kept, so every index into the result still points at the same byte of the source, and
 * `result.length === css.length`.
 *
 * That offset-preservation is the whole difference from `stripCssComments`, and it is
 * what a caller needs when it wants to SCAN comment-blind but ACT on the original bytes
 * — `ThemeStore.resolveThemeImports` scans the masked copy and splices against the
 * original, which only works because the offsets agree.
 */
function maskCssComments(css, onUrl, onComment) {
  let out = '';
  eachCssRun(css, (type, text) => {
    // `onUrl(from, to)` hears each unquoted url token's span in the same pass, for a scan that judges url tokens without
    // tokenizing the sheet twice (css-scan's bad-url check). `onComment(text)` hears each comment's text before it is
    // blanked, for the count check that reads comments too (lib/core/css-check.js).
    if (type === 'url' && onUrl) onUrl(out.length, out.length + text.length);
    if (type === 'comment' && onComment) onComment(text, out.length);
    out += type === 'comment' ? blankKeepingNewlines(text) : text;
  });
  return out;
}

module.exports = { eachCssRun, stripCssComments, maskCssComments };
