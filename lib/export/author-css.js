/**
 * lib/export/author-css.js — the deck's OWN CSS (its front-matter `style:` block and the top-level
 * `<style>` blocks in its slides), packed onto the slides the way the flat sheet packs the palette.
 *
 * Moved out of cli-deck-sheet.js, which reads files, so the Studio's Webpage export runs the same
 * code through the player-core bundle (decisions/2026-10-16-player-as-library-audit.md §11.9). The
 * functions are unchanged.
 */
const { packTheme } = require('../engine/css');
const { widenForPanes, paneClasses, paneLayouts } = require('../core/pane-css');
// From its own file, not export-scaffold.js: the playground engine carries this module (`deckStyleCss`, below) and not the scaffold.
const { readGlobalStyle } = require('../core/front-matter-style.js');
const { frontMatterMatch } = require('../core/front-matter-fence.mjs');
const loadPositional = require('../core/positional-load.js');
const { flatCopy } = require('../core/meta-memo.mjs');
const { unwrapFlatSheet: unwrap } = require('./unwrap-flat-sheet.mjs');
const { cssTokens, cssCommaParts, cssStringValue } = require('../core/css-tokens');

/**
 * The deck's OWN CSS — its front-matter `style:` block and every top-level `<style>` in its
 * body — exactly as written, followed by a copy of the custom properties its `:root` rules
 * declare, written onto the slides the way the flat sheet writes the palette's.
 *
 * WHY. The flat sheet declares each `:root` token on every slide too
 * (`:where(section):not([\20 root])`, specificity 0,1,0). An author's `:root{--accent:…}` lands
 * on `<html>` alone, and the slide's own declaration shadows it: measured,
 * `style: ":root{--accent:#f00;--bg:#0f0}"` painted indaco's accent and a white canvas once the
 * CLI moved onto the flat sheet, where the unpacked CLI had painted both. The copy lands on the
 * slide after the deck sheet and wins on source order, as the author's `:root` used to win at
 * the root.
 *
 * WHY ONLY `--*`. Everything else in an author `:root` keeps the one level it always had. The
 * case that decides it is `color-scheme`: `a11y-base` used to pin `color-scheme: light` at
 * `:root:root` to outrank a deck's `style: ":root{color-scheme:dark}"` at the root, with its
 * plain half landing on the slide. Copying the author's `color-scheme` onto the slide beat that
 * plain half there and turned every a11y palette's fixed white canvas black (measured). The pin
 * is gone since 2026-12-12, but an author's scheme still belongs to the root, not each slide. A
 * custom property has no such pin: the palette declares it, and the author means to override it.
 *
 * WHAT STILL DIFFERS. A bare `section{--accent:…}` override loses to a token the palette
 * declares at `:root`, as it does in Marp and in every other Feybon host; the unpacked CLI was
 * the one place it won. Write the override at `:root`, or on a class (`section.brand`).
 */
function packAuthorCss(css) {
  const text = String(css ?? '');
  const copy = rootTokenCopy(text);
  if (!copy.trim()) return text;
  return `${text}\n${unwrap(packTheme(copy, { flat: true }))}`;
}

const ROOT_ARM_RE = /(^|[\s>+~(])(?:section)?:root\b/;
// A selector that names the document rather than a slide: `scopeAuthorCss` leaves it as written.
const DOCUMENT_ARM_RE = /(^|[\s>+~(])(?:section)?:root\b|^(?:html|body)(?![\w-])/i;
/**
 * How far `arm` opens on document compounds, each followed by a descendant space (`html body `, `:root[data-mode] `):
 * the length of that lead, 0 when it has none. A compound holding a parenthesis, or one followed by `>`, `+` or `~`,
 * ends the lead before it. A scan rather than a pattern, so the regex census has no look-ahead to model.
 */
function documentLead(arm) {
  let lead = 0;
  for (let i = 0; ; ) {
    const name = /^(?:html|body|:root)/i.exec(arm.slice(i))?.[0];
    if (!name || /[\w-]/.test(arm[i + name.length] ?? '')) return lead;
    let j = i + name.length;
    while (j < arm.length && !/[\s>+~,()]/.test(arm[j])) j++;
    if (!/\s/.test(arm[j] ?? '')) return lead;
    while (/\s/.test(arm[j] ?? '')) j++;
    if (j >= arm.length || /[>+~]/.test(arm[j])) return lead;
    lead = i = j;
  }
}

/**
 * One selector arm, raised as the scoped sheet raises the theme. An arm that names only the document stays as written:
 * it was never a slide's. An arm that opens on the document and then names something in it (`:root h2`, `html .x`)
 * takes the prefix after the document part, so it ranks against the theme as it does in the CLI.
 */
function scopeArm(arm) {
  const lead = documentLead(arm);
  if (lead && !DOCUMENT_ARM_RE.test(arm.slice(lead))) return `${arm.slice(0, lead)}article.feybon ${arm.slice(lead)}`;
  return DOCUMENT_ARM_RE.test(arm) ? arm : `article.feybon ${arm}`;
}

/**
 * `css` with its comments taken out, read on the one CSS tokenizer (Segno P5b), so a `/*` inside a string is text and
 * not a comment that swallows the rules after it. A comment between two tokens that are not whitespace becomes one
 * space, because CSS reads a comment as a break between tokens: `--a:1/**\/px` is `1 px`, never `1px`, and a `<`
 * and a `/style>` either side of a comment never join into a `</style>` (HARD RULE #22).
 */
function stripCssComments(css) {
  const t = cssTokens(css);
  let out = '';
  for (let k = 0; k < t.length; k++) {
    if (t[k].type !== 'comment') { out += css.slice(t[k].from, t[k].to); continue; }
    let n = k + 1;
    while (t[n]?.type === 'comment') n++;
    const before = t[k - 1];
    if (before && t[n] && before.type !== 'ws' && t[n].type !== 'ws') out += ' ';
    k = n - 1;
  }
  return out;
}

/**
 * For each `{` token, the index of the `}` that closes it (`t.length` when it never closes), in one pass. A `}` that
 * closes nothing is left alone, as the walk below leaves it.
 * @returns {Map<number, number>}
 */
function braceMatches(t) {
  const match = new Map();
  const open = [];
  for (let k = 0; k < t.length; k++) {
    if (t[k].type === '{') open.push(k);
    else if (t[k].type === '}' && open.length) match.set(open.pop(), k);
  }
  for (const k of open) match.set(k, t.length);
  return match;
}

/**
 * The text of `css[from, to)` without the whitespace at either end, cut at TOKEN edges: a trailing `\ ` is an escaped
 * space that belongs to its name, so it stays (`.trim()` would cut the space and leave a `\` that escapes the joiner).
 */
function tokenTrim(css, from, to) {
  const tt = cssTokens(css, from, to);
  let a = 0;
  let b = tt.length;
  while (a < b && tt[a].type === 'ws') a++;
  while (b > a && tt[b - 1].type === 'ws') b--;
  return a < b ? css.slice(tt[a].from, tt[b - 1].to) : '';
}

/**
 * The custom-property declarations of a block, tokens `t[a, b)`: each split on a `;` outside any bracket, trimmed, kept
 * when its name is a `--*` ident and a `:` follows it. One that holds a BAD string (a newline ends it before its quote)
 * or a bad `url(` (no `)`) is dropped, as CSS drops it: copied without its newline, a bad string would swallow the
 * declarations and the `}` after it.
 */
function tokenDeclarations(css, t, a, b) {
  const out = [];
  let depth = 0;
  let start = a;
  const take = (k) => {
    let f = start;
    while (f < k && t[f].type === 'ws') f++;
    let g = f + 1;
    while (g < k && t[g].type === 'ws') g++;
    const isProp = f < k && t[f].type === 'ident' && css.startsWith('--', t[f].from) && t[g]?.type === ':' && g < k;
    if (!isProp || holdsBadToken(css, t, g, k)) return;
    let e = k;
    while (e > f && t[e - 1].type === 'ws') e--;
    out.push(css.slice(t[f].from, t[e - 1].to));
  };
  for (let k = a; k < b; k++) {
    const ty = t[k].type;
    if (ty === '(' || ty === '[' || ty === '{' || ty === 'function') depth++;
    else if ((ty === ')' || ty === ']' || ty === '}') && depth > 0) depth--;
    else if (ty === ';' && depth === 0) { take(k); start = k + 1; }
  }
  if (start < b) take(b);
  return out;
}

/** Whether tokens `t[a, b)` hold a bad string (no closing quote) or a bad `url(` (no closing `)`). */
function holdsBadToken(css, t, a, b) {
  for (let k = a; k < b; k++) {
    const { type, from, to } = t[k];
    if (type === 'string' && !cssStringValue(css, from, to).closed) return true;
    if (type === 'url' && css[to - 1] !== ')') return true;
  }
  return false;
}

/** A sheet with its comments out, its tokens, each brace's partner, and `at(k)`: where token k starts (the end past the last). */
function tokenizeSheet(input) {
  const css = stripCssComments(String(input ?? ''));
  const t = cssTokens(css);
  const match = braceMatches(t);
  const at = (k) => (k < t.length ? t[k].from : css.length);
  return { css, t, match, at };
}

/**
 * The part of `css` that names `:root` and sets a custom property: every style rule cut down
 * to its `:root` arms and its `--*` declarations, inside the conditional group rules
 * (`@media`, `@supports`, `@container`, `@layer`) that held it. Everything else is dropped.
 * Read on the one CSS tokenizer (Segno P5b): comments out first, then a block is the tokens up to the `}` that matches its
 * `{`, so a brace inside a string, an escape or an unquoted `url(` never ends one, and a selector list splits only on a
 * comma outside parentheses (`:is(:root, .x)` is one arm). Linear, and nesting costs no call stack (an explicit stack of
 * group rules), so a sheet nested thousands deep is read, not thrown on.
 */
function rootTokenCopy(input) {
  const { css, t, match, at } = tokenizeSheet(input);
  // A frame per open group rule, so nesting costs no call stack: `end` is the index of its `}` (t.length when unclosed).
  const stack = [{ end: t.length, headFrom: at(0), out: '', head: '' }];
  for (let k = 0; ; ) {
    const f = stack[stack.length - 1];
    if (k >= f.end) {
      if (stack.length === 1) return f.out;
      stack.pop();
      const up = stack[stack.length - 1];
      // Every piece a frame adds is a rule, never blank, so a length test is the old `inner.trim()` without a copy per level.
      if (f.out.length) up.out += `${f.head}{${f.out}}`;
      up.headFrom = f.end < up.end ? t[f.end].to : at(up.end);
      k = f.end + 1;
      continue;
    }
    const ty = t[k].type;
    if (ty === ';') f.headFrom = t[k].to;
    if (ty !== '{') { k++; continue; }
    const close = Math.min(match.get(k), f.end);
    const head = tokenTrim(css, f.headFrom, t[k].from);
    if (head.startsWith('@')) {
      if (/^@(media|supports|container|layer|document)\b/i.test(head)) {
        stack.push({ end: close, headFrom: t[k].to, out: '', head });
        k++;
        continue;
      }
    } else {
      const arms = cssCommaParts(css, f.headFrom, t[k].from)
        .map(([a, b]) => tokenTrim(css, a, b))
        .filter((arm) => ROOT_ARM_RE.test(arm));
      const decls = tokenDeclarations(css, t, k + 1, close);
      if (arms.length && decls.length) f.out += `${arms.join(', ')}{${decls.join(';')}}`;
    }
    f.headFrom = close < f.end ? t[close].to : at(f.end);
    k = close + 1;
  }
}

/**
 * Pack every top-level `<style>` body in the deck's slide markup (see `packAuthorCss`). A
 * `<style>` inside an `<svg>` is Mermaid's (or an author's inline SVG's) own sheet, scoped to
 * that drawing by its ids, and is left exactly as written. The scan counts `<svg` opens and
 * closes ahead of each `<style>`; slide text reaches here entity-escaped, so a literal `<svg`
 * in prose or code cannot move the count.
 */
function packInlineStyles(html) {
  let depth = 0;
  return String(html).replace(/<svg\b[^>]*?(\/?)>|<\/svg\s*>|(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi,
    (m, selfClosing, open, body, close) => {
      if (open === undefined) {
        if (m[1] === '/') depth = Math.max(0, depth - 1);
        else if (!selfClosing) depth++;
        return m;
      }
      return depth > 0 ? m : `${open}${packAuthorCss(body)}${close}`;
    });
}

/**
 * The deck's front-matter `style:` CSS (as `exportGlobalCss` gives it) for a document that holds the SCOPED engine sheet:
 * the Studio's preview frames and its exports (#4485). That sheet writes every slide rule under `article.feybon > `,
 * which adds (0,1,1) to each selector, so a rule an author wrote as `section h2` would lose there to a theme rule it
 * beats in the CLI's flat sheet. Each top-level selector gets the same (0,1,1) as a descendant prefix,
 * `article.feybon section h2`, so a rule wins or loses exactly as it does in the CLI, and it still selects what it
 * selected there: every slide sits inside `article.feybon`, so `.content h1` still reaches a `section.content`.
 *
 * Read on the one CSS tokenizer, so a brace in a string or a comment is not a rule boundary. Only selector lists change:
 * a rule nested in a style rule (CSS nesting) resolves against its scoped parent and stays as written; the grouping
 * rules that hold style rules (`@media`, `@supports`, `@container`, `@layer`, `@starting-style`, `@document`) are
 * entered; every other at-rule (`@font-face`, `@keyframes`, `@property`, `@scope`, `@import`) and every declaration
 * stays byte for byte. A selector that names only the document (`:root`, `html`, `body`) stays too: it was never a slide's.
 * One that opens on the document and names something in it (`:root h2`) takes the prefix after the document part.
 * `packTheme` is not used here: it is a theme-sheet brace scanner, and it mis-reads comments, strings, nesting and bare
 * classes, and masks a slide's `::after` content that the CLI applies (the #4485 red team).
 */
function scopeAuthorCss(input) {
  const { css, t, match, at } = tokenizeSheet(input);
  let out = '';
  let copied = 0;
  const ends = [t.length];
  let headFrom = at(0);
  for (let k = 0; k < t.length; ) {
    if (k >= ends[ends.length - 1]) {
      ends.pop();
      headFrom = t[k].to;
      k++;
      continue;
    }
    const ty = t[k].type;
    if (ty === ';') headFrom = t[k].to;
    if (ty !== '{') { k++; continue; }
    const close = Math.min(match.get(k), ends[ends.length - 1]);
    const head = tokenTrim(css, headFrom, t[k].from);
    if (head.startsWith('@')) {
      if (/^@(?:media|supports|container|layer|starting-style|document|-moz-document)\b/i.test(head)) {
        ends.push(close);
        headFrom = t[k].to;
        k++;
        continue;
      }
    } else if (head) {
      const arms = cssCommaParts(css, headFrom, t[k].from).map(([a, b]) => tokenTrim(css, a, b));
      out += `${css.slice(copied, headFrom)}${/^\s*/.exec(css.slice(headFrom, t[k].from))[0]}${arms.map(scopeArm).join(', ')}`;
      copied = t[k].from;
    }
    headFrom = close < t.length ? t[close].to : css.length;
    k = close + 1;
  }
  return out + css.slice(copied);
}

/**
 * The export document's front-matter `style:` CSS, packed (`packAuthorCss`) and, on a deck with
 * panes, widened to reach them — the one value both hosts hand `exportDeckStyleText` as
 * `globalCss`. '' when the deck sets no `style:`.
 *
 * @param {string} fmText      the deck's front matter, without the `---` fences
 * @param {string} slidesHtml  the rendered slides, read for pane classes
 */
function exportGlobalCss(fmText, slidesHtml) {
  // A slide picked by its place in the deck becomes the class the engine stamps on it (lib/core/positional-css.mjs):
  // named from the rule, so this route needs no slide count and agrees with the engine's stamps.
  // A build without the rewrite loaded (it loads on demand) leaves the sheet as written.
  const packed = packAuthorCss(readGlobalStyle(String(fmText ?? '')));
  const kernel = loadPositional();
  const css = kernel ? kernel.rewritePositional(packed).css : packed;
  return css ? widenPaneCss(css, slidesHtml) : '';
}

/**
 * The deck's front-matter `style:` as the CLI export writes it into its stylesheet (lib/export/author-css.js
 * `exportGlobalCss`), so a Studio surface that appends it after the theme shows what the export shows
 * (engineering/decisions/2026-12-22-positional-css.md §3b). Positional rules are rewritten only once the host has
 * loaded the rewrite (`positionalNeeded`), the same condition the render's own stamps wait on. The host passes the
 * result through `sanitizeStyleText` at its `<style>` sink (HARD RULE #22).
 * @param {string} markdown  the deck as written (front matter included)
 * @param {string} html      the rendered slides, read for pane classes
 */
// The last few answers: renderInto asks on every frame (each keystroke, Present's slide and its next tile), and a large
// `style:` (a deck with an embedded finish) took 6.6 ms a call to pack, rewrite and scope, 0.02 ms from memory (40 KB,
// measured 2026-12-23). An answer depends on the front matter, the panes' classes, the mode and whether the positional
// rewrite has loaded, so those are the key. Never the rendered html, and the front matter only as a flat copy: it is a
// slice, and a slice keeps its whole deck alive. Eight entries once held eight versions of a deck and its photos.
const deckStyleMemo = [];
function deckStyleCss(markdown, html, { scoped = false } = {}) {
  const fm = frontMatterMatch(String(markdown ?? ''))?.[1];
  // No `style:` key, no answer to work out (`readGlobalStyle` reads the same key), and no reading of the html for one.
  if (!fm || !/^style[ \t]*:/m.test(fm)) return '';
  const body = String(html ?? '');
  const kernel = !!loadPositional();
  // All `widenPaneCss` reads of the html. JSON, so two different sets of classes can never spell one key.
  const classes = paneClasses(body);
  const panes = classes.length ? JSON.stringify([classes, paneLayouts(body)]) : '';
  const hit = deckStyleMemo.find((m) => m.fm === fm && m.panes === panes && m.scoped === scoped && m.kernel === kernel);
  if (hit) return hit.css;
  const own = flatCopy(fm);
  const flat = exportGlobalCss(own, body);
  // SCOPED. The CLI writes `style:` as written after the FLAT sheet, whose rules keep the specificity they were written
  // with. A frame that holds the SCOPED sheet (the Studio's preview and capture frames) has every theme rule raised by
  // `article.feybon > section`, so `section.x h2` written by the author would lose to the theme's `section h2`
  // (measured: (0,1,2) against (0,1,3)). `scopeAuthorCss` raises each author selector by the same (0,1,1), so it wins
  // or loses exactly as it does in the CLI.
  const css = scoped && flat ? scopeAuthorCss(flat) : flat;
  deckStyleMemo.unshift({ fm: own, panes, scoped, kernel, css });
  deckStyleMemo.length = Math.min(deckStyleMemo.length, 8);
  return css;
}


/**
 * Widen author CSS a host appends after the theme (the Studio's `extraCss`: saved layouts,
 * a saved finish) for the panes in a rendered document, so `section.<layout>` reaches a pane
 * of that layout as it reaches its slide. A document with no pane gets the CSS back as-is.
 * The host still sanitizes the result into its `<style>` (HARD RULE #22).
 */
function widenPaneCss(css, html) {
  const classes = paneClasses(html);
  return classes.length ? widenForPanes(css, classes, paneLayouts(html)) : css;
}

module.exports = { packAuthorCss, packInlineStyles, rootTokenCopy, stripCssComments, exportGlobalCss, scopeAuthorCss, deckStyleCss, widenPaneCss };
