/**
 * legend.js — the legend MODEL and its Segno reader.
 *
 * Design: engineering/decisions/2026-10-19-universal-legend.md. One model replaces the eleven key and
 * label implementations the charts grew one at a time:
 *
 *   legend = { entries: label[], layout: key | anchored | along-path }
 *   label  = { text, key?, detail?, mark?, plate?, size?, color?, for? }
 *
 * TEXT IS THE ONLY REQUIRED SLOT. A bare label is text with no mark and no plate, and that is the
 * default (§ 4 rule 1). The plate IS the pill (rule 2): it takes the pill's shape words, color slots
 * and stylesheet, so a plate in a key paints exactly as `{LIVE, tag, c4}` does in prose.
 *
 * WHERE THE PARTS LIVE. This file is pure and component-agnostic, so it lives in lib/core and every
 * component can import it. It holds the reader. The HTML key is lib/core/legend-key.js (what a
 * component's own key needs) and lib/core/legend-html.js (the legend's own classes); the mark slot
 * is lib/core/legend-mark.js. They are split so the preview runtime bundles only what its callers
 * use. The SVG emitter needs the chart family's label kernel, and lib/core may not import a
 * component (.dependency-cruiser.cjs `core-no-component-imports`), so it sits beside that kernel in
 * lib/plugins/chart-family/shared/legend-svg.js. The plugin shell (manifest, docs, fixtures,
 * stylesheet) is lib/plugins/legend/.
 *
 * TWO PLUGINS, ONE MODEL (engineering/decisions/2026-10-20-callout-placement.md § 2). The owner split
 * callouts from the key: `@callout{…}` is a note pinned to a mark (always `anchored`), and `@legend{…}`
 * is the key (always a key, or `along-path`: a `for=` target or an `anchored` word pins nothing). Both
 * read through this file.
 *
 * READING (§ 5). A legend is written `@legend{…}`, a callout `@callout{…}`. Its entries are records read through two Segno
 * slots in lib/core/segno-slots.js, tried in order: `legend-entry` (text, then pill words, then
 * named `detail=`, `mark=`, `for=`), and on a refusal `legend-keyed` (key, text). A Segno list holds
 * one type and a legend's list holds both shapes, so the entries are read one at a time off the
 * parsed tree rather than through a list parameter.
 *
 * Pure: no DOM, no fs. Both render paths, the narrator and the linter share it (HARD RULE #1).
 */

const { switchOn } = require('./switches');
const { parse: segnoParse } = require('@laticent/segno/read');
const { MAX_ANCHORED, targetText } = require('./legend-limits');
const { coreSlot, CORE } = require('./segno-slots.js');
const { PLUGIN_AXIS_REGISTERS } = require('./axis-registers.js');

const LAYOUTS = Object.freeze(['key', 'anchored', 'along-path']);
/** Where a callout's notes sit: under the figure (the default) or beside it. */
const SIDES = Object.freeze(['under', 'beside']);

/**
 * The slide classes that read a `@callout{…}` (or `@legend{…}`) paragraph today: the charts that adopted
 * `lib/plugins/chart-family/shared/callout-layer.js`. The linter warns on one anywhere else, because there
 * it renders as code, and the narrator skips the line only for these. It was a hand list when the heatmap
 * was the one reader and it stays one now there are many: `test/unit/components/chart-callouts.test.js`
 * pins that every name here has a kernel that imports the layer, and that every kernel that imports it is
 * named here, so the list cannot drift from the code that reads it. A manifest field the build collects (the
 * way `labelSet` was) is the next step if the list outgrows a test.
 */
const CALLOUT_READERS = Object.freeze(['heatmap', 'bar', 'stacked-bar', 'line', 'histogram', 'ep-curve', 'waterfall', 'bullet', 'scatter', 'slope', 'tower', 'piechart', 'funnel', 'map', 'quadrant', 'radar', 'gantt', 'hub-spoke', 'journey', 'risk-matrix', 'flowchart', 'state-chart']);

/** Every bare word the entry slot binds by type: a two-word record ending in one reads as an entry. */
const ENTRY_WORDS = new Set([
  ...CORE['legend-entry'].params.shape.values,
  ...CORE['legend-entry'].params.size.values,
  ...Array.from({ length: 12 }, (_, i) => `c${i + 1}`),
]);

const NUMBERISH = /^[-+]?\d+(?:\.\d+)?$/;

/** Which plugin a span is written for: `callout`, `legend`, or null when it is neither. */
const spanKind = (text) => /^\s*@(callout|legend)\{/.exec(text ?? '')?.[1] || null;

/** The span's text with `@callout` or `@legend` peeled off, or null when it is neither span. */
const legendBody = (text) => /^\s*@(?:callout|legend)(\{[\s\S]*)/.exec(text ?? '')?.[1].trim() ?? null;

/**
 * One entry record, read through the two slots in order.
 * @param {string} src  the record's own source, braces included
 * @returns {{ok: true, entry: object, diagnostics: object[]} | {ok: false, diagnostics: object[]}}
 */
function readEntry(src) {
  const asEntry = coreSlot('legend-entry').read(src);
  if (asEntry.ok) {
    const v = asEntry.value;
    const entry = { text: v.text };
    if (v.shape) entry.plate = v.shape;
    if (v.color) entry.color = v.color;
    if (v.size) entry.size = v.size;
    if (v.detail) entry.detail = v.detail;
    if (v.mark) entry.mark = v.mark;
    const diagnostics = ambiguity(src);
    const pair = v.row !== undefined && v.col !== undefined;
    if (pair) {
      // `row=` and `col=` name a cell by its labels; the pair is the target, as `for=` is.
      entry.for = { row: v.row, col: v.col };
      if (v.for !== undefined) diagnostics.push(diag('legend/two-targets', { text: v.text, drawn: 'pair' }));
    } else if (v.for !== undefined) {
      // A half pair beside `for=` is a slip, and `for=` is the target that can still resolve.
      entry.for = v.for;
      if (v.row !== undefined || v.col !== undefined) diagnostics.push(diag('legend/two-targets', { text: v.text, drawn: 'for' }));
    } else if (v.row !== undefined || v.col !== undefined) {
      entry.for = { row: v.row, col: v.col };
      diagnostics.push(diag('legend/half-target', { text: v.text, has: v.row === undefined ? 'col' : 'row' }));
    }
    return { ok: true, entry, diagnostics };
  }
  const asKeyed = coreSlot('legend-keyed').read(src);
  if (asKeyed.ok) {
    const v = asKeyed.value;
    const entry = { key: v.key, text: v.text };
    if (v.color) entry.color = v.color;
    if (v.detail) entry.detail = v.detail;
    return { ok: true, entry, diagnostics: [] };
  }
  // The entry slot's reason is the useful one: an author writing an entry is told what an entry takes.
  return { ok: false, diagnostics: asEntry.diagnostics.map((d) => diag('legend/entry', { reason: d.message })) };
}

/**
 * THE ONE SHAPE THAT READS WRONG SILENTLY (§ 13). `{1, lg}` meant as the keyed pair "1 → lg" reads
 * as the label "1" in size lg, with no error, because the entry slot is asked first. A number
 * followed by exactly one vocabulary word is that shape: `{Poor, c1}` is not (its text is a word),
 * so the warning stays off the form the design teaches.
 */
function ambiguity(src) {
  const p = segnoParse(src);
  if (!p.ok || p.item.value.kind !== 'record') return [];
  const items = p.item.value.items;
  if (items.length !== 2 || items.some((it) => it.name !== null || it.value.kind !== 'scalar' || it.value.quoted)) return [];
  const [a, b] = items.map((it) => it.value.text);
  if (!NUMBERISH.test(a) || !ENTRY_WORDS.has(b)) return [];
  return [diag('legend/ambiguous-pair', { src, a, b })];
}

/**
 * A diagnostic is a code and the facts it names, never prose: the words are the linter's
 * (lib/authoring/legend-messages.js). This module ships in the preview runtime, which renders a
 * legend and reports nothing, so the sentences would be bytes every page loads for no reader.
 */
function diag(code, args = {}) {
  return { code, severity: 'warning', args };
}

/**
 * Read a legend span: `@callout{{Peak, for=14}}`, `@legend{[{Poor, c1}, {Good, c3}], key}`, or the
 * same without a prefix.
 *
 * The record holds the entries — one entry record, or a list of them — and an optional layout word
 * (`key`, `anchored`, `along-path`, or `layout=…`). A `@callout` span is always `anchored`: a layout
 * word in it is reported and ignored. A `@legend` span is a key (or `along-path`): `anchored` there is
 * reported, and a `for=` target pins nothing. With no prefix and no layout word, a record whose entries
 * name a mark (`for=`) is `anchored` and any other is a `key`.
 * The result carries `kind`: the prefix the author wrote, or null for none.
 *
 * @param {string} text
 * @returns {{ok: boolean, legend: {layout: string, entries: object[]} | null, diagnostics: object[]}}
 */
function readLegend(text) {
  const kind = spanKind(text);
  const body = legendBody(text) ?? String(text ?? '').trim();
  const p = segnoParse(body);
  if (!p.ok || p.item.name !== null || p.item.tag || p.item.value.kind !== 'record') {
    return { ok: false, legend: null, diagnostics: [diag('legend/syntax', { text: String(text ?? '').trim() })] };
  }
  const entries = [];
  const diagnostics = [];
  let layout = null;
  let side = null;
  for (const it of p.item.value.items) {
    const v = it.value;
    if (it.name === 'side' || (it.name === null && v.kind === 'scalar' && !v.quoted && SIDES.includes(v.text))) {
      if (v.kind !== 'scalar' || !SIDES.includes(v.text)) diagnostics.push(diag('legend/side', { word: v.text ?? '' }));
      else if (kind !== 'callout') diagnostics.push(diag('legend/side-kind', { word: v.text }));
      else if (side && side !== v.text) diagnostics.push(diag('legend/side-twice', { first: side, word: v.text }));
      else side = v.text;
      continue;
    }
    if (it.name === 'layout' || (it.name === null && v.kind === 'scalar' && !v.quoted && LAYOUTS.includes(v.text))) {
      // In a `@callout` span a layout word is ignored below; `lint:deck` says so (lint-core.js).
      // A legend is a key: `anchored` is a callout's placement (the pre-1.0 pinned legend; lint rewrites it).
      if (LAYOUTS.includes(v.text) && !(kind === 'legend' && v.text === 'anchored')) layout = v.text;
      else diagnostics.push(diag('legend/layout', { word: v.text }));
      continue;
    }
    const records = it.name === null && v.kind === 'list' ? v.items.filter(Boolean)
      : it.name === null && v.kind === 'record' ? [v]
        : null;
    if (!records) {
      diagnostics.push(diag('legend/item', { item: body.slice(it.from, it.to) }));
      continue;
    }
    for (const r of records) {
      const read = readEntry(body.slice(r.from, r.to));
      diagnostics.push(...read.diagnostics);
      if (read.ok) entries.push(read.entry);
    }
  }
  if (!entries.length) {
    diagnostics.push(diag('legend/empty'));
    return { ok: false, legend: null, diagnostics };
  }
  const resolved = kind === 'callout' ? 'anchored'
    : layout || (kind !== 'legend' && entries.some((e) => e.for !== undefined) ? 'anchored' : 'key');
  if (resolved === 'anchored') {
    for (const e of entries) {
      if (e.for === undefined) diagnostics.push(diag('legend/no-target', { text: e.text }));
    }
  }
  return { ok: true, legend: { layout: resolved, entries, ...(side && kind === 'callout' ? { side } : {}) }, kind, diagnostics };
}

/**
 * A label's target on a GRID (a heatmap): which cell, as the row-major index the cell's `data-mark`
 * carries. The documented form is the pair `row=` / `col=`, by the labels the chart prints
 * (`{row: 'Feb 2026', col: 'M2'}`), the way pandas' `.loc` and a reader both name a cell. The
 * short forms are `for=`: the index (`for=14`), or `Row/Column` (`for=Feb 2026/M2`). `·`, the
 * separator the chart itself prints in `data-label`, is read too but not taught, because nobody
 * types it. Names compare case-insensitively with spaces collapsed. Returns -1 when it names no cell.
 * @param {string|number|{row?: string, col?: string}} target
 * @param {string[]} rows  row labels, in order
 * @param {string[]} cols  column labels, in order
 */
function gridTarget(target, rows, cols) {
  const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
  const cell = (row, col) => {
    const ri = rows.findIndex((r) => norm(r) === norm(row));
    const ci = cols.findIndex((c) => norm(c) === norm(col));
    return ri >= 0 && ci >= 0 ? ri * cols.length + ci : -1;
  };
  if (target && typeof target === 'object') {
    return target.row === undefined || target.col === undefined ? -1 : cell(target.row, target.col);
  }
  const t = String(target ?? '').trim();
  if (/^\d+$/.test(t)) {
    const i = Number(t);
    return i < rows.length * cols.length ? i : -1;
  }
  const parts = t.split(/\s*[·/]\s*/);
  return parts.length === 2 ? cell(parts[0], parts[1]) : -1;
}

/** The class a page's host writes on every slide when its plugin admission left callouts off (a Marp
 *  bundle's `pluginsOff`, lib/runtime/index.js `markExportPluginsOff`). `lat-`: the engine's own,
 *  not a switch, so a slide's `with-callout` cannot bring callouts back over the host. */
const HOST_CALLOUTS_OFF = 'lat-callouts-off';

/** The `callout:` register (the plugin's manifest declares it; lib/core/register-factory.js builds it). */
const { topLevelFrontMatterValue } = require('./front-matter-key');
const CALLOUT_REGISTER = PLUGIN_AXIS_REGISTERS.find((r) => r.key === 'callout') || null;

/**
 * Are callouts switched off for one slide? THE ONE READING every surface shares, so the render,
 * the narrator and the linter cannot disagree about a deck (the checker found three readings that
 * did): the host's switch first (`callout` among the plugins it left off, which no slide
 * overrides), then the slide's own class words (`with-callout` shows, and wins over `no-callout`, which hides;
 * a slide's word evicts the deck's stamped one), then, given the deck's front matter instead of stamped
 * classes (the narrator, the linter), its `callout:` register. The pre-split `legend:` switches are
 * not read: the owner dropped them to keep the preview runtime under its byte ceiling
 * (engineering/decisions/2026-10-20-callout-placement.md § 2).
 * @param {{tokens?: string[], frontMatter?: string, pluginsOff?: Iterable<string>|null}} o
 */
function calloutsOff({ tokens = [], frontMatter = '', pluginsOff = null } = {}) {
  // The HOST's switch, never the author's: no `with-callout` overrides it. The runtime carries it on
  // the slide as the engine-internal `HOST_CALLOUTS_OFF` class, since its chart pass has no off-list.
  if ((pluginsOff && [...pluginsOff].includes('callout')) || tokens.includes(HOST_CALLOUTS_OFF)) return true;
  // The slide's own words by the switch rule (lib/core/switches.mjs): `with-callout` beats `no-callout`,
  // then the deck's `callout:` setting is the fallback.
  const deckOff = !!(CALLOUT_REGISTER && frontMatter && CALLOUT_REGISTER.classesFromFrontMatter(frontMatter).includes('no-callout'));
  // The deck's `class:` reaches every slide, so a reader handed the front matter rather than stamped
  // classes (the narrator, the linter) adds its tokens to the slide's: a deck-wide `class: no-callout`
  // silenced the render but not the voice-over (found by the inversion pass).
  // Read the way the ENGINE reads it (`deckClassTokensFromFrontMatter`, lib/core/deck-class-register.js, through
  // `topLevelFrontMatterValue`), so a deck the render draws callouts on is never one the voice-over and the linter
  // call silent: the engine applies no YAML LIST under `class:`, and reading the list here split them (the checker on
  // PR #3234, which made a column-0 list visible to `keyGroups`; the indented list had the same split on main). The
  // register's refusals (component names, color-mode words) are not read: neither is a callout switch.
  const deckClass = frontMatter ? String(topLevelFrontMatterValue(frontMatter, 'class') || '').split(/\s+/).filter(Boolean) : [];
  const all = [...deckClass, ...tokens];
  return !switchOn('callout', all, !deckOff);
}

module.exports = {
  MAX_ANCHORED, LAYOUTS, SIDES, CALLOUT_READERS, readLegend, readEntry, legendBody, spanKind,
  gridTarget, targetText, calloutsOff, HOST_CALLOUTS_OFF,
};
