/**
 * lib/core/css-scope.js — "does this sheet stay inside `section.<name>`?", the selector-scoping walk.
 *
 * Born in `lib/layout/gate.js`, the component gate, and moved here so `checkCss` (lib/core/css-check.js) can hold it
 * without the 41 KB component manifest schema that gate carries: the theme gate calls `checkCss` too, and its browser
 * bundle must not grow by the schema (the same move, for the same reason, as `css-scan.js`). `lib/layout/gate.js`
 * re-exports `findUnscopedSelectors` and `splitSelectorList`, so its public API is unchanged.
 *
 * Pure, `fs`-free, dependency-free apart from the CSS tokenizer and the canonical comment walk.
 */

const { stripComments, lineIndexer } = require('./css-scan.js');
const { cssTokens, cssUnescape, cssStringValue } = require('./css-tokens.js');

// The component name grammar: lib/components/manifest.schema.json `properties.name.pattern`, pinned as a literal so this
// module stays free of the schema. test/unit/core/css-check.test.js asserts the two agree.
const NAME_RE = /^[a-z][a-z0-9-]*$/;
// Every regex metacharacter, not just `-`. The names reaching this are NAME_RE-checked, so
// nothing else could occur today; a full escape keeps that true if a caller ever is not (#1958).
const escapeRe = (x) => String(x).replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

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
function eachRule(css, visit, scopes = () => false, pre = null) {
  // `pre`: the comment-masked sheet and its tokens, when the caller already made them (checkCss tokenizes once).
  const src = pre ? pre.src : stripComments(css);
  // The rules are read off the CSS tokenizer's tokens (Segno P5c), so a brace is a brace only where CSS reads one: not
  // escaped (`\{` is a character), not inside a string, and not inside a `(` or `[` block, which CSS consumes to its own
  // closer, `}` included. The hand-written walk this replaced matched braces by count, so
  // `section.x .a{--q:\{} section{visibility:hidden}` read the second rule as nested and passed it, while Chromium
  // applied it to every slide (the P5c scope oracle; test/unit/layout/gate-rule-walk.test.js).
  const toks = pre ? pre.toks : cssTokens(src);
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
function findUnscopedSelectors(css, name, pre = null) {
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
  }, pre);
  // Once the budget is spent the walk drops every later rule, so the sheet itself must fail. A budget spent inside an
  // `@scope` root check pushed nothing, and a 14 KB sheet passed while Chromium hid every other slide (the #3746
  // checker, round 5).
  if (spent && !out.some((u) => u.reason === 'budget')) out.push({ selector: '(the whole sheet)', line: 1, reason: 'budget' });
  return out;
}

module.exports = {
  NAME_RE, HOUSE_NAMESPACES, MAX_PAREN_DEPTH, SCOPE_WORK_BUDGET,
  eachRule, resolveRule, partScoped, splitSelectorList, maskSelectorStrings, findUnscopedSelectors,
};
