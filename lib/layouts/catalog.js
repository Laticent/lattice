/**
 * The layout catalog as an author reads it: the list, one layout's slide skeleton, and the docs
 * text for a layout, a chart kind, a plugin or the base contract.
 *
 * Three callers share it, so they can never disagree (HARD RULE #1):
 *   - `feybon layouts …` (lib/cli/layouts.js), the published CLI;
 *   - `npm run new:slide` (tools/new-slide.js), the repo script;
 *   - the pick list `dist/docs/layouts.pick.md` (tools/build-docs-portal.js), which takes its
 *     capacity cell and its one-sentence purpose from here.
 *
 * Every path resolves from this file, so it works in a checkout and in the installed npm package
 * alike (both ship `lib/`). Nothing here reads `dist/`.
 */

const fs = require('node:fs');
const path = require('node:path');
const { loadAll, groupByPurpose, layoutDir, manifestBucket, layoutLead, PURPOSES } = require('./index.js');

const { pkgRootFrom } = require('../core/pkg-root.js');

// lib/ by the shared package-root walk: `__dirname` is lib/layouts/ in the source but dist/ in the bundled CLI, where a
// fixed `..` left lib/ and the bundle's completion found no plugin docs.
const LIB_ROOT = path.join(pkgRootFrom(__dirname), 'lib');
const PLUGINS_ROOT = path.join(LIB_ROOT, 'plugins');

/** The base docs `feybon layouts docs` prints by name: the modifier contract and the front-matter registers. */
const BASE_DOCS = Object.freeze({
  __proto__: null,
  base: path.join(LIB_ROOT, 'base', 'base.docs.md'),
  registers: path.join(LIB_ROOT, 'base', 'base.registers.docs.md'),
});

// The capacity to publish, matching what `tools/build-layout-docs.js` prints in
// `<name>.docs.md` — the SAME derivation, so the prose surface and this machine
// catalog can never state different budgets for one layout. Some layouts
// declare their budget only per-family under `adapt.capacity.<family>`; `wide` is
// the family to publish (16:9 is the box a deck is authored in, and the one family
// where nothing paginates past the budget). A per-family block with no `axis` is
// deliberately skipped: `matrix-2x2` and `split-compare` retired theirs, and with
// no countable axis lint-core enforces nothing, so publishing a number would state
// a promise nothing keeps. See the capacityBlock() note in build-layout-docs.js.
// Returns the spread-ready entry (`{ capacity }` or `{}`) rather than the value, so
// the catalog's object literal derives it in ONE call — the `...(f(m) ? {k: f(m)} : {})`
// shape reads fine but evaluates twice, and drifts the moment the helper grows.
function capacityEntry(m) {
  const flat = m.capacity;
  if (flat) return { capacity: flat };
  const fam = m.adapt?.capacity;
  if (!fam?.wide || !fam.axis) return {};
  // `family: 'wide'` is not decoration. The prose surface says "at a wide @size";
  // without the marker this object is a flat budget that reads as family-blind, and
  // a consumer sizing a PORTRAIT deck against it would be reading the wrong box's
  // number. The per-family numbers stay in `adapt.capacity` for anyone who needs
  // them; this says which one was lifted.
  return { capacity: { axis: fam.axis, ...fam.wide, family: 'wide' } };
}

/**
 * The capacity cell: `axis:sweet/soft/hard`, `*` when the budget varies by deck size, `—` when
 * none is published.
 *
 * A budget is only meaningful WITH the deck size it was measured at. `capacityEntry`
 * attaches `family: 'wide'` for exactly this reason, and its comment warns that a
 * consumer sizing a portrait deck against a family-blind number "would be reading the
 * wrong box's number" — which is what the first cut of this projection did by dropping
 * the marker. Measured against the real linter, `list item:5/6/6` is the wide budget
 * while a `size: mobile` deck warns at 5 and a `tall` deck tolerates 7: the one column
 * both understated and overstated the truth depending on the deck.
 *
 * So a budget that varies across families is marked `*`, and the legend says the number
 * shown is the wide/default one. Layouts whose families all agree (`matrix-2x2`'s
 * four quadrants, `split-compare`'s two sides) need no marker — and they DO have a
 * count budget even though their `axis` was deliberately retired, so they render their
 * numbers rather than the `—` that used to claim they had none.
 */
function capacityCell(m) {
  const flat = capacityEntry(m).capacity;
  const fam = m.adapt?.capacity;
  const families = fam ? ['wide', 'square', 'tall', 'strip'].map((k) => fam[k]).filter(Boolean) : [];
  const varies =
    families.length > 1 &&
    families.some((f) => f.sweet !== families[0].sweet || f.soft !== families[0].soft || f.hard !== families[0].hard);
  const mark = varies ? '*' : '';
  if (flat) return `${flat.axis}:${flat.sweet}/${flat.soft}/${flat.hard}${mark}`;
  if (families.length) {
    const f = fam.wide ?? families[0];
    // No axis: the count is real, the SPLIT axis was retired (a 2x2 read is destroyed
    // by splitting between quadrants). Render the count without an axis label.
    return `${fam.axis ? `${fam.axis}:` : ''}${f.sweet}/${f.soft}/${f.hard}${mark}`;
  }
  return '—';
}

// Endings that look like a sentence stop but are not. Carried over from
// build-decisions-index.js, where the same summarizer shipped first: without it
// "Use for tabular data, e.g. specs or key/value pairs." cuts at `e.g.` and renders a
// nonsense row that ends in a period, so nothing downstream can tell it was cut.
const ABBREVIATION = /\b(vs|e\.g|i\.e|etc|cf|approx|fig|no|vol|ch|st|dr|mr|ms|jr|sr|inc|ltd|al)\.$/i;

/**
 * The first sentence of `full`, cut at `cap` characters.
 *
 * Manifest purposes are written head-first ("Use for X…") and tail-last ("…for Y, use `Z`
 * instead"), so the first sentence says what a layout is for and the docs say when not to use
 * it. A cut made by the CAP ends in ` …`; a first sentence that fits is not marked, since every
 * purpose has more prose than its first sentence and marking that would mark every row.
 * @param {string} full  whitespace-collapsed prose
 * @param {number} cap   the most characters to keep
 */
function firstSentence(full, cap) {
  let sentence = full.match(/^(.{20,}?[.!?])(\s|$)/)?.[1] ?? full;
  while (sentence.length < full.length && ABBREVIATION.test(sentence)) {
    const rest = full.slice(sentence.length).replace(/^\s+/, '');
    if (!rest) break;
    sentence = `${sentence} ${rest.match(/^(.{20,}?[.!?])(\s|$)/)?.[1] ?? rest}`;
  }
  if (sentence.length <= cap) return sentence;
  let cut = sentence.slice(0, cap);
  const space = cut.lastIndexOf(' ');
  if (space > cap * 0.6) cut = cut.slice(0, space);
  // Drop trailing punctuation and space by hand: the regex form (/[\s,;:.—-]+$/) backtracks polynomially.
  let end = cut.length;
  while (end > 0 && (TRAILING.has(cut[end - 1]) || /\s/.test(cut[end - 1]))) end--;
  return `${cut.slice(0, end)} …`;
}

/** The characters a capped cut drops from its end, before the ` …`. */
const TRAILING = new Set([',', ';', ':', '.', '—', '-']);

/** The listing's lead column is shorter than the pick list's 160, to keep the whole list small. */
const LIST_PURPOSE_CAP = 110;

/** A chart kind: a layout the chart-family plugin draws (bucket `chart`). */
const isChart = (m) => manifestBucket(m) === 'chart';

/** `p` relative to the package root (`lib/…`), the path a reader sees in a checkout and in the npm package alike. */
const fromRoot = (p) => path.relative(path.join(LIB_ROOT, '..'), p).split(path.sep).join('/');

/** The `<name>.docs.md` path for a layout manifest; chart kinds live in their plugin's `kinds/` folder. */
const layoutDocsPath = (m) => path.join(layoutDir(m), `${m.name}.docs.md`);

/** The plugins that ship a `<name>.docs.md`, sorted. */
function pluginDocNames() {
  let dirs = [];
  try { dirs = fs.readdirSync(PLUGINS_ROOT, { withFileTypes: true }); } catch { return []; }
  return dirs
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(PLUGINS_ROOT, d.name, `${d.name}.docs.md`)))
    .map((d) => d.name)
    .sort();
}

/**
 * The layouts, filtered, in catalog order (by purpose, then name).
 * @param {{ fn?: string, charts?: 'only'|'none' }} [filter]
 */
function listLayouts({ fn, charts } = {}) {
  const groups = groupByPurpose(loadAll());
  const out = [];
  for (const f of PURPOSES) {
    if (fn && f !== fn) continue;
    for (const m of groups[f]) {
      if (charts === 'only' && !isChart(m)) continue;
      if (charts === 'none' && isChart(m)) continue;
      out.push(m);
    }
  }
  return out;
}

/** Where to go past the hard capacity (the pick list's "escalates to"): layout names, or splitting across slides. */
const escalateTo = (m) => {
  const e = capacityEntry(m).capacity?.escalateTo;
  return Array.isArray(e) ? [...e] : [];
};

/** The listing's short form of an escalation: `split across slides (automatic)` reads `split (auto)`. */
const shortEscalation = (e) => e.replace(/^split across slides \(automatic\)$/, 'split (auto)').replace(/^split across slides$/, 'split');

/** One layout as `--json` prints it. */
function layoutRecord(m) {
  return {
    name: m.name,
    purpose: m.purpose,
    bucket: manifestBucket(m),
    chart: isChart(m),
    capacity: capacityCell(m),
    escalateTo: escalateTo(m),
    lead: firstSentence(String(layoutLead(m) || m.description).replace(/\s+/g, ' ').trim(), LIST_PURPOSE_CAP),
    docs: fromRoot(layoutDocsPath(m)),
  };
}

/**
 * The listing as text: grouped by purpose, one line per layout (name, capacity, chart marker,
 * what it is for). Short enough for a small model's context: about 3k tokens for the whole catalog.
 * @param {object[]} manifests  from listLayouts()
 * @param {{ next?: string }} [opts]  `next`: the closing hint line (the caller names its own commands)
 */
function formatList(manifests, { next } = {}) {
  const rows = manifests.map(layoutRecord);
  const charts = rows.filter((r) => r.chart).length;
  const lines = [
    `Feybon layouts: ${rows.length}${charts ? ` (${charts} chart kinds, marked chart)` : ''}.`,
    'Capacity is axis:sweet/soft/hard, the count that fits best, starts to crowd, and overflows; * varies by deck size; — has no count.',
    '→ names where to go past hard: another layout, or split the content across slides (auto: the engine splits it).',
    '',
  ];
  const nameW = Math.max(0, ...rows.map((r) => r.name.length));
  const capW = Math.max(0, ...rows.map((r) => r.capacity.length));
  for (const f of PURPOSES) {
    const group = rows.filter((r) => r.purpose === f);
    if (!group.length) continue;
    lines.push(f.toUpperCase());
    for (const r of group) {
      const past = r.escalateTo.length ? ` → ${r.escalateTo.map(shortEscalation).join(', ')}` : '';
      lines.push(`  ${r.name.padEnd(nameW)}  ${r.capacity.padEnd(capW)}  ${r.chart ? 'chart  ' : '       '}${r.lead}${past}`.trimEnd());
    }
    lines.push('');
  }
  if (next) lines.push(next, '');
  return lines.join('\n');
}

/** The layout manifest named `name`, or undefined. */
const findLayout = (name) => loadAll().find((m) => m.name === name);

/** Up to five known names that contain `name` or that it contains (`plugin/` aside): `cards` finds both card layouts. */
function similarNames(name, names) {
  const n = String(name).toLowerCase().replace(/^plugin\//, '');
  // An empty name contains nothing and is in everything: suggest nothing rather than five random names.
  if (!n) return [];
  return names
    .filter((x) => {
      const bare = x.replace(/^plugin\//, '');
      return bare.includes(n) || n.includes(bare);
    })
    .slice(0, 5);
}

/**
 * The slide skeleton for a layout, ending in one newline: the `@meta` record and the body,
 * ready to paste into a deck. Undefined for an unknown name.
 */
function skeletonFor(name) {
  const m = findLayout(name);
  if (!m) return undefined;
  return m.skeleton.endsWith('\n') ? m.skeleton : `${m.skeleton}\n`;
}

/**
 * Resolve a docs name to its file. A layout or chart kind wins; then `base` and `registers`;
 * then a plugin. `plugin/<name>` names a plugin outright (code, image, math and video are
 * layouts AND plugins).
 * @returns {{ kind: 'layout'|'base'|'plugin', name: string, file: string } | undefined}
 */
function resolveDocs(name) {
  const raw = String(name);
  const plugin = raw.startsWith('plugin/') ? raw.slice('plugin/'.length) : null;
  if (plugin === null) {
    const m = findLayout(raw);
    if (m) return { kind: 'layout', name: raw, file: layoutDocsPath(m) };
    if (BASE_DOCS[raw]) return { kind: 'base', name: raw, file: BASE_DOCS[raw] };
  }
  const p = plugin ?? raw;
  if (pluginDocNames().includes(p)) return { kind: 'plugin', name: p, file: path.join(PLUGINS_ROOT, p, `${p}.docs.md`) };
  return undefined;
}

/** Every name `resolveDocs` accepts in its canonical spelling (a plugin as `plugin/<name>`), for suggestions and completion. */
function docsNames() {
  return [...loadAll().map((m) => m.name), ...Object.keys(BASE_DOCS), ...pluginDocNames().map((p) => `plugin/${p}`)];
}

module.exports = {
  capacityEntry,
  capacityCell,
  firstSentence,
  isChart,
  listLayouts,
  layoutRecord,
  formatList,
  findLayout,
  similarNames,
  skeletonFor,
  resolveDocs,
  docsNames,
  pluginDocNames,
  LIST_PURPOSE_CAP,
};
