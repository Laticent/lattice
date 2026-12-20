/**
 * Theme Studio — the deterministic GATE for hand-edited theme CSS.
 *
 * The Form-layer sibling of `lib/layout/gate.js`, and NOT a reuse of it. Pure,
 * `fs`-free, dependency-free, so it bundles into the browser core and unit-tests
 * in Node with no fixtures.
 *
 * ── Why this is not `gateCss` ───────────────────────────────────────────────
 *
 * `gateCss` rejects **all 32** shipped themes, and not for one reason — so a
 * theme gate that called it would be red before the author touched anything, on
 * every palette in the catalog. Measured over `palettes/`:
 *
 * | rung | on the 19 palettes that declare color | on the 13 `*-dark` wrappers |
 * |---|---|---|
 * | `no-hex` (#3) | 22–194 findings each (`a11y-achromatopsia` 22 … `cuoio` 194) | 0 — they declare nothing |
 * | `scope` | 1–41 each | 1 each — their one `:root` block |
 * | `css-import` | 1 each | 1 each |
 *
 * The first two are not near-misses to be tuned; they are the gate disagreeing
 * with what a theme IS. A palette is hex literals at `:root` — that is the one
 * place in the system where a raw color is the correct thing to write, because
 * `:root` is where the tokens the rest of the system spends come from. And a
 * theme is unscoped by construction: its whole job is to reach every slide.
 *
 * So this gate is COMPOSED from the `find*` primitives rather than layered on
 * `gateCss`, exactly as
 * `engineering/decisions/2026-08-25-hand-editing-generated-assets.md` §Component
 * specifies. What carries over is the SAFETY half — the exfiltration scan — plus
 * a conformance rung `gateCss` has no counterpart for.
 *
 * ── The `@import` allowlist is a security decision, not a convenience ────────
 *
 * `CSS_EXFIL_RULES[0]` bans `@import` unconditionally, which is right for a
 * component (one never needs it) and impossible for a theme (32 of 32 have one,
 * and it is the entire token content of 13). The obvious move — drop the rule for
 * themes — opens a live channel, so this writes an ALLOWLIST instead:
 *
 *   ALLOWED   a bare quoted import of a REGISTERED theme name, nothing after it:
 *             `@import 'lattice';` · `@import "ardesia";`
 *   REJECTED  everything else, by name: `@import url(…)`, a quoted path or URL, a
 *             quoted name that is not registered, an unquoted target, and any
 *             target carrying a `layer()` / `supports()` / media-query tail.
 *
 * The tail matters as much as the target, and that is not a style preference. The
 * engine's two theme-import grammars both END AT THE CLOSING QUOTE —
 * `THEME_IMPORT_RE` (`lib/engine/css.js`) and `THEME_NAME_IMPORT_RE`
 * (`lib/engine/themes.js:45`) — so an import with a tail does not resolve against
 * the registry at all. And what happens to one that does not resolve is the whole
 * point: `ThemeStore.resolveThemeImports` leaves unknown names in place, and
 * `hoistImports` USED TO lift every surviving quoted import to the TOP of the
 * composed sheet, specifically so it survives the "@import must come first" rule.
 * A target the registry did not know was therefore a live fetch, hoisted into
 * first position, in a frame that holds the user's BYOK key (HARD RULE #24).
 *
 * WHAT CHANGED, AND WHY THIS GATE DID NOT SHRINK. `hoistImports` now DROPS a quoted
 * import whose target a BROWSER would read as a bare theme name — decoding escapes,
 * removing a string's line continuation, and stripping surrounding whitespace, all
 * three, because getting only the first left `@import 'ghost ';` hoisted and fetched.
 * So the engine no longer promotes a dangling name into a fetch, for the `.zip` path
 * and every other producer, not just this one. That fixes the root cause one layer down; it
 * does not make this rung redundant, for two reasons. A `url(…)` target and a
 * quoted PATH still hoist, by design, because a theme author may legitimately want
 * one — and those are precisely the targets this gate rejects outright. And the
 * gate's job is to tell the AUTHOR their import will not work, which a silent drop
 * by the engine does not do.
 *
 * What used to make the hazard inert was that theme CSS is never first in the
 * `<style>` — `single-slide-render.ts` and `deck-preview.js` both prepend rules,
 * so CSS ignores the import. That was an accident of concatenation order, gated by
 * nothing, one refactor from being false; it is no longer what the safety rests on.
 *
 * **The registry is an ARGUMENT, not a search** — the same discipline
 * `ThemeStore.add(name, css)` adopted. `knownThemes` defaults to the base theme
 * alone, so a caller that forgets to pass its registry gets the strictest
 * behavior rather than the loosest: the generated template still passes, and
 * every palette-to-palette import is rejected until someone says which palettes
 * exist.
 *
 * ── Conformance, and the two tokens that are not the author's problem ────────
 *
 * `REQUIRED_TOKENS` is the VALIDATOR here and never the emitter (see
 * `serialize.js`). It is applied only to a SELF-CONTAINED theme: a theme that
 * imports a palette inherits that palette's tokens, and indicting it for ~106
 * "missing" names is the false indictment the design note argues against.
 *
 * Two contract names are missing from **every** self-contained shipped palette,
 * all 14 of them: `--on-accent-soft` and `--accent-soft-body`. They are in
 * `REQUIRED_TOKENS` because `deriveTheme` solves them for contrast, but the
 * engine DOES give them a safe default (`lib/base/base.tokens.css:682-683`:
 * `var(--accent)` and `var(--text-body)`), so a theme that omits them renders as
 * intended. Reporting them as errors would fail two thirds of the catalog for
 * writing correct CSS. They are warnings, they are enumerated rather than
 * pattern-matched, and `test/unit/palette/theme-gate.test.js` re-derives the set
 * from the corpus so the list cannot rot into a silent exemption.
 */

const { checkCss } = require('../core/css-check.js');
const { findCssImports } = require('../core/css-scan.js');
const { contrastRatio, oklabDistance } = require('../core/color.js');
const { TEXT_FLOOR, GRAPHICAL_FLOOR } = require('../tokens/contracts.js');
const { parseTheme, themeRecordView, themeTokenMap } = require('./parse.js');
const { requiredTokenList } = require('./derive.js');
const { RAMP_STEPS, EMPTY_FLOOR, EMPTY_PAGE_FLOOR, DIV_MARK_FLOOR, MIN_MIRROR_DE } = require('./ramps.js');
const { readableHex, callArgs, aliasOf, MAX_COLOR_CHARS } = require('./contrast.js');

/**
 * The base theme every palette imports for the engine contract. Importing it is
 * NOT composition — the base supplies no palette tokens (by construction: a token
 * belongs in `REQUIRED_TOKENS` precisely when the engine gives it no `:root`
 * default), so a theme whose only import is `lattice` still owes the full set.
 *
 * PINNED AS A LITERAL rather than imported from `lib/engine/themes.js`, which is
 * not `fs`-free-safe to pull into the browser theme core. The duplication is made
 * safe the way `SEPARATION_FLOOR`'s is: a test reads the literal out of that
 * module's source and asserts the two agree.
 */
const BASE_THEME = 'lattice';

/**
 * THE WHOLE ALLOW PREDICATE, and it is deliberately a copy of the ENGINE's grammar
 * rather than a re-derivation of it.
 *
 * `THEME_NAME_IMPORT_RE` (`lib/engine/themes.js`) is what actually decides whether an
 * import resolves against the theme registry. This is that regex, ANCHORED — so what
 * this gate allows is a strict subset of what the resolver consumes, and the
 * subset relation is the invariant (`test/unit/palette/theme-gate.test.js` re-reads
 * the engine's regex from source and asserts it matches every statement this allows,
 * capturing the same name).
 *
 * IT IS APPLIED TO THE RAW SOURCE BYTES, and that is the correction that matters.
 * The first cut tested a re-derived name grammar (`/^[A-Za-z0-9_-]+$/`) against
 * `findCssImports`'s DECODED target — so `@import '\61 rdesia'` read as the
 * registered theme `ardesia` and passed, while the engine (which matches raw bytes,
 * case-sensitively) left it in place for `hoistImports` to lift into first position
 * of the composed sheet as a live fetch. Measured: `{ok: true, blocked: false}` over
 * a sheet whose composed output began `@import '\61 rdesia';`. `@IMPORT 'ardesia';`
 * reached the same state by the other half of the same mistake — the scan is
 * case-insensitive because browsers are, the resolver is not.
 *
 * So: DETECT with browser semantics (decoded, case-insensitive — `findCssImports`
 * does that), JUDGE with the resolver's (raw, exact). Anything the browser would
 * honor that the resolver would not is, by construction, rejected.
 */
const ENGINE_THEME_IMPORT_RE = /^@import\s*(['"])([A-Za-z0-9_-]+)\1$/;

/**
 * `@theme <name>` — the directive `ThemeStore` reads to learn a sheet's own identity,
 * mirrored here so a SELF-IMPORT can be rejected. Bounded to the head of the sheet
 * exactly as `ThemeStore.add` bounds it, and first-match-wins for the same reason.
 */
const THEME_DIRECTIVE_RE = /@theme\s+([A-Za-z0-9_-]+)/;
const THEME_SCAN_CHARS = 4096;

/**
 * Contract tokens the ENGINE already defaults, so a theme omitting one still
 * renders correctly. Missing → warning, not error. Justification per entry; the
 * corpus test fails on a stale entry as well as a missing one.
 */
const ENGINE_DEFAULTED_TOKENS = Object.freeze({
  'on-accent-soft': 'lib/base/base.tokens.css declares `--on-accent-soft: var(--accent)`; no shipped palette declares it.',
  'accent-soft-body': 'lib/base/base.tokens.css declares `--accent-soft-body: var(--text-body)`; no shipped palette declares it.',
});

/**
 * Contract tokens whose absence RENDERS but LOSES A GUARANTEE: every shipped palette declares them, and the engine
 * reads them through a `var(token, fallback)` at the point of use, so a theme missing one paints, but without the
 * contrast the token promises. A finding at warning level, saying the true thing.
 *
 * EMPTY SINCE THEME 1.0's nine-step ramps: the heatmap's `--heatmap-stepN` / `-ink` pairs were the entries, and the
 * heatmap now paints the theme's `--seq-N` / `--on-seq-N` with no fallback (spec/PALETTE-1.0.md §4.1). The table stays
 * as the shape a future fallback-only token takes.
 */
const FALLBACK_ONLY_TOKENS = Object.freeze({});

/**
 * THE CONTRAST RULES of spec/PALETTE-1.0.md §4.3, as `{ rule, ink, ground, floor }` rows over the core tokens.
 * The floors are lib/tokens/contracts.js's (TEXT_FLOOR 4.5, GRAPHICAL_FLOOR 3), not numbers typed here.
 *
 *   contrast-strong  a strong category color is a MARK: it stands off the page, and its one ink reads on it.
 *   contrast-ink     a pale category color or a ramp step is a color text SITS ON: its ink reads on it. A pale color
 *                    has no floor against the page, so it is a background for text, never a mark on the page. A
 *                    text tier (`--seq-text-N`) IS text, so it reads on the page.
 *   contrast-empty   a ramp's "no data" fill is not a data step: every step of a ramp stands off that ramp's empty fill
 *                    (`--seq-empty`, `--div-empty`) by the low-end floor, and the diverging empty fill stands off the
 *                    page, so a reader finds the land before the dotted edge tells them it is empty (lib/palette/ramps.js
 *                    EMPTY_FLOOR, EMPTY_PAGE_FLOOR). The sequential empty fill has no page row: it is the land every
 *                    palette has always painted, kept exactly.
 *
 * The shipped themes are held to the same pairs in depth (chart-solids.test.js, cat-ramps.test.js,
 * theme-contract.test.js); this is the rung a theme from anyone gets. Design:
 * engineering/decisions/2026-11-27-token-system-1-0.md §8.2.
 */
const SLOTS = (n) => Array.from({ length: n }, (_, i) => i + 1);
const CORE_CONTRAST_RULES = Object.freeze([
  ...SLOTS(12).flatMap((n) => [
    { rule: 'contrast-strong', ink: `cat-${n}`, ground: 'bg', floor: GRAPHICAL_FLOOR },
    { rule: 'contrast-strong', ink: 'on-cat', ground: `cat-${n}`, floor: TEXT_FLOOR },
  ]),
  // The status solids carry the other ink: since T6 `--on-mark` inks a status and `--on-cat` a category, and a theme
  // declares both, so Rule 1 holds each to the solids it inks.
  ...['pass', 'warn', 'fail', 'info', 'mute'].map((s) => ({ rule: 'contrast-strong', ink: 'on-mark', ground: `${s}-mark`, floor: TEXT_FLOOR })),
  // Every status solid, default and vivid, and the neutral solid are marks too: each stands off the page, and its ink
  // reads on it (spec/PALETTE-1.0.md §4.3, Rule 1). Measured before they became rules: all 33 shipped themes, both faces.
  ...['pass', 'warn', 'fail', 'info', 'mute'].map((s) => ({ rule: 'contrast-strong', ink: `${s}-mark`, ground: 'bg', floor: GRAPHICAL_FLOOR })),
  ...['pass', 'warn', 'fail', 'info'].flatMap((s) => [
    { rule: 'contrast-strong', ink: `${s}-mark-vivid`, ground: 'bg', floor: GRAPHICAL_FLOOR },
    { rule: 'contrast-strong', ink: 'on-mark', ground: `${s}-mark-vivid`, floor: TEXT_FLOOR },
  ]),
  { rule: 'contrast-strong', ink: 'cat-neutral', ground: 'bg', floor: GRAPHICAL_FLOOR },
  { rule: 'contrast-strong', ink: 'on-cat', ground: 'cat-neutral', floor: TEXT_FLOOR },
  // A status ink is text on the page, both pages (Rule 2).
  ...['pass', 'warn', 'fail', 'info', 'mute'].flatMap((s) => ['bg', 'bg-alt'].map((g) => ({ rule: 'contrast-ink', ink: s, ground: g, floor: TEXT_FLOOR }))),
  ...SLOTS(12).map((n) => ({ rule: 'contrast-ink', ink: 'on-cat-pale', ground: `cat-${n}-pale`, floor: TEXT_FLOOR })),
  ...['seq', 'div'].flatMap((r) => SLOTS(RAMP_STEPS).map((n) => ({ rule: 'contrast-ink', ink: `on-${r}-${n}`, ground: `${r}-${n}`, floor: TEXT_FLOOR }))),
  ...SLOTS(4).map((n) => ({ rule: 'contrast-ink', ink: `seq-text-${n}`, ground: 'bg', floor: TEXT_FLOOR })),
  ...['seq', 'div'].flatMap((r) => SLOTS(RAMP_STEPS).map((n) => ({ rule: 'contrast-empty', ink: `${r}-${n}`, ground: `${r}-empty`, floor: EMPTY_FLOOR }))),
  { rule: 'contrast-empty', ink: 'div-empty', ground: 'bg', floor: EMPTY_PAGE_FLOOR },
  // A diverging mark's ink on its step (Rule 2): a texture, not text. Optional: only a ramp with no two hues names one,
  // and a pair whose ink the theme does not declare is not measured (below).
  ...SLOTS(RAMP_STEPS).filter((n) => n !== (RAMP_STEPS + 1) / 2)
    .map((n) => ({ rule: 'contrast-ink', ink: `div-${n}-mark`, ground: `div-${n}`, floor: DIV_MARK_FLOOR, optional: true })),
]);
/** Why a pair is measured, said for the pair itself, so a theme's author reads the job the failing token has. */
const STATUS_INK_RE = /^(pass|warn|fail|info|mute)$/;
const STATUS_FILL_RE = /^(pass|warn|fail|info|mute)-mark(-vivid)?$/;
function contrastJob(rule, ink, ground) {
  if (rule === 'contrast-empty') {
    return ground === 'bg' ? 'the diverging "no data" fill must stand off the page' : 'a ramp step must stand off its ramp\'s "no data" fill';
  }
  if (rule === 'contrast-ink') {
    if (STATUS_INK_RE.test(ink)) return 'a status ink is text on both pages and must read';
    if (ink.endsWith('-mark') && ink.startsWith('div-')) return 'a diverging mark must show on its step';
    if (ground === 'bg') return 'a text tier is text on the page and must read';
    return 'text on a pale color or a ramp step must read';
  }
  if (STATUS_FILL_RE.test(ink)) return 'a status fill must stand off the page';
  if (ink === 'cat-neutral') return 'the neutral fill must stand off the page';
  if (ground === 'bg') return 'a strong category color must stand off the page';
  if (ink === 'on-mark') return 'the ink on a status fill must read';
  if (ground === 'cat-neutral') return 'the ink on the neutral fill must read';
  return 'the ink on a strong category color must read';
}
const CORE_CONTRAST_TOKENS = new Set(CORE_CONTRAST_RULES.flatMap((r) => [r.ink, r.ground]));

/**
 * The four category solids THEME 1.0 added to the contract (spec/PALETTE-1.0.md §4.1, marked *). Slots 9-12 have no
 * engine reader yet, so a theme without them still renders: they are required so the theme owns the job, and their
 * miss says so rather than claiming an invalid render. The ramps are not here: the map, the heatmap and the word cloud
 * read `--seq-N`, `--on-seq-N` and `--seq-text-N` with no fallback, so a theme missing one does render an invalid value.
 */
const OWNED_AT_1_0_TOKENS = Object.freeze(SLOTS(4).map((n) => `cat-${n + 8}`));
const OWNED_AT_1_0 = new Set(OWNED_AT_1_0_TOKENS);

/** How many `var()` / `light-dark()` steps a color may take before it is read as unmeasurable. */
const MAX_HOPS = 8;

/**
 * One token's color on one face, resolved LAZILY from the token itself: `light-dark()` takes its arm, an exact
 * `var(--x)` follows `x`, at most MAX_HOPS steps; a value over MAX_COLOR_CHARS is not tokenized at all. Returns the
 * opaque hex, or null when the chain leaves the map or ends on a value `readableHex` cannot measure.
 */
function resolveColor(tokens, name, mode) {
  let v = tokens[name];
  for (let hop = 0; typeof v === 'string' && hop <= MAX_HOPS; hop++) {
    if (v.length > MAX_COLOR_CHARS) return null;
    const ld = callArgs(v, 'light-dark');
    if (ld) {
      if (ld.length !== 2) return null;
      v = ld[mode === 'dark' ? 1 : 0];
      continue;
    }
    const ref = aliasOf(v);
    if (ref) {
      v = Object.hasOwn(tokens, ref) ? tokens[ref] : null;
      continue;
    }
    return readableHex(v);
  }
  return null;
}

/** How many imports deep a parent theme is read for its tokens (a dark variant over a derived palette over a base). */
const MAX_PARENT_DEPTH = 4;

/**
 * The tokens a composing theme inherits: its parents' root tokens, nearest import last so it wins, read through
 * `parentCss(name)` (the host's registry; null when it cannot hand the theme over). Null when any parent in the chain
 * is out of reach, so the caller knows an inherited value is unknown rather than absent. The base theme (`lattice`)
 * supplies no palette tokens and is skipped.
 */
function inheritedTokens(parents, parentCss, depth = 0, seen = new Set()) {
  let merged = {};
  for (const name of parents) {
    if (name === BASE_THEME) continue;
    if (depth >= MAX_PARENT_DEPTH || seen.has(name) || typeof parentCss !== 'function') return null;
    const css = parentCss(name);
    if (typeof css !== 'string') return null;
    const record = parseTheme(css);
    const grand = findCssImports(css).map((imp) => ENGINE_THEME_IMPORT_RE.exec(imp.raw)?.[2]).filter(Boolean);
    const above = inheritedTokens(grand, parentCss, depth + 1, new Set([...seen, name]));
    if (!above) return null;
    merged = { ...merged, ...above, ...themeTokenMap(record) };
  }
  return merged;
}

/**
 * The two rules over a theme's tokens, on each face. `own` is what the theme declares at its root; `inherited` is
 * what it gets from its parents (`{}` for a self-contained theme, null when a parent is out of reach).
 *
 *   - A pair the theme declares whole is measured, its `var()`s free to reach an inherited token.
 *   - A pair the theme declares ONE token of is measured against the inherited other token: overriding `--on-cat`
 *     alone can break 24 pairs. When the parent is out of reach, that pair is `contrast-unmeasured`.
 *   - A pair the theme declares none of is its parent's, already checked there.
 *
 * `conditional` names the tokens declared inside an at-rule, `outside` the ones declared anywhere but a root rule's
 * own body (a nested rule, a non-root selector, a bare declaration in `@scope`). A browser applies both, and the root
 * map this measures cannot, so a core contrast token in either is an ERROR: a counted token is never silently
 * unmeasured. A value this cannot measure is a warning, never a pass.
 */
function contrastFindings({ own, inherited, conditional, outside }) {
  const out = [];
  const hidden = new Set();
  for (const name of conditional) {
    if (!CORE_CONTRAST_TOKENS.has(name) || hidden.has(name)) continue;
    hidden.add(name);
    out.push(finding('contrast-conditional', 'error', `--${name} is declared inside an at-rule (such as @media, @supports or @layer), where a browser may apply it and this check cannot measure it. Declare the core colors at the root, with light-dark() for the two faces (spec/PALETTE-1.0.md §4.3).`));
  }
  for (const { name, where } of outside) {
    if (!CORE_CONTRAST_TOKENS.has(name) || hidden.has(name)) continue;
    hidden.add(name);
    out.push(finding('contrast-scoped', 'error', `--${name} is declared under "${firstLine(where)}", not in a root rule's own body, so a browser may paint it where this check cannot measure it. Declare the core colors in :root (spec/PALETTE-1.0.md §4.3).`));
  }
  const tokens = { ...(inherited ?? {}), ...own };
  const unmeasured = new Set();
  const unreached = new Set();
  let grayRamp = false;
  for (const mode of ['light', 'dark']) {
    const seen = new Map();
    const color = (n) => (seen.has(n) ? seen.get(n) : seen.set(n, resolveColor(tokens, n, mode)).get(n));
    // A diverging ramp with no two hues shows its side only by its marks: its two ends are grays, or one hue (a
    // sepia monochrome), standing closer than the ramp's own floor for mirrored steps (ramps.js MIN_MIRROR_DE).
    const ends = [color('div-1'), color(`div-${RAMP_STEPS}`)];
    if (Object.hasOwn(own, 'div-1') && ends.every(Boolean) && oklabDistance(ends[0], ends[1]) < MIN_MIRROR_DE) grayRamp = true;
    for (const { rule, ink, ground, floor } of CORE_CONTRAST_RULES) {
      if (hidden.has(ink) || hidden.has(ground)) continue;
      const mine = Object.hasOwn(own, ink) + Object.hasOwn(own, ground);
      if (mine === 0) continue;
      if (mine === 1 && !inherited) {
        unreached.add(`--${ink} on --${ground}`);
        continue;
      }
      if (!Object.hasOwn(tokens, ink) || !Object.hasOwn(tokens, ground)) continue;
      const a = color(ink);
      const b = color(ground);
      if (!a || !b) {
        for (const [name, hex] of [[ink, a], [ground, b]]) if (!hex) unmeasured.add(name);
        continue;
      }
      const ratio = contrastRatio(a, b);
      if (ratio >= floor) continue;
      const job = contrastJob(rule, ink, ground);
      out.push(finding(rule, 'error', `--${ink} on --${ground} is ${ratio.toFixed(2)}:1 on the ${mode} face, under ${floor}:1: ${job} (spec/PALETTE-1.0.md §4.3).`));
    }
  }
  for (const name of unmeasured) {
    out.push(finding('contrast-unmeasured', 'warning', `--${name} is not an opaque color this check can measure on every face (a see-through color, color-mix(), or a chain that leaves the theme), so its pairs are unchecked, not passed (spec/PALETTE-1.0.md §4.3, §7).`));
  }
  // spec/PALETTE-1.0.md §4.1: a ramp with no two hues MUST name its marks' ink, or its loss and gain read alike.
  const marks = SLOTS(RAMP_STEPS).filter((n) => n !== (RAMP_STEPS + 1) / 2).map((n) => `div-${n}-mark`);
  const missing = grayRamp ? marks.filter((m) => !Object.hasOwn(tokens, m)) : [];
  if (missing.length) {
    out.push(finding('missing-mark', 'error', `--div-1 and --div-${RAMP_STEPS} are not two hues, so a loss and a gain the same distance from zero read alike, and only the diverging marks tell them apart; declare their ink for every step but the middle (missing: ${missing.map((m) => `--${m}`).join(' ')}), each 2:1 or more on its step (spec/PALETTE-1.0.md §4.1, §4.3).`));
  }
  if (unreached.size) {
    const list = [...unreached];
    out.push(finding('contrast-unmeasured', 'warning', `${list.length} pair(s) pair a token this theme overrides with one it inherits, and the parent theme is out of reach here, so they are unchecked, not passed: ${list.slice(0, 6).join(', ')}${list.length > 6 ? ', …' : ''} (spec/PALETTE-1.0.md §4.3, §7).`));
  }
  return out;
}

/** `{ rule, level, blocking?, line?, message }`, the shape `gateCss` findings use. */
const finding = (rule, level, message, extra = {}) => ({ rule, level, message, ...extra });

/**
 * Gate hand-edited theme CSS.
 *
 * @param {string} css
 * @param {{knownThemes?: Iterable<string>|((name: string) => boolean), parentCss?: (name: string) => string|null}} [opts]
 *   `parentCss` — the CSS of a registered theme by name, so the contrast rules can measure a pair whose one token a
 *   composing theme overrides against the token it inherits (spec/PALETTE-1.0.md §4.3). Without it, or when it returns
 *   null, such a pair is reported unmeasured, never passed.
 *   `knownThemes` — WHAT THE LIVE `ThemeStore` HOLDS, not the shipped catalog. The
 *   distinction is the difference between an import that resolves and one that gets
 *   hoisted and fetched: `resolveThemeImports` leaves a name it cannot resolve in
 *   place, and `hoistImports` lifts it to the top of the composed sheet. A host that
 *   passes `palettes/*.css` filenames is claiming every palette is registered, which is
 *   false until each has been fetched. Defaults to `[BASE_THEME]` — fail closed. A
 *   PREDICATE is accepted for the same reason, so a host that can answer a harder
 *   question than set membership (registered AND not already in this theme's import
 *   chain) can say so.
 * @returns {{ok: boolean, blocked: boolean, composes: boolean, findings: object[]}}
 *   `ok` ⇔ no error-level finding. `blocked` ⇔ a finding on the SAFETY rung, which
 *   is the signal to pause the CSS out of the preview frame — the
 *   `extraCss={cssBlocked ? '' : css}` pattern at `LayoutStudio.tsx:126`. The two
 *   are separate on purpose: a theme missing a contract token is wrong and still
 *   renders, so it must stay visible while the author fixes it.
 */
function gateThemeCss(css, { knownThemes = [BASE_THEME], parentCss = null } = {}) {
  const findings = [];
  const text = typeof css === 'string' ? css : '';
  if (!text.trim()) {
    return { ok: false, blocked: false, composes: false, findings: [finding('empty-css', 'error', 'the theme stylesheet is empty.')] };
  }

  // ── Safety: the trust checks at 'untrusted', with the theme-import allowlist ──
  // `checkCss` (lib/core/css-check.js) runs the fetch, script, bad-url and count checks and the work caps. A theme is
  // unscoped by design, so it passes `component: null` and the scope checks do not run. Every import goes through the
  // allowlist below, which refuses each one it does not allow with its own message, under this gate's `theme-import`.
  const isKnown = typeof knownThemes === 'function'
    ? (n) => !!knownThemes(n)
    : ((set) => (n) => set.has(n))(new Set(knownThemes ?? []));
  // The sheet's own name, so a SELF-IMPORT can be rejected. `resolveThemeImports`
  // breaks a cycle by leaving the import in place, and `hoistImports` then lifts it
  // into first position — so `@import 'probe'` inside `probe` is a live fetch of a
  // registered name that no set-membership check can catch.
  const own = THEME_DIRECTIVE_RE.exec(text.slice(0, THEME_SCAN_CHARS))?.[1] ?? null;
  let composes = false;
  const parents = [];
  const allowImports = (imp) => {
    const engine = ENGINE_THEME_IMPORT_RE.exec(imp.raw);
    const name = engine?.[2] ?? null;
    // Intent to INHERIT is read from the grammar, not from the verdict: a theme
    // naming a parent is a composing theme whether or not that parent is
    // registered, and running the conformance rung over it would bury the import
    // error under ~106 phantom missing tokens. Read from the DECODED target too, so
    // an obfuscated `@import '\61 rdesia'` is a rejected import rather than a
    // rejected import that ALSO silences the contract.
    const declaresParent = name ?? (imp.kind === 'string' && /^[A-Za-z0-9_-]+$/.test(imp.target) ? imp.target : null);
    if (declaresParent && declaresParent !== BASE_THEME) composes = true;
    if (name && !imp.tail && name !== own && isKnown(name)) {
      parents.push(name);
      return true;
    }
    return importMessage(imp, name, own);
  };
  for (const f of checkCss(text, { trust: 'untrusted', component: null, allowImports }).findings) {
    findings.push(finding(f.check === 'import' ? 'theme-import' : f.rule, 'error', f.message, { check: f.check, line: f.line, blocking: true }));
  }

  // ── Conformance: the contract, for a self-contained theme only ────────────
  const record = parseTheme(text);
  const view = themeRecordView(record);
  if (!composes) {
    const declared = new Set(view.tokens.map(t => t.name));
    for (const name of requiredTokenList()) {
      if (declared.has(name)) continue;
      const why = ENGINE_DEFAULTED_TOKENS[name];
      const fallback = FALLBACK_ONLY_TOKENS[name];
      if (why) {
        findings.push(finding('token-default', 'warning', `--${name} is not declared. The engine supplies a default, so this renders — but the derivation sets it explicitly. ${why}`));
      } else if (fallback) {
        findings.push(finding('token-fallback', 'warning', `--${name} is not declared. ${fallback} What is lost is the contrast guarantee, not the render — the fallback is not solved against the surface this token paints on.`));
      } else if (OWNED_AT_1_0.has(name)) {
        findings.push(finding('token-missing', 'error', `--${name} is not declared. THEME 1.0 requires it so the theme owns the job; where the engine reads it, the engine's fallback paints until then (spec/PALETTE-1.0.md §4.1).`));
      } else {
        findings.push(finding('token-missing', 'error', `--${name} is not declared, and the engine gives it no default — a render that reads it gets an invalid value (engineering/decisions/2026-08-10-no-safe-default-token-contract.md).`));
      }
    }
  }
  // ── Contrast: the two rules of spec/PALETTE-1.0.md §4.3, on the pairs the theme declares itself ──
  findings.push(...contrastFindings({
    own: themeTokenMap(record),
    inherited: composes ? inheritedTokens(parents, parentCss) : {},
    conditional: view.tokens.filter((t) => t.conditional).map((t) => t.name),
    outside: view.outside,
  }));

  // ── Advisory: rules outside the theme's root scope ────────────────────────
  // A theme is unscoped by design, so this can never be an error — but the tail is
  // the one part of a theme that paints slides directly rather than through a
  // token, and a `.zip` import (`Library.tsx`) can carry arbitrary CSS there into
  // every export. Naming it is the honest counterpart to the component `scope` rung.
  for (const rule of view.tail) {
    findings.push(finding('non-root-rule', 'warning', `"${firstLine(rule.selector)}" sits outside the theme's root scope: it paints slides directly, or sets tokens only where it matches, and it reaches every deck this theme is applied to.`));
  }

  return {
    ok: findings.every(f => f.level !== 'error'),
    blocked: findings.some(f => f.blocking),
    composes,
    findings,
  };
}

/**
 * Why one import was rejected — named, so the author knows what to change.
 *
 * Quotes the RAW source bytes, never the decoded reading: telling an author who wrote
 * `\61 rdesia` that `ardesia` was rejected describes a line that is not in their file.
 */
function importMessage(imp, name, own) {
  // The whole statement, at-keyword included, capped — an author who wrote `@IMPORT`
  // or `@imp\ort` needs to see the part that is wrong, and it is not the target.
  const shown = imp.raw.length > 90 ? `${imp.raw.slice(0, 87)}…` : imp.raw;
  const closer = 'An import the engine cannot resolve is hoisted to the top of the composed sheet and fetched as a URL.';
  if (imp.kind === 'url') {
    return `${shown} — url() fetches a remote stylesheet. A theme may import another THEME by name (@import 'ardesia'), nothing else.`;
  }
  if (imp.tail) {
    return `${shown} — a layer()/supports()/media qualifier stops this resolving against the theme registry. Drop the qualifier. ${closer}`;
  }
  if (!name) {
    return `${shown} — only a bare quoted theme name, spelled literally, is allowed (@import 'ardesia'). A path, a URL, an escape (\\61 rdesia), a different case (@IMPORT) or an unquoted target is not something the theme registry will resolve. ${closer}`;
  }
  if (name === own) {
    return `@import '${name}' — a theme cannot import itself. The engine breaks the cycle by leaving the import in place, so it survives into the composed sheet. ${closer}`;
  }
  return `@import '${name}' — no theme by that name is registered here. ${closer}`;
}

/** First line of a selector, for a message — a selector list can be many lines. */
function firstLine(selector) {
  const one = String(selector).split('\n')[0].trim();
  return one.length > 80 ? `${one.slice(0, 77)}…` : one;
}

module.exports = { gateThemeCss, BASE_THEME, ENGINE_THEME_IMPORT_RE, ENGINE_DEFAULTED_TOKENS, FALLBACK_ONLY_TOKENS, CORE_CONTRAST_RULES, OWNED_AT_1_0_TOKENS };
