/**
 * Style needs — what a document must have loaded for each style module to matter.
 *
 * `dist/styles/` (tools/css-modules.js) cuts lattice.css into ordered modules. This file answers
 * the next question: given a document, which modules can change how it looks? It builds a small
 * INDEX from the module CSS (per module, the token sets its selectors require), and scans a
 * document for the tokens it actually carries (class names, attribute names, tag names, ids).
 * A module is needed when at least one of its selectors could match: every token that selector
 * requires is present in the document.
 *
 * The test is a NECESSARY condition, never a sufficient one, and that asymmetry is the whole design.
 * FALSE NEGATIVES MUST BE ZERO, for the DOM the scan saw plus the runtime tokens the caller names
 * (see RUNTIME TOKENS). False positives only cost bytes. So everything undecidable loosens:
 *   - The arguments of `:not()` and `:nth-*()` are ignored (fewer requirements, never more);
 *     `:is()` / `:where()` arguments become alternatives, and so do the arguments of a `:has()` that is
 *     not inside `:not()` and holds no state pseudo-class (an element can match `.a:has(> b.c)` only if
 *     the document has a `b.c`); attribute VALUES are ignored (only the
 *     name must exist); names are compared without case, without a namespace prefix, with CSS
 *     escapes decoded.
 *   - A selector this file cannot read at all makes its module unconditional (never an error).
 *   - The few at-rules that define nothing by name (`@page`, `@counter-style`, `@import`) make their
 *     module unconditional.
 *
 * NAMED DEFINITIONS are dependencies, not selectors. A module that defines `@keyframes x`,
 * `@font-face` family `F` or `@property --p` is needed when any needed module MENTIONS the name
 * (a computed style cannot tell: the animation or font silently does not load) or when the document
 * itself does (an inline `style` attribute). The index records those edges as `requires`, and
 * `neededModules` closes over them. Several modules defining one name all count.
 *
 * CUSTOM-PROPERTY RULES count only when read. A rule whose every declaration is a custom property
 * (`section.chart-finish-pigment{--finish-ink:…}`) changes nothing on screen by itself: it matters only
 * when something READS one of those properties, with `var()` in a module or the document's own CSS, or
 * from script. So such a rule is keyed on its selector AND on its readers: it counts only when its
 * selector's tokens are present and a needed module, or the document's own text, mentions one of its
 * properties (`cond` in the index; `neededModules` iterates to a fixed point). The 72 `--finish-*` rules
 * on `section.chart-finish-*` matched every deck, because every section is stamped; now they count only
 * where a chart module that reads `--finish-*` is needed. Script reads are invisible to the CSS, so the
 * caller names them (`readProps`: names, or prefixes ending in `-` for a name built at run time), and a
 * rule declaring one stays keyed on its selector alone. This holds for `:root` and `*` too: a `:root`
 * block of a component's own tokens no longer makes its module unconditional, it waits for a reader.
 * Readers are exact: the `--name`s a module's CSS references (`var()`, a custom property's value,
 * `@container style()`), never a name in a comment.
 *
 * RUNTIME TOKENS. A scan is a snapshot. Script may add a class, attribute or highlight later (a copy
 * button, a guide preset, a view switch). The caller lists those tokens; they are added to the scan
 * and exempt from verification. Without that list a module keyed only on such a token is dropped.
 * `::highlight(name)` rules carry the token `::highlight(name)`, which only the caller can supply.
 *
 * VERIFY (optional, `buildIndex(modules, { selectors: true })`). Tokens cannot tell `section svg path` that
 * matches from one that does not, so a module whose only met alternatives are generic would load for
 * every deck. With selectors in the index, `neededModules(index, tokens, doc)` asks the document
 * (`doc.querySelector`) about the selectors of the alternatives that ARE met, and only those. A
 * selector is asked only when asking is sound: top-level pseudo-elements and state pseudo-classes
 * (`:hover`, `:focus-visible`, `:checked`, …) are removed, which loosens it. If a state pseudo-class
 * or pseudo-element sits inside `:not()` / `:is()` / `:has()`, if the rule is nested or in `@scope`
 * (`&`, `:scope`), or if the selector starts with a combinator, it cannot be asked soundly and its
 * alternative is kept. The cost is a bigger index; `tools/style-needs-audit.mjs` reports both.
 *
 * Pass `doc` only when the document is styled by the RAW module selectors. If the consumer rewrites
 * the CSS per document (Lattice does for a deck with panes: lib/core/pane-css.js adds `section
 * lat-pane.x` twins), the raw selectors cannot be asked about that document and the caller must
 * leave `doc` out. That one decision belongs to the adapter; the core cannot see it.
 *
 * Generic by construction: nothing here names a Lattice class. The index is built from CSS text and
 * the scan reads any DOM, so the same functions drive a docs page or a widget set. The Lattice
 * adapter is the module list it is handed, plus its runtime tokens (tools/style-needs-audit.mjs).
 *
 * Pure: strings and DOM nodes in, plain data out. No fs, no network.
 */
const csstree = require('css-tree');

/** At-rules that define nothing by name and are not selector-keyed: the module is always needed. */
const UNCONDITIONAL_AT_RULES = new Set(['counter-style', 'font-feature-values', 'page', 'namespace', 'import', 'charset']);

const MAX_ALTERNATIVES = 32;
const MAX_SELECTORS_PER_ALT = 24;

/**
 * Pseudo-classes whose truth changes with interaction or form state, not with the document's
 * structure. Removed (top level) before asking; their presence anywhere deeper makes the selector
 * unaskable. Broader than the CSS-spec "dynamic" list on purpose: a missed entry is a false negative.
 * (lib/export/player-prune.js keeps a narrower list of its own; unifying the two is an E4 task, since
 * this file must not import the export pipeline.)
 */
const STATE_PSEUDOS = new Set([
  'hover', 'focus', 'focus-visible', 'focus-within', 'active', 'visited', 'link', 'any-link', 'target', 'target-within',
  'checked', 'indeterminate', 'default', 'enabled', 'disabled', 'required', 'optional', 'valid', 'invalid', 'user-valid', 'user-invalid',
  'in-range', 'out-of-range', 'read-only', 'read-write', 'placeholder-shown', 'autofill', 'open', 'popover-open', 'modal', 'fullscreen',
  'picture-in-picture', 'playing', 'paused', 'seeking', 'buffering', 'stalled', 'muted', 'current', 'past', 'future', 'defined',
]);

const unescapeCss = (s) => s.replace(/\\([0-9a-fA-F]{1,6})\s?|\\(.)/g, (_m, hex, ch) => (hex ? String.fromCodePoint(Number.parseInt(hex, 16) || 0xfffd) : ch));
const stripNs = (s) => s.slice(s.lastIndexOf('|') + 1);
/** A class or id name as the document compares it: decoded, lower case (quirks mode ignores case). */
const nameTok = (s) => unescapeCss(s).toLowerCase();
/** An attribute or tag name: decoded, no namespace, lower case (SVG camelCase tags included). */
const tagTok = (s) => stripNs(unescapeCss(s)).toLowerCase();

/**
 * Token sets one selector requires, as ALTERNATIVES: the selector can match only if ALL tokens of
 * at least one alternative are present. If a selector expands past MAX_ALTERNATIVES the `:is()` is
 * ignored instead, which only loosens the requirement.
 *
 * @returns {{c:Set<string>, a:Set<string>, t:Set<string>, i:Set<string>}[]}
 */
function requirementsOf(selector) {
  const fresh = () => ({ c: new Set(), a: new Set(), t: new Set(), i: new Set() });
  let alts = [fresh()];
  const addAll = (kind, token) => {
    for (const r of alts) r[kind].add(token);
  };
  for (const n of selector.children.toArray()) {
    if (n.type === 'ClassSelector') addAll('c', nameTok(n.name));
    else if (n.type === 'AttributeSelector') addAll('a', tagTok(n.name.name));
    else if (n.type === 'TypeSelector') {
      if (n.name !== '*' && !n.name.endsWith('|*')) addAll('t', tagTok(n.name));
    } else if (n.type === 'IdSelector') addAll('i', nameTok(n.name));
    else if (n.type === 'PseudoElementSelector' && n.name.toLowerCase() === 'highlight') {
      addAll('t', `::highlight(${csstree.generate(n).replace(/^::highlight\(|\)$/gi, '')})`);
    } else if (
      n.type === 'PseudoClassSelector' &&
      n.children &&
      (['is', 'where', 'matches', '-webkit-any', '-moz-any'].includes(n.name.toLowerCase()) || (n.name.toLowerCase() === 'has' && !STATE_RE.test(csstree.generate(n).slice(4))))
    ) {
      // A `:has()` argument is a relative selector (`> table.x`): its combinator adds nothing, its compounds do.
      let arms = [];
      for (const list of n.children.toArray()) {
        if (list.type !== 'SelectorList') continue;
        for (const arm of list.children.toArray()) arms.push(...requirementsOf(arm));
      }
      // Arms that differ only in attribute VALUES (`[data-hue="1"]`, `[data-hue="2"]`, …) are one requirement.
      arms = [...new Map(arms.map((r) => [keyOf(r), r])).values()];
      // Past the cap, first collapse the alternatives so far to the tokens they all share (each requires those), so
      // `section:is(.a,.b,.c) :where(:is(.x,…,.y))` keeps the `:where()` arms instead of dropping them.
      if (arms.length && alts.length > 1 && alts.length * arms.length > MAX_ALTERNATIVES) {
        const common = (kind) => new Set([...alts[0][kind]].filter((x) => alts.every((r) => r[kind].has(x))));
        alts = [{ c: common('c'), a: common('a'), t: common('t'), i: common('i') }];
      }
      if (arms.length && alts.length * arms.length <= MAX_ALTERNATIVES) {
        alts = alts.flatMap((base) =>
          arms.map((arm) => ({ c: new Set([...base.c, ...arm.c]), a: new Set([...base.a, ...arm.a]), t: new Set([...base.t, ...arm.t]), i: new Set([...base.i, ...arm.i]) })),
        );
      }
    }
    // everything else (combinators, :not, a :has with a state pseudo-class, :nth-*, state pseudo-classes) adds nothing
  }
  return alts;
}

const STATE_RE = new RegExp(`:(?:${[...STATE_PSEUDOS].join('|')})(?![-\\w])`, 'i');

/**
 * The selector text `querySelector` can be asked, or null when asking is not sound. Top-level
 * pseudo-elements and state pseudo-classes are removed (a looser selector can only match more).
 * Anything that would change meaning if removed, or that needs a parent rule, returns null.
 */
function askableOf(selector, nested) {
  if (nested) return null; // `&`-relative or @scope-relative: meaningless at the top level
  const clone = csstree.clone(selector);
  const drop = [];
  clone.children.forEach((node, item) => {
    if (node.type === 'PseudoElementSelector' || (node.type === 'PseudoClassSelector' && STATE_PSEUDOS.has(node.name.toLowerCase()))) drop.push(item);
  });
  for (const item of drop) clone.children.remove(item);
  const text = csstree.generate(clone).trim();
  // A state pseudo-class or pseudo-element left inside a functional pseudo, a leading combinator,
  // a nesting selector or `:scope`: not askable. A one-colon legacy pseudo-element (`:before`) is a
  // pseudo-class to the parser and never matches.
  if (!text || STATE_RE.test(text) || /::/.test(text) || /^[>+~]/.test(text) || /&|:scope/i.test(text)) return null;
  if (/:(before|after|first-line|first-letter)(?![-\w])/i.test(text)) return null;
  return text;
}

/**
 * Drop every alternative that another alternative of the same module is a subset of: when the larger
 * set is met the smaller one is too, so under "any alternative met" it adds nothing. Exact for the
 * token index. NOT used with `selectors`, where each alternative carries its own selector text to
 * verify. On the 187 Lattice modules this cuts 5,802 alternatives to 1,735 and the index from
 * 33 KB to 14 KB gzipped, with no change to which modules any document needs.
 */
function pruneSubsumed(alts) {
  const sets = alts.map((alt) => new Set(alt.flatMap((names, kind) => names.map((n) => `${kind}:${n}`))));
  return alts.filter((_alt, i) => !sets.some((other, j) => j !== i && other.size <= sets[i].size && (other.size < sets[i].size || j < i) && [...other].every((x) => sets[i].has(x))));
}

const keyOf = (r) => JSON.stringify([[...r.c].sort(), [...r.a].sort(), [...r.t].sort(), [...r.i].sort()]);

/** The names a module DEFINES: @keyframes, @property, and @font-face families (lower case). */
function definitionsOf(ast) {
  const d = new Set();
  csstree.walk(ast, {
    visit: 'Atrule',
    enter(n) {
      const name = n.name.toLowerCase();
      if (/keyframes$/.test(name) && n.prelude) d.add(csstree.generate(n.prelude).replace(/^["']|["']$/g, '').toLowerCase());
      else if (name === 'property' && n.prelude) d.add(csstree.generate(n.prelude).trim().toLowerCase());
      else if (name === 'font-face' && n.block) {
        csstree.walk(n.block, {
          visit: 'Declaration',
          enter(decl) {
            if (decl.property.toLowerCase() === 'font-family') d.add(csstree.generate(decl.value).replace(/^["']|["']$/g, '').toLowerCase());
          },
        });
      }
    },
  });
  return d;
}

/**
 * The custom properties a module READS: every `--name` that is not a declaration's property (`var(--x)`, a
 * custom property's own value, an at-rule prelude such as `@container style(--x: y)`). Comments are not
 * read; a name in a string is (a false positive costs only bytes).
 */
function readsOf(ast) {
  const out = new Set();
  csstree.walk(ast, function visit(n) {
    if (n.type === 'Identifier' && n.name.startsWith('--')) out.add(n.name.toLowerCase());
    else if (n.type === 'Declaration' && this.atrulePrelude && n.property.startsWith('--')) out.add(n.property.toLowerCase()); // `style(--x: y)`
    else if (n.type === 'Raw' || n.type === 'String') for (const m of n.value.matchAll(/--[\w-]+/g)) out.add(m[0].toLowerCase());
  });
  return out;
}

/**
 * @param {{id:string, text:string}[]} modules
 * @param {{selectors?: boolean, readProps?: string[]}} [opts]  `selectors`: also index the selector text
 *   behind each alternative so `neededModules` can verify against a document. `readProps`: the custom
 *   properties script reads (names, or prefixes ending in `-`); see CUSTOM-PROPERTY RULES in the header.
 * @returns {{id:string, always:boolean, alts:[string[],string[],string[],string[]][], requires:number[], defines?:string[], sel?:(string[]|null)[],
 *   cond?:{alts:[string[],string[],string[],string[]][], sel?:(string[]|null)[], props:string[], by:number[]}}[]}
 *   per module: `always` (needed whatever the document holds), `alts` (the distinct
 *   [classes, attributes, tags, ids] requirement sets; the module is needed if ANY is met),
 *   `requires` (indexes of the modules defining names this module mentions), `defines` (the names it
 *   defines) and, with `selectors`, `sel[i]`: the askable selectors behind `alts[i]`, or null when
 *   any of them cannot be asked soundly (the alternative is then never verified). `cond` holds the
 *   custom-property rules: the module is also needed when one of `cond.alts` is met AND something reads
 *   one of `cond.props` (a needed module in `cond.by`, or the document's own text).
 */
function buildIndex(modules, { selectors = false, readProps = [] } = {}) {
  const read = readProps.map((p) => p.toLowerCase());
  const isRead = (prop) => read.some((p) => prop === p || (p.endsWith('-') && prop.startsWith(p)));
  const parsed = modules.map(({ id, text }) => {
    const ast = csstree.parse(text);
    let always = false;
    const plain = { seen: new Map(), sels: new Map() }; // alt key -> requirement set; alt key -> askable selector texts, or null once any is unaskable
    const cond = { seen: new Map(), sels: new Map(), props: new Set() }; // the custom-property rules (see header)
    const record = (into, sel, nested) => {
      for (const r of requirementsOf(sel)) {
        if (!r.c.size && !r.a.size && !r.t.size && !r.i.size && into !== cond) always = true; // `*`, `:root`
        else {
          const k = keyOf(r);
          into.seen.set(k, [[...r.c], [...r.a], [...r.t], [...r.i]]);
          if (selectors) {
            const text = askableOf(sel, nested);
            const list = into.sels.get(k);
            if (list === null || text === null) into.sels.set(k, null);
            else {
              const next = list || [];
              if (!next.includes(text)) next.push(text);
              into.sels.set(k, next.length > MAX_SELECTORS_PER_ALT ? null : next);
            }
          }
        }
      }
    };
    csstree.walk(ast, {
      visit: 'Atrule',
      enter(n) {
        if (UNCONDITIONAL_AT_RULES.has(n.name.toLowerCase())) always = true;
      },
    });
    let ruleDepth = 0;
    csstree.walk(ast, {
      visit: 'Rule',
      enter(rule) {
        ruleDepth++;
        // Keyframe steps (`from`, `50%`) parse as rules inside @keyframes: not selectors.
        if (this.atrule && /keyframes$/i.test(this.atrule.name)) return;
        // A prelude the parser could not read is Raw: keep the module.
        if (rule.prelude.type !== 'SelectorList') {
          always = true;
          return;
        }
        const nested = ruleDepth > 1 || (this.atrule && /^scope$/i.test(this.atrule.name));
        const props = rule.block.children.toArray().flatMap((d) => (d.type === 'Declaration' ? [d.property.toLowerCase()] : []));
        // A custom-property rule no script reads, whose every selector names a token: keyed on its selector AND its readers.
        let into = plain;
        if (props.length && props.every((p) => p.startsWith('--')) && !props.some(isRead)) {
          into = cond;
        }
        if (into === cond) for (const p of props) cond.props.add(p);
        for (const sel of rule.prelude.children.toArray()) {
          try {
            record(into, sel, nested);
          } catch {
            always = true; // a selector this file cannot read: keep the module, never fail the build
          }
        }
      },
      leave() {
        ruleDepth--;
      },
    });
    return { id, lower: text.toLowerCase(), always, plain, cond, defs: definitionsOf(ast), reads: readsOf(ast) };
  });
  // name -> every module that defines it (the cascade picks one; any may be the one that applies)
  const definedIn = new Map();
  parsed.forEach((m, i) => {
    for (const name of m.defs) definedIn.set(name, [...(definedIn.get(name) || []), i]);
  });
  const altsOf = (part) => (selectors ? [...part.seen.values()] : pruneSubsumed([...part.seen.values()]));
  const selsOf = (part) => [...part.seen.keys()].map((k) => part.sels.get(k) ?? null);
  return parsed.map((m, i) => {
    const requires = new Set();
    for (const [name, at] of definedIn) {
      if (!m.lower.includes(name)) continue;
      for (const j of at) if (j !== i) requires.add(j);
    }
    // A module with no selector and no named definition (the banner, the @theme comment, an
    // `@layer` statement) is structural: a few bytes, and dropping it would change how the sheet is read.
    const always = m.always || (m.plain.seen.size === 0 && m.cond.seen.size === 0 && m.defs.size === 0);
    const out = { id: m.id, always, alts: always ? [] : altsOf(m.plain), requires: [...requires] };
    if (selectors && !always) out.sel = selsOf(m.plain);
    if (m.defs.size) out.defines = [...m.defs];
    if (!always && m.cond.seen.size) {
      const props = [...m.cond.props].sort();
      const by = parsed.flatMap((o, j) => (j !== i && props.some((p) => o.reads.has(p)) ? [j] : []));
      out.cond = { alts: altsOf(m.cond), props, by };
      if (selectors) out.cond.sel = selsOf(m.cond);
    }
    return out;
  });
}

const { scanDocument, neededModules } = require('../lib/core/style-needs-scan.mjs');

module.exports = { buildIndex, scanDocument, neededModules, requirementsOf, askableOf, STATE_PSEUDOS, UNCONDITIONAL_AT_RULES };
