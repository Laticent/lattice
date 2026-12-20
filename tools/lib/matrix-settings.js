/**
 * matrix-settings — what each deck setting can do to a component's GEOMETRY, as data, for the
 * component matrix (`tools/conformance-render.js --plan | --settings | --profiles`).
 *
 * Design: engineering/decisions/2026-11-29-check-the-seam.md §3 (the 20 axes), §5 (the matrix),
 * §6 C1, §7 (profiles: option A). This file is FENCED (tools/lib/fence.js): a session that edits a
 * class here to make a cell disappear is laundering a miss, so the owner's line is required.
 *
 * EVERY CLASS IS A CLAIM, AND A CLAIM IS PROVED BY RENDERING. `--settings` renders every value of
 * every key here alone on the 340 reference cells and compares each cell's geometry with the
 * reference render (`GEOMETRY_PAGE`, `compareGeometry`). A value whose render contradicts its
 * class is a finding, never silently re-classed. The verdicts and the components each value
 * reaches are written to `test/conformance/matrix-reach.json`, which prunes the profiles.
 *
 * The classes:
 *   reference     the matrix's own axes: `palette` (indaco, plus a11y-base as the second reference
 *                 palette, §3 "Not moved") and `size` (the four size families).
 *   legibility    paint only. The render must leave every cell's geometry unchanged; contrast is
 *                 the palette sweep's and the seam gate's job.
 *   adds-room     each value only adds room (bigger type, a taller tag, an extra line). The render
 *                 may grow boxes but must move no slot. `worst` joins the max-room profile.
 *   slot-moving   the value moves a slot (alignment, a placement). Runs on BOTH the reference and
 *                 max-room profiles, pruned to the components it reaches.
 *   non-monotone  no single value is worst (widest type is not tallest type; a different face).
 *                 Runs on both profiles like a slot mover.
 *   deck-level    acts across slides (page count, an added slide): one-slide cells never exercise
 *                 it. The deck corpus keeps it (§6 C4, "invariants-only corpus").
 *   bundle        a named bundle of other keys (`preset`): covered by its parts.
 *   needs-content does nothing without content the cells do not carry (a `logo:` path).
 *   non-visual    speech, motion or export only: the static render must not change at all.
 *
 * `values` overrides the key's class for one value or one axis (an axis lists its names). The
 * vocabulary itself is never copied here: it is read from the lint vocab and the plugin registry,
 * so a new value with no class fails `classifyAll` (test/unit/tools/component-matrix.test.js).
 */

/** @typedef {'reference'|'legibility'|'adds-room'|'slot-moving'|'non-monotone'|'deck-level'|'bundle'|'needs-content'|'non-visual'} SettingClass */

/** The two reference themes and the reference size per family (lib/adaptive families). */
const REFERENCE_THEMES = Object.freeze(['indaco', 'a11y-base']);
const SIZE_FAMILIES = Object.freeze({ wide: '16:9', square: 'square', tall: 'portrait', strip: 'mobile' });

/**
 * key → { class, why, worst?, values? }. `values` maps a value (or an axis name of an axis-kind
 * key, written `axis:<name>`) to its own class. Keys with `kind` text, map, list, flag, css,
 * path, directive, marp or retired are not visual registers and are not listed: `classifyAll`
 * reports them as `not-a-register`.
 * @type {Readonly<Record<string, {class: SettingClass, why: string, worst?: string, values?: Record<string, SettingClass>}>>}
 */
const SETTINGS = Object.freeze({
  palette: { class: 'reference', why: 'palette-blind layouts; indaco and a11y-base are the reference themes, the sweep scores all 33 for contrast' },
  size: { class: 'reference', why: 'the size family is a matrix axis: one deck per profile × family' },
  venue: { class: 'adds-room', worst: 'hall', why: 'hall sets 1.5× type (labels about 1.95×); each venue only scales type up' },
  typography: { class: 'non-monotone', why: 'classic is widest, condensed tallest (recorded metrics): no one set is worst' },
  drawing: { class: 'non-monotone', why: 'sketch swaps the faces (Caveat, Shantell Sans), whose metrics differ from the clean set' },
  'card-tag': {
    class: 'adds-room', worst: 'large band', why: 'a larger tag or a band only adds room',
    values: { 'axis:color': 'legibility', 'axis:placement': 'slot-moving', 'axis:align': 'slot-moving' },
  },
  'card-lift': { class: 'adds-room', worst: 'on', why: 'a shadow and a lift offset; may claim room' },
  eyebrow: { class: 'adds-room', worst: 'arrow', why: 'a decoration beside the kicker only adds width or a line' },
  'heading-rule': { class: 'adds-room', worst: 'short', why: 'an underline under the heading only adds room' },
  'image-card': {
    class: 'adds-room', worst: 'lg', why: 'a larger text card on a photo only adds room',
    values: { 'axis:placement': 'slot-moving', 'axis:shape': 'slot-moving', 'axis:backing': 'legibility', 'axis:ink': 'legibility' },
  },
  'inline-code': { class: 'adds-room', worst: 'rich', why: 'rich pills pad inline code; literal does not' },
  'progress-track': { class: 'adds-room', worst: 'center', why: 'the section rail claims room at the center placement' },
  agenda: { class: 'adds-room', worst: 'pages', why: 'page numbers add a column to the agenda' },
  align: { class: 'slot-moving', why: 'moves the content block up and down or side to side' },
  'headline-align': { class: 'slot-moving', why: 'moves the framing text left, center or right' },
  'cover-layout': {
    class: 'slot-moving', why: 'a composition rearranges the cover (stage, poster, masthead …)',
    values: { 'axis:surface': 'legibility' },
  },
  claim: { class: 'slot-moving', why: 'the claim register reframes the insight claim (framed, quiet, hero, bleed)' },
  fit: { class: 'deck-level', why: 'what the engine may do across pages to fit (report, heal, trim, pack)' },
  split: { class: 'deck-level', why: 'how a deck divides into slides' },
  glossary: { class: 'deck-level', why: 'adds a glossary slide built from the whole deck' },
  preset: { class: 'bundle', why: 'a bundle of other registers (brand, editorial …): covered by its parts' },
  logo: { class: 'needs-content', why: 'styles the `logo:` mark, which the cells do not carry' },
  'chart-finish': { class: 'legibility', why: 'how charts spend color; one known geometry leak (pigment kanban hairline)' },
  'color-intensity': { class: 'legibility', why: 'muted or vivid chart color' },
  'color-mode': { class: 'legibility', why: 'light and dark are legibility only (§3)' },
  finish: { class: 'legibility', why: 'a finish paints an absolute .backdrop (§3)' },
  backdrop: { class: 'legibility', why: 'restrains the finish\'s backdrop' },
  spectrum: { class: 'legibility', why: 'a stripe on the slide edge' },
  'card-spectrum': { class: 'legibility', why: 'a stripe on each card' },
  'trim-spectrum': { class: 'legibility', why: 'an accent on the structure' },
  'stamp-shape': { class: 'legibility', why: 'the marker shape (§3: legibility-only axis)' },
  'status-shape': { class: 'legibility', why: 'the status-marker shape' },
  'slide-corners': { class: 'legibility', why: 'square or rounded slide corners' },
  motion: { class: 'non-visual', why: 'motion plays in the player; the static render is unchanged' },
  'motion-style': { class: 'non-visual', why: 'motion only' },
  'motion-speed': { class: 'non-visual', why: 'motion only' },
  'player-motion': { class: 'non-visual', why: 'player only' },
  pace: { class: 'non-visual', why: 'narration pace' },
  delivery: { class: 'non-visual', why: 'narration gestures' },
  // The plugin registers (lib/plugins/registers.generated.js), one key per register.
  avatar: { class: 'legibility', why: 'the avatar shape', values: { 'axis:frame': 'adds-room' } },
  callout: { class: 'adds-room', worst: 'on', why: 'chart callouts add labels' },
  icon: { class: 'legibility', why: 'icon look and corners', values: { 'axis:frame': 'adds-room', 'axis:draw': 'non-monotone' } },
  image: {
    class: 'legibility', why: 'image finish and tone are paint',
    values: { 'axis:size': 'adds-room', 'axis:frame': 'non-monotone' },
  },
  spark: { class: 'legibility', why: 'spark look and corners', values: { 'axis:frame': 'adds-room' } },
  video: {
    class: 'legibility', why: 'video finish and tone are paint',
    values: { 'axis:size': 'adds-room', 'axis:frame': 'non-monotone' },
  },
});

/** The worst value of each plugin register that adds room, for max-room (the axis word, by register). */
const PLUGIN_WORST = Object.freeze({ avatar: 'framed', icon: 'framed', image: 'lg', spark: 'framed', video: 'lg' });

/**
 * The vocabulary: every register and axis key with its values (and axes where it has them), read
 * from the lint vocab (lib/authoring/lint.js) and the plugin registry. Pure apart from the reads.
 * @returns {{key: string, kind: string, values: string[], axes: Record<string, string[]>|null, plugin: string|null}[]}
 */
function vocabulary() {
  const { DECK_SETTINGS, settingValues } = require('../../lib/core/deck-settings.js');
  const { buildVocab } = require('../../lib/authoring/lint.js');
  const { loadAll } = require('../../lib/components');
  const { PLUGIN_REGISTERS } = require('../../lib/plugins/registers.generated.js');
  const vocab = buildVocab(loadAll());
  const axesOf = (key) => {
    const camel = key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    return vocab[`${camel}Axes`] || null;
  };
  const out = [];
  for (const r of DECK_SETTINGS) {
    if (r.kind !== 'register' && r.kind !== 'axis') continue;
    out.push({ key: r.key, kind: r.kind, values: [...(settingValues(r, vocab) || [])], axes: axesOf(r.key), plugin: null });
  }
  for (const r of PLUGIN_REGISTERS) {
    const axes = Object.fromEntries(r.axes.map((a) => [a.axis, [...a.names]]));
    out.push({ key: r.key, kind: 'axis', values: r.axes.flatMap((a) => a.names), axes, plugin: r.plugin });
  }
  return out;
}

/** The axis a value belongs to, or null. */
function axisOf(entry, value) {
  for (const [axis, names] of Object.entries(entry.axes || {})) if (names.includes(value)) return axis;
  return null;
}

/**
 * The class of one value: its own override, then its axis's, then the key's.
 * @returns {SettingClass|null} null when the key is not classified
 */
function classOf(entry, value) {
  const row = SETTINGS[entry.key];
  if (!row) return null;
  const axis = axisOf(entry, value);
  return row.values?.[value] || (axis && row.values?.[`axis:${axis}`]) || row.class;
}

/**
 * True when `value` is what the reference already renders: one of the words of the setting's
 * documented default (`ledger pages`, `hd`), or, for a plugin register, the first name of an axis
 * (the registry lists each axis's default first). A default written as prose ("each component
 * decides", "the component's own") names no value, so every value of that key runs.
 */
function isDefault(entry, value) {
  if (entry.plugin) return Object.values(entry.axes || {}).some((names) => names[0] === value);
  const { deckSetting } = require('../../lib/core/deck-settings.js');
  return String(deckSetting(entry.key)?.default || '').split(/\s+/).includes(value);
}

/**
 * Every value of every register, classified. `unclassified` lists keys with no row here (a new
 * register must be classified before the matrix runs); `stale` lists rows no register has.
 */
function classifyAll() {
  const vocab = vocabulary();
  const rows = [];
  const unclassified = [];
  for (const e of vocab) {
    if (!SETTINGS[e.key]) { unclassified.push(e.key); continue; }
    for (const v of e.values) rows.push({ key: e.key, value: v, axis: axisOf(e, v), class: classOf(e, v), isDefault: isDefault(e, v), plugin: e.plugin });
  }
  const keys = new Set(vocab.map((e) => e.key));
  const stale = Object.keys(SETTINGS).filter((k) => !keys.has(k));
  return { rows, unclassified, stale };
}

/** The max-room front matter: every adds-room key at its worst (§5), hall venue, the widest type (classic, the default). */
function maxRoom() {
  const fm = {};
  for (const [key, row] of Object.entries(SETTINGS)) if (row.class === 'adds-room' && row.worst) fm[key] = row.worst;
  for (const [key, word] of Object.entries(PLUGIN_WORST)) fm[key] = fm[key] ? `${fm[key]} ${word}` : word;
  return fm;
}

/** The values that run on both bases (§6 C1): every slot-moving or non-monotone value that is not a default. */
function movers() {
  return classifyAll().rows.filter((r) => (r.class === 'slot-moving' || r.class === 'non-monotone') && !r.isDefault);
}

/**
 * Profile A (§7): the reference, the second reference theme, max-room, and every mover on both
 * bases. Front matter is a plain {key: value}; a mover on max-room joins its own key's worst
 * words when the key is already there (`card-tag: large band corner`).
 * @returns {{id: string, base: 'reference'|'max-room', fm: Record<string, string>, mover: {key: string, value: string}|null}[]}
 */
function profiles() {
  const room = maxRoom();
  const out = [
    { id: 'reference', base: 'reference', fm: {}, mover: null },
    { id: 'reference-a11y', base: 'reference', fm: { palette: 'a11y-base' }, mover: null },
    { id: 'max-room', base: 'max-room', fm: room, mover: null },
  ];
  const vocab = new Map(vocabulary().map((e) => [e.key, e]));
  for (const m of movers()) {
    out.push({ id: `reference+${m.key}=${m.value}`, base: 'reference', fm: { [m.key]: m.value }, mover: m });
    const words = (room[m.key] || '').split(/\s+/).filter(Boolean);
    // A mover max-room already carries (`card-tag: large band`) is max-room itself: not a second profile.
    if (words.includes(m.value)) continue;
    // One word per axis: the mover REPLACES max-room's word on its own axis (`card-tag: large corner`,
    // not `large band corner`, where lint says the second placement is ignored).
    const entry = vocab.get(m.key);
    const kept = m.axis ? words.filter((w) => axisOf(entry, w) !== m.axis) : [];
    out.push({ id: `max-room+${m.key}=${m.value}`, base: 'max-room', fm: { ...room, [m.key]: [...kept, m.value].join(' ') }, mover: m });
  }
  return out;
}

module.exports = { SETTINGS, PLUGIN_WORST, REFERENCE_THEMES, SIZE_FAMILIES, vocabulary, classOf, classifyAll, maxRoom, movers, profiles };
