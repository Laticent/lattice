#!/usr/bin/env node
/**
 * check-seam — the SEAM gate: every text ink a component writes must be a pair the theme contract
 * promises, at the bar its use implies.
 *
 * Layouts are palette-blind. The theme-alone gate (test/unit/palette/theme-contract.test.js) proves
 * every theme meets every pair in lib/palette/contract.js. That makes every theme × component safe only
 * if every component paints with promised pairs, and nothing checked that: every legibility escape on
 * record was a component pairing tokens no theme promised while every token gate stayed green
 * (engineering/decisions/2026-11-29-check-the-seam.md §4). This is that check, statically, over every
 * component and plugin stylesheet. No render, no theme.
 *
 * ── What it reads ─────────────────────────────────────────────────────────────
 * Each rule's TEXT INK: `color`, and SVG `fill` on a text subject (a `text` / `tspan` / `textPath`
 * element, a class lib/ JS puts on SVG text (`svgTextClasses`), or a class named for a label, text,
 * title, value, caption, tick or name), never on a shape element (`rect`, `path`, …). `color` on an SVG
 * graphic (an `svg`, or a class ending in icon, spark, swatch or svg, on every :is() alternative of the
 * subject) is currentColor for shapes, a graphic, and is not read. Its GROUND is the
 * same rule's `background` / `background-color`. Inks and grounds are reduced to a theme token through
 *   - the sheet's own custom properties (`--tier-ink: var(--accent)`; every definition must reduce, and
 *     a local token's `var()` fallback counts too, since it paints wherever the token is unset),
 *   - pure aliases declared on `:root` in lib/base/ (`--on-accent-soft: var(--accent)`).
 *
 * ── How each text rule is classed ─────────────────────────────────────────────
 * The bar comes from how a token is USED: text owes 4.5:1, so a pair the contract promises only as
 * graphic (3:1, `use: 'graphic'`) is a violation when it inks text (the legend, §8).
 *   ok             the ink and ground resolve, and the contract promises the pair as text.
 *   VIOLATION      one of:
 *     out-of-contract   ink and ground resolve, and the pair is not a contract text pair
 *     graphic-as-text   the ink is promised only as a graphic (3:1) and inks text
 *     unpromised-ink    the contract promises this ink as text on no ground at all
 *     derived-ink       the ink is computed in the component (color-mix, light-dark, rgb…)
 *     local-ink         a component-local token that does not reduce to a theme token
 *     literal-ink       a named or literal color
 *   declared-…     the rule carries a `/* seam: decorative|graphic … *\/` declaration (ornament, or color
 *                  that feeds a graphic): set aside, listed, and frozen like a violation. `seam: ground <token>`
 *                  instead names a ground the sheet cannot see and classes the ink against it (see
 *                  declarationOf).
 *   ground-unknown the ink is a promised text ink, but the ground comes from markup, an ancestor, a
 *                  sibling shape, a translucent stack (`opacity` or `fill-opacity` under 1, or a
 *                  var()), or a ground that differs by variant: a local token with several
 *                  definitions, or another rule in the sheet that repaints the same element. A
 *                  static gate cannot prove the pair, so it is NEVER a pass: it goes to the component
 *                  matrix (session C) as a rendered-contrast cell.
 *
 * ── The gate ──────────────────────────────────────────────────────────────────
 * Blocking from day one as a RATCHET (test/unit/palette/seam.test.js). Today's violations are frozen in
 * test/unit/palette/seam.baseline.json, counted per key (the selector carries its at-rule context): a new
 * violation or one more copy fails, and so does a frozen count no longer reached, so a fix lowers its
 * line. --cells lists the ground-unknown rows for the component matrix (session C).
 *
 * ── What it cannot see (stated, so nobody reads a pass as more than it is) ────
 * Inks set inline or from JS (journey's `--actor-color`, Mermaid theme variables, word-cloud's
 * `--seq-*` fills, KaTeX), and a ground set in another sheet or in markup.
 *
 * ── Chart-finish overrides ────────────────────────────────────────────────────
 * A chart finish (pigment, etch, tone; one is always on) sets some marks' ink with `!important`. A
 * component row whose subject such a rule can reach carries `finish: [{ at, when, finishes, needs }]`, one
 * entry per covering finish rule: where it is, the at-rule it sits under, the finishes it names, and the
 * attributes a mark must carry for it to land (`[data-hue="1"]`, which JS stamps only on some marks).
 * A rule whose attribute values contradict the row's is not listed; finish rules are not annotated.
 * A placed mark (css-architecture §4.1) is reached the other way round: the finish sets a text-ink slot
 * (`--finish-text-light-ink`, no `!important`) and the mark's one rule reads it,
 * `light-dark(var(--finish-text-light-ink, <ink>), var(--finish-text-dark-ink, <ink>))`. The row is scored
 * on the fallback ink, a finish rule that sets a slot the row reads covers it like a forced `color`, and
 * the slot's own value is scored in the finish sheet. Any other light-dark() is still derived-ink.
 *   finish-overridden  a finish rule covers the row with no condition at all: it names every finish, sits
 *                      under no at-rule, scopes both section and figure with a plain descendant combinator,
 *                      and its subject is bare tags and classes; the row is under no at-rule and on no
 *                      pseudo-element. Its own ink paints no slide in any browser. Not a violation; listed.
 *                      The finish's own rule is scored in its sheet. `needs` is a lower bound (an attribute
 *                      named by only some alternatives, `[data-hue]` or `[data-key-hue]`, is left out).
 * Any other covered row is still classed on its own ink, because that ink still paints: on marks without
 * the attributes, and in browsers that fail the relative-color `@supports` guard most finish inks sit
 * behind (WebKit 17.x, Chrome before relative color, on purpose: tools/build-chart-finish-css.js, SUPPORTS). Those are reachable only by
 * rendering; the matrix owns them. composed-contrast's hand-written SURFACES list stays until a test
 * proves a generated list holds every entry in it (§6, T2).
 *
 *   node tools/check-seam.js            summary, exits 1 on any violation outside the baseline
 *   node tools/check-seam.js --json     every classified text rule, as JSON
 *   node tools/check-seam.js --cells    the ground-unknown cells, one per line
 *   node tools/check-seam.js --freeze   print a baseline for today's violations (review the diff)
 *
 * Design: engineering/decisions/2026-11-29-check-the-seam.md §2, §5 and §6 (T2).
 */
const fs = require('node:fs');
const path = require('node:path');
const postcss = require('postcss');
const { contractPairs } = require('../lib/palette/contract.js');

const ROOT = path.join(__dirname, '..');
const SHEET_DIRS = ['lib/components', 'lib/plugins'];
/** Third-party CSS we ship verbatim; it never names a theme token. */
const VENDOR = /\/(?:vendor|_[a-z]+-source)\//;
const BASE_DIR = 'lib/base';
const KEYWORD_INK = /^(?:inherit|initial|unset|revert|revert-layer|currentcolor|transparent|none)$/i;
const TEXT_ELEMENT = /(?:^|[\s>+~(,])(?:text|tspan|textPath)(?=$|[.#:[\s>+~),])/;
const TEXT_CLASS = /\.[\w-]*(?:label|text|title|value|caption|tick|name)[\w-]*/i;
/**
 * `color` on an SVG graphic (an icon, a spark, a logo) feeds currentColor to shapes: graphic use, not text.
 * A graphic class ENDS in icon, spark, swatch or svg (`.lat-icon`, `.fc-key-swatch`, `.logo-mark-svg`);
 * `.icon-label` is text.
 */
const GRAPHIC_CLASS = /^(?:[\w-]+-)?(?:icon|spark|swatch|svg)$/i;
/** SVG shape elements: a `fill` on one is a graphic, whatever its class is called. */
const SHAPE_ELEMENT = /^(?:rect|circle|ellipse|line|polyline|polygon|path|use|image|g)$/i;
const MAX_DEPTH = 8;
/** A chart-finish text-ink slot a member rule reads and only a finish rule sets: `--finish-text-light-ink`. Only these
 * are followed to their fallback, because only these are scored in the finish sheet (FINISH_TEXT_INK). Any other
 * `--finish-*` a member reads stays unresolved, so a finish cannot set it to an unscored ink. */
const FINISH_SLOT = /^finish-text-[\w-]*-ink$/;
/** A finish slot that carries a text ink, scored in the finish sheet like `color`. */
const FINISH_TEXT_INK = /^--finish-text-[\w-]*-ink$/;
/** A chart finish's scope class, `.chart-finish-<name>`; the names are captured. */
const FINISH_CLASS = /\.chart-finish-([\w-]+)/g;
/** Every chart finish; a finish rule naming all of them applies on every slide. */
const { CHART_FINISHES } = require('../lib/core/resolve-chart-finish.js');
/** A compound of bare tags and classes, nothing else: what an exact finish rule's subject must be. */
const PLAIN_COMPOUND = /^(?:[a-z][\w-]*)?(?:\.[\w-]+)+$/i;
/** A pseudo-element on a row's subject: a finish rule on the mark never reaches it. */
const PSEUDO_ELEMENT = /::|:(?:before|after|first-line|first-letter)\b/i;
/** Where a class is put on an SVG text node in JS: `<text class="…">`, a helper's `className: '…'`, a `text.x` selector. */
const EMIT_PATTERNS = [
  /<(?:text|tspan|textPath)\b[^>]*?\bclass=["']([^"'$`{}]+)/g,
  /\bclassName:\s*["'`]([^"'`$]+)["'`]/g,
  /['"`(\s,]text\.([\w-]+)/g,
];

/**
 * Every class lib/ JavaScript puts on an SVG text node. A `fill` on one of these is text ink, whatever the
 * class is called (`.wc-word`, `.risk-key-number`, `.cart-series`): the class name is not the evidence, the
 * emitter is. A `className:` also lands on HTML elements, where a `fill` paints nothing, so over-reading it
 * costs nothing.
 */
function svgTextClasses(root = ROOT) {
  const out = new Set();
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) { if (!VENDOR.test(`/${rel}/`) && e.name !== 'node_modules') walk(rel); continue; }
      if (!/\.(?:c|m)?js$/.test(e.name)) continue;
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      for (const re of EMIT_PATTERNS) for (const m of src.matchAll(re)) for (const c of m[1].split(/\s+/)) if (/^[\w-]+$/.test(c)) out.add(c);
    }
  };
  walk('lib');
  return out;
}

/** Every component and plugin stylesheet, repo-relative, sorted. */
function listSheets(root = ROOT) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith('.css') && !VENDOR.test(`/${rel}`)) out.push(rel);
    }
  };
  for (const d of SHEET_DIRS) walk(d);
  return out.sort();
}

/** The fallback of a whole-value `var(--a, fallback)`, or null. */
function varFallback(value) {
  const v = value.trim();
  const comma = v.indexOf(',');
  if (!soleVar(v) || comma < 0) return null;
  return v.slice(comma + 1, -1).trim() || null;
}

/** `light-dark(a, b)` as the WHOLE value → [a, b]; anything else → null. */
function lightDarkArms(value) {
  const v = value.trim();
  if (!/^light-dark\(/i.test(v) || !v.endsWith(')')) return null;
  const body = v.slice(v.indexOf('(') + 1, -1);
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '(') depth++;
    else if (body[i] === ')' && --depth < 0) return null;
    else if (body[i] === ',' && depth === 0) {
      const rest = body.slice(i + 1);
      return rest.split('').reduce((d, c) => (d < 0 ? d : d + (c === '(') - (c === ')')), 0) === 0 ? [body.slice(0, i).trim(), rest.trim()] : null;
    }
  }
  return null;
}

/** `var(--a)` or `var(--a, fallback)` as the WHOLE value → 'a'; anything else → null. */
function soleVar(value) {
  const m = /^var\(\s*--([\w-]+)\s*(?:,[\s\S]*)?\)$/.exec(value.trim());
  if (!m) return null;
  // Reject `var(--a) var(--b)` and nested calls that only start with var(.
  let depth = 0;
  const v = value.trim();
  for (let i = 0; i < v.length; i++) {
    if (v[i] === '(') depth++;
    else if (v[i] === ')' && --depth === 0 && i !== v.length - 1) return null;
  }
  return m[1];
}

/**
 * Pure `:root` aliases in lib/base (`--on-accent-soft: var(--accent)`): name → target name, or null for
 * a token a theme or lib/base defines with a real value. Every key is a GLOBAL token: a sheet that redefines one
 * on a scoped selector does not replace it everywhere else (see `reduce`).
 */
function baseAliases(root = ROOT) {
  const out = new Map();
  const themeSheets = fs.readdirSync(path.join(root, 'palettes'), { withFileTypes: true })
    .filter((e) => e.isDirectory()).map((e) => `palettes/${e.name}/${e.name}.css`)
    .filter((f) => fs.existsSync(path.join(root, f)));
  const baseSheets = fs.readdirSync(path.join(root, BASE_DIR)).filter((n) => n.endsWith('.css')).map((n) => `${BASE_DIR}/${n}`);
  // Themes first: a theme-defined token is global and keeps its real value (null), never a lib/base alias.
  for (const f of [...themeSheets.sort(), ...baseSheets.sort()]) {
    const isTheme = f.startsWith('palettes/');
    postcss.parse(fs.readFileSync(path.join(root, f), 'utf8')).walkRules((rule) => {
      if (!rule.selectors.some((s) => s.trim() === ':root')) return;
      rule.walkDecls(/^--/, (d) => {
        const name = d.prop.slice(2);
        if (isTheme) { out.set(name, null); return; }
        const target = soleVar(d.value);
        // A token a theme redefines is the theme's (null) whatever lib/base aliases it to; a token lib/base
        // redefines on :root with a non-alias value (a mode arm, a color-mix) is not an alias either.
        if (!out.has(name)) out.set(name, target ?? null);
        else if (out.get(name) && !target) out.set(name, null);
      });
    });
  }
  return out;
}

/** The contract as lookup tables: text pairs, graphic-only inks, every text ink. */
function contractIndex(pairs = contractPairs()) {
  const text = new Set();
  const textInks = new Set();
  const graphicInks = new Set();
  for (const [ink, ground, , , use] of pairs) {
    if (use === 'text') { text.add(`${ink}|${ground}`); textInks.add(ink); } else graphicInks.add(ink);
  }
  const inks = new Set([...textInks, ...graphicInks]);
  const grounds = new Set(pairs.map((p) => p[1]));
  return { text, textInks, graphicInks, inks, grounds };
}

/** A selector list split on its top-level commas (commas inside :is()/:where() kept together). */
function splitList(selector) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of selector) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  parts.push(cur.trim());
  return parts.filter(Boolean);
}

/** One selector's compounds, split on top-level combinators. */
function compounds(sel) {
  const out = [];
  let d = 0;
  let cur = '';
  for (const ch of sel.trim()) {
    if (ch === '(') d++;
    else if (ch === ')') d--;
    if (d === 0 && /[\s>+~]/.test(ch)) { if (cur) out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** The last compound of each selector in a list. */
const subjects = (selector) => splitList(selector).map((sel) => compounds(sel).pop() ?? '');

/**
 * Is this rule's `fill` text ink? A selector's subject is a text element, a class JS puts on an SVG text
 * node (`textClasses`), or a class named for a label, text, title, value, caption, tick or name.
 */
function fillIsText(selector, textClasses = new Set()) {
  return subjects(selector).flatMap(alternatives).some((subject) => {
    const tag = /^[a-z][\w-]*/i.exec(subject)?.[0];
    if (tag && SHAPE_ELEMENT.test(tag)) return false;
    return TEXT_ELEMENT.test(` ${subject}`) || TEXT_CLASS.test(subject)
      || [...subject.matchAll(/\.([\w-]+)/g)].some((m) => textClasses.has(m[1]));
  });
}

/**
 * A subject compound expanded over its top-level :is()/:where() lists, one compound per alternative:
 * `:where(:is(.a, .b))` → [':where(.a)', ':where(.b)'] in effect, as `.a` and `.b`, each with the rest
 * of the compound. An element matching the subject matches one alternative, so a property on the rule
 * reaches every alternative's elements.
 */
function alternatives(subject) {
  const m = /:(?:is|where|matches)\(/i.exec(subject);
  if (!m) return [subject];
  let depth = 0;
  let end = -1;
  for (let i = m.index + m[0].length - 1; i < subject.length; i++) {
    if (subject[i] === '(') depth++;
    else if (subject[i] === ')' && --depth === 0) { end = i; break; }
  }
  if (end < 0) return [subject];
  const inner = subject.slice(m.index + m[0].length, end);
  const rest = subject.slice(0, m.index) + subject.slice(end + 1);
  return splitList(inner).flatMap((alt) => alternatives(`${rest}${alt}`));
}

/** The simple selectors of a compound that an element must carry: its tag and classes. */
function simples(compound) {
  const bare = compound.replace(/\[[^\]]*\]/g, '').replace(/::?[\w-]+(?:\([^)]*\))?/g, '');
  const tag = /^[a-z][\w-]*/i.exec(bare)?.[0];
  return new Set([...(tag ? [tag.toLowerCase()] : []), ...[...bare.matchAll(/\.([\w-]+)/g)].map((m) => `.${m[1]}`)]);
}

/**
 * Is this rule's `color` a graphic's currentColor? Only when EVERY alternative of every selector's subject
 * names an SVG graphic (an `svg` element or a graphic class): one swatch in an :is() list of text classes
 * leaves the text classes' ink to read.
 */
function colorIsGraphic(selector) {
  return subjects(selector).flatMap(alternatives).every((subject) => {
    const tag = /^[a-z][\w-]*/i.exec(subject)?.[0];
    return (tag && /^svg$/i.test(tag)) || [...subject.matchAll(/\.([\w-]+)/g)].some((m) => GRAPHIC_CLASS.test(m[1]));
  });
}

/** Inside @keyframes the declarations are frames, not rules. */
const inKeyframes = (node) => {
  for (let p = node.parent; p; p = p.parent) if (p.type === 'atrule' && /keyframes$/i.test(p.name)) return true;
  return false;
};

/** A token every slide has: the contract's, or one a theme or lib/base defines on :root. */
const isGlobal = (name, aliases, contract) => contract.inks.has(name) || contract.grounds.has(name) || aliases.has(name);

/**
 * Reduce a color value to theme tokens.
 * → { kind: 'token', tokens: [...] } | { kind: 'keyword' } | { kind: 'derived'|'literal'|'local', detail }
 */
function reduce(value, locals, aliases, contract, depth = 0) {
  const v = value.replace(/\s*!important\s*$/i, '').trim();
  if (KEYWORD_INK.test(v)) return { kind: 'keyword' };
  // `light-dark(var(--finish-text-light-ink, a), var(--finish-text-dark-ink, b))`: a member's placing rule reading a finish's light and
  // dark slots (css-architecture §4.1). Without a finish both slots are unset and the fallbacks paint, one per
  // scheme, so the rule reads both. Any other light-dark() stays derived (the header's derived-ink).
  const arms = lightDarkArms(v);
  if (arms && arms.every((a) => FINISH_SLOT.test(soleVar(a) || '') && varFallback(a))) {
    const [l, d] = arms.map((a) => reduce(a, locals, aliases, contract, depth + 1));
    if (l.kind !== 'token') return l;
    if (d.kind !== 'token') return d;
    return { kind: 'token', tokens: [...new Set([...l.tokens, ...d.tokens])].sort() };
  }
  const name = soleVar(v);
  if (!name) return /var\(/.test(v) ? { kind: 'derived', detail: v } : { kind: 'literal', detail: v };
  if (depth > MAX_DEPTH) return { kind: 'local', detail: `--${name} (cycle)` };
  // A chart-finish text-ink slot (`var(--finish-text-…-ink, fallback)`, css-architecture §4.1): only a finish rule sets it, so
  // without one the fallback paints. The row is scored on the fallback; the finish rules that set the slot
  // annotate it (finishOverrides), and the slot's own value is scored in the finish sheet.
  const fallbackOf = varFallback(v);
  if (FINISH_SLOT.test(name) && fallbackOf && !locals.has(name) && !isGlobal(name, aliases, contract)) {
    return reduce(fallbackOf, locals, aliases, contract, depth + 1);
  }
  // `var(--x, fallback)`. A global token (the contract's, or one a theme or lib/base defines on :root) is
  // always set, so its fallback never paints. A sheet-local token may be unset where the rule matches, so
  // the rule may read either.
  const fallback = varFallback(v);
  if (fallback && locals.has(name) && !isGlobal(name, aliases, contract)) {
    const primary = reduce(`var(--${name})`, locals, aliases, contract, depth + 1);
    const alt = reduce(fallback, locals, aliases, contract, depth + 1);
    if (alt.kind === 'keyword' || primary.kind !== 'token') return primary;
    if (alt.kind !== 'token') return alt;
    return { kind: 'token', tokens: [...new Set([...primary.tokens, ...alt.tokens])].sort() };
  }
  if (locals.has(name)) {
    // A global token (one the contract or lib/base names) that a sheet redefines on some selector keeps
    // its global value on every other: the rule may read either.
    const tokens = new Set();
    if (isGlobal(name, aliases, contract)) {
      const rest = new Map(locals);
      rest.delete(name);
      const g = reduce(`var(--${name})`, rest, aliases, contract, depth + 1);
      if (g.kind === 'token') for (const t of g.tokens) tokens.add(t);
    }
    for (const def of locals.get(name)) {
      const r = reduce(def, locals, aliases, contract, depth + 1);
      if (r.kind === 'keyword') continue;
      if (r.kind !== 'token') return { kind: 'local', detail: `--${name}: ${def}` };
      for (const t of r.tokens) tokens.add(t);
    }
    return tokens.size ? { kind: 'token', tokens: [...tokens].sort() } : { kind: 'local', detail: `--${name}` };
  }
  // A contract token stops here even if lib/base aliases it, so the pair is named as the theme promises it.
  if (!contract.inks.has(name) && !contract.grounds.has(name) && aliases.get(name)) {
    return reduce(`var(--${aliases.get(name)})`, locals, aliases, contract, depth + 1);
  }
  return { kind: 'token', tokens: [name] };
}

/** Every custom property a sheet defines, on any selector: name → [values]. */
function sheetLocals(ast) {
  const locals = new Map();
  ast.walkDecls(/^--/, (d) => {
    if (inKeyframes(d)) return;
    const k = d.prop.slice(2);
    if (!locals.has(k)) locals.set(k, []);
    if (!locals.get(k).includes(d.value.trim())) locals.get(k).push(d.value.trim());
  });
  return locals;
}

/** The rule's own ground: its last background(-color) as one token, or null. */
function groundOf(rule, locals, aliases, contract) {
  let bg = null;
  rule.each((d) => {
    if (d.type === 'decl' && /^background(?:-color)?$/i.test(d.prop)) bg = d.value;
  });
  if (bg == null) return null;
  const r = reduce(bg, locals, aliases, contract);
  return r.kind === 'token' ? r.tokens : null;
}

/** Any opacity that is not plainly 1: a fraction, a percentage under 100, or a var() we cannot read. */
const FRACTIONAL_OPACITY = /^(?:0?\.\d+|0|\d{1,2}(?:\.\d+)?%|var\(.*\)|calc\(.*\))$/;
const TRANSLUCENT_PROPS = new Set(['opacity', 'fill-opacity']);

/**
 * A DECLARATION: a `/* seam: … *\/` comment inside a rule, for what a static read cannot see. Three kinds:
 *   seam: ground <token>       the rule's ground is set where this sheet cannot see it (inline, from JS), and
 *                              is always <token>; `{n}` names a slot family (`cat-{n}-edge`). Each ink is then
 *                              classed against every ground the pattern names, as if the rule painted it.
 *   seam: decorative <why>     the text is ornament (a watermark, a ghost numeral): WCAG 1.4.3 exempts it.
 *   seam: graphic <why>        the color feeds a graphic (currentColor for a QR code's shapes, a shape that
 *                              merely carries a `label` class), not words.
 * A declaration is a claim a reviewer reads, so it is frozen like a violation (seam.baseline.json
 * `declared`): a new one or a removed one fails the gate, and the baseline sits inside the fence.
 * → { kind, arg, text } | null
 */
const DECLARATION = /^\s*seam:\s*(ground|decorative|graphic)(?=\s|$)\s*([\s\S]*?)\s*$/;
function declarationOf(rule) {
  let found = null;
  rule.each((n) => {
    const m = n.type === 'comment' && DECLARATION.exec(n.text);
    if (!m || found) return;
    const arg = m[2].split(/\s+/)[0] || '';
    // A ground declaration that names no ground declares nothing.
    if (m[1] === 'ground' && !arg) return;
    found = { kind: m[1], arg, text: `seam: ${m[1]} ${m[2]}`.trim().replace(/\s+/g, ' ') };
  });
  return found;
}

/** A declared ground (`cat-{n}-edge`) → the contract grounds it names; a plain token names itself. */
function declaredGrounds(arg, contract) {
  if (!arg.includes('{n}')) return [arg];
  const literal = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${arg.split('{n}').map(literal).join('\\d+')}$`);
  const hits = [...contract.grounds].filter((g) => re.test(g)).sort();
  return hits.length ? hits : [arg];
}

/** A rule's at-rule context, outermost first (`@supports (…)`, `@media print`). */
function atContext(node) {
  const out = [];
  for (let p = node.parent; p && p.type !== 'root'; p = p.parent) if (p.type === 'atrule') out.unshift(`@${p.name} ${p.params}`.trim());
  return out;
}

/**
 * Every chart-finish rule that sets a text ink with `!important`, read narrowly so an annotation never
 * names a rule that cannot reach the mark: each selector is one finish-scope compound (`section:is(.chart-
 * finish-…)`, nothing else above the mark), then the subject, with no `:not()` in the subject (stripping it
 * would widen the match). Each entry keeps the property, the at-rule context, the finishes named, and the
 * tags, classes and attributes of every subject alternative (`:where(:is(.a, .b)[data-hue])` → .a, .b, each
 * with [data-hue]). → [{ file, line, props, when, finishes, reach: [{ simple: Set, attrs: Map }] }]
 */
function finishOverrides(css, file) {
  const out = [];
  postcss.parse(css, { from: file }).walkRules((rule) => {
    if (inKeyframes(rule)) return;
    const props = new Set();
    // A forced ink, or a text-ink slot the member's placing rule reads (no `!important`: §4.1's slot model).
    rule.each((d) => {
      if (d.type !== 'decl') return;
      if (d.important && ['color', '-webkit-text-fill-color', 'fill'].includes(d.prop)) props.add(d.prop);
      if (FINISH_TEXT_INK.test(d.prop)) props.add(d.prop);
    });
    if (!props.size) return;
    const finishes = new Set();
    const reach = [];
    // EXACT: the rule reaches every mark of its classes under every section and figure, with nothing else to
    // satisfy: each selector is `section|figure<scope> <plain subject>` with a descendant combinator, both
    // scopes are present, and every subject alternative is bare tags and classes (no attribute, pseudo-class,
    // pseudo-element or nested compound). Only an exact rule can make a row finish-overridden.
    let exact = true;
    const scopes = new Set();
    for (const sel of splitList(rule.selector)) {
      const cs = compounds(sel);
      if (cs.length !== 2 || /:not\(/i.test(cs[0])) continue;
      const names = [...cs[0].matchAll(FINISH_CLASS)].map((m) => m[1]);
      if (!names.length) continue;
      const tag = /^[a-z]+/i.exec(cs[0])?.[0]?.toLowerCase();
      if (tag) scopes.add(tag);
      if (/[>+~]/.test(sel.replace(/\[[^\]]*\]/g, '')) || !alternatives(cs[1]).every((a) => PLAIN_COMPOUND.test(a))) exact = false;
      const alts = alternatives(cs[1]).filter((a) => !/:not\(/i.test(a))
        .map((a) => ({ simple: simples(a), attrs: attrsOf(a) })).filter((x) => [...x.simple].some((c) => c.startsWith('.')));
      if (!alts.length) continue;
      for (const n of names) finishes.add(n);
      reach.push(...alts);
    }
    exact &&= scopes.has('section') && scopes.has('figure');
    if (reach.length) out.push({ file, line: rule.source?.start?.line ?? 0, props, when: atContext(rule).join(' '), finishes: [...finishes].sort(), exact, reach });
  });
  return out;
}

/** A compound's attribute selectors: name → value (null for a bare `[name]`). */
function attrsOf(compound) {
  const out = new Map();
  for (const m of compound.matchAll(/\[\s*([\w-]+)\s*(?:=\s*["']?([^"'\]]*)["']?)?\s*\]/g)) out.set(m[1], m[2] ?? null);
  return out;
}

/**
 * Every finish rule that sets this property with `!important` and can reach every alternative of every
 * subject: an override alternative reaches a subject alternative when its tags and classes are all there
 * and no attribute value contradicts (`[data-ramp="1"]` never reaches `[data-ramp="2"]`). Each hit lists the
 * attributes the mark must also carry. → [{ at, when, finishes, needs: [string] }]
 */
function finishCovering(selector, prop, overrides) {
  const mine = subjects(selector).flatMap(alternatives).map((a) => ({ simple: simples(a), attrs: attrsOf(a) }));
  const reaches = (r, m) => [...r.simple].every((x) => m.simple.has(x))
    && [...r.attrs].every(([k, v]) => !m.attrs.has(k) || v == null || m.attrs.get(k) == null || m.attrs.get(k) === v);
  const out = [];
  for (const o of overrides) {
    if (!o.props.has(prop)) continue;
    const needs = new Set();
    const ok = mine.every((m) => {
      const hits = o.reach.filter((r) => reaches(r, m));
      if (!hits.length) return false;
      // What the mark must carry: an attribute every reaching alternative names, with its value only where
      // they all agree (`[data-hue]` for a rule listing hues 1 to 8, `[data-paint="bg"]` for one value).
      for (const [k] of hits[0].attrs) {
        if (m.attrs.has(k) || !hits.every((r) => r.attrs.has(k))) continue;
        const vals = new Set(hits.map((r) => r.attrs.get(k)));
        const v = vals.size === 1 ? [...vals][0] : null;
        needs.add(v == null ? `[${k}]` : `[${k}="${v}"]`);
      }
      return true;
    });
    if (ok) out.push({ at: `${o.file}:${o.line}`, when: o.when, finishes: o.finishes, needs: [...needs].sort(), exact: o.exact });
  }
  return out;
}

/** A finish rule with no condition: exact (see finishOverrides), every finish, no at-rule. Its row's own ink paints no slide. */
const unconditional = (f) => f.exact && !f.when && CHART_FINISHES.every((n) => f.finishes.includes(n));

/** Classify one sheet's text rules. css is the sheet's text; file names it in the output. */
function classifySheet(css, file, { aliases, contract, textClasses, overrides = [] }) {
  const ast = postcss.parse(css, { from: file });
  const locals = sheetLocals(ast);
  const rows = [];
  let ruleSeq = 0;
  // Every rule that paints a ground: a text rule's ground is not its own when another rule repaints an
  // element the text rule also matches (a state, a variant, a heat step). A painter counts when one of its
  // selectors carries every tag and class of one of the text rule's selectors, and refines its subject.
  const shape = (sel) => ({ subject: simples(subjects(sel)[0]), all: new Set(compounds(sel).flatMap((c) => [...simples(c)])) });
  const painters = [];
  ast.walkRules((rule) => {
    if (inKeyframes(rule)) return;
    let bg = null;
    rule.each((d) => { if (d.type === 'decl' && /^background(?:-color)?$/i.test(d.prop)) bg = d.value; });
    if (bg == null || reduce(bg, locals, aliases, contract).kind === 'keyword') return;
    painters.push({ rule, shapes: splitList(rule.selector).map(shape) });
  });
  const covers = (theirs, mine) => [...mine].every((x) => theirs.has(x));
  const repainted = (rule) => {
    const mine = splitList(rule.selector).map(shape).filter((m) => m.subject.size);
    return painters.some((p) => p.rule !== rule
      && p.shapes.some((t) => mine.some((m) => covers(t.subject, m.subject) && covers(t.all, m.all))));
  };
  ast.walkRules((rule) => {
    if (inKeyframes(rule)) return;
    const selector = rule.selector.replace(/\s+/g, ' ').trim();
    const context = [];
    for (let p = rule.parent; p && p.type !== 'root'; p = p.parent) if (p.type === 'atrule') context.unshift(`@${p.name} ${p.params}`.trim());
    let opacity = false;
    rule.each((d) => {
      if (d.type === 'decl' && TRANSLUCENT_PROPS.has(d.prop) && FRACTIONAL_OPACITY.test(d.value.replace(/\s*!important\s*$/i, '').trim())) opacity = true;
    });
    const declared = declarationOf(rule);
    const rid = ++ruleSeq;
    // A finish rule is not annotated by another: two finishes never paint the same slide's mark in turn.
    const isFinish = [...selector.matchAll(FINISH_CLASS)].length > 0;
    // A row is covered by a finish rule that forces its property, or that sets a text-ink slot its value reads.
    // The slots are read per property across the rule: `color: var(--on-cat-edge); color: light-dark(var(--finish-…))`
    // is one ink with a fallback for a browser without light-dark(), and the finish covers both.
    const slotsOf = new Map();
    rule.each((d) => {
      if (d.type !== 'decl') return;
      for (const m of d.value.matchAll(/var\(\s*(--finish-[\w-]+)/g)) if (FINISH_TEXT_INK.test(m[1])) slotsOf.set(d.prop, [...(slotsOf.get(d.prop) || []), m[1]]);
    });
    const finishOf = (prop) => {
      if (isFinish) return {};
      const slots = slotsOf.get(prop) || [];
      const hits = [prop, ...new Set(slots)].flatMap((p) => finishCovering(selector, p, overrides));
      const seen = new Set();
      const key = (h) => `${h.at}|${h.when}|${h.finishes}|${h.needs}`;
      const uniq = hits.filter((h) => !seen.has(key(h)) && seen.add(key(h)));
      return uniq.length ? { finish: uniq } : {};
    };
    rule.each((d) => {
      if (d.type !== 'decl') return;
      // A finish's text-ink slot is the ink its mark's placing rule paints: scored here, as `color` was when the
      // finish forced it.
      const isColor = d.prop === 'color' || d.prop === '-webkit-text-fill-color' || (isFinish && FINISH_TEXT_INK.test(d.prop));
      if (isColor ? colorIsGraphic(selector) : !(d.prop === 'fill' && fillIsText(selector, textClasses))) return;
      const ink = reduce(d.value, locals, aliases, contract);
      if (ink.kind === 'keyword') return;
      const base = { file, selector: [...context, selector].join(' '), prop: d.prop, line: d.source?.start?.line ?? 0, rid, ...finishOf(d.prop) };
      if (!context.length && !subjects(selector).some((x) => PSEUDO_ELEMENT.test(x)) && base.finish?.some(unconditional)) {
        const inks = ink.kind === 'token' ? ink.tokens : [d.value.trim()];
        for (const t of inks) rows.push({ ...base, ink: t, ground: null, cls: 'finish-overridden' });
        return;
      }
      if (declared && declared.kind !== 'ground') {
        const inks = ink.kind === 'token' ? ink.tokens : [d.value.trim()];
        for (const t of inks) rows.push({ ...base, ink: t, ground: null, cls: `declared-${declared.kind}`, declared: declared.text });
        return;
      }
      if (ink.kind !== 'token') {
        rows.push({ ...base, ink: d.value.trim(), ground: null, cls: `${ink.kind}-ink` });
        return;
      }
      // A ground that differs by variant or state (a local token with several definitions) pairs with the
      // ink per variant, which a static read cannot see: crossing every ink with every ground would invent
      // pairs no slide paints. It is a rendered cell, like an inherited ground.
      // So is a ground another rule repaints on the same element.
      // A ground declaration stands in only for a ground this sheet CANNOT see: never over a translucent
      // stack, and never over a ground the rule paints itself with a token the contract knows. Either way
      // the rule is classed as if undeclared, so a later edit that paints a visible ground is still read.
      const own = groundOf(rule, locals, aliases, contract);
      const honored = declared && !opacity && !own?.some((g) => contract.grounds.has(g));
      if (honored) {
        // A declared ground stands in for the one this sheet cannot see; an unpromised pair is still a violation.
        for (const t of ink.tokens) {
          const row = { ...base, ink: t, declared: declared.text };
          if (!contract.inks.has(t)) { rows.push({ ...row, ground: null, cls: 'unpromised-ink' }); continue; }
          if (!contract.textInks.has(t)) { rows.push({ ...row, ground: null, cls: 'graphic-as-text' }); continue; }
          for (const g of declaredGrounds(declared.arg, contract)) rows.push({ ...row, ground: g, cls: contract.text.has(`${t}|${g}`) ? 'ok' : 'out-of-contract' });
        }
        return;
      }
      const found = opacity ? null : groundOf(rule, locals, aliases, contract);
      const varies = found && (found.length > 1 || repainted(rule));
      const grounds = found && !varies ? found : null;
      const why = opacity ? 'opacity' : found ? 'variant ground' : 'inherited';
      for (const t of ink.tokens) {
        const row = { ...base, ink: t, ground: null };
        if (!contract.inks.has(t)) rows.push({ ...row, cls: 'unpromised-ink' });
        else if (!contract.textInks.has(t)) rows.push({ ...row, cls: 'graphic-as-text' });
        else if (!grounds) rows.push({ ...row, cls: 'ground-unknown', why });
        else for (const g of grounds) rows.push({ ...row, ground: g, cls: contract.text.has(`${t}|${g}`) ? 'ok' : 'out-of-contract' });
      }
    });
  });
  return rows;
}

const VIOLATIONS = new Set(['out-of-contract', 'graphic-as-text', 'unpromised-ink', 'derived-ink', 'local-ink', 'literal-ink']);

/**
 * A row's identity in the baseline: no line numbers, so an unrelated edit above it moves nothing. The
 * selector carries its at-rule context; the baseline stores how many rows share a key, so a copied
 * violation is new and a partial fix is stale.
 */
const rowKey = (r) => `${r.file}|${r.selector}|${r.prop}|${r.ink}|${r.ground ?? '?'}|${r.cls}`;

/** Classify every sheet. Options let a test feed fixture CSS and a fixture contract. */
function census({ root = ROOT, sheets, pairs, read } = {}) {
  const contract = contractIndex(pairs);
  const aliases = baseAliases(root);
  const files = sheets ?? listSheets(root);
  const load = read ?? ((f) => fs.readFileSync(path.join(root, f), 'utf8'));
  const textClasses = svgTextClasses(root);
  const css = new Map(files.map((f) => [f, load(f)]));
  // A finish rule lives in one sheet and overrides marks styled in others, so read every sheet's first.
  const overrides = files.flatMap((f) => finishOverrides(css.get(f), f));
  return files.flatMap((f) => classifySheet(css.get(f), f, { aliases, contract, textClasses, overrides }));
}

/** Violation rows counted by key, keys sorted: the baseline's shape. */
function tally(rows) {
  const counts = {};
  for (const r of rows) if (VIOLATIONS.has(r.cls)) counts[rowKey(r)] = (counts[rowKey(r)] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Every declaration, one per declaring rule and property (not per ink or ground), counted by key: the baseline's `declared`. */
// The key names the inks the declaration covers, so a declared rule whose ink changes is fresh plus stale.
function declarations(rows) {
  const rules = new Map();
  for (const r of rows) {
    if (!r.declared) continue;
    const id = `${r.file}\0${r.rid ?? r.line}\0${r.prop}`;
    const entry = rules.get(id) ?? { head: `${r.file}|${r.selector}|${r.prop}|${r.declared}`, inks: new Set() };
    entry.inks.add(r.ink);
    rules.set(id, entry);
  }
  const counts = {};
  for (const { head, inks } of rules.values()) {
    const k = `${head}|${[...inks].sort().join(',')}`;
    counts[k] = (counts[k] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/**
 * Compare a census with the frozen baseline ({key: count}): what is new or more, and what is gone or fewer.
 * `declared` is the frozen declarations; a new or removed declaration counts as fresh or stale, keyed
 * `declared|…`, so a declaration cannot silence a row without editing the fenced baseline.
 */
function ratchet(rows, frozen, declared = {}) {
  const diff = (now, was, tag = '') => ({
    fresh: Object.keys(now).filter((k) => now[k] > (was[k] ?? 0)).map((k) => tag + k),
    stale: Object.keys(was).filter((k) => (now[k] ?? 0) < was[k]).map((k) => tag + k),
  });
  const now = tally(rows);
  const v = diff(now, frozen);
  const d = diff(declarations(rows), declared, 'declared|');
  return {
    fresh: [...v.fresh, ...d.fresh].sort(),
    stale: [...v.stale, ...d.stale].sort(),
    violations: Object.values(now).reduce((a, b) => a + b, 0),
  };
}

const BASELINE = path.join(ROOT, 'test/unit/palette/seam.baseline.json');

module.exports = {
  census, classifySheet, finishOverrides, contractIndex, baseAliases, listSheets, ratchet, tally, declarations, rowKey, fillIsText, colorIsGraphic, soleVar,
  svgTextClasses, subjects, splitList, alternatives,
  VIOLATIONS, BASELINE,
};

/** The CLI. It never calls process.exit: that truncates a piped stdout at 64 KB. */
function main(argv) {
  const args = new Set(argv);
  const rows = census();
  if (args.has('--json')) return void process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
  if (args.has('--cells')) {
    const lines = rows.filter((x) => x.cls === 'ground-unknown')
      .map((r) => `${r.file}:${r.line}  ${r.ink}  (${r.why})  ${r.selector}${r.finish ? `  [finish ink at ${r.finish.map((f) => f.at).join(', ')}]` : ''}`);
    return void process.stdout.write(`${lines.join('\n')}\n`);
  }
  if (args.has('--freeze')) {
    const prior = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : {};
    return void process.stdout.write(`${JSON.stringify({ _about: prior._about ?? '', known: tally(rows), declared: declarations(rows) }, null, 2)}\n`);
  }
  const by = (c) => rows.filter((r) => r.cls === c).length;
  const baseline = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : {};
  const frozen = baseline.known ?? {};
  const { fresh, stale } = ratchet(rows, frozen, baseline.declared ?? {});
  console.log(`\n  Lattice · Seam gate (${listSheets().length} sheets, ${rows.length} text rules)\n`);
  for (const c of ['ok', 'ground-unknown', 'declared-decorative', 'declared-graphic', 'finish-overridden', ...VIOLATIONS]) console.log(`  ${String(by(c)).padStart(5)}  ${c}`);
  console.log(`  ${String(rows.filter((r) => r.finish && r.cls !== 'finish-overridden').length).padStart(5)}  scored rows a chart finish may override, on some marks or browsers (--json: finish)`);
  for (const k of fresh) console.log(`  ✗ new violation: ${k}`);
  for (const k of stale) console.log(`  ! stale baseline entry (delete it): ${k}`);
  console.log(`\n  ${fresh.length} new · ${stale.length} stale · ${Object.values(frozen).reduce((a, b) => a + b, 0)} frozen\n`);
  process.exitCode = fresh.length + stale.length ? 1 : 0;
}

if (require.main === module) main(process.argv.slice(2));
