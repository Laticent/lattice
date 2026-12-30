/**
 * css-ref-reader — `cssRefSpans` over a parser generated from the CSS grammar (docs/src/lib/segno-languages/css/grammar.ts).
 *
 * The reader half of Segno R2 (engineering/decisions/2026-10-27-segno-reports-facts-callers-decide.md
 * §"R2 landed"). The generated parser (`cssParser` in css-tokens.js, its `top` entry) tokenizes; this walks its tape and keeps
 * the block stack (`@font-face` only where a rule can start, `[…]` never fetching, a closer that does
 * not match the innermost block being an ordinary token), which is state, not syntax. It returns the
 * spans `cssRefSpans` in remote-ref.js returns, field for field: test/unit/core/css-ref-spans-
 * differential.test.js holds it to the frozen tokenizer in tools/segno-legacy/css-ref-spans.js.
 *
 * remote-ref.js builds `cssRefSpans` from this reader, the generated parser and css-token-readers.js (the owner raised
 * the Studio's route-budget ceiling for the 2.7 KB it costs: D1 A on #2980), and the narrator
 * (lib/transformers/prose-projection.mjs) builds its own from the same three, so it reads CSS without the HTML scanner.
 * This file REQUIRES NOTHING, and must not: the docs dev server loads a CommonJS lib/ file only when every require in
 * it names a require-free sibling (docs/src/plugins/vite-cjs-lib-dev.mjs), so the parser and the escape readers are
 * handed in.
 */
const isCssSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
/** `v` without CSS whitespace at either end, in one pass (a regex `\s+$` backtracks on a long inner run). */
const cssTrim = (v) => {
  let a = 0;
  let b = v.length;
  while (a < b && isCssSpace(v[a])) a++;
  while (b > a && isCssSpace(v[b - 1])) b--;
  return a === 0 && b === v.length ? v : v.slice(a, b);
};
const CSS_CLOSER = { '(': ')', '[': ']', '{': '}' };
/** The node kinds the reader tests by number. */
const NEEDED = ['url', 'str', 'at', 'open', 'close', 'body', 'rparen', 'unq'];

const isNameChar = (c) => /[A-Za-z0-9_-]/.test(c) || c.charCodeAt(0) > 0x7f;
/** In a `declTracker`'s list: here a node ended a name. */
const NAME_ENDS = -1;
const nothing = () => {};
/** What stands in for a `declTracker` when nobody asked for declarations. */
const NO_DECLARATIONS = { gap: nothing, brace: nothing };

/**
 * THE DECLARATION CHANNEL (`decls`): the declaration or descriptor a value belongs to, read from the text the tape skips
 * between its nodes (names, `:` and `;`, which the grammar drops). It is the name before the `:` that opened the current
 * declaration, as written for a custom property (`--Q`) and lowercased otherwise, '' outside one.
 *
 * Read only when a target turns up: most rules of a page name none, and walking them all cost a third of the read.
 */
function declTracker(s, cssEscape) {
  const n = s.length;
  let decl = '';
  let pendingName = '';
  let unread = []; // since the last brace: the stretches not read yet, as pairs of offsets, and `NAME_ENDS`
  // An escape starts a name only when a newline or the end does not follow the backslash.
  const escapeAt = (k) => s[k] === '\\' && k + 1 < n && s[k + 1] !== '\n' && s[k + 1] !== '\r' && s[k + 1] !== '\f';
  /** The name that starts at `k` and ends before `b`, escapes decoded, and where it ends. */
  const nameAt = (k, b) => {
    let name = '';
    while (k < b && (isNameChar(s[k]) || escapeAt(k))) {
      if (s[k] === '\\') {
        const [d, next] = cssEscape(s, k);
        name += d;
        k = next;
      } else name += s[k++];
    }
    return [name.startsWith('--') ? name : name.toLowerCase(), k];
  };
  /** Read the declaration structure in `s[a, b)`, a stretch with no string, url, `@` name or block in it. */
  const scanGap = (a, b) => {
    for (let k = a; k < b; ) {
      const c = s[k];
      if (c === '/' && s[k + 1] === '*') {
        const end = s.indexOf('*/', k + 2);
        k = end < 0 ? b : end + 2;
      } else if (isCssSpace(c)) k++;
      else if (isNameChar(c) || escapeAt(k)) {
        const [name, next] = nameAt(k, b);
        // Only the first name of a declaration names it: once one is open, a name is part of its value.
        pendingName = decl ? '' : name;
        k = next;
      } else {
        if (c === ';') decl = '';
        else if (c === ':') decl ||= pendingName;
        pendingName = '';
        k++;
      }
    }
  };
  return {
    /** A stretch of text. `inBlock`: inside a `(` or `[` block, where nothing starts or ends a declaration: CSS reads it whole.
     *  `endsName`: the node after it cannot follow a name that is still waiting for its `:`. */
    gap: (a, b, inBlock, endsName) => {
      if (!inBlock) unread.push(a, b);
      if (endsName) unread.push(NAME_ENDS, NAME_ENDS);
    },
    /** A brace: no declaration is open after it, whatever came before. */
    brace: () => {
      unread = [];
      decl = '';
      pendingName = '';
    },
    /** The declaration open here. */
    here: () => {
      for (let k = 0; k < unread.length; k += 2) {
        if (unread[k] === NAME_ENDS) pendingName = '';
        else scanGap(unread[k], unread[k + 1]);
      }
      unread = [];
      return decl;
    },
  };
}

/**
 * Every place a piece of CSS names a target, as spans of the source: each string token, and
 * each `url(…)`, unquoted or holding one string (then the span is the whole function). Read
 * with a tokenizer that follows CSS Syntax 3 where a fetch depends on it: newlines (above),
 * escapes (`u\72l(` is `url(`), comments, strings, and the stack of `(` `[` `{` blocks, so a
 * `}` inside a string or a `(` block does not end a rule.
 *   `kind`      'url' for a `url(…)`, 'string' for a bare string token
 *   `value`     the target, escapes decoded (a `url(…)` target trimmed)
 *   `fontFace`  inside an `@font-face` block (a font source, not a picture)
 *   `selector`  inside a `[…]` block: an attribute selector, which never fetches
 * @param {string} css
 * @returns {Array<{ from: number, to: number, kind: 'url'|'string', value: string, fontFace: boolean, selector: boolean }>}
 */
function readCss(cssParser, CSS_KIND, { cssEscape, cssString }, imageSet, urlArg, decls, css) {
  const s = String(css ?? '');
  const n = s.length;
  const out = [];
  // The open blocks, innermost last; a `{` an `@font-face` rule opens is pushed as 'face'.
  const stack = [];
  let faces = 0;
  let brackets = 0;
  let isets = 0; // open `image-set(` blocks, at any depth (with the `imageSet` option)
  let parens = 0; // open `(` blocks of any kind: a function, `image-set(`, `type(`
  let pendingFace = false;
  const declaration = decls ? declTracker(s, cssEscape) : NO_DECLARATIONS;
  const open = (b) => {
    stack.push(b);
    if (b === 'face') faces++;
    else if (b === '[') brackets++;
    else if (b === 'iset') isets++;
    if (b !== '{' && b !== '[' && b !== 'face') parens++;
  };
  const base = imageSet
    ? (from, to, kind, value) => ({ from, to, kind, value, fontFace: faces > 0, selector: brackets > 0, imageSet: isets > 0 && stack[stack.length - 1] !== 'type' })
    : (from, to, kind, value) => ({ from, to, kind, value, fontFace: faces > 0, selector: brackets > 0 });
  const push = decls
    ? (from, to, kind, value) => out.push({ ...base(from, to, kind, value), decl: declaration.here(), inFunction: parens > 0 })
    : (from, to, kind, value) => out.push(base(from, to, kind, value));
  /** `s[a, b)` with its escapes decoded. */
  const decode = (a, b) => {
    let v = '';
    for (let k = a; k < b; ) {
      if (s.charCodeAt(k) === 92) {
        const [d, next] = cssEscape(s, k);
        v += d;
        k = next;
      } else v += s[k++];
    }
    return v;
  };
  /** The next character that is not whitespace or inside a comment, from `at`. */
  const nextSignificant = (at) => {
    let k = at;
    for (;;) {
      while (k < n && isCssSpace(s[k])) k++;
      if (s[k] !== '/' || s[k + 1] !== '*') return s[k];
      const end = s.indexOf('*/', k + 2);
      if (end < 0) return undefined;
      k = end + 2;
    }
  };
  const read = (rule, from) => {
    const r = cssParser.parse(s, rule, from);
    // The grammar matches every string, so a refusal is a defect in the generated parser.
    if (!r.ok) throw new Error(`CSS reference parser refused the input at ${r.error.at}: expected ${r.error.expected}`);
    return r.tree;
  };
  // `top` reads tokens until a `url(` stops it; `urlBody` reads the one token after it; then `top`
  // goes on. A tree is valid until the next parse, so each is read out before the next call.
  for (let pos = 0; ; ) {
    const { buf, top } = read('top', pos);
    let url = -1;
    let gap = pos; // where the stretch the tape skipped before this node starts
    for (let k = 0; k < top; gap = buf[k + 2], k = buf[k + 3]) {
      const kind = buf[k];
      const from = buf[k + 1];
      const to = buf[k + 2];
      declaration.gap(gap, from, parens + brackets > 0, kind !== CSS_KIND.str);
      if (kind === CSS_KIND.str) push(from, to, 'string', cssString(s, from)[0]);
      else if (kind === CSS_KIND.at) {
        // An `@font-face` rule only where a rule can start (the top level, or a block's body) and
        // only with its block right after the name: any prelude makes the browser drop the rule.
        // `:is(@font-face, p){…}` is a selector, and its block is not a font block.
        const owner = stack[stack.length - 1];
        if (decode(from + 1, to).toLowerCase() === 'font-face' && (owner === undefined || owner === '{' || owner === 'face') && nextSignificant(to) === '{') pendingFace = true;
      } else if (kind === CSS_KIND.open) {
        const c = s.charCodeAt(from);
        open(c === 123 && pendingFace ? 'face' : c === 40 && imageSet ? imageSet(s, gap, from, cssEscape) : s[from]);
        if (c === 123) {
          pendingFace = false;
          declaration.brace();
        }
      } else if (kind === CSS_KIND.close) {
        // A closer ends the innermost block only when it matches it; any other is a token inside.
        const owner = stack[stack.length - 1];
        if (owner && CSS_CLOSER[owner === 'face' ? '{' : owner === 'iset' || owner === 'type' ? '(' : owner] === s[from]) {
          stack.pop();
          if (owner === 'face') faces--;
          else if (owner === '[') brackets--;
          else if (owner === 'iset') isets--;
          if (owner !== '{' && owner !== '[' && owner !== 'face') parens--;
        }
        if (s.charCodeAt(from) === 125) {
          pendingFace = false;
          declaration.brace();
        }
      } else if (kind === CSS_KIND.url) {
        url = k;
      }
    }
    if (url < 0) break;
    const from = buf[url + 1];
    const afterName = buf[url + 2];
    // Copy before the next parse overwrites the tape.
    const body = read('urlBody', afterName);
    // The body node comes first on the tape and its children after it, in order.
    const parts = [];
    for (let k = 0; k < body.top; k += 4) parts.push([body.buf[k], body.buf[k + 1], body.buf[k + 2]]);
    const [, , bodyEnd] = parts[0];
    const str = parts.find(([kind]) => kind === CSS_KIND.str);
    const closer = parts.find(([kind]) => kind === CSS_KIND.rparen);
    if (str) {
      // `url("…")`: one span for the whole function when it closes right after the string, so
      // the rewrite swaps `url("…")` for the hatch; otherwise the string alone, and the `(`
      // stays open as the browser keeps it.
      const v = cssString(s, str[1])[0];
      if (closer) {
        push(from, closer[2], 'url', v);
        pos = closer[2];
      } else {
        open('(');
        push(str[1], str[2], 'string', v);
        // The address of a `url(` that does not close right after it (see `urlArg` below).
        if (urlArg) out[out.length - 1].urlArg = true;
        pos = str[2];
      }
    } else {
      // An unquoted url token: everything to the `)`, escapes decoded.
      const unq = parts.find(([kind]) => kind === CSS_KIND.unq);
      const end = closer ? closer[2] : unq ? unq[2] : bodyEnd;
      // Trimmed of CSS whitespace only: a no-break space is part of the address (JavaScript's `trim` would drop it).
      push(from, end, 'url', cssTrim(decode(afterName, closer ? closer[1] : end)));
      pos = end;
    }
  }
  // The tape and the input string are module state of the generated parser. A big tape is let go on the
  // next parse; parsing nothing now lets it go at once instead of holding megabytes between calls.
  cssParser.parse('');
  return out;
}

/**
 * A `cssRefSpans` over `parser`, a parser generated from the CSS grammar, with the escape and string readers
 * handed in (css-token-readers.js's, or a test's mutant). Throws at once when the
 * parser lacks a node kind the reader needs: a kind renamed in the grammar would be `undefined` here
 * and its tokens would be dropped without a sound (a `url(` the browser fetches, unseen).
 *
 * With `{ imageSet: blockOf }` each span also carries `imageSet`: it sits inside an `image-set()` or
 * `-webkit-image-set()` at any depth (a `var()` fallback there is substituted and fetched), and not directly in a
 * `type()`, whose string is a MIME type. There a bare string is an address the browser fetches. `blockOf` is
 * css-image-set-block.js's `imageSetBlock`, which names the function each `(` opens; it lives in its own file so the
 * Studio's startup, which never asks for the fact, does not load it (the docs site's route budget). The CLI's
 * HTML export asks for it (lib/export/html-player.js), as do the Reading view's prune and the theme, layout and package
 * gates (lib/core/css-scan.js, loaded on demand); every other caller gets the spans without it, so the
 * frozen tokenizer's differential still compares them field for field.
 *
 * With `{ urlArg: true }` a span carries `urlArg: true` when it is a string that is the address of a `url(` which
 * does not close right after it, so the span is the string alone and not a `url` span. Chromium 153 fetches it: a
 * modifier or any other token before the `)` (`url("a.png" crossorigin(anonymous))`), a comment there, or the
 * end of the text closing both (`url("a.png`). An embedder replaces the STRING with a quoted address, which keeps
 * what follows valid. A refusal that treats every string as an address (remote-ref.js) needs no fact. Three callers
 * ask for it: the two exports (lib/export/html-player.js, lib/export/inline-url-media.mjs), and the Reading view's
 * prune (lib/export/player-prune.js), which keeps a prose string and so must know which strings are addresses.
 *
 * With `{ decls: true }` (the declaration channel, security spine P2) each span also carries `decl`, the declaration or
 * descriptor its value belongs to (a custom property as written, `--Q`; any other name lowercased; '' outside a
 * declaration: a selector, an at-rule prelude, an `@import`), and `inFunction`, whether it sits inside a `(` block. An
 * address-shaped string in a custom property or an `@property` `initial-value` is text until an `image-set(var(…))`
 * elsewhere fetches it, so a refusal must list it: the theme, layout and package gates (css-scan.js `findAddressStrings`)
 * and the code door (door-attr.mjs `cssRefTargets`) read this channel. The declaration is read from the stretches the
 * tape skips (names, `:`, `;`, comments), with `;` and `:` inert inside a `(` or `[` block, as CSS reads a block whole;
 * the first name of a declaration names it, so `--a: b:"x"` stays in `--a`.
 */
function makeCssRefSpans(parser, { cssEscape, cssString }, { imageSet = null, urlArg = false, decls = false } = {}) {
  const kinds = Object.fromEntries(parser.parse('').tree.kinds.map((k, i) => [k, i]));
  for (const k of NEEDED) if (!Number.isInteger(kinds[k])) throw new Error(`the CSS grammar has no node kind "${k}", which the CSS reference reader needs`);
  const helpers = { cssEscape, cssString };
  return (css) => readCss(parser, kinds, helpers, imageSet, urlArg, decls, css);
}

// A `url(…)` token as the CSS tokenizer reads a VALID one: a quoted string, or a bare address with no
// quote, paren, CSS whitespace (not JavaScript's `\s`: a no-break space is an ordinary character there) inside it or nonprintable character (an escape is fine, and a hex escape takes one
// whitespace after its digits, so `url(k\29 .png)` is valid). The digits are read as the longest run, up to six,
// as the tokenizer reads them. Anything else is a bad-url token, which the browser never fetches; `cssRefSpans`
// reports it anyway, since a refusal errs that way, and embedding it would show a picture the preview never did.
const isCssWs = (c) => c === 32 || c === 9 || c === 10 || c === 12 || c === 13;
const isHexDigit = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
const isNonprintable = (c) => c <= 8 || c === 11 || (c >= 14 && c <= 31) || c === 127;
// The same reading as a scan, one pass and no backtracking. A regex over each character of the token is
// linear in V8, but JavaScriptCore gives up on a token of about a megabyte and answers false: a photo
// written inline as a `data:` URL is that long, so in Safari the picture camera (lib/core/slide-camera.mjs)
// and the player export (lib/export/inline-url-media.mjs) dropped every such picture as a bad url. The regex
// it replaced is frozen in test/unit/core/css-url-token-scan.test.js, which holds the two to the same answer.
const isValidUrlToken = (text) => {
  const s = String(text);
  let i = s.indexOf('(');
  if (i < 0) return false;
  i++;
  const n = s.length;
  while (i < n && isCssWs(s.charCodeAt(i))) i++;
  const q = s.charCodeAt(i);
  if (q === 34 || q === 39) {
    // A quoted address: anything but its own quote or a newline, and a backslash takes the next character whole.
    i++;
    for (;;) {
      if (i >= n) return false;
      const c = s.charCodeAt(i);
      if (c === q) {
        i++;
        break;
      }
      if (c === 92) {
        if (i + 1 >= n) return false;
        i += 2;
        continue;
      }
      if (c === 10 || c === 13 || c === 12) return false;
      i++;
    }
  } else {
    // A bare address: no quote, paren, whitespace or nonprintable; an escape is fine, and a hex escape takes
    // up to six digits and one whitespace after them (a CRLF counts as one).
    while (i < n) {
      const c = s.charCodeAt(i);
      if (c === 92) {
        if (i + 1 >= n) return false;
        const d = s.charCodeAt(i + 1);
        if (isHexDigit(d)) {
          let j = i + 1;
          while (j < n && j < i + 7 && isHexDigit(s.charCodeAt(j))) j++;
          i = j;
          if (s.charCodeAt(i) === 13 && s.charCodeAt(i + 1) === 10) i += 2;
          else if (i < n && isCssWs(s.charCodeAt(i))) i++;
          continue;
        }
        if (d === 10 || d === 13 || d === 12) return false;
        i += 2;
        continue;
      }
      if (c === 34 || c === 39 || c === 40 || c === 41 || isCssWs(c) || isNonprintable(c)) break;
      i++;
    }
  }
  while (i < n && isCssWs(s.charCodeAt(i))) i++;
  if (s.charCodeAt(i) === 41) i++;
  return i === n;
};

module.exports = { makeCssRefSpans, isValidUrlToken, NEEDED };
