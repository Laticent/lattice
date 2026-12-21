/**
 * lib/core/resolve-finish.js
 *
 * The deck front-matter `finish:` key: the deck's background treatment, one word per AXIS
 * (engineering/decisions/2026-12-16-vocabulary-rename.md §3.3):
 *
 *   finish: <name> <strength> <mask>
 *
 *   finish: none             → (no class)                   no finish (the default)
 *   finish: atrium           → `finish finish-atrium`       glow + grid + left rule
 *   finish: atrium 40        → … + `finish-40`              the finish at 40% strength
 *   finish: halo clear       → … + `finish-clear`           clean canvas behind the content
 *   finish: ledger clear-footer → … + `finish-clear-footer` the finish everywhere but the footer band
 *   finish: atrium clear-hero → … + `finish-clear-hero`    ... and behind a big-number hero stack too
 *   finish: strata 60 spot-tr → … + `finish-60 finish-spot-tr` dimmed, shown only top-right
 *
 * It is a Lattice extension (Marpit has no native `finish:`): both render paths read it and APPEND
 * the mapped class tokens to every `<section>`, exactly like the deck-wide `class:` directive.
 *
 * THE NAME picks the finish: the palette-blind layer stack painted BEHIND content
 * (lib/base/base.finish.css). The base `finish` class carries the layer compositor; each
 * `finish-<name>` sets the per-role layer custom properties. They carry no url()/mask, so they
 * are export-safe and add no exfil surface. A finish is ONLY the background: the deck's
 * typographic hand is `drawing:` (lib/core/resolve-drawing.js), and the two compose.
 *
 * THE STRENGTH AND THE MASK restrain whatever finish the deck wears, built-in or Foundry-made,
 * without touching the finish itself. Their words live in lib/finishes/finish-axes.js. The
 * per-slide vocabulary is the same tokens (`_class: finish-20`), and a slide's token on one axis
 * evicts the deck's token on THAT axis only, so a slide can keep the deck's strength and change
 * only its mask. Three tiers, most specific wins: slide class → this key → the finish's own baked
 * `--fin-*` restraint (Foundry). The classes set a separate `--finish-opacity` / `--finish-scrim`
 * namespace that the compositor reads FIRST (lib/base/base.finish.css), so there is no specificity
 * contest with a Foundry finish's `section.finish.finish-<slug>` rule. Every strength or mask token
 * is inert on a slide with no finish, and is never a finish NAME (`isFinishVariantClass`), so it
 * never switches the compositor on. Why steps and anchors rather than any number: a class cannot
 * carry a free value without an inline style, and an inline style built from author text is a
 * sanitizer surface (HARD RULE #22). An exact value still bakes into a finish in Foundry.
 *
 * AN AXIS THE DECK LEAVES OUT falls back to that axis's word in the deck's theme, then the engine
 * default (no finish, the finish's own strength and mask). So `finish: 40` on an Editorial deck
 * keeps the ledger finish, at 40%. A word that is no name and no axis word reads as a misspelled
 * name: the deck said which finish, so the theme's does not stand in, exactly as `finish: atriumm`
 * rendered no finish before the axes existed; the deck-lint flags it.
 *
 * Open registry: add a finish package (lib/finishes/<name>/) to add a finish — the same way
 * `palette:` is an open set of registered palettes. There is no opaque "default" value: `none` is
 * the named baseline, and omitting the key renders it.
 *
 * Pure + dependency-free but for the front-matter reader and the axis-register factory, so it
 * bundles into the browser runtime (esbuild) and is unit-testable in isolation. Shared by
 * lattice.js, lib/integrations/markdown-it/plugins.js, and lib/runtime/index.js so all three
 * render paths produce identical class lists (HARD RULE #1).
 */

const { frontMatterValue, ownFrontMatterValue, deckThemeValue } = require('./front-matter-key');
const { makeRegister } = require('./register-factory');
const { FINISH_STRENGTH_NAMES, FINISH_MASK_NAMES, FINISH_SPOT_POSITIONS, RESERVED_FINISH_AXIS_WORDS, finishValueWords } = require('../finishes/finish-axes.js');

// Register name → the class tokens appended to every section. '' = none
// (the baseline: no finish class, just the content over the palette's canvas).
//
// The built-in finishes come from the finish PACKAGES (lib/finishes/<name>/), through the
// generated lib/finishes/builtin-finishes.generated.js (engineering/decisions/
// 2026-09-23-portable-packages.md §3.6). Each maps to the `finish` base class (the
// layer compositor) + its built-in finish variant, in the packages' declared `order`. This used
// to be a hand-kept row per built-in finish, one of four places a new finish had to be typed in.
const { BUILTIN_FINISHES } = require('../finishes/builtin-finishes.generated.js');

const { frontMatterMatch } = require('./front-matter-fence.mjs');
const FINISH_REGISTER = Object.freeze({
  none: '',
  ...Object.fromEntries(BUILTIN_FINISHES.map((p) => [p.name, `finish finish-${p.name}`])),
});

/** The recognized finish names (for the deck-lint vocabulary + docs). */
const FINISH_NAMES = Object.freeze(Object.keys(FINISH_REGISTER));

// The strength and mask axes are the axis-register factory's: `finish-<word>` is its `<key>-<word>`
// shape exactly. Only the NAME axis (two classes per name, an open set) and the `%` an author may
// write after a strength are ours.
const AXIS_REGISTER = makeRegister('finish', [
  { axis: 'strength', names: FINISH_STRENGTH_NAMES },
  { axis: 'mask', names: FINISH_MASK_NAMES },
]);
const [STRENGTH, MASK] = AXIS_REGISTER.AXES;

/**
 * A `finish:` value's words, sorted by axis: `{ name, strength, mask, unknown, duplicate }`. Each axis
 * holds its first recognized word ('' when none); an unknown word, and a second word on an axis
 * already filled, come back in `unknown` / `duplicate` for the linter. `name` is a SHIPPED finish
 * name (or `none`); a saved finish's name is one of the `unknown` words (`finishNameWord`).
 */
function parseFinish(value) {
  // The words as lib/finishes/finish-axes.js splits them (a `%` that ends a word dropped), the split every surface shares.
  const axes = AXIS_REGISTER.parse(finishValueWords(value).join(' '));
  const out = { name: '', strength: axes.strength, mask: axes.mask, unknown: [], duplicate: [...axes.duplicate] };
  for (const word of axes.unknown) {
    if (!Object.hasOwn(FINISH_REGISTER, word)) out.unknown.push(word);
    else if (out.name) out.duplicate.push(word);
    else out.name = word;
  }
  return out;
}

/**
 * The finish a value NAMES, shipped or not: its shipped name, else its first word that is no axis
 * word (a saved or installed finish), else ''. What a reader that looks finishes up by name wants.
 */
function finishNameWord(value) {
  const p = parseFinish(value);
  return p.name || p.unknown[0] || '';
}

/** True when a value has said something (not absent, empty or a bare comment). */
const says = (v) => v !== null && v !== '' && !v.startsWith('#');

/**
 * The deck's finish, per axis, from a front-matter BODY (no fences): `{ name, strength, mask }`,
 * each '' when nothing sets it. The deck's own words win axis by axis; an axis it leaves out takes
 * the deck theme's word on that axis. A deck word that is neither a shipped name nor an axis word
 * stands for the name (a typo, or a saved finish the render paths cannot see), so the theme's name
 * does not fill in under it.
 */
function resolveFinish(fm) {
  const own = ownFrontMatterValue(fm, 'finish');
  const theme = parseFinish(deckThemeValue(fm, 'finish') || '');
  if (!says(own)) return { name: theme.name, strength: theme.strength, mask: theme.mask };
  const p = parseFinish(own);
  return {
    name: p.name || (p.unknown.length ? '' : theme.name),
    strength: p.strength || theme.strength,
    mask: p.mask || theme.mask,
  };
}

const nameTokens = (name) => (name && FINISH_REGISTER[name] ? FINISH_REGISTER[name].split(' ') : []);
const axisTokens = (r) => [r.strength && STRENGTH.tokens[STRENGTH.names.indexOf(r.strength)], r.mask && MASK.tokens[MASK.names.indexOf(r.mask)]].filter(Boolean);

/** The NAME's class tokens for a deck (`['finish', 'finish-atrium']`, or none). */
function finishNameClassesFromFrontMatter(fm) {
  return nameTokens(resolveFinish(fm).name);
}

/** The strength and mask class tokens for a deck (`['finish-40', 'finish-clear']`, 0 to 2 of them). */
function finishAxisClassesFromFrontMatter(fm) {
  return axisTokens(resolveFinish(fm));
}

/** Every class token the deck's finish stamps: the name's, then the strength and the mask. */
function finishClassesFromFrontMatter(fm) {
  const r = resolveFinish(fm);
  return [...nameTokens(r.name), ...axisTokens(r)];
}

/**
 * The finish a deck source NAMES (`finish: atrium 40` → `atrium`), or null. Shipped or not, so a reader can look a
 * saved or installed finish up by it. The deck's theme supplies the name only when the deck has no `finish:` line at
 * all (or an empty one): a line with no name on it (`finish: 40 clear`) gives null here, although `resolveFinish`
 * would render the theme's finish under it.
 */
function readFrontMatterFinish(md) {
  if (!md) return null;
  const m = frontMatterMatch(md);
  if (!m) return null;
  const value = frontMatterValue(m[1], 'finish');
  return value === null ? null : finishNameWord(value) || null;
}

/** True if `value` is a recognized finish NAME (the name axis alone). */
function isKnownFinish(value) {
  return typeof value === 'string'
    && Object.hasOwn(FINISH_REGISTER, value.trim().toLowerCase());
}

/** Map a `finish:` value to its space-joined class tokens: the name's, then the strength and mask ('' for none/unknown). */
function finishClasses(value) {
  if (typeof value !== 'string') return '';
  const p = parseFinish(value);
  return [...nameTokens(p.name), ...axisTokens(p)].join(' ');
}

/** Convenience: read the `finish:` value from a full deck source + map it, theme fallback included. */
function finishClassesFromSource(md) {
  if (!md) return '';
  const m = frontMatterMatch(md);
  return m ? finishClassesFromFrontMatter(m[1]).join(' ') : '';
}

// ── Per-slide finish: a single `finish-<name>` class implies the compositor ──
// The `finish` base class carries the layer compositor (the injected `.finish-layer`
// wrapper + `section.finish > .finish-layer` rules); each `finish-<name>` only SETS the
// per-role layer custom properties. Deck-wide, the register emits BOTH tokens
// (`finish finish-atrium`). But a slide authored with just `<!-- _class: finish-atrium -->`
// (or a saved `finish-<slug>`) would set the tokens with no compositor to paint them.
// So a per-slide finish variant IMPLIES the bare `finish` class — one class per slide
// applies the finish independently, built-in OR saved. `no-finish` (the per-slide
// opt-out), the `finish-preview` specimen and the strength and mask tokens (`finish-40`,
// `finish-clear`, inert on a slide with no finish) are NOT variants — they must not activate.
const FINISH_VARIANT_RE = /^finish-(.+)$/;
const NOT_A_NAME = new Set(['none', 'preview', ...RESERVED_FINISH_AXIS_WORDS]);
function isFinishVariantClass(token) {
  const m = FINISH_VARIANT_RE.exec(String(token || ''));
  return !!m && !NOT_A_NAME.has(m[1]);
}

/** True when a section's class list should carry the finish compositor — either the
 *  bare `finish` class or any `finish-<name>` variant (excluding none/preview). */
function sectionIsFinish(classList) {
  const list = Array.isArray(classList) ? classList : String(classList || '').split(/\s+/);
  return list.includes('finish') || list.some(isFinishVariantClass);
}

/** Ensure the bare `finish` compositor class is present when a `finish-<name>` variant
 *  is — so a per-slide finish class activates the finish layer. Returns the class list
 *  (a new array when `finish` was added; the input, filtered, otherwise). */
function normalizeSectionFinishClasses(classList) {
  const list = (Array.isArray(classList) ? classList : String(classList || '').split(/\s+/)).filter(Boolean);
  if (list.includes('finish')) return list;
  return list.some(isFinishVariantClass) ? [...list, 'finish'] : list;
}

module.exports = {
  FINISH_REGISTER,
  FINISH_NAMES,
  FINISH_STRENGTH_NAMES,
  FINISH_MASK_NAMES,
  FINISH_SPOT_POSITIONS,
  /** Every strength and mask word, in axis order. */
  FINISH_AXIS_NAMES: AXIS_REGISTER.NAMES,
  /** Every strength and mask class token (`finish-20` … `finish-clear-hero`), the per-slide vocabulary. */
  FINISH_AXIS_TOKENS: AXIS_REGISTER.TOKENS,
  FINISH_STRENGTH_TOKENS: STRENGTH.tokens,
  FINISH_MASK_TOKENS: MASK.tokens,
  isFinishAxisToken: AXIS_REGISTER.isToken,
  isFinishStrengthToken: (t) => STRENGTH.set.has(String(t || '')),
  isFinishMaskToken: (t) => MASK.set.has(String(t || '')),
  parseFinish,
  finishNameWord,
  resolveFinish,
  finishNameClassesFromFrontMatter,
  finishAxisClassesFromFrontMatter,
  finishClassesFromFrontMatter,
  readFrontMatterFinish,
  isKnownFinish,
  finishClasses,
  finishClassesFromSource,
  isFinishVariantClass,
  sectionIsFinish,
  normalizeSectionFinishClasses,
};
