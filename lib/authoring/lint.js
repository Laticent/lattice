/**
 * Deck authoring linter — Node surface. The machine-checkable form of the
 * markdown footgun rules CLAUDE.md and the component docs warn about in prose.
 *
 * The actual checks live in the pure, browser-safe ./lint-core.js (the single
 * source, also re-exported by lib/components/index.js and run by the Drawing
 * Board's Coach panel). This module is the NODE binding: it builds the
 * name/modifier VOCABULARY from the live manifests, then delegates to
 * lintTextWith. tools/lint-deck.js is the CLI wrapper.
 *
 * Rules (severity): see lint-core.js. `lintText(source)` returns findings:
 *   { slide, rule, severity, classToken, line, message, fix }
 */

const {
  loadAll,
  effectiveVariants,
  UNIVERSAL_GROUPS,
  SEMI_UNIVERSAL_VARIANTS,
  EXCLUSIVE_AXES,
  STAMP_SHAPES,
  STAMP_SHAPE_NAMES,
  STATUS_SHAPE_NAMES,
  STATUS_SHAPE_TOKENS,
  FAMILY_MODIFIER_TOKENS,
  BASE_MODIFIERS,
  FRAME_MODIFIERS,
  MODIFIER_GROUPS,
  UNIVERSAL_MODIFIER_TOKENS,
} = require('../components');
const { paneVocab } = require('../core/pane-spec');
const core = require('./lint-core');
const { findBareRowPills } = require('./bare-row-pill');
const { FAMILY_NAMES } = require('../adaptive/families.js');
const { DRAWING_NAMES } = require('../core/resolve-drawing');
const { COLOR_MODE_NAMES } = require('../core/resolve-color-mode');
const { SPLIT_NAMES } = require('../core/resolve-split');
const { CLAIM_NAMES } = require('../core/resolve-claim');
const { CARD_LIFT_NAMES } = require('../core/resolve-card-lift');
const { FINISH_NAMES, FINISH_AXIS_NAMES, FINISH_STRENGTH_NAMES, FINISH_MASK_NAMES, FINISH_STRENGTH_TOKENS, FINISH_MASK_TOKENS } = require('../core/resolve-finish');
const { CARD_TAG_NAMES, CARD_TAG_AXES, CARD_TAG_COLOR_TOKENS, CARD_TAG_SIZE_TOKENS, CARD_TAG_PLACEMENT_TOKENS, CARD_TAG_ALIGN_TOKENS } = require('../core/resolve-card-tag');
const { IMAGE_CARD_REGISTER } = require('../core/resolve-image-card');
const { COVER_REGISTER } = require('../core/resolve-cover-layout');
const { LOGO_REGISTER } = require('../core/resolve-logo');
const { PROGRESS_TRACK_REGISTER } = require('../core/resolve-progress-track');
const { AGENDA_REGISTER } = require('../core/resolve-agenda');
const { AXIS_REGISTERS, PLUGIN_AXIS_REGISTERS } = require('../core/axis-registers');
const { VENUE_NAMES } = require('../core/resolve-venue');
const { TYPOGRAPHY_NAMES } = require('../core/resolve-typography');
const { CHART_FINISH_WORDS, CHART_FINISH_NAMES, COLOR_INTENSITIES, CHART_FINISH_SOURCES } = require('../core/resolve-chart-finish');
const { THEME_NAMES } = require('../core/resolve-theme');
const { VERTICAL: ALIGN_VERTICAL, HORIZONTAL: ALIGN_HORIZONTAL } = require('../core/resolve-align');
const { SLIDE_CORNERS_NAMES } = require('../core/resolve-slide-corners');
const { FIT_NAMES } = require('../core/resolve-fit');
const { SPECTRUM_REGISTER, CARD_SPECTRUM_REGISTER, TRIM_SPECTRUM_REGISTER } = require('../core/resolve-spectrum');

/** Each spectrum key's per-axis classes (`spectrum edge` → spectrum-top … spectrum-bottom), for `conflicting-variants`. */
const SPECTRUM_AXIS_CLASSES = Object.fromEntries([SPECTRUM_REGISTER, CARD_SPECTRUM_REGISTER, TRIM_SPECTRUM_REGISTER]
  .flatMap((r) => r.AXES.map((a) => [`${r.key} ${a.axis}`, [...a.tokens]])));
const registerAxes = (r) => Object.fromEntries(r.AXES.map((a) => [a.axis, [...a.names]]));
const { HEADING_RULE_NAMES } = require('../core/resolve-heading-rule');
const { EYEBROW_NAMES } = require('../core/resolve-eyebrow');
const { INLINE_CODE_NAMES } = require('../core/resolve-inline-code');
const { HEADLINE_ALIGN_NAMES } = require('../core/resolve-headline-align');
const { PLUGIN_NAMES } = require('../plugins/blocks.generated.mjs');
const fs = require('node:fs');
const path = require('node:path');

/**
 * The `palette:` names a render resolves: every `palettes/<name>/<name>.css`. That includes the
 * `-dark` wrappers and `a11y-base`, which `--palette` and `palette:` both accept. Read once.
 * tools/lint-deck.js adds the theme packages installed here, and the Studio its saved themes.
 */
let themeNamesMemo = null;
function paletteNames() {
  if (themeNamesMemo) return themeNamesMemo;
  const dir = path.join(__dirname, '..', '..', 'palettes');
  try {
    themeNamesMemo = fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, `${d.name}.css`)))
      .map((d) => d.name).sort();
  } catch {
    themeNamesMemo = [];
  }
  return themeNamesMemo;
}

// BASE_MODIFIERS / FRAME_MODIFIERS / ANIMATION_MODIFIERS moved to lib/components/index.js,
// beside MODIFIER_GROUPS, which places every universal token in exactly one group.

// Map basemaps — the region/group vocabulary that feeds the `map` "did you
// mean" lint rule. Required directly (they're JSON); the geometry rides along
// but only the names are used here.
const MAP_BASEMAPS = {
  us: require('../plugins/chart-family/kinds/map/map.basemap.json'),
  world: require('../plugins/chart-family/kinds/map/map.basemap.world.json'),
};
const normMapName = (s) => String(s).toLowerCase().replace(/[.’']/g, '').replace(/\s+/g, ' ').trim();

// The `@size` vocab this file used to build — reading the shipped bundle and
// regex-scanning 1.3 MB of CSS to recover a table we had written INTO it — is
// gone. lint-core imports the registry directly (lib/core/sizes.js is pure and
// fs-free, so a browser-safe module can read it), which removes the injection,
// the memo it needed to be affordable, and the "a theme that OVERRODE a size
// would be invisible here" caveat that came with parsing only the base sheet.
// See engineering/decisions/2026-08-16-size-registry-ownership.md.

/**
 * Build the `{ us, world }` map vocabulary lint-core's region rule consumes:
 * `valid` is every normalized name/code/alias/group the basemap resolves;
 * `names` is the canonical display labels (countries/states + group labels) the
 * "did you mean" suggests from. Pure data from the baked basemaps.
 */
function buildMapVocab() {
  const out = {};
  for (const [which, bm] of Object.entries(MAP_BASEMAPS)) {
    const valid = new Set();
    const names = [];
    for (const [id, r] of Object.entries(bm.regions)) {
      valid.add(normMapName(id));
      valid.add(normMapName(r.name));
      names.push(r.name);
    }
    for (const a of Object.keys(bm.aliases || {})) valid.add(normMapName(a));
    for (const [slug, g] of Object.entries(bm.groups || {})) {
      valid.add(normMapName(slug));
      valid.add(normMapName(g.label));
      for (const a of g.aliases || []) valid.add(normMapName(a));
      names.push(g.label);
    }
    out[which] = { valid, names };
  }
  return out;
}

/**
 * Build the recognized-token vocabulary from the live manifests: every component
 * name, and the union of every component's effective variants plus the
 * universal / semi-universal / base modifier vocabularies. Pass an explicit
 * `manifests` array to lint against a fixed catalog (tests). Returns
 * `{ names: Set, modifiers: Set, universalModifiers: Set, mapRegions,
 * finishNames }` — a superset of the `{ names, modifiers }` shape lintTextWith
 * consumes.
 */
function buildVocab(manifests) {
  const ms = manifests || loadAll();
  const names = new Set(ms.map((m) => m.name));
  // The universals: modifiers any component accepts (base aliases + semi-
  // universals + the universal-variant decorations). Tracked on their own so the
  // editor's autocomplete can offer a component's own variants first and
  // universals after; `modifiers` stays the full union the linter validates.
  // Universals include multi-token decoration strings ('tint-corner at-tl');
  // split so each fragment registers.
  // One registry now: MODIFIER_GROUPS (lib/components/index.js) places every one of
  // these tokens in a group, and the flat union is what the linter accepts.
  const universalModifiers = new Set(UNIVERSAL_MODIFIER_TOKENS);
  const modifiers = new Set(universalModifiers);
  for (const m of ms) for (const v of effectiveVariants(m)) for (const t of v.split(/\s+/)) modifiers.add(t);
  // Family (scoped) modifiers — accepted by the linter everywhere; the
  // autocomplete scopes them per component via the catalog's `familyModifiers`.
  for (const t of FAMILY_MODIFIER_TOKENS) modifiers.add(t);
  // The `image-card:` register's classes, including the 5% backing levels (`image-card-65`) that the
  // manifest deliberately does not declare one by one (tools/check-ownership.js VARIANT_DECL_IGNORE).
  for (const t of IMAGE_CARD_REGISTER.TOKENS) modifiers.add(t);
  // The compound align classes (`align-bottom-right`, `align-left-top`), which the engine splits in two
  // (lib/core/align-words.js `expandAlignClasses`): listed here so lint-core needs no rule of its own.
  for (const v of ALIGN_VERTICAL) for (const h of ALIGN_HORIZONTAL) modifiers.add(`align-${v}-${h}`).add(`align-${h}-${v}`);
  // The `cover-layout:` register's classes (`cover-light`, and `cover-inverse`, the per-slide opt-out of a
  // deck-wide `cover-layout: light`). They paint only on title and closing (lib/core/resolve-cover-layout.js).
  for (const t of COVER_REGISTER.TOKENS) modifiers.add(t);
  // Content-capacity contract — name → { axis, min, sweet, soft, hard,
  // escalateTo, note } for the layouts that declare it. Plain data (no Sets),
  // so it serializes straight through to the browser handoff. Feeds the
  // capacity lint rule. See engineering/decisions/2026-06-17-content-capacity-contract.md.
  //
  // PER-FAMILY counts ride along under `families`. The same component holds a
  // very different number in each box — cards-grid measures a ceiling of 6 at
  // wide and 3 at tall — so a single flat number cannot be right for all four,
  // and enforcing one meant a portrait deck was linted against a landscape
  // budget. `adapt.capacity.<family>` already carried the finer numbers; nothing
  // read them until now (#1218 follow-up). The flat block stays as the fallback
  // and keeps axis / min / escalateTo / note, which are family-independent.
  const capacity = {};
  for (const m of ms) {
    const families = m.adapt?.capacity;
    const hasFamilies = families && FAMILY_NAMES.some((f) => families[f]);
    // A component may declare EITHER form. Gating on the flat block alone skipped
    // kpi, list, matrix-2x2 and split-compare — which declare only the per-family
    // one — so their numbers stayed unread by the very change meant to read them.
    if (!m.capacity && !hasFamilies) continue;
    const flat = m.capacity || { axis: families?.axis };
    // Carry ONLY the four family keys. `adapt.capacity` also holds prose fields
    // (`axis`, and `axisRetired` — ~750 chars of internal rationale on
    // matrix-2x2 and split-compare), and a blanket copy shipped all of it into
    // every browser lint vocab AND made those two components look like they
    // declared a budget, which changed the capacity loop's control flow.
    capacity[m.name] = hasFamilies
      ? { ...flat, families: Object.fromEntries(
          FAMILY_NAMES.filter((f) => families[f]).map((f) => [f, families[f]])) }
      : flat;
  }
  // The GROUP STRUCTURE of the universals (mood/decoration/typography/chrome/state/
  // tone) + the mutually-exclusive axes — carried through so the Studio drawer can
  // render grouped, single-select controls from the SAME generated vocabulary the
  // linter uses, never a hand-list that would drift (HARD RULE #7/#15). Plain data,
  // so it serializes straight to the browser handoff.
  const universalGroups = Object.fromEntries(Object.entries(UNIVERSAL_GROUPS).map(([k, g]) => [k, [...g]]));
  const exclusiveAxes = Object.fromEntries(Object.entries(EXCLUSIVE_AXES).map(([k, g]) => [k, [...g]]));
  // Register axes are one-word-per-axis too: two color words (or two finish strengths)
  // on one slide fight in CSS and the later rule wins silently. They stay out of
  // EXCLUSIVE_AXES, which also drives the Studio drawer and must hold universal variants
  // only (exclusive-axes.test.js); the lint rule just needs them in its vocabulary.
  exclusiveAxes['card-tag color'] = [...CARD_TAG_COLOR_TOKENS];
  exclusiveAxes['card-tag size'] = [...CARD_TAG_SIZE_TOKENS];
  exclusiveAxes['card-tag placement'] = [...CARD_TAG_PLACEMENT_TOKENS];
  exclusiveAxes['card-tag alignment'] = [...CARD_TAG_ALIGN_TOKENS];
  for (const r of AXIS_REGISTERS) for (const a of r.AXES) exclusiveAxes[`${r.key} ${a.axis}`] = [...a.tokens];
  // Every axis, placement included: the card's classes are its own (`image-card-top-right`), so two
  // placements on one slide are a real conflict, not a card placement beside a tint's `at-*`.
  for (const a of IMAGE_CARD_REGISTER.AXES) exclusiveAxes[`image-card ${a.axis}`] = [...a.tokens];
  for (const a of COVER_REGISTER.AXES) exclusiveAxes[`cover ${a.axis}`] = [...a.tokens];
  exclusiveAxes['finish strength'] = [...FINISH_STRENGTH_TOKENS];
  exclusiveAxes['finish mask'] = [...FINISH_MASK_TOKENS];
  // Per-component claim opt-outs (name → the excluded claim tokens, e.g.
  // ['claim-bleed']). A prose-dense/table layout excludes `claim-bleed` because
  // content run to the true edge gets cropped; the lint warns if it's used
  // anyway (the guard rail — 2026-07-03 claim decision §8). Plain data so it
  // serializes to the browser handoff.
  const claimExcludes = {};
  for (const m of ms) {
    // Semi-universal claim entries only: the widened `excludes` (groups, any universal
    // token) drives completion, and a matching lint rule is a separate change.
    const cl = (Array.isArray(m.excludes) ? m.excludes : []).filter((e) => e.startsWith('claim-') && SEMI_UNIVERSAL_VARIANTS.includes(e));
    if (cl.length) claimExcludes[m.name] = cl;
  }
  const { paneSpec, paneBudget } = paneVocab(ms);
  const stampShapes = { boardroom: [...STAMP_SHAPES.boardroom], range: [...STAMP_SHAPES.range] };
  // No `sizes` entry: the registered canvases are no longer injected through the
  // vocab. lint-core imports lib/core/sizes.js directly — the renderer's own
  // table, in both Node and the browser (HARD RULE #1 without the handoff).
  // The slot contract, packed (lib/authoring/slot-contract.generated.js): the `slot-contract`,
  // `variant-inert` and `foreign-variant` rules read it from here, in every caller.
  const slotContract = require('./slot-contract.generated.js');
  return { slotContract, names, modifiers, universalModifiers, capacity, paneSpec, paneBudget, claimExcludes, mapRegions: buildMapVocab(), finishNames: [...FINISH_NAMES], finishAxisNames: [...FINISH_AXIS_NAMES], finishWords: [...FINISH_NAMES, ...FINISH_AXIS_NAMES], finishAxes: { name: [...FINISH_NAMES], strength: [...FINISH_STRENGTH_NAMES], mask: [...FINISH_MASK_NAMES] }, drawingNames: [...DRAWING_NAMES], colorModeNames: [...COLOR_MODE_NAMES], splitNames: [...SPLIT_NAMES], claimNames: [...CLAIM_NAMES], universalGroups, modifierGroups: MODIFIER_GROUPS.map((g) => ({ ...g })), semiUniversalVariants: [...SEMI_UNIVERSAL_VARIANTS], exclusiveAxes, stampShapes, statusShapes: [...STATUS_SHAPE_TOKENS], stampShapeNames: [...STAMP_SHAPE_NAMES], statusShapeNames: [...STATUS_SHAPE_NAMES], spectrumNames: [...SPECTRUM_REGISTER.NAMES], spectrumAxes: registerAxes(SPECTRUM_REGISTER), cardSpectrumNames: [...CARD_SPECTRUM_REGISTER.NAMES], cardSpectrumAxes: registerAxes(CARD_SPECTRUM_REGISTER), trimSpectrumNames: [...TRIM_SPECTRUM_REGISTER.NAMES], trimSpectrumAxes: registerAxes(TRIM_SPECTRUM_REGISTER), spectrumAxisClasses: SPECTRUM_AXIS_CLASSES, headingRuleNames: [...HEADING_RULE_NAMES], eyebrowNames: [...EYEBROW_NAMES], inlineCodeNames: [...INLINE_CODE_NAMES], headlineAlignNames: [...HEADLINE_ALIGN_NAMES], cardLiftNames: [...CARD_LIFT_NAMES], venueNames: [...VENUE_NAMES], typographyNames: [...TYPOGRAPHY_NAMES], chartFinishNames: [...CHART_FINISH_WORDS], colorIntensityNames: [...COLOR_INTENSITIES], chartFinishAxes: { finish: [...CHART_FINISH_NAMES], intensity: [...COLOR_INTENSITIES], source: [...CHART_FINISH_SOURCES] }, themeNames: [...THEME_NAMES], cardTagNames: [...CARD_TAG_NAMES], logoNames: [...LOGO_REGISTER.NAMES], logoAxes: Object.fromEntries(LOGO_REGISTER.AXES.map((a) => [a.axis, [...a.names]])), progressTrackNames: [...PROGRESS_TRACK_REGISTER.NAMES], progressTrackAxes: Object.fromEntries(PROGRESS_TRACK_REGISTER.AXES.map((a) => [a.axis, [...a.names]])), agendaNames: [...AGENDA_REGISTER.NAMES], agendaAxes: Object.fromEntries(AGENDA_REGISTER.AXES.map((a) => [a.axis, [...a.names]])), imageCardNames: [...IMAGE_CARD_REGISTER.NAMES], imageCardAxes: Object.fromEntries(IMAGE_CARD_REGISTER.AXES.map((a) => [a.axis, [...a.names]])), coverLayoutNames: [...COVER_REGISTER.NAMES], coverLayoutAxes: Object.fromEntries(COVER_REGISTER.AXES.map((a) => [a.axis, [...a.names]])), cardTagAxes: Object.fromEntries(Object.entries(CARD_TAG_AXES).map(([k, v]) => [k, [...v]])), pluginRegisters: PLUGIN_AXIS_REGISTERS.map((r) => ({ key: r.key, names: [...r.NAMES], axes: Object.fromEntries(r.AXES.map((a) => [a.axis, [...a.names]])) })), slideCornersNames: [...SLIDE_CORNERS_NAMES], fitNames: [...FIT_NAMES], paceNames: [...core.PACE_NAMES], deliveryNames: [...core.DELIVERY_NAMES], paletteNames: [...paletteNames()], pluginNames: [...PLUGIN_NAMES], alignNames: [...ALIGN_VERTICAL, ...ALIGN_HORIZONTAL], alignAxes: { 'up-and-down': [...ALIGN_VERTICAL], 'side-to-side': [...ALIGN_HORIZONTAL] } };
}

/**
 * Lint deck source. `opts.vocab` (a `{ names, modifiers }` built by buildVocab)
 * or `opts.manifests` (a fixed catalog) override the default live-manifest vocab.
 */
function lintText(source, opts = {}) {
  const vocab = opts.vocab || buildVocab(opts.manifests);
  return [...core.lintTextWith(source, vocab), ...findBareRowPills(source)];
}

module.exports = {
  lintText,
  buildVocab,
  buildMapVocab,
  isKnownModifier: core.isKnownModifier,
  MODIFIER_PREFIXES: core.MODIFIER_PREFIXES,
  BASE_MODIFIERS,
  FRAME_MODIFIERS,
};
