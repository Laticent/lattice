/**
 * map kernel — parsing + SVG assembly for the `map` chart-family member, the
 * one component on the `spatial` form: regions placed by real-world geography
 * (a basemap), not by a grid or axis. A value (or category) per named region,
 * authored with the same series DSL the other charts use.
 *
 * Shape:
 *   ## Heading.
 *   - California `4.2`
 *   - Texas `3.1`
 *
 * Each `<li>` is one region: lead text = the region name (case/alias-tolerant
 * — `California` / `CA` / `Calif.` all resolve), trailing inline-code = the
 * value. Names the basemap can't match are REPORTED, not dropped: they land in
 * a `data-unmatched` attribute on the figure (the gallery test asserts it) and
 * in a muted legend row, so an author sees the typo instead of a silent gap.
 *
 * Two read modes (variants):
 *   - choropleth (default) — class each named region's value into one of the nine
 *     steps of the theme's sequential ramp (`--seq-1..9`, low→high; `rampClass`).
 *     For "how much, where".
 *   - diverging (`map diverging`) — a SIGNED value around zero: each named region
 *     paints one of the nine steps of the theme's diverging ramp (`--div-1..9`,
 *     negative to positive; shared/diverging.js `divStep`, symmetric equal
 *     intervals). For "which way, and how far". A region with no row stands on
 *     the ramp's "no data" fill, `--div-empty`, under a dotted edge (see buildMap).
 *   - highlight (`map highlight`) — categorical: each named region takes a
 *     --catN slot; unnamed regions stay neutral. For "which ones". No magnitude.
 *
 * Like radar / quadrant / state-chart / funnel this is a kernel MODULE consumed
 * by the single chart-family dispatcher (lib/plugins/chart-family/shared/
 * chart-family.dispatch.js), which the registry adapter routes to all three render paths
 * (lattice.js, lib/runtime/index.js). Write once,
 * render everywhere. Palette stays in the theme: the kernel emits only a ramp STEP
 * (`data-ramp`, choropleth) or a `--region-hue` var-reference (highlight) plus
 * marker classes styled in map.styles.css — no hard-coded or computed color.
 *
 * The basemap geometry (baked, projected SVG path data keyed by region id) is
 * the one large fixed asset in the catalog. It is generated, not hand-traced —
 * see tools/build-basemap.js and map.basemap.json. It ships inline in the
 * emulator/runtime JS bundles (never in dist/lattice.css, which carries only
 * the color rules), preserving the zero-fetch contract.
 */

// Three baked basemaps (US, and the world in two projections). All are required
// (so they inline into the JS bundles — the accepted asset boundary), and the
// section's class tokens pick which one renders. `BASEMAP` stays the US default for back-compat with callers/tests
// that don't pass one.
const US_BASEMAP = require('./map.basemap.json');
const { parseValue } = require('../../../../core/chart-values.js');
const { divReach, divStep } = require('../../shared/diverging');
const WORLD_BASEMAP = require('./map.basemap.world.json');
// The Robinson file is geometry only (tools/build-basemap.js `robinsonGeometry`): one
// path per region over the Equal Earth basemap, whose names, aliases and groups it
// shares. Joined here into the same shape as WORLD_BASEMAP, field for field.
const WORLD_ROBINSON_BASEMAP = withGeometry(WORLD_BASEMAP, require('./map.basemap.world-robinson.json'));
const BASEMAP = US_BASEMAP;

function withGeometry(base, geo) {
  const regions = {};
  for (const [id, r] of Object.entries(base.regions)) regions[id] = { ...r, d: geo.regions[id] };
  return { ...base, projection: geo.projection, source: geo.source, viewBox: geo.viewBox, regions };
}

// The choropleth's classes: one per step of the theme's sequential ramp (`--seq-1..9`, THEME 1.0 §4.1), nine being
// ColorBrewer's ceiling for a classed map a reader can still tell apart.
const RAMP_STEPS = 9;
// Categorical slot cap for highlight mode — the same six-hue perceptual cap
// (Wong 2011) the rest of the chart family rotates through.
const CAT_SLOTS = 6;

// The shared SVG-native legend + spine builder — the map's key now lives inside
// the diagram <svg> (one scaling unit) instead of an HTML <ul> beside it, so it
// reads as one family with the pie/radar/quadrant. The map's swatch fills mirror
// its region fills (highlight hue / choropleth ramp). See svg-legend.js and
// engineering/decisions/2026-06-13-svg-native-legend.md.
const { fitKeyToPane } = require('../../shared/svg-legend');
const { keySvg } = require('../../shared/legend-svg-key');
const { formBox } = require('../../shared/chart-form-state');
const chartForm = require('../../shared/chart-form');
/** The shares of its HALF of the cell that a keyed map tries, largest first (see HALF THE CELL below): 100% down to 30%
 *  in 5% steps, so a map that cannot reach its half gives up as little of it as its key forces. */
const MAP_SHARES = Array.from({ length: 15 }, (_, i) => 1 - i * 0.05);
// The family's ONE aria-hidden wrapper (HARD RULE #1) — see its docblock for
// why `role="img"` does not do this by itself.
// From transform-utils, not cartesian.js: map uses nothing else of the Cartesian substrate, and loading it cost 7KB.
const { ariaHiddenMarks } = require('../../shared/transform-utils');

// Shared per-mark detail substrate (data-mark template payload + speaker-note
// fallback), generalized from the pie. See mark-detail.js and
// engineering/decisions/2026-06-20-chart-detail-reveal-family.md.
const markDetail = require('../../shared/mark-detail');
const { takeRecord, recordRow, settleLead } = require('../../../../core/chart-rows.js');
const layer = require('../../shared/callout-layer');
// Canonical depth-aware list walker (lib/core) — was a local copy.
const { parseTopLevelLis: topLevelLis } = require('@laticent/ordito');
const { spliceFirstList } = require('../../shared/transform-utils');
const { removeTags } = require('@laticent/ordito');
const { regionMarks } = require('../../shared/diverging-marks');

function stripTags(s) {
  return removeTags(s).replace(/&amp;/g, '&').trim();
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Normalize an author-supplied region name to the index key: lowercase, drop
// periods + apostrophes, collapse whitespace. "Calif." → "calif", "N.Y." →
// "ny", "  New York " → "new york".
function normName(s) {
  return String(s).toLowerCase().replace(/[.’']/g, '').replace(/\s+/g, ' ').trim();
}

// Build (and memoize) the name→id index for a basemap: region id, full name,
// and every curated alias, all normalized.
const _indexCache = new WeakMap();
function regionIndex(basemap) {
  if (_indexCache.has(basemap)) return _indexCache.get(basemap);
  const index = {};
  for (const [id, r] of Object.entries(basemap.regions)) {
    index[normName(id)] = id;
    index[normName(r.name)] = id;
  }
  for (const [alias, id] of Object.entries(basemap.aliases || {})) {
    index[normName(alias)] = id;
  }
  _indexCache.set(basemap, index);
  return index;
}

// Build (and memoize) the name→group-slug index: a group is a "fat alias" that
// expands to a SET of region ids (continents, UN subregions, dated blocs). Its
// label and curated aliases all resolve to the slug. US has no groups, so this
// is empty there and the kernel behaves exactly as before.
const _groupCache = new WeakMap();
function groupIndex(basemap) {
  if (_groupCache.has(basemap)) return _groupCache.get(basemap);
  const index = {};
  for (const [slug, g] of Object.entries(basemap.groups || {})) {
    index[normName(slug)] = slug;
    index[normName(g.label)] = slug;
    for (const a of g.aliases || []) index[normName(a)] = slug;
  }
  _groupCache.set(basemap, index);
  return index;
}

/**
 * Pick the read mode. THE DATA DECIDES: a list whose every value is a number is a MAGNITUDE and reads as a
 * choropleth (one hue, low to high); a list with a text label, or with no values at all, is a SET and reads as
 * categories (each region its category solid). An author never has to name it. The `highlight` class still forces
 * categories, for the rare set whose labels happen to be numbers (`Tier 1` written `1`). Called without a model, it
 * keeps the old class-only answer for callers that have no rows yet.
 */
function pickVariant(classTokens, model) {
  if (Array.isArray(classTokens) && classTokens.includes('highlight')) return 'highlight';
  // `diverging` is the author's word that the numbers are SIGNED around zero; it asks for a magnitude, so a list
  // with a text label still reads as a set (the data decides first, as below).
  const signed = Array.isArray(classTokens) && classTokens.includes('diverging');
  if (!model) return signed ? 'diverging' : 'choropleth';
  const values = model.matched.map((r) => String(r.valueRaw || '').trim());
  const allNumbers = values.length > 0 && values.every((v) => v !== '' && Number.isFinite(parseValue(v)));
  if (!allNumbers) return 'highlight';
  return signed ? 'diverging' : 'choropleth';
}

/**
 * Resolve which basemap a section's class tokens select. Two axes:
 *   - basemap : `us` / `usa` → US states; otherwise the WORLD countries map
 *               (the default — bare `map` is a world map). `world` is accepted
 *               as the explicit, symmetric form of the default.
 *   - projection (world only) : `robinson` swaps in the Robinson variant;
 *               otherwise Equal Earth (the area-preserving default).
 * `us` wins over `world`/`robinson` if both are present (robinson is world-only,
 * a no-op on the US map). Forward-compatible — a new basemap is one more token
 * + one more required JSON.
 */
function pickBasemap(classTokens) {
  if (Array.isArray(classTokens) && (classTokens.includes('us') || classTokens.includes('usa'))) {
    return US_BASEMAP;
  }
  return Array.isArray(classTokens) && classTokens.includes('robinson')
    ? WORLD_ROBINSON_BASEMAP
    : WORLD_BASEMAP;
}

/**
 * Parse the region list into a model. Returns null only when there is nothing
 * to draw (no list items) — an all-unmatched list still returns a model so the
 * basemap renders and the unmatched names are reported.
 */
function parseMap(ulInner, basemap = BASEMAP) {
  const rIndex = regionIndex(basemap);
  const gIndex = groupIndex(basemap);
  const rows = topLevelLis(ulInner).map((item) => {
    // Split an optional nested detail sublist off the row BEFORE reading the
    // name/value pill — it's the present-mode popover payload (see mark-detail.js).
    const { lead: rawLead, detail } = markDetail.splitDetail(item);
    const lead = rawLead.replace(/<\/?p>/g, '').trim();
    // A row written as one `{…}` record is read through the row schema (chart-rows.js `takeRecord`), the reader the narrator uses;
    // an old-form row reads its trailing span as it always did (phase 4 deletes that branch).
    const read = recordRow('map', takeRecord('map', lead));
    const settled = read ? lead : settleLead('map', lead);
    const m = read ? [null, read.leadStripped, read.pills[0]] : settled.match(/^([\s\S]*?)\s*<code>([^<]+)<\/code>\s*$/);
    const name = stripTags(m ? m[1] : settled);
    const valueRaw = m ? m[2].trim() : '';
    // The one number reader every chart shares (lib/core/chart-values.js, Segno phase 2).
    // Stripping every comma read `1,25M` as 125 and dropped the magnitude of `12k`.
    const n = parseValue(valueRaw);
    const num = Number.isFinite(n) ? n : 0;
    // Resolve to a single region first, then a group (a "fat alias" → a set of
    // region ids). Names that are neither are unmatched.
    const key = normName(name);
    const regionId = rIndex[key] || null;
    const slug = !regionId ? (gIndex[key] || null) : null;
    let kind = 'unmatched', ids = [];
    if (regionId) { kind = 'region'; ids = [regionId]; }
    else if (slug) { kind = 'group'; ids = (basemap.groups[slug].members || []).filter((id) => basemap.regions[id]); }
    return { name, valueRaw, num, kind, ids, slug, detail };
  }).filter((r) => r.name || r.valueRaw);
  if (rows.length === 0) return null;

  const unmatched = rows.filter((r) => r.kind === 'unmatched');
  // Keep one legend entry per authored item, in authored order (highlight slot
  // assignment depends on it). A repeated SINGLE region collapses (last value
  // wins) — the long-standing behavior; groups are always distinct entries.
  const ordered = [];
  for (const r of rows) {
    if (r.kind === 'unmatched') continue;
    if (r.kind === 'region') {
      const prev = ordered.find((x) => x.kind === 'region' && x.ids[0] === r.ids[0]);
      if (prev) { prev.valueRaw = r.valueRaw; prev.num = r.num; if (r.detail) prev.detail = r.detail; continue; }
    }
    ordered.push({ ...r });
  }
  const nums = ordered.map((r) => r.num);
  const minNum = nums.length ? Math.min(...nums) : 0;
  const maxNum = nums.length ? Math.max(...nums) : 0;
  return { basemap, matched: ordered, unmatched, minNum, maxNum };
}

/**
 * The choropleth class (1..RAMP_STEPS) of a value within [min, max]: EQUAL INTERVALS over the range, the classing the
 * continuous ramp it replaces implied (a value's tone was linear in the value), so a reader can still read a shade as
 * "about this far between the extremes". The top edge is closed, so the maximum lands in the last class. A flat
 * series (min === max) pins to the top class, as the continuous ramp pinned it to its ceiling, so a single-value map
 * still reads.
 */
function rampClass(num, minNum, maxNum) {
  if (!(maxNum > minNum) || !Number.isFinite(num)) return RAMP_STEPS;
  const t = (num - minNum) / (maxNum - minNum);
  if (!Number.isFinite(t)) return RAMP_STEPS; // a span that overflows to Infinity would otherwise yield NaN
  return Math.max(1, Math.min(RAMP_STEPS, 1 + Math.floor(t * RAMP_STEPS)));
}

function buildMap(model, variant, classTokens = [], orientation, paneView, ctx = {}) {
  const { basemap, matched, unmatched, minNum, maxNum } = model;
  // A diverging map classes every region around zero on ONE reach (shared/diverging.js), so a -3 and a +3 sit on
  // mirrored steps.
  const reach = variant === 'diverging' ? divReach(matched.map((r) => r.num), 0) : 0;
  const grouped = Array.isArray(classTokens) && classTokens.includes('grouped');
  const fillById = new Map(); // region id → { cls, style } (later rows override)

  // A CATEGORY is a label, not a region: every region that carries the same label wears the same color, in the
  // order the labels first appear (Brazil and Peru, both `Latin America`, are one color). A list of bare names is
  // one set, so it is one color.
  const labelSlot = new Map();
  for (const r of matched) {
    const label = String(r.valueRaw || '').trim().toLowerCase();
    if (!labelSlot.has(label)) labelSlot.set(label, (labelSlot.size % CAT_SLOTS) + 1);
  }
  const entries = matched.map((r, i) => {
    // `cls`/`style` color the region <path>s (CSS); `keyFill`/`keyStroke` color
    // the SVG key swatch <rect> (inline) to MIRROR that region fill.
    // `contract` is the mark-contract attribute set (slot-contract.md): a highlight region
    // is one of the eight categorical hues, so it carries `data-hue`; a ramp region's colour
    // is a MAGNITUDE, so it declares `data-encodes="ramp"` and carries no hue at all.
    let cls, style, keyFill, keyStroke, contract, keyStamp, divMarkStep = null;
    if (variant === 'highlight') {
      const slot = labelSlot.get(String(r.valueRaw || '').trim().toLowerCase());
      style = `--region-hue:var(--chart-cat-${slot}-hue)`;
      cls = 'map-region map-region--hl';
      contract = ` data-hue="${slot}" data-encodes="hue" data-paint="fill"`;
      // SVG key swatch mirrors .map-region--hl (82% hue over the canvas).
      keyFill = `var(--chart-cat-${slot}-body)`;
      keyStroke = `var(--chart-cat-${slot}-hue)`;
      keyStamp = { keyHue: slot };
    } else if (variant === 'diverging') {
      // The step of the theme's diverging ramp: 1 the negative end, 5 the neutral middle, 9 the positive end. It is
      // stamped `data-div` (not `data-ramp`) so the sequential rules and a finish's sequential step table never
      // reach it; a finish repaints it through its own diverging table (tools/build-chart-finish-css.js).
      const step = divStep(r.num, 0, reach);
      style = null;
      cls = 'map-region map-region--div';
      contract = ` data-encodes="ramp" data-paint="fill" data-div="${step}"`;
      divMarkStep = step;
      keyFill = `var(--div-${step})`;
      keyStroke = null;
      keyStamp = { stamp: ` data-encodes="ramp" data-paint="fill" data-div="${step}"` };
    } else {
      const step = rampClass(r.num, minNum, maxNum);
      style = null;
      cls = 'map-region map-region--on';
      contract = ` data-encodes="ramp" data-paint="fill" data-ramp="${step}"`;
      // The SVG key swatch paints the region's own step, and carries the same step so a chart finish repaints the key
      // with the regions it keys (its step table).
      keyFill = `var(--seq-${step})`;
      keyStroke = null;
      keyStamp = { stamp: ` data-encodes="ramp" data-paint="fill" data-ramp="${step}"` };
    }
    // `i` is the authored-row (mark) index — every region path this row covers
    // carries the same data-mark, so the reveal layer lifts a whole group as one
    // and reads the row's detail template by index.
    for (const id of r.ids) fillById.set(id, { cls, style, contract, mark: i, label: r.name, value: r.valueRaw, divMarkStep });
    return { ...r, style, keyFill, keyStroke, keyStamp, mark: i, divMarkStep };
  });

  // Draw every basemap region; named ones carry their fill, the rest stay
  // neutral. Region order is basemap order (stable).
  // A diverging region carries its side's marks (lib/plugins/chart-family/shared/diverging-marks.js): whole marks only, each clear of the
  // region's border, at the size a heatmap cell's marks print, grown by the venue to keep that size at its back row
  // (`ctx.markGrowth`). They draw in one layer over the land, so no later region's fill covers them.
  const markSize = (Number(basemap.viewBox.split(/\s+/)[2]) / 350) * ((ctx && ctx.markGrowth) || 1);
  const marks = [];
  const regionPaths = Object.entries(basemap.regions).map(([id, r]) => {
    const fill = fillById.get(id);
    // A region with no row on a magnitude map is NO DATA, and says so by more than its fill (map.styles.css): it is
    // stamped with the ramp whose empty fill it wears. A highlight map's unnamed land is the ground of a set.
    const cls = fill ? fill.cls : variant === 'highlight' ? 'map-region' : 'map-region map-region--empty';
    const empty = fill || variant === 'highlight' ? '' : ` data-empty="${variant === 'diverging' ? 'div' : 'seq'}"`;
    const style = fill ? `${fill.style ? ` style="${fill.style}"` : ''}${fill.contract}` : empty;
    // data-mark groups a region with its authored row; data-label/value give the
    // reveal layer a uniform popover title (the row name, even for a group of
    // many regions). All invisible — the rendered PDF is byte-identical.
    const mark = fill
      ? ` data-mark="${fill.mark}" data-label="${esc(fill.label)}"${fill.value ? ` data-value="${esc(fill.value)}"` : ''}`
      : '';
    // `data-anima-role`: the region declares its own motion role, like every
    // other chart mark, so the motion system reads it instead of guessing from
    // the class. The attribute doesn't paint — the PDF stays byte-identical.
    if (fill && fill.divMarkStep != null) marks.push(regionMarks(fill.divMarkStep, r.d, markSize, fill.mark));
    return `<path class="${cls}" data-anima-role="region"${style}${mark} d="${r.d}">` +
      `<title>${esc(r.name)}</title></path>`;
  }).join('');
  const paths = regionPaths + marks.join('');

  // Optional per-region detail: an inert <template> payload (read by the reveal
  // layer via data-mark) + a speaker-note fallback. Indexed by authored-row
  // order (== entries / matched order), so it aligns with the paths' data-mark.
  // Empty when no row carries a sublist — a plain map stays byte-identical.
  // AUTHORED CALLOUTS (callout-layer.js): a note names a row of the list, a region or a group of them; its
  // outline is ringed and a marker sits at its middle, and its words sit beside the map or under it,
  // whichever leaves the plot larger, with the key around that whole unit.
  const co = ctx.callouts
    ? { res: layer.resolve(ctx.callouts.legends, { off: ctx.callouts.off, find: regionTarget(matched, basemap) }) }
    : null;
  const detailWrap = markDetail.detailPayload(co ? layer.mergeDetail(matched.map((r) => ({ detail: r.detail })), co.res, esc) : matched.map((r) => ({ detail: r.detail })));
  const note = markDetail.detailNote(
    co ? layer.mergeDetail(matched.map((r) => ({ label: r.name, valueRaw: r.valueRaw, detail: r.detail })), co.res, esc)
      : matched.map((r) => ({ label: r.name, valueRaw: r.valueRaw, detail: r.detail })));

  // Legend order: high→low value (choropleth) or authored order (highlight).
  const legendEntries = variant === 'highlight' ? entries : [...entries].sort((a, b) => b.num - a.num);
  const toRow = (e) => ({
    swatchFill: e.keyFill, swatchStroke: e.keyStroke, ...e.keyStamp,
    // A marked region's swatch shows its marks: a patch of the regions' lattice, five marks in a quincunx.
    marks: e.divMarkStep != null ? { step: e.divMarkStep, slots: { nx: 3, ny: 3 } } : null,
    label: e.name, value: e.valueRaw || null,
    // The legend is sorted by value, so row order is NOT mark order; carry the entry's own
    // mark index, which is what its regions' `data-mark` holds.
    markFor: e.mark,
  });

  // Build the SVG-native key rows (the order/grouping logic is unchanged; only the
  // emitted markup moved from HTML <li> to the shared builder's row model). Group
  // headings become `head` rows; unmatched entries a hollow `?` chip.
  let rows = [];
  if (grouped) {
    // Cluster entries by continent (region entries) / "Groups" (group entries).
    // A no-op grouping (US, no continents) falls back to one flat cluster.
    const clusters = new Map();
    for (const e of legendEntries) {
      const key = e.kind === 'group' ? 'Groups'
        : (basemap.regions[e.ids[0]] && basemap.regions[e.ids[0]].continent) || '';
      (clusters.get(key) || clusters.set(key, []).get(key)).push(e);
    }
    const keys = [...clusters.keys()].sort((a, b) =>
      (a === 'Groups') - (b === 'Groups') || a.localeCompare(b));
    for (const k of keys) {
      if (k) rows.push({ head: true, label: k });
      for (const e of clusters.get(k)) rows.push(toRow(e));
    }
  } else {
    rows = legendEntries.map(toRow);
  }
  for (const r of unmatched) {
    rows.push({ swatchFill: 'transparent', swatchStroke: 'var(--muted-mark)', label: r.name, value: '?' });
  }

  // `data-unmatched-names` is the same names as a JSON array, so the fluid viewer's reader
  // (lib/runtime/chart-readers/map.js) splits them exactly where a name holds ", ".
  const unmatchedAttr = unmatched.length
    ? ` data-unmatched="${esc(unmatched.map((r) => r.name).join(', '))}"`
      + ` data-unmatched-names="${esc(JSON.stringify(unmatched.map((r) => r.name)))}"`
    : '';

  // The basemap viewBox sets the diagram box; the key rail appends to its right
  // and the whole unit (map letterboxed via preserveAspectRatio + key) scales as
  // one. A keyless map keeps its plain basemap viewBox.
  if (!rows.length) {
    const svg = `<svg class="map-svg" viewBox="${basemap.viewBox}" preserveAspectRatio="xMidYMid meet" role="img" aria-hidden="true">${paths}</svg>`;
    return `<div class="map-figure" data-basemap="${esc(basemap.id)}"${unmatchedAttr}>${svg}${detailWrap}</div>${note}`;
  }
  const [vbX, vbY, vbW, vbH] = basemap.viewBox.split(/\s+/).map(Number);
  const hasValues = rows.some((r) => r.value != null);
  // Callouts that draw nothing (switched off, or none naming a row) still say so in the description.
  const saidNone = co && !co.res.callouts.length ? esc(layer.describe(co.res, (i) => matched[i].name, { kind: 'region' })) : '';
  if (co?.res.callouts.length) {
    const view = { w: vbW, h: vbH };
    const plot = { x0: vbX, x1: vbX + vbW, y0: vbY, y1: vbY + vbH };
    const attempt = (at) => {
      const r = layer.place(co.res.callouts, { view, plot, side: at.callouts, keyed: true, avoid: [], laneMax: vbW * 0.3, origin: { x: vbX, y: vbY } });
      const k = keySvg({ aspects: layer.keyAspects(ctx),
        rows, diagramRight: at.callouts === 'right' ? r.w : vbW, diagramHeight: r.h, hasValues,
        orientation: at.key === 'below' ? 'portrait' : 'landscape',
      });
      return { ...r, key: k, w: k.viewW, h: k.viewH };
    };
    const won = layer.choose({ ctx: { ...ctx, orientation, paneView }, view, hasCallouts: true, hasKey: true, attempt });
    co.res.dropped = won.lost;
    co.res.callouts = won.kept;
    const said = esc(layer.describe(co.res, (i) => matched[i].name, { kind: 'region' }));
    const desc2 = won.key.desc ? won.key.desc.replace(/<\/desc>$/, () => `${said}</desc>`) : `<desc>${said.trim()}</desc>`;
    const gx2 = +(won.key.diagramDx - vbX).toFixed(2);
    const gy2 = +(won.key.diagramDy - vbY).toFixed(2);
    const svg2 = `<svg class="map-svg" viewBox="0 0 ${won.w} ${won.h}" ` +
      `preserveAspectRatio="xMidYMid meet" role="img"><title>Map</title>${desc2}` +
      `<defs>${won.key.defs}</defs>` +
      ariaHiddenMarks(`<g transform="translate(${gx2} ${gy2})">${paths}${won.svg}</g>${won.key.body}`) + '</svg>';
    return `<div class="map-figure" data-basemap="${esc(basemap.id)}"${unmatchedAttr}>${svg2}${detailWrap}</div>${note}`;
  }
  // THE CHART FORM KERNEL'S map (chart-form.js): the basemap is the plot at its own aspect, and the key a tile under or
  // beside it at the key role stepping to the floor. The regions carry no text, so they scale into whatever the cell
  // leaves. A grouped key keeps its columns (a heading starts a group); a flat one may run as a line. A map no
  // arrangement holds at the floor is laid out on the least larger box and scaled by the page (`data-chart-form="over"`).
  if (formBox() && !paneView) {
    const aspect = vbW / vbH;
    // HALF THE CELL (the owner, 2026-11-30, #3686): the map and its key share the cell about 50/50, the map filling its
    // half. Its half is the larger of the top half (a key under it) and the left half (a key beside it), at the map's
    // own shape. The key sets each value right after its name, packs whole groups into columns as wide as their own
    // text, and steps 13 → 12 → 11pt before the map gives up any of its half; then the map takes the largest share of
    // its half (MAP_SHARES) at which the key still sets at 11pt or more inside the cell. Nothing on the key is dropped
    // and nothing prints under 11pt. Only when no share holds does the old arrangement run, laid out on a larger box.
    const box = formBox();
    const half = Math.max(Math.min(box.w, (box.h / 2) * aspect), Math.min(box.w / 2, box.h * aspect));
    const keyedAt = (minW, minH, grow) => chartForm.arrangeKeyed({
      rows, grow, inline: true, flow: !rows.some((r) => r.head), plot: { minW, minH, aspect: { min: aspect, max: aspect } },
    });
    let keyed = null;
    for (const share of MAP_SHARES) {
      const floor = Math.max(120, share * half);
      keyed = keyedAt(floor, Math.max(60, floor / aspect), false);
      if (keyed) break;
    }
    keyed ||= keyedAt(120, 60, true);
    if (keyed) {
      const { layout, over } = keyed;
      const r2 = (n) => Number(n.toFixed(2));
      const { plot } = layout;
      const k = Math.min(plot.w / vbW, plot.h / vbH);
      const mx = plot.x + (plot.w - k * vbW) / 2 - vbX * k;
      const my = plot.y + (plot.h - k * vbH) / 2 - vbY * k;
      const desc = `<desc>${esc(`Key — ${rows.filter((r) => !r.head).map((r) => stripTags(r.label)).join(', ')}`)}${saidNone}</desc>`;
      const svgF = `<svg data-chart-form="${over ? 'over' : 'fit'}" class="map-svg" viewBox="0 0 ${r2(layout.w)} ${r2(layout.h)}" ` +
        `preserveAspectRatio="xMidYMid meet" role="img"><title>Map</title>${desc}` +
        ariaHiddenMarks(`<g transform="translate(${r2(mx)} ${r2(my)}) scale(${+k.toFixed(5)})">${paths}</g>` +
          keyed.keySvg(r2)) + '</svg>';
      return `<div class="map-figure" data-basemap="${esc(basemap.id)}"${unmatchedAttr}>${svgF}${detailWrap}</div>${note}`;
    }
  }
  // In a PANE the key keeps slide-size type and the basemap gives (svg-legend.js fitKeyToPane).
  const { key } = fitKeyToPane(
    (o, fontScale) => keySvg({ aspects: layer.keyAspects(ctx), rows, diagramRight: vbW, diagramHeight: vbH, hasValues, orientation: o, fontScale }),
    { orientation, paneView: ctx.textCanvas || paneView, diagramHeight: vbH, venue: !!ctx.textCanvas });
  // The region paths carry their NATIVE projected coordinates, whose origin is
  // (vbX, vbY) — not (0,0). keySvg lays the diagram box out from 0 (it only
  // gets the width/height), so the group must subtract that native origin or every
  // region lands (vbX, vbY) off inside its slot. The world basemap's origin is
  // (67, 37), so the un-offset group shoved the whole map ~7% right + down — dead
  // space at the top-left, the southern edge clipped, Oceania jammed into the key.
  // The US origin (−64, 8) is small + lands in empty ocean, which is why only the
  // world map read as broken. The keyless path above keeps the full native viewBox,
  // so it never had this gap. See 2026-07-05 world-map alignment fix.
  const gx = +(key.diagramDx - vbX).toFixed(2);
  const gy = +(key.diagramDy - vbY).toFixed(2);
  const svg = `<svg class="map-svg" viewBox="0 0 ${key.viewW} ${key.viewH}" ` +
    `preserveAspectRatio="xMidYMid meet" role="img"><title>Map</title>${saidNone ? (key.desc ? key.desc.replace(/<\/desc>$/, () => `${saidNone}</desc>`) : `<desc>${saidNone.trim()}</desc>`) : key.desc}` +
    `<defs>${key.defs}</defs>` +
    ariaHiddenMarks(
      `<g transform="translate(${gx} ${gy})">${paths}</g>${key.body}`,
    ) + '</svg>';
  return `<div class="map-figure" data-basemap="${esc(basemap.id)}"${unmatchedAttr}>${svg}${detailWrap}</div>${note}`;
}


/** Tie a callout's `for=` to a row by its name or index; the ring follows the region's outline (a group's
 *  members together) and the marker sits at the middle of its largest piece. */
function regionTarget(matched, basemap) {
  const names = matched.map((r) => r.name);
  return (target) => {
    const i = layer.matchName(target, names);
    if (i < 0) return null;
    const ids = matched[i].ids.filter((id) => basemap.regions[id]);
    const shapes = ids.map((id) => layer.pathShape(basemap.regions[id].d)).filter(Boolean);
    if (!shapes.length) return null;
    const main = shapes.reduce((a, b) => (b.area > a.area ? b : a));
    return { mark: i, box: { cx: main.cx, cy: main.cy, w: 16, h: 16, ring: 'path', d: ids.map((id) => basemap.regions[id].d).join('') } };
  };
}

/**
 * The chart-family entrypoint (see the `kernel` block in map.manifest.json).
 */
function transformSection(html, ctx) {
  return layer.around(html, ctx, (h, lifted) => spliceFirstList(h, (ext) => {
    const basemap = pickBasemap(ctx.classTokens);
    const model = parseMap(ext.inner, basemap);
    if (!model) return null;
    const variant = pickVariant(ctx.classTokens, model);
    return buildMap(model, variant, ctx.classTokens, ctx.orientation, ctx.paneView, lifted ? { ...ctx, callouts: lifted } : ctx);
  }));
}

module.exports = {
  transformSection,
  parseMap, buildMap, pickVariant, pickBasemap, normName,
  regionIndex, groupIndex, BASEMAP, US_BASEMAP, WORLD_BASEMAP, WORLD_ROBINSON_BASEMAP, RAMP_STEPS, rampClass,
};
