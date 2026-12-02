/**
 * lib/core/css-check.js — `checkCss`, Segno's CSS checks behind one `trust` option, safe by default.
 *
 * The design and the owner's four answers: engineering/decisions/2026-12-02-segno-css-trust-levels.md. In short:
 *
 *   checkCss(css, { trust: 'untrusted', component: 'kpi-strip' })
 *   → { ok, findings: [{ check, rule, level, line, message }], relaxed: [], scope: 'on' | 'off' }
 *
 * A LEVEL is a named set of checks. `'untrusted'` (the default: a caller that passes nothing is safe) runs every check;
 * `'trusted'` (our own shipped sheets) runs only the work caps. A caller can still switch one check off or on with
 * `checks`, and turning one off at `'untrusted'` is reported in `relaxed`, so a reviewer sees it. This follows cmark,
 * which is safe unless a caller asks for unsafe output.
 *
 * TWO THINGS NO LEVEL TURNS OFF.
 *   - The sink guard (`sanitizeStyleText`, lib/core/sanitize-style-text.mjs) is not a check on the CSS: it guards the
 *     `<style>` element, and HARD RULE #22 puts every `<style>` write through it whoever wrote the CSS. It stays a
 *     separate call at the sink, so no `trust` value can reach it.
 *   - The work caps bound this reader itself: 32 levels of `(` and 32 levels of `{` at every level, and the scope walk's
 *     per-sheet budget wherever the walk runs. A trusted sheet can still be large or deep by mistake, and a cap that
 *     fails closed costs nothing on real CSS.
 *
 * THE FOUR REACH CHECKS NEED A COMPONENT. `scope`, `sharedNames`, `dashedAtRules` and `otherAtRules` ask whether a
 * sheet reaches past `section.<component>`. A theme is unscoped by design, so its caller passes `component: null` and
 * the four do not run; `scope: 'off'` in the result says so. At `'untrusted'` the option is required, so a component
 * caller that forgets it cannot silently drop them.
 *
 * The house rules (no hex, no margin, `--fs-*` sizes) are style, not trust: they stay in `gateCss` (lib/layout/gate.js),
 * which calls this and adds them. Pure, `fs`-free, so both browser cores hold it.
 */

const { prepareCss, findCssExfil, findCssImports, CSS_EXFIL_RULES, decodeCssEscapesMapped } = require('./css-scan.js');
const { cssUnescape } = require('./css-tokens.js');
const { NAME_RE, MAX_PAREN_DEPTH, findUnscopedSelectors } = require('./css-scope.js');

/** Every check a level can switch, with what it refuses. The order is the order findings come back in. */
const CHECKS = Object.freeze({
  scope: 'every rule stays inside `section.<component>`',
  sharedNames: '`@keyframes`, `@counter-style` and `@font-face` names carry the `<component>-` prefix, outside the house namespaces',
  dashedAtRules: '`@property`, `@font-palette-values` and `@position-try`, which register a name every slide shares',
  otherAtRules: '`@page`, `@view-transition` and any block at-rule the scope walk does not know',
  import: '`@import`, except to a target the caller allows',
  script: '`expression()`, `-moz-binding`, `javascript:` and `vbscript:`',
  badUrl: 'a malformed unquoted `url(` that can hide the next one',
  fetch: 'every `url()`, `image-set()`, `image()`, `src()` and address string that is not on the device (`#…` or `data:`)',
  countBackstop: 'the raw `url(`, `@import` and `image-set(` count, escapes decoded and comments included, equals what the tokenizer reads',
});
const REACH = ['scope', 'sharedNames', 'dashedAtRules', 'otherAtRules'];

const all = (on) => Object.freeze(Object.fromEntries(Object.keys(CHECKS).map((k) => [k, on])));
/** The levels. `'author'` is kept free for a middle level (the decision note, § Room for a middle level). */
const LEVELS = Object.freeze({
  untrusted: all(true),
  // `@property` and the other at-rules are allowed here: shipped sheets use them (the owner's answer 1).
  trusted: all(false),
});

// The scope walk's reasons, by the check each belongs to. `budget` and `deep` are the work caps. A plain selector has no
// reason (`undefined`), which the lookup reads as the key 'undefined'.
const REASON_CHECK = { undefined: 'scope', named: 'sharedNames', house: 'sharedNames', dashed: 'dashedAtRules', at: 'otherAtRules', budget: 'caps', deep: 'caps' };

// The count check's raw reading, run on the escape-decoded text, lower-cased. Each word is bounded the way the tokenizer
// bounds a name: a name character before `url(` makes another function (`myurl(`), one after `@import` another
// at-rule. A character outside ASCII counts as a name character, as it does in CSS. `image-set(` may follow a hyphen,
// so `-webkit-image-set(` counts once, as the tokenizer reads it; `my-image-set(` counts too, and refuses (it fails
// closed). A plain scan rather than a regex: linear by construction.
const isNameChar = (c) => c !== undefined && (c === '-' || c === '_' || c >= '\u0080' || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9'));
const COUNTS = Object.freeze({
  url: ['url(', (prev) => !isNameChar(prev), () => true],
  import: ['@import', () => true, (next) => !isNameChar(next)],
  'image-set': ['image-set(', (prev) => prev === '-' || !isNameChar(prev), () => true],
});

/** Where each word starts in the text, read as raw text: `into[k]` gets each start, mapped to a source offset by `at`. */
function rawCounts(text, into, at) {
  const lower = text.toLowerCase();
  for (const k of Object.keys(COUNTS)) {
    const [word, before, after] = COUNTS[k];
    for (let i = lower.indexOf(word); i !== -1; i = lower.indexOf(word, i + 1)) {
      if (before(lower[i - 1]) && after(lower[i + word.length])) into[k].push(at(i));
    }
  }
  return into;
}

const fnName = (src, t) => cssUnescape(src.slice(t.from, t.to - 1)).toLowerCase();

/**
 * One pass over the tokens: what the tokenizer reads (the count check's other side) and how deep the blocks go (the
 * caps). `toks` are the comment-masked sheet's, so a comment is not read here; the raw count reads comments on purpose.
 */
function tokenPass(src, toks, count) {
  // Where each one the tokenizer reads starts: an escape-decoded raw match maps back to the same source offset.
  const read = { url: [], import: [], 'image-set': [] };
  let braces = 0;
  let parens = 0;
  let braceAt = -1;
  let parenAt = -1;
  for (const t of toks) {
    const type = t.type;
    if (!count) {
      // The caps alone.
    } else if (type === 'url') read.url.push(t.from);
    else if (type === 'at') {
      if (cssUnescape(src.slice(t.from + 1, t.to)).toLowerCase() === 'import') read.import.push(t.from);
    } else if (type === 'function') {
      const name = fnName(src, t);
      if (name === 'url') read.url.push(t.from);
      // `-webkit-image-set(`: the raw scan finds the word after the prefix.
      else if (name.replace(/^-[a-z]+-/, '') === 'image-set') read['image-set'].push(t.from + (t.to - t.from - 'image-set('.length));
    }
    if (type === '{') {
      if (++braces > 32 && braceAt < 0) braceAt = t.from;
    } else if (type === '(' || type === '[' || type === 'function') {
      if (++parens > MAX_PAREN_DEPTH && parenAt < 0) parenAt = t.from;
    } else if (type === '}') braces = Math.max(0, braces - 1);
    else if (type === ')' || type === ']') parens = Math.max(0, parens - 1);
  }
  return { read, braceAt, parenAt };
}

const IMPORT_MESSAGE = CSS_EXFIL_RULES.find((r) => r.rule === 'css-import').message;

/**
 * Check a stylesheet at a trust level.
 *
 * @param {string} css
 * @param {{
 *   trust?: 'untrusted' | 'trusted',
 *   component?: string | null,
 *   allowImports?: (imp: object) => true | string | false,
 *   checks?: Partial<Record<keyof typeof CHECKS, boolean>>,
 * }} [opts]
 *   `trust`: the level, `'untrusted'` by default.
 *   `component`: the component the sheet styles, or `null` for a sheet that is unscoped by design (a theme). Required at
 *   `'untrusted'`.
 *   `allowImports(imp)`: the `@import` allowlist. `imp` is a `findCssImports` record (`kind`, `target`, `raw`, `tail`,
 *   `line`). Return `true` to allow the import; a string refuses it with that message; anything else refuses it. With
 *   no allowlist every import is refused.
 *   `checks`: switch single checks off or on. The sink guard and the work caps are not checks here and cannot be named.
 * @returns {{ ok: boolean, findings: object[], relaxed: string[], scope: 'on' | 'off' }}
 */
function checkCss(css, opts = {}) {
  return checkPrepared(String(css ?? ''), null, opts);
}

/**
 * `checkCss` on a reading the caller already made with `prepareCss` (lib/core/css-scan.js), for `gateCss`, which shares
 * one reading with its house rules. Not part of the public API: a reading of a different sheet would check the wrong text.
 */
function checkPrepared(text, prepared, opts = {}) {
  const { trust = 'untrusted', component, allowImports, checks = {} } = opts ?? {};
  if (!Object.hasOwn(LEVELS, trust)) throw new TypeError(`checkCss: trust must be one of ${Object.keys(LEVELS).join(', ')}, not ${JSON.stringify(trust)}.`);
  if (trust === 'untrusted' && component === undefined) {
    throw new TypeError("checkCss: at trust 'untrusted', pass `component`: the component's name, or null for a sheet that is unscoped by design (a theme).");
  }
  if (component != null && (typeof component !== 'string' || !NAME_RE.test(component))) throw new TypeError(`checkCss: component must be a component name (${NAME_RE}), or null.`);
  if (allowImports != null && typeof allowImports !== 'function') throw new TypeError('checkCss: allowImports must be a function.');
  if (prepared && prepared.src !== text) throw new TypeError('checkCss: the prepared reading is of a different sheet.');
  const on = { ...LEVELS[trust] };
  for (const [k, v] of Object.entries(checks ?? {})) {
    if (!Object.hasOwn(CHECKS, k)) {
      throw new TypeError(`checkCss: no check named ${JSON.stringify(k)}${k === 'caps' || k === 'sinkGuard' ? ': the work caps and the sink guard hold at every level' : ''}.`);
    }
    on[k] = !!v;
  }
  const relaxed = trust === 'untrusted' ? Object.keys(CHECKS).filter((k) => !on[k]) : [];

  const findings = [];
  const add = (check, rule, line, message) => findings.push({ check, rule, level: 'error', line, message });
  const prep = prepared ?? prepareCss(text);
  const toks = prep.toks;

  // Reach: the scope walk, when a component is named and one of its four checks is on.
  const walk = component != null && REACH.some((k) => on[k]);
  if (walk) {
    for (const u of findUnscopedSelectors(prep.src, component, { src: prep.masked, toks })) {
      const check = REASON_CHECK[u.reason];
      if (check === 'caps' || on[check]) add(check, 'scope', u.line, scopeMessage(u, component));
    }
  }

  // Imports, script, bad url and fetch. With no allowlist every `@import` is refused where the keyword stands, read by
  // the keyword scan alone: `findCssImports` reads up to 4 KB past each one to classify its target, which nothing needs
  // here (a sheet of 1 MB of `@import "` took 2 s through it, 0.4 s through the keyword). With an allowlist each import
  // is classified and judged, after the other findings, the order the theme gate has always reported them in.
  if (on.import || on.script || on.badUrl || on.fetch) {
    for (const e of findCssExfil(prep.src, prep)) {
      if (e.check === 'import' ? on.import && !allowImports : on[e.check]) add(e.check, e.rule, e.line, e.message);
    }
  }
  if (on.import && allowImports) {
    for (const imp of findCssImports(prep.src, prep)) {
      const verdict = allowImports(imp);
      if (verdict !== true) add('import', 'css-import', imp.line, typeof verdict === 'string' ? verdict : IMPORT_MESSAGE);
    }
  }

  const { read, braceAt, parenAt } = tokenPass(prep.masked, toks, on.countBackstop);

  // The count backstop: a fail-safe under every reader above. If the raw text holds a `url(`, `@import` or
  // `image-set(` the tokenizer did not read as one, some reader may disagree with the browser about it, so the sheet is
  // refused whatever the readers found. Comments are read on purpose (a comment the walk misread would hide one).
  if (on.countBackstop) {
    const { map } = prep;
    const raw = rawCounts(prep.decoded, { url: [], import: [], 'image-set': [] }, (i) => map[i]);
    for (const [c, from] of prep.comments) {
      const d = decodeCssEscapesMapped(c);
      rawCounts(d.text, raw, (i) => from + d.map[i]);
    }
    // Compared by POSITION, not by total: one CSS reads that the text scan does not (`<!--url(`, after a CDO) would
    // otherwise pay for one the text holds that CSS does not, and silence the check (the #3769 red team).
    let unread = Infinity; // the first the text spells that CSS does not read
    let unspelled = Infinity; // the first CSS reads that the text scan does not find
    let which = null;
    for (const k of Object.keys(raw)) {
      const r = new Set(read[k]);
      const w = new Set(raw[k]);
      for (const at of raw[k]) if (!r.has(at) && at < unread) { unread = at; which ??= k; }
      for (const at of read[k]) if (!w.has(at) && at < unspelled) { unspelled = at; which ??= k; }
    }
    if (which) {
      const said = (k) => (k === 'import' ? '`@import`' : `\`${k}(\``);
      add('countBackstop', 'css-count', prep.lineOfSource(Math.min(unread, unspelled)), unread <= unspelled
        ? `this line spells ${said(which)} where CSS does not read one: it sits in a comment or a string, or is written so readers disagree. Reword it so it does not spell ${said(which)}.`
        : `CSS reads a ${said(which)} on this line that is not spelled as one (after a \`<!--\`, or written so readers disagree). Write it plainly, or remove it.`);
    }
  }

  // The work caps, at every level. The scope walk reports nesting only where a nested block has a head, so a bare `{`
  // past the cap is reported here whether the walk ran or not, unless the walk already named a cap.
  const lineOf = prep.lineOfSource;
  if (parenAt >= 0) add('caps', 'css-depth', lineOf(parenAt), `the sheet nests \`(\` past ${MAX_PAREN_DEPTH} levels — flatten it; the checks cannot read it.`);
  if (braceAt >= 0 && !findings.some((f) => f.check === 'caps' && f.rule === 'scope')) add('caps', 'css-depth', lineOf(braceAt), 'the sheet nests `{` past 32 levels — flatten the rules; the checks cannot read them.');

  return { ok: findings.length === 0, findings, relaxed, scope: walk && on.scope ? 'on' : 'off' };
}

/** What the scope walk found, said so the author knows what to change. */
function scopeMessage(u, name) {
  switch (u.reason) {
    case 'named':
      return `"${u.selector}" names something every slide shares — start the name with ${name}- and rename every use of it, so it stays this component's.`;
    case 'house':
      return `"${u.selector}" names something in Lattice's own ${name}- namespace — rename the component, or drop the at-rule.`;
    case 'dashed':
      return `"${u.selector}" registers a custom property every slide shares — remove it; set the property with a plain declaration instead.`;
    case 'at':
      return `at-rule "${u.selector}" is not one the gate can scope to .${name} — remove it; it would reach other slides.`;
    case 'budget':
      return `"${u.selector}": the sheet's selectors are too large for the gate to check — flatten the nesting.`;
    case 'deep':
      return `"${u.selector}" nests past the gate's depth limit — flatten the rules; the gate cannot check it.`;
    default:
      return `selector "${u.selector}" is not scoped to .${name} — it would leak onto other slides.`;
  }
}

module.exports = { checkCss, checkPrepared, CHECKS, LEVELS };
