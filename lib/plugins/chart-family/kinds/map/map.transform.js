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
 *   - choropleth (default) — fill each named region on a sequential single-hue
 *     ramp off --chart-cat-1-hue (light→dark = low→high), exactly like funnel's band
 *     ramp. For "how much, where".
 *   - highlight (`map highlight`) — categorical: each named region takes a
 *     --catN slot; unnamed regions stay neutral. For "which ones". No magnitude.
 *
 * Like radar / quadrant / state-chart / funnel this is a kernel MODULE consumed
 * by the single chart-family dispatcher (lib/plugins/chart-family/shared/
 * chart-family.dispatch.js), which the registry adapter routes to all three render paths
 * (lattice.js, lib/runtime/index.js). Write once,
 * render everywhere. Palette stays in CSS: the kernel emits only a `--mix`
 * percentage (choropleth) or a `--region-hue` var-reference (highlight) plus
 * marker classes styled in map.styles.css — no hard-coded color.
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

// Choropleth ramp endpoints, as color-mix percentages of --chart-cat-1-hue into the
// canvas. Floor keeps even the lowest region visibly tinted; ceiling stops
// short of full saturation so the hue stays legible against region borders.
const MIX_FLOOR = 24;
const MIX_CEIL = 88;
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
/** The shares of the widest basemap its cell holds that a keyed map tries, largest first (see THE MAP'S FLOOR below). */
const MAP_FLOORS = [0.7, 0.6, 0.5];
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
const { parseTopLevelLis: topLevelLis } = require('@laticent/markup');
const { spliceFirstList } = require('../../shared/transform-utils');
const { removeTags } = require('@laticent/markup');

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
  if (!model) return 'choropleth';
  const values = model.matched.map((r) => String(r.valueRaw || '').trim());
  const allNumbers = values.length > 0 && values.every((v) => v !== '' && Number.isFinite(parseValue(v)));
  return allNumbers ? 'choropleth' : 'highlight';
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

// Choropleth ramp position (color-mix %) for a value within [min,max]. A flat
// series (min===max) pins to the ceiling so a single-value map still reads.
function rampMix(num, minNum, maxNum) {
  if (maxNum <= minNum) return MIX_CEIL;
  const t = (num - minNum) / (maxNum - minNum);
  return Math.round(MIX_FLOOR + t * (MIX_CEIL - MIX_FLOOR));
}

function buildMap(model, variant, classTokens = [], orientation, paneView, ctx = {}) {
  const { basemap, matched, unmatched, minNum, maxNum } = model;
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
    let cls, style, keyFill, keyStroke, contract, keyStamp;
    if (variant === 'highlight') {
      const slot = labelSlot.get(String(r.valueRaw || '').trim().toLowerCase());
      style = `--region-hue:var(--chart-cat-${slot}-hue)`;
      cls = 'map-region map-region--hl';
      contract = ` data-hue="${slot}" data-encodes="hue" data-paint="fill"`;
      // SVG key swatch mirrors .map-region--hl (82% hue over the canvas).
      keyFill = `var(--chart-cat-${slot}-body)`;
      keyStroke = `var(--chart-cat-${slot}-hue)`;
      keyStamp = { keyHue: slot };
    } else {
      const mix = rampMix(r.num, minNum, maxNum);
      style = `--mix:${mix}%`;
      cls = 'map-region map-region--on';
      contract = ' data-encodes="ramp" data-paint="fill"';
      // SVG key swatch mirrors .map-region--on (the ramp tint over --map-base).
      keyFill = `color-mix(in oklab, var(--chart-ramp-hue) ${mix}%, var(--map-base))`;
      keyStroke = `var(--chart-ramp-hue)`;
      // The swatch keys a magnitude, so it carries the region's own --mix: a chart finish
      // then scales the key by the same band it scales the regions by.
      keyStamp = { stamp: ` data-encodes="ramp" data-paint="fill" style="--mix:${mix}%"` };
    }
    // `i` is the authored-row (mark) index — every region path this row covers
    // carries the same data-mark, so the reveal layer lifts a whole group as one
    // and reads the row's detail template by index.
    for (const id of r.ids) fillById.set(id, { cls, style, contract, mark: i, label: r.name, value: r.valueRaw });
    return { ...r, style, keyFill, keyStroke, keyStamp, mark: i };
  });

  // Draw every basemap region; named ones carry their fill, the rest stay
  // neutral. Region order is basemap order (stable).
  const paths = Object.entries(basemap.regions).map(([id, r]) => {
    const fill = fillById.get(id);
    const cls = fill ? fill.cls : 'map-region';
    const style = fill ? ` style="${fill.style}"${fill.contract}` : '';
    // data-mark groups a region with its authored row; data-label/value give the
    // reveal layer a uniform popover title (the row name, even for a group of
    // many regions). All invisible — the rendered PDF is byte-identical.
    const mark = fill
      ? ` data-mark="${fill.mark}" data-label="${esc(fill.label)}"${fill.value ? ` data-value="${esc(fill.value)}"` : ''}`
      : '';
    // `data-anima-role`: the region declares its own motion role, like every
    // other chart mark, so the motion system reads it instead of guessing from
    // the class. The attribute doesn't paint — the PDF stays byte-identical.
    return `<path class="${cls}" data-anima-role="region"${style}${mark} d="${r.d}">` +
      `<title>${esc(r.name)}</title></path>`;
  }).join('');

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
  // Prototype option 3: a category map's key groups by category; the value is the heading, so no row repeats it.
  if (String(process.env.LATTICE_PROTO || '').includes('3') && variant === 'highlight') {
    const byCat = new Map();
    for (const e of entries) {
      const k = String(e.valueRaw || '').trim();
      (byCat.get(k) || byCat.set(k, []).get(k)).push(e);
    }
    rows = [];
    for (const [k, es] of byCat) {
      if (k) rows.push({ head: true, label: k });
      for (const e of es) rows.push({ ...toRow(e), value: null });
    }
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
    // THE MAP'S FLOOR: a long key may not shrink the basemap to a sliver. The map takes the largest of MAP_FLOORS (a
    // share of the widest it could draw in the cell) at which its key still sets at the key role or a step under it,
    // never below the 11pt floor and never over capacity. Only when none holds does it keep the old arrangement, which
    // may go over capacity as before. Without it a five-continent grouped key left the map 57% of that width on a
    // portrait page; a floor held by going over capacity printed a 20-state key at 7pt on a square one.
    const box = formBox();
    const keyedAt = (minW, minH, grow) => chartForm.arrangeKeyed({
      rows, grow, flow: !rows.some((r) => r.head), plot: { minW, minH, aspect: { min: aspect, max: aspect } },
    });
    let keyed = null;
    const P2 = String(process.env.LATTICE_PROTO || '').includes('2');
    // Prototype option 2: the map fills half the cell (its height on a tall page), the key the other half.
    for (const share of (P2 ? [Math.min(1, (box.h * 0.5 * aspect) / Math.min(box.w, box.h * aspect))] : MAP_FLOORS)) {
      const floor = Math.max(120, share * Math.min(box.w, box.h * aspect));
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
  regionIndex, groupIndex, BASEMAP, US_BASEMAP, WORLD_BASEMAP, WORLD_ROBINSON_BASEMAP, MIX_FLOOR, MIX_CEIL,
};
