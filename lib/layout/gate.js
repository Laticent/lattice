/**
 * Layout Studio — the deterministic GATES for a CSS-only local component
 * (Faculty 2, the Form-layer sibling of lib/theme). Pure, `fs`-free,
 * dependency-free, so it bundles into the browser core AND unit-tests in Node
 * with no fixtures.
 *
 * The discipline is the Architect's, restated for components: **the model
 * proposes; deterministic gates dispose.** A draft (CSS + manifest + skeleton)
 * can never render until it clears the same invariants the engine already
 * enforces at build time, run here client-side:
 *
 *   1. Tokens only (`var(--…)`) — NO hex literals (CLAUDE.md "No hex literals
 *      in layout rules"). A hex is flagged; the author swaps in a token.
 *   2. `.<name>` selector scoping — every rule must target the component's
 *      own class, so a local component can never leak onto other slides.
 *      This is the runtime analog of the `section.<name> …` convention every
 *      shipped `styles.css` already follows (build-css.js concatenates them
 *      unwrapped, trusting that scoping).
 *   3. Manifest coherence — required fields, valid enums, and the CSS-only
 *      constraint: substance must be `prose` or `structure` (the two
 *      no-transform substances, design/design-system.md §5). `series`/`graph`
 *      need a transform.js and reach authors only via graduation, never as a
 *      runtime asset (the three-render-paths rule).
 *   4. Skeleton coherence — the skeleton must invoke the component (`<!-- @meta{layout=NAME} -->`).
 *
 * Errors block rendering; warnings inform. `gateComponent` aggregates.
 */

// DERIVED from lib/components/manifest.schema.json — the manifest contract's
// source of truth. A JSON require is fs-free at runtime (esbuild inlines it
// into the layout-core browser bundle), so this module no longer carries the
// hand-synced copy that had already drifted (it was missing the `connect`
// bucket the schema and loader both knew).
const MANIFEST_SCHEMA = require('../components/manifest.schema.json');
// Same deep-freeze index.js applies: the browser bundle inlines a FRESH copy
// of the JSON (esbuild), so without this the Studio's copy of the contract
// would be mutable while the Node copy is frozen.
(function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
})(MANIFEST_SCHEMA);
const FUNCTIONS = Object.freeze(MANIFEST_SCHEMA.properties.function.enum);
const BUCKETS = Object.freeze(MANIFEST_SCHEMA.properties.bucket.enum);
const FORMS = Object.freeze(MANIFEST_SCHEMA.properties.form.enum);
const SUBSTANCES = Object.freeze(MANIFEST_SCHEMA.properties.substance.enum);
// A CSS-only local component arranges prose/structure — the substances that
// need no transform. The other three are graduation-only.
const CSS_ONLY_SUBSTANCES = Object.freeze(['prose', 'structure']);

const NAME_RE = new RegExp(MANIFEST_SCHEMA.properties.name.pattern);
// A hex color literal: #rgb / #rgba / #rrggbb / #rrggbbaa.
const HEX_RE = /#[0-9a-fA-F]{3,8}\b/g;

// The CSS SAFETY scanners live in lib/core/css-scan.js, not here. They are the one
// part of this gate the THEME faculty also needs (lib/theme/gate.js), and reaching
// them through this module drags the 41 KB component manifest schema into the theme
// browser bundle — for two regex scanners that know nothing about components. They
// also now read comments through the canonical `lib/core/css-comments.mjs` walk
// rather than a naive regex, which closed a live bypass: a `content: "/*"` string
// paired with the next real closer and blanked a remote `@import` + `url()` beacon
// out of this gate entirely (measured: `gateCss` returned ZERO findings). See that
// file's header. Re-exported below so this module's public API is unchanged.
const { stripComments, lineIndexer, findCssExfil, findCssImports } = require('../core/css-scan.js');
const { replaceClosedComments } = require('../core/closed-comments');
const { cssTokens, cssUnescape, cssStringValue } = require('../core/css-tokens.js');
// At-rules whose block holds style rules: the walk enters them.
const RULE_HOLDING_AT = new Set(['media', 'supports', 'layer', 'container', 'scope', 'starting-style', 'document', '-moz-document']);
// At-rules whose block holds no selector but whose prelude NAMES something every slide shares (vendor prefix dropped):
// the name must carry the component's own prefix (`x-…`, or `--x-…` for a dashed one). `@font-face` is checked by its
// `font-family`. Any other at-rule with a block is reported as unscoped (it fails closed).
const NAMED_AT = new Set(['keyframes', 'counter-style']);
// At-rules that register a dashed name (`@property --x`): refused outright. A prefix cannot prove the name is the
// component's, since house token families share it: a component named `fs` would own `--fs-body` (the #3746 red team).
const DASHED_AT = new Set(['property', 'font-palette-values', 'position-try']);
// The first segments of every dashed `@keyframes`, `@counter-style` and `@font-face` name Lattice's own CSS ships
// (test/unit/layout/gate-rule-walk.test.js keeps the list complete). A component with one of these names cannot own the
// namespace.
const HOUSE_NAMESPACES = new Set(['lattice', 'fa']);
// A nested rule is checked as the selectors it resolves to; past these it fails closed (`& &` doubles each level).
const MAX_RESOLVED = 64;
const MAX_PAREN_DEPTH = 32;
const SCOPE_WORK_BUDGET = 500000;
const MAX_RESOLVED_LEN = 4096;

// Decode HTML character references so an entity-obfuscated scheme can't dodge the
// literal scheme match — markdown-it decodes `&#106;avascript:` / `javascript&colon;`
// at render time, so the gate must decode too (the analog of decodeCssEscapes for
// the markdown side). Numeric (`&#NN;`), hex (`&#xHH;`, optional trailing `;`), and
// the few named refs that spell a scheme's punctuation/whitespace. Only used for the
// SCHEME scan — NOT the tag scan, where an entity-encoded `<` is escaped TEXT
// (markdown renders `&lt;script&gt;` as visible characters, never a live tag).
const NAMED_ENTITIES = { colon: ':', sol: '/', tab: '\t', newline: '\n', lpar: '(', rpar: ')', period: '.', comma: ',' };
// Every regex metacharacter, not just `-`. The names reaching this are NAME_RE-checked, so
// nothing else could occur today; a full escape keeps that true if a caller ever is not (#1958).
const escapeRe = (x) => String(x).replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

function decodeHtmlEntities(s) {
  return String(s).replace(/&#x([0-9a-fA-F]+);?|&#(\d+);?|&([a-zA-Z]+);/g, (m, hex, dec, name) => {
    if (hex != null) { const cp = parseInt(hex, 16); return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m; }
    if (dec != null) { const cp = parseInt(dec, 10); return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m; }
    const k = name.toLowerCase();
    return Object.hasOwn(NAMED_ENTITIES, k) ? NAMED_ENTITIES[k] : m;
  });
}
// The design-audit — the *native-ness* invariants the model/author must hit for a
// component to read as Lattice (beyond the safety/scope gates above). Today: the
// two deterministic, low-false-positive ones that every shipped component obeys and
// that currently slip through the gate — margin discipline (#20) and token-only
// typography (#4). (The `> .cell-stage` root from the component-gen design is a
// SHIPPED-component trait — local components target `section.<name>` directly, as the
// starters do — so it is deliberately NOT gated here. `adapt`/`capacity` coherence is
// a graduation-path advisory, tracked for a later slice.)
//
// KNOWN LIMITATION (shared by every scanner here): these strip comments, not string
// LITERALS, so a decorative `content: "margin: 12px"` that spells a property-colon
// inside a string would false-positive. It's narrow (a `::before/::after` label with
// `prop:` syntax) and string-blanking is intentionally NOT done — it would also blank
// the quoted `url("…")` targets `findCssExfil` must read. On record, not worth the risk.

// A `margin` declaration (incl. the logical longhands), capturing its value. The
// negative lookbehind for a word-char/hyphen keeps `scroll-margin` etc. out.
const MARGIN_RE = /(?<![\w-])margin(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?\s*:\s*([^;{}]+)/gi;
// A margin value is allowed only when EVERY component is numeric zero (`0`, `0px`,
// `0%`, …) — the bare reset #20 permits. Anything else (a length, `auto`, a
// negative, a `var()`) is barred: margin is invisible to the height math a measuring
// layout depends on; space with `gap`/`padding`.
const isAllZeroMargin = (v) => String(v).replace(/!important/gi, '').trim().split(/\s+/)
  .every(t => /^-?0(?:\.0+)?(?:[a-z%]+)?$/i.test(t));

/** Non-zero `margin` declarations (comments excluded). One finding per hit (#20). */
function findMargins(css) {
  const src = stripComments(css);
  const out = [];
  const lineOf = lineIndexer(src);
  for (const m of src.matchAll(MARGIN_RE)) {
    if (!isAllZeroMargin(m[1])) out.push({ value: m[1].trim(), line: lineOf(m.index) });
  }
  return out;
}

// `font-size` declarations whose value carries a raw absolute/container length
// instead of a `--fs-*` role token (#4). `em`/`%`/`inherit`/keywords are allowed
// (legit relative sizing); `var(--fs-…)` is the canonical form.
const FONTSIZE_RE = /(?<![\w-])font-size\s*:\s*([^;{}]+)/gi;
const RAW_FONT_LEN_RE = /\d(?:\.\d+)?\s*(px|pt|pc|in|cm|mm|rem|cqi|cqh|cqw|cqb|cqmin|cqmax|vh|vw|vmin|vmax)\b/i;

/** `font-size` set with a raw length, not a `--fs-*` token (comments excluded; #4). */
function findRawFontSize(css) {
  const src = stripComments(css);
  const out = [];
  const lineOf = lineIndexer(src);
  for (const m of src.matchAll(FONTSIZE_RE)) {
    const v = m[1];
    if (/var\(\s*--fs-/.test(v)) continue; // role-token sized → fine
    if (RAW_FONT_LEN_RE.test(v)) out.push({ value: v.trim(), line: lineOf(m.index) });
  }
  return out;
}

/** Every hex literal in the CSS (comments excluded). One finding per hit. */
function findHexLiterals(css) {
  const src = stripComments(css);
  const out = [];
  const lineOf = lineIndexer(src);
  for (const m of src.matchAll(HEX_RE)) {
    out.push({ hex: m[0], line: lineOf(m.index), index: m.index });
  }
  return out;
}

/**
 * Walk the style rules, descending into every at-rule that holds style rules and into every style rule's body (CSS
 * nesting), and yield each rule's selector list with its line. It reads the CSS tokenizer's tokens (Segno P5c), so a
 * rule's boundaries and an at-rule's name are what CSS reads:
 *
 *   - A brace is a brace only where CSS reads one: not escaped (`\{` is a character), not inside a string, and not inside
 *     a `(` or `[` block, which CSS consumes to its own closer, `}` included. Counting braces read
 *     `section.x .a{--q:\{} section{visibility:hidden}` as one nested rule; Chromium applied the second to every slide.
 *   - A statement ends at `;`, so a `;`-terminated at-rule (`@import 'x';`) is not glued to the rule after it.
 *   - An at-rule's NAME is the tokenizer's at-keyword, escapes decoded and case folded: `@media(min-width:1px)`,
 *     `@\6d edia x` and `@MEDIA` are all `@media`. Splitting the head on whitespace missed the first two.
 *   - Every at-rule that holds style rules is entered: `@media`, `@supports`, `@layer`, `@container`, `@scope`,
 *     `@starting-style`, `@document`. A rule nested in a style rule is yielded with the selectors it resolves to
 *     (`resolveRule`), since CSS reads its selector relative to the parent's: `section.x { & ~ section {…} }` reached
 *     every other slide in Chromium while the walk skipped the body (the #3746 red team, round 2). A nested `@scope` whose
 *     prelude holds `&` fails closed; one without `&` is read inside its parent.
 *   - `@scope` whose root list `scopes` accepts (every root carries the class) yields no style rule: Chromium matches its
 *     rules only inside that root, and the scope fixer's `section.x :scope` would match nothing (the #3746 inversion).
 *   - An at-rule that names something every slide shares (`@keyframes`, `@counter-style`, `@font-face`) is yielded with
 *     that name (`at`, `named`); one that registers a dashed name (`@property`, `@font-palette-values`, `@position-try`)
 *     is yielded as `dashed` and refused: a draft's `@property --color-text` turned every slide red in Chromium (round 2).
 *     ANY OTHER at-rule with a block (`@page`, `@view-transition`, one this list does not know), and any block past
 *     the nesting cap, is yielded as `{ at }` or `{ deep }`, so it fails closed.
 */
function eachRule(css, visit, scopes = () => false) {
  const src = stripComments(css);
  // The rules are read off the CSS tokenizer's tokens (Segno P5c), so a brace is a brace only where CSS reads one: not
  // escaped (`\{` is a character), not inside a string, and not inside a `(` or `[` block, which CSS consumes to its own
  // closer, `}` included. The hand-written walk this replaced matched braces by count, so
  // `section.x .a{--q:\{} section{visibility:hidden}` read the second rule as nested and passed it, while Chromium
  // applied it to every slide (the P5c scope oracle; test/unit/layout/gate-rule-walk.test.js).
  const toks = cssTokens(src);
  const OPENS = { '{': '}', '(': ')', '[': ']', function: ')' };
  // close[k]: the token that closes the block opened at k, or toks.length when it never closes (it runs to the end).
  const close = new Int32Array(toks.length).fill(toks.length);
  const stack = [];
  for (let k = 0; k < toks.length; k++) {
    const type = toks[k].type;
    if (OPENS[type]) stack.push(k);
    else if ((type === '}' || type === ')' || type === ']') && stack.length && OPENS[toks[stack[stack.length - 1]].type] === type) {
      close[stack.pop()] = k;
    }
  }
  const at = (k) => (k < toks.length ? toks[k].from : src.length);
  const lineOf = lineIndexer(src);
  // Cap the descent depth: the input is untrusted, AI-generated CSS, so a pathologically nested block must not blow the
  // JS stack. Real component CSS nests one, maybe two levels; past 32 every head is yielded as `deep` (it fails closed).
  const MAX_NEST = 32;
  // The first token of a head that is not trivia or a CDO. (The tokenizer reads a CDC `-->` as `--` and `>`, so a head
  // after one keeps it and fails closed, though CSS reads it as trivia.)
  const isLead = (t) => t.type !== 'ws' && t.type !== 'comment' && !(t.type === 'other' && t.to - t.from === 4 && src.startsWith('<!--', t.from));
  const nextLead = (k, to) => { while (k < to && (toks[k].type === 'ws' || toks[k].type === 'comment')) k++; return k; };
  // The name an at-rule's prelude gives: an ident or a string (`@keyframes "x"`), decoded.
  const preludeName = (k, to) => {
    const t = toks[nextLead(k, to)];
    if (!t || t.type === '{') return '';
    if (t.type === 'string') return cssStringValue(src, t.from, t.to).value;
    return t.type === 'ident' ? cssUnescape(src.slice(t.from, t.to)) : src.slice(t.from, t.to);
  };
  // Every `font-family` an `@font-face` body declares, decoded.
  const families = (from, to) => {
    const out = [];
    for (let k = from; k < to; k = OPENS[toks[k].type] ? close[k] + 1 : k + 1) {
      if (toks[k].type !== 'ident' || cssUnescape(src.slice(toks[k].from, toks[k].to)).toLowerCase() !== 'font-family') continue;
      let v = nextLead(k + 1, to);
      if (toks[v]?.type !== ':') continue;
      // The family list up to `;`: each comma part is a string or a run of idents.
      let cur = '';
      for (v++; v < to && toks[v].type !== ';'; v++) {
        const t = toks[v];
        if (t.type === 'string') cur += cssStringValue(src, t.from, t.to).value;
        else if (t.type === 'ident') cur += (cur ? ' ' : '') + cssUnescape(src.slice(t.from, t.to));
        else if (t.type === ',') { out.push(cur); cur = ''; }
        else if (t.type !== 'ws' && t.type !== 'comment') cur += src.slice(t.from, t.to);
      }
      out.push(cur);
    }
    return out;
  };
  // The root list of `@scope (<roots>) …`, or null when the prelude has none.
  const scopeRoots = (k, to) => {
    const p = nextLead(k, to);
    return p < to && toks[p].type === '(' && close[p] < to ? src.slice(toks[p].to, at(close[p])) : null;
  };
  // ctx.parents: inside a style rule's body, the parent's selectors, resolved. ctx.inScope: inside an `@scope` whose roots
  // carry the class.
  function block(from, to, depth, ctx) {
    let chunkTok = from;
    for (let k = from; k < to; ) {
      const type = toks[k].type;
      if (type === ';') {
        // Statement boundary: whatever preceded it was a `;`-terminated at-rule (`@import`, `@layer a;`) or a declaration,
        // not the head of the rule that follows.
        chunkTok = k + 1;
        k++;
      } else if (type === '(' || type === '[' || type === 'function') {
        k = close[k] + 1;
      } else if (type === '{') {
        let first = chunkTok;
        while (first < k && !isLead(toks[first])) first++;
        const from0 = first < k ? toks[first].from : at(k);
        const raw = src.slice(from0, at(k));
        const head = raw.trim();
        const line = lineOf(from0 + (raw.length - raw.trimStart().length));
        const end = Math.min(close[k], to);
        if (depth >= MAX_NEST) {
          visit({ selector: head, line, deep: true });
        } else if (first < k && toks[first].type === 'at') {
          const name = cssUnescape(src.slice(toks[first].from + 1, toks[first].to)).toLowerCase();
          const bare = name.replace(/^-[a-z]+-/, '');
          if (name === 'scope' && ctx.parents && !ctx.inScope) {
            // Nested in a style rule, the roots are relative selectors: each resolves against the parent, as a nested
            // rule does, and every resolved root must carry the class. `@scope (:root:has(&))` (round 3) and
            // `@scope (~ section)` (round 4) reached other slides in Chromium. With no prelude the root is the parent.
            const roots = resolveRule(scopeRoots(first + 1, k) ?? '&', ctx.parents);
            if (!roots) visit({ selector: head, line, deep: true });
            else if (roots.every((r) => r.variants.every((v) => scopes(v)))) block(k + 1, end, depth + 1, { ...ctx, inScope: true });
            else visit({ selector: head, line, at: name });
          } else if (name === 'scope' && !ctx.inScope && scopes(scopeRoots(first + 1, k) ?? '')) {
            block(k + 1, end, depth + 1, { ...ctx, inScope: true });
          } else if (RULE_HOLDING_AT.has(name)) {
            block(k + 1, end, depth + 1, ctx);
          } else if (DASHED_AT.has(bare)) {
            visit({ selector: head, line, at: bare, dashed: true });
          } else if (NAMED_AT.has(bare)) {
            visit({ selector: head, line, at: bare, named: [preludeName(first + 1, k)] });
          } else if (bare === 'font-face') {
            visit({ selector: head, line, at: bare, named: families(k + 1, end) });
          } else if (bare !== 'font-feature-values') {
            visit({ selector: head, line, at: name });
          }
        } else if (ctx.parents && toks[first].type === 'ident' && src.startsWith('--', toks[first].from) && toks[nextLead(first + 1, k)]?.type === ':') {
          // A custom property whose value holds a `{}` block, in a style rule's body: a declaration, not a rule. Only
          // `--name` then `:` is one: `--a, :root:has(&) section` is a rule whose first part is the type `--a` (round 3).
        } else if (head) {
          const resolved = resolveRule(head, ctx.parents);
          if (!resolved) {
            visit({ selector: head, line, deep: true });
          } else {
            if (!ctx.inScope) visit({ selector: head, line, resolved });
            block(k + 1, end, depth + 1, { ...ctx, parents: resolved.flatMap((r) => r.variants) });
          }
        }
        k = close[k] + 1;
        chunkTok = k;
      } else {
        k++;
      }
    }
  }
  block(0, toks.length, 0, {});
}

/** Blank the quoted runs in a selector, preserving length. */
function maskSelectorStrings(part) {
  // One character out for each one in, so offsets still match the source. A string becomes U+0001s; an escape outside a
  // string becomes `_`, a name character, since that is what it is: `.q\"` is the class `q"`, and reading its `\"` as a
  // quote opened a string that hid a later `&` from `resolveRule` (Chromium hid every slide; the #3746 red team, round 4).
  // A `_` can only add to a name, so it never makes a part look more scoped than it is.
  const text = String(part);
  let out = '';
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\' && i + 1 < text.length) { out += '\u0001\u0001'; i++; continue; }
      if (ch === quote) quote = '';
      out += '\u0001';
    } else if (ch === '\\') {
      // A hex escape takes up to six hex digits and one whitespace after them; any other escape takes one character.
      let j = i + 1;
      if (/[0-9a-f]/i.test(text[j] ?? '')) {
        while (j < text.length && j - i <= 6 && /[0-9a-f]/i.test(text[j])) j++;
        if (/[ \t\n\r\f]/.test(text[j] ?? '')) j++;
      } else if (j < text.length) j++;
      out += '_'.repeat(j - i);
      i = j - 1;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      out += '\u0001';
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Does one comma-part of a selector stay inside `section.<name>`? Some compound must carry `.<name>` as a class token
 * OUTSIDE every `(…)` (so `:not(.x)`, `:is(section.x, section)` and `:has(.x)` do not count), and no sibling combinator
 * may follow that compound directly: `section.x ~ section` and `section:not(.x)` reached the other slides in
 * Chromium (the #3746 red team; the round-2 scope oracle).
 */
function partScoped(part, name) {
  // A `.name` inside a quoted ATTRIBUTE VALUE is TEXT, not a class token, and reading
  // it as one certifies a selector that leaks: `ul[data-state="} section.x "]` scopes
  // nothing and claimed to scope to `.x`. Strings, `(…)` and `[…]` are blanked first.
  // class token boundaries: a `.name` not followed by a name char.
  const re = new RegExp(`\\.${escapeRe(name)}(?![\\w-])`);
  // Innermost first, `:is(…)` / `:where(…)` whose every arm is scoped reads as the class itself (`section:where(.x.a)`
  // matches only the component's slides); every other `(…)` and `[…]` is blanked, so `:not(.x)` and `:has(.x)` scope nothing.
  let bare = maskSelectorStrings(part);
  // Each pass reduces one level, so a selector nested past the walk's cap fails closed rather than costing depth × length
  // (`:is(` × 20,000 took 27 s; the #3746 inversion, round 3).
  let depth = 0;
  let deepest = 0;
  for (const ch of bare) {
    if (ch === '(' || ch === '[') deepest = Math.max(deepest, ++depth);
    else if ((ch === ')' || ch === ']') && depth) depth--;
  }
  if (deepest > MAX_PAREN_DEPTH) return false;
  for (let prev = ''; prev !== bare; ) {
    prev = bare;
    bare = bare.replace(/\[[^[\]]*\]/g, (m) => '\u0001'.repeat(m.length)).replace(/(:(?:is|where|matches|-webkit-any|-moz-any))?\(([^()]*)\)/gi, (_m, fn, inner) =>
      fn && splitSelectorList(inner).every((arm) => arm.trim() && partScoped(arm, name)) ? `.${name}` : `${fn ?? ''}${'\u0001'.repeat(inner.length + 2)}`);
  }
  bare = bare.trim();
  // Split into compounds and the combinators between them: `a > b ~ c` → ['a', '>', 'b', '~', 'c'].
  const seq = bare.split(/\s*([>+~])\s*|\s+/).filter((x) => x !== undefined && x !== '');
  // Scoped when a compound carrying the class is the subject, or is followed by a descendant or child combinator: every
  // later compound is then inside that element. A sibling combinator right after it (`section.x ~ section`) leaves it.
  return seq.some((x, i) => !/^[>+~]$/.test(x) && re.test(x) && seq[i + 1] !== '+' && seq[i + 1] !== '~');
}

/**
 * Split a selector LIST on top-level commas only. A comma inside `:is()`,
 * `:where()`, `:not()`, or an attribute value belongs to that construct, not to
 * the list — `section.foo:where([data-family="tall"], [data-family="strip"]) > .x`
 * is ONE scoped selector, and a naive `split(',')` reads it as two, the second of
 * which (`[data-family="strip"]) > .x`) looks unscoped. The family-reflow idiom
 * (lib/adaptive/families.js) writes exactly that shape, so the split has to see
 * nesting.
 */
function splitSelectorList(selector) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let escaped = false;
  let cur = '';
  for (const ch of selector) {
    if (quote) {
      cur += ch;
      // A CSS string escapes its own delimiter with `\`, so `[t="a\", b"]` is
      // ONE attribute value. Without this the `\"` closed the string, the rest
      // of the selector ran at depth 1 forever, and every comma-part merged into
      // one — which `partScoped` then read as scoped, so a genuinely unscoped
      // part went unreported. A gate that silently stops reporting is worse than
      // no gate; the input here is AI/Studio-authored CSS, so it is adversarial
      // by construction.
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '\\') { cur += ch; escaped = true; continue; }
    if (escaped) { cur += ch; escaped = false; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    // Clamp at 0: an unbalanced `)` in malformed input must not drive depth
    // negative, where no later comma can ever be "top-level" again.
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  parts.push(cur);
  return parts;
}


/**
 * The selectors a rule's head resolves to, as CSS nesting reads them, one entry per comma part: `{ part, variants }`.
 * At the top level a part is itself. Nested, each part is resolved against each parent selector as text: `&` becomes the
 * parent, and a part without `&` is read as `<parent> <part>` (`+ .b` as `<parent> + .b`). Text, not `:is(<parent>)`:
 * `section.x .a { & + .b }` is `section.x .a + .b`, a sibling inside the slide (the #3746 inversion, round 3). Null past
 * `MAX_RESOLVED` selectors or `MAX_RESOLVED_LEN` characters (`& &` doubles each level), so the caller fails closed.
 */
function resolveRule(head, parents) {
  const parts = splitSelectorList(head).map((p) => p.trim()).filter(Boolean);
  if (!parents) return parts.map((part) => ({ part, variants: [part] }));
  if (parts.length * parents.length > MAX_RESOLVED) return null;
  const out = [];
  for (const part of parts) {
    const masked = maskSelectorStrings(part);
    const variants = parents.map((parent) => {
      if (!masked.includes('&')) return `${parent} ${part}`;
      let text = '';
      for (let i = 0; i < part.length; i++) text += masked[i] === '&' ? parent : part[i];
      return text;
    });
    if (variants.some((v) => v.length > MAX_RESOLVED_LEN)) return null;
    out.push({ part, variants });
  }
  return out;
}

/**
 * Selectors whose comma-parts don't all target `.<name>`, and at-rules that reach past the component. Each is one
 * finding — it would leak onto other slides. `reason` says which: none for a selector, `at` for an at-rule the gate
 * cannot scope, `named` for a shared name without the component's prefix, `deep` past the nesting cap.
 */
function findUnscopedSelectors(css, name) {
  if (!NAME_RE.test(name || '')) return [];
  const out = [];
  // A component whose first name segment is a house namespace (`lattice-image`) cannot own names in it.
  const house = HOUSE_NAMESPACES.has(name.split('-')[0]);
  // A font family matches case-insensitively, so it is folded; a keyframes or counter-style name is case-sensitive.
  const own = (n, fold) => !house && (fold ? String(n).toLowerCase() : String(n)).startsWith(`${name}-`);
  // The characters handed to `partScoped`, across the sheet. Resolving nested rules multiplies them (64 parents × 31
  // levels × 3,000 children took 20 s, the #3746 inversion, round 4; 412 ms now); past the budget the sheet fails closed.
  // No shipped component sheet reaches it: the largest, chart-family.styles.css, is 168 KB in all.
  let work = 0;
  let spent = false;
  const scoped = (v) => {
    work += v.length;
    if (work > SCOPE_WORK_BUDGET) spent = true;
    return !spent && partScoped(v, name);
  };
  eachRule(css, ({ selector, line, resolved, at, named, dashed, deep }) => {
    if (spent) return;
    if (deep) out.push({ selector, line, reason: 'deep' });
    else if (dashed) out.push({ selector, line, reason: 'dashed' });
    else if (named) {
      if (!named.every((n) => own(n, at === 'font-face'))) out.push({ selector, line, reason: house ? 'house' : 'named' });
    } else if (at) out.push({ selector, line, reason: 'at' });
    else {
      for (const { part, variants } of resolved) if (!variants.every(scoped)) out.push({ selector: part, line, reason: spent ? 'budget' : undefined });
    }
  }, (roots) => {
    const parts = splitSelectorList(roots).map((p) => p.trim());
    return parts.length > 0 && parts.every((p) => p && scoped(p));
  });
  // Once the budget is spent the walk drops every later rule, so the sheet itself must fail. A budget spent inside an
  // `@scope` root check pushed nothing, and a 14 KB sheet passed while Chromium hid every other slide (the #3746
  // checker, round 5).
  if (spent && !out.some((u) => u.reason === 'budget')) out.push({ selector: '(the whole sheet)', line: 1, reason: 'budget' });
  return out;
}

/** Structural manifest validation. Returns { ok, errors:[{field,message}] }. */
function validateManifest(m, { cssOnly = true } = {}) {
  const errors = [];
  const man = m && typeof m === 'object' ? m : {};
  const bad = (field, message) => errors.push({ field, message });

  if (!NAME_RE.test(man.name || '')) bad('name', 'name must be a lowercase slug (a–z, 0–9, -).');
  if (!FUNCTIONS.includes(man.function)) bad('function', `function must be one of: ${FUNCTIONS.join(', ')}.`);
  if (!FORMS.includes(man.form)) bad('form', `form must be one of: ${FORMS.join(', ')}.`);
  if (!SUBSTANCES.includes(man.substance)) {
    bad('substance', `substance must be one of: ${SUBSTANCES.join(', ')}.`);
  } else if (cssOnly && !CSS_ONLY_SUBSTANCES.includes(man.substance)) {
    bad('substance', `a CSS-only component must be prose or structure — ${man.substance} needs a transform (graduate it).`);
  }
  if (man.bucket != null && !BUCKETS.includes(man.bucket)) {
    bad('bucket', `bucket must be one of: ${BUCKETS.join(', ')}.`);
  }
  const tags = man.tags;
  if (!Array.isArray(tags) || tags.length < 3 || tags.length > 5) {
    bad('tags', 'tags must be a 3–5 item array.');
  } else if (new Set(tags).size !== tags.length || !tags.every(t => NAME_RE.test(t))) {
    bad('tags', 'tags must be unique lowercase slugs.');
  }
  if (!man.description || !String(man.description).trim()) bad('description', 'description is required.');
  if (!man.skeleton || !String(man.skeleton).trim()) bad('skeleton', 'skeleton is required.');

  return { ok: errors.length === 0, errors };
}

// A component skeleton is PURE MARKDOWN — the engine renders structure from the
// markdown DOM (lists, tables, prose, fences, math), so a skeleton never needs raw
// HTML. The ONLY sanctioned HTML is the `<!-- @meta{layout=…} -->` record comment.
// Any other raw tag is rejected outright: not just the XSS set (`<script>`,
// `<style>`, `<iframe>`, `<img onerror>`) the preview sanitizer forbids (HARD RULE
// #22, `docs/src/lib/sanitize-slide-html.js`), but ALSO benign-looking ones
// (`<br>`, `<span>`, `<div>`) — they smuggle presentation past the palette-blind
// token contract and bypass the markdown grammar the auto-chrome detection relies
// on. When a skeleton must SHOW code, it uses inline `` `code` `` or a ```fence,
// where the `<tag>` is escaped TEXT, not live HTML. This is the generation-time
// complement to the runtime sanitizer: reject the tag at the gate so it never
// reaches the (separately guarded) preview frame at all.
// A real HTML tag, matched the way CommonMark recognizes one: `<` (or `</`) with
// NO space before the tag name, a name, then a tag-boundary (`>`, whitespace,
// `/`, or end). The no-space rule is the key discriminator from prose — `a < b`
// or `revenue < budget` has a space after `<`, so it is literal text in
// CommonMark and (correctly) not flagged here; only a glued `<tag` is.
// Read as `/<\/?[a-zA-Z][\w-]*(?=[\s/>]|$)/g`: the name is greedy and cannot give a character back to the boundary, so
// the boundary is checked on the character after the match (`skeletonTags`). recheck cannot model the look-ahead, so the
// census would hold it as undecided (HARD RULE #32).
const SKELETON_TAG_RE = /<\/?[a-zA-Z][\w-]*/g;
const TAG_BOUNDARY = /[\s/>]/;
function* skeletonTags(src) {
  for (const m of src.matchAll(SKELETON_TAG_RE)) {
    const next = src[m.index + m[0].length];
    if (next === undefined || TAG_BOUNDARY.test(next)) yield m;
  }
}
// `javascript:`/`vbscript:` schemes — a script vector that rides a markdown link
// URL (`[x](javascript:…)`) or a `<javascript:…>` autolink, where there is no
// `<tag>` for the rule above to catch.
const SKELETON_SCHEME_RE = /\b(?:javascript|vbscript)\s*:/gi;
// CommonMark autolinks — a URL (`<https://…>`) or email (`<a@b.com>`) in angle
// brackets is VALID, benign markdown (it renders to an `<a>`, not a script), so it
// is blanked before the tag scan to avoid a false positive. A `javascript:`
// autolink has no `://`, so it is NOT blanked here and still trips the scheme rule.
// Read by `replaceAutolinks`, which answers as `src.replace(/<[a-z][a-z0-9+.-]*:\/\/[^>\s]*>|<[^\s@<>]+@[^\s@<>]+>/gi, fn)`
// did. That regex is polynomial (recheck): `[^>\s]*` crosses a `<`, so every `<a://` read to the same far `>` or blank.
const AUTOLINK_SCHEME = /<[a-z][a-z0-9+.-]*:\/\//iy;
const AUTOLINK_EMAIL = /<[^\s@<>]+@[^\s@<>]+>/y;
const URL_STOP = /[>\s]/g;
function replaceAutolinks(src, fn) {
  let out = '';
  let from = 0;
  let stop = -1; // the first `>` or blank at or after the last URL body read: reused while it lies ahead
  for (let i = src.indexOf('<'); i !== -1; ) {
    let end = -1;
    AUTOLINK_SCHEME.lastIndex = i;
    if (AUTOLINK_SCHEME.test(src)) {
      const body = AUTOLINK_SCHEME.lastIndex;
      if (stop < body) {
        URL_STOP.lastIndex = body;
        stop = URL_STOP.exec(src)?.index ?? src.length;
      }
      if (src[stop] === '>') end = stop + 1;
    }
    if (end === -1) {
      AUTOLINK_EMAIL.lastIndex = i;
      if (AUTOLINK_EMAIL.test(src)) end = AUTOLINK_EMAIL.lastIndex;
    }
    if (end === -1) {
      i = src.indexOf('<', i + 1);
      continue;
    }
    out += src.slice(from, i) + fn(src.slice(i, end));
    from = end;
    i = src.indexOf('<', end);
  }
  return out + src.slice(from);
}

/**
 * Strip fenced code blocks (``` … ``` / ~~~ … ~~~) and inline `code` spans from a
 * markdown skeleton, so a tag SHOWN as code (legitimate) is never mistaken for a
 * raw HTML tag. Replaces stripped runs with blanks (newlines kept) to preserve
 * line numbers for reporting.
 */
function stripMarkdownCode(md) {
  return replaceFencedBlocks(String(md || ''), blankRun) // fenced blocks
    .replace(/`[^`\n]*`/g, blankRun); // inline code spans
}

/**
 * `s.replace(/^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm, fn)`, read line by line in one pass. That regex
 * (a back-reference, which recheck cannot model) searched to the end of the text from every opener with no closer: a
 * skeleton of unclosed fences cost the square of its size. Each line is classified once; an opener takes the first
 * closer of its kind on a line after its own, found by a pointer that only moves forward. `^` and `$` are the
 * multiline anchors, so a line ends at any of `\n`, `\r`, U+2028, U+2029; the opener's own line runs to its `\n`.
 */
const isLineEnd = (c) => c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029';
function replaceFencedBlocks(s, fn) {
  // Every line start: 0 and the position after each line terminator.
  const starts = [0];
  for (let i = 0; i < s.length; i++) if (isLineEnd(s[i])) starts.push(i + 1);
  const fenceAt = (ls) => {
    let j = ls;
    while (s[j] === ' ' || s[j] === '\t') j++;
    const run = s.slice(j, j + 3);
    return run === '```' || run === '~~~' ? { run, after: j + 3 } : null;
  };
  // Closers: a line that is only blanks, one fence run of exactly the kind, blanks. { start, end } per kind, in order.
  const closers = { '```': [], '~~~': [] };
  for (const ls of starts) {
    const f = fenceAt(ls);
    if (!f) continue;
    let j = f.after;
    while (s[j] === ' ' || s[j] === '\t') j++;
    if (j === s.length || isLineEnd(s[j])) closers[f.run].push({ start: ls, end: j });
  }
  const next = { '```': 0, '~~~': 0 };
  let out = '';
  let from = 0;
  let nl = -2; // the first `\n` at or after the last opener read, reused while it lies ahead: openers split by `\r` or
  // U+2028 share one far `\n`, and searching for it from each of them was quadratic (checker on #3045 part 4)
  for (const ls of starts) {
    if (ls < from) continue;
    const f = fenceAt(ls);
    if (!f) continue;
    if (nl !== -1 && nl < f.after) nl = s.indexOf('\n', f.after);
    if (nl === -1) break; // no opener from here on has a newline after it
    const list = closers[f.run];
    while (next[f.run] < list.length && list[next[f.run]].start < nl + 1) next[f.run]++;
    const c = list[next[f.run]];
    if (!c) continue;
    out += s.slice(from, ls) + fn(s.slice(ls, c.end));
    from = c.end;
  }
  return out + s.slice(from);
}

/**
 * Raw HTML in a skeleton: ANY tag (the `@meta` record comment, code
 * spans/fences, and benign URL/email autolinks excluded) plus `javascript:`/
 * `vbscript:` link schemes. One finding per hit. A skeleton is pure markdown; the
 * generation-time complement to the preview-frame sanitizer (HARD RULE #22).
 */
function findSkeletonHtml(skeleton) {
  // ORDER MATTERS (security): strip CODE FIRST, THEN comments. Stripping comments
  // first would let an attacker hide the `<!--`/`-->` delimiters inside inline code
  // (where markdown treats them as literal text) and have the comment matcher pair
  // them ACROSS a real `<script>` between, blanking the live tag. Code-first means
  // the comment pass only ever pairs delimiters that are genuinely comment markers.
  // Then blank benign URL/email autolinks so they aren't mis-flagged as tags.
  // `replaceClosedComments` is `.replace(/<!--[\s\S]*?-->/g, …)` without the quadratic scan
  // from every unclosed `<!--` (lib/core/closed-comments.js) — a skeleton is model output.
  const src = replaceAutolinks(replaceClosedComments(stripMarkdownCode(String(skeleton || '')), blankRun), blankRun);
  const out = [];
  const lineOf = lineIndexer(src);
  for (const m of skeletonTags(src)) {
    out.push({ rule: 'skeleton-html', line: lineOf(m.index), tag: m[0].replace(/[</\s]/g, '').toLowerCase() });
  }
  // Decode HTML entities for the scheme scan ONLY — markdown-it decodes a link
  // destination like `[x](&#106;avascript:…)` back into a live `javascript:` href.
  const decoded = decodeHtmlEntities(src);
  const decodedLineOf = lineIndexer(decoded);
  for (const m of decoded.matchAll(SKELETON_SCHEME_RE)) {
    out.push({ rule: 'skeleton-script', line: decodedLineOf(m.index) });
  }
  return out;
}

/** Blank out a matched run, preserving newlines (keeps line numbers honest). */
function blankRun(m) {
  return m.replace(/[^\n]/g, ' ');
}

/** Does the skeleton invoke the component: `<!-- @meta{layout=<name>} -->`? */
function skeletonInvokes(skeleton, name) {
  if (!skeleton || !NAME_RE.test(name || '')) return false;
  const n = escapeRe(name);
  // The record Lattice writes, `<!-- @meta{layout=NAME} -->` (or NAME as the first word of `class=`), is the only spelling
  // the engine reads since the cut (engineering/decisions/2026-10-17-meta-record.md §15, slice E). The old
  // `<!-- _class: NAME -->` sets nothing, so a skeleton written that way would preview as the default layout: the gate
  // rejects it, and the author runs `lattice migrate meta` on it.
  const record = new RegExp(`<!--\\s*@meta\\{(?:[^}]*?[,\\s])?(?:layout=|class="?)${n}(?![\\w-])`);
  return record.test(skeleton);
}

/** CSS-only gates: hex literals + selector scoping + non-empty. */
function gateCss(css, name) {
  const findings = [];
  if (!String(css || '').trim()) {
    findings.push({ rule: 'empty-css', level: 'error', message: 'styles.css is empty.' });
    return { ok: false, findings };
  }
  for (const h of findHexLiterals(css)) {
    findings.push({
      rule: 'no-hex', level: 'error', line: h.line,
      message: `hex literal "${h.hex}" — use a palette token instead (layouts are palette-blind).`,
    });
  }
  for (const u of findUnscopedSelectors(css, name)) {
    findings.push({
      rule: 'scope', level: 'error', line: u.line,
      message: u.reason === 'named'
        ? `"${u.selector}" names something every slide shares — start the name with ${name}- and rename every use of it, so it stays this component's.`
        : u.reason === 'house'
          ? `"${u.selector}" names something in Lattice's own ${name}- namespace — rename the component, or drop the at-rule.`
        : u.reason === 'dashed'
          ? `"${u.selector}" registers a custom property every slide shares — remove it; set the property with a plain declaration instead.`
        : u.reason === 'at'
          ? `at-rule "${u.selector}" is not one the gate can scope to .${name} — remove it; it would reach other slides.`
          : u.reason === 'budget'
            ? `"${u.selector}": the sheet's selectors are too large for the gate to check — flatten the nesting.`
          : u.reason === 'deep'
            ? `"${u.selector}" nests past the gate's depth limit — flatten the rules; the gate cannot check it.`
            : `selector "${u.selector}" is not scoped to .${name} — it would leak onto other slides.`,
    });
  }
  for (const e of findCssExfil(css)) {
    findings.push({ rule: e.rule, level: 'error', line: e.line, message: e.message });
  }
  for (const m of findMargins(css)) {
    findings.push({
      rule: 'no-margin', level: 'error', line: m.line,
      message: `margin "${m.value}" — space with \`gap\`/\`padding\` instead (HARD RULE #20: margin is invisible to the height math a measuring layout depends on).`,
    });
  }
  for (const f of findRawFontSize(css)) {
    findings.push({
      rule: 'fs-token', level: 'error', line: f.line,
      message: `font-size "${f.value}" — use a \`--fs-*\` role token (HARD RULE #4: typography is the 12-token --fs-* system), e.g. var(--fs-body).`,
    });
  }
  return { ok: findings.every(f => f.level !== 'error'), findings };
}

/**
 * Full draft gate. Returns { ok, errors:[…], warnings:[…] } where each item is
 * a normalized { rule, level, line?, message }. `ok` ⇔ no errors.
 */
function gateComponent({ name, css, manifest, skeleton } = {}, opts = {}) {
  const errors = [];
  const warnings = [];

  const man = validateManifest(manifest, opts);
  for (const e of man.errors) errors.push({ rule: 'manifest', level: 'error', field: e.field, message: e.message });

  const nameForCss = (manifest?.name) || name;
  if (NAME_RE.test(nameForCss || '')) {
    const cg = gateCss(css, nameForCss);
    for (const f of cg.findings) (f.level === 'error' ? errors : warnings).push(f);
  } else if (!man.errors.some(e => e.field === 'name')) {
    errors.push({ rule: 'name', level: 'error', message: 'a valid component name is required to scope the CSS.' });
  }

  const skel = skeleton != null ? skeleton : manifest?.skeleton;
  if (NAME_RE.test(nameForCss || '') && !skeletonInvokes(skel, nameForCss)) {
    errors.push({
      rule: 'skeleton', level: 'error',
      message: `skeleton must invoke <!-- @meta{layout=${nameForCss}} -->.`,
    });
  }
  for (const h of findSkeletonHtml(skel)) {
    errors.push(h.rule === 'skeleton-script'
      ? { rule: 'skeleton-script', level: 'error', line: h.line, message: 'skeleton carries a javascript:/vbscript: URL — not allowed (a script vector; the skeleton is pure markdown).' }
      : { rule: 'skeleton-html', level: 'error', line: h.line, message: `skeleton carries a raw <${h.tag}> tag — not allowed (the skeleton is pure markdown). To SHOW code use \`inline\` or a \`\`\`fence; to show a literal "<" write \`<\` or &lt;.` });
  }

  return { ok: errors.length === 0, errors, warnings };
}

module.exports = {
  FUNCTIONS, BUCKETS, FORMS, SUBSTANCES, CSS_ONLY_SUBSTANCES, NAME_RE,
  HOUSE_NAMESPACES, findHexLiterals, findCssExfil, findCssImports, findMargins, findRawFontSize, findUnscopedSelectors, findSkeletonHtml,
  splitSelectorList,
  validateManifest, skeletonInvokes, gateCss, gateComponent,
  // The skeleton scan's three linear readers, exported for the seeded differential fuzz in
  // test/unit/core/closed-comments.test.js that holds each to the regex it replaced.
  replaceFencedBlocks, replaceAutolinks, skeletonTags,
};
