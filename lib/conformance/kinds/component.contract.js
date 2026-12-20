/**
 * The COMPONENT contract — what every component directory owes
 * (engineering/decisions/2026-10-15-conformance-harness.md §6.2 Family A, §9 phase 2).
 *
 * STATIC clauses run here, in `npm test`, over every directory under lib/components/<bucket>/ —
 * the 75 components AND the shared `_`-prefixed folders (`_chart-family`, `_qr-card`), which are
 * instances too because a folder of CSS with no manifest is exactly what passed every gate before.
 * RENDER clauses (`tier: 'render'`) are declared in `renderClauses` below and run by
 * tools/conformance-render.js REPORT-ONLY: nightly over every component and all 33 palettes, and on demand over
 * the components a diff touches (`--changed=origin/main`; per PR in ci.yml from the owner ruling of 2026-10-16,
 * decision note §13, until the render tier left PR CI on 2026-11-21): they are listed in the
 * generated checklist so nobody reads the static half as the whole contract, and the runner never
 * evaluates them.
 *
 * Each instance carries the facts its clauses read. `enumerate()` measures them; a fixture states
 * them, so a failing fixture trips exactly one clause (§6.3 rule 4).
 */
const fs = require('node:fs');
const path = require('node:path');
const { pluginKindFolders } = require('../../packages/fs.js');
const { isEnriched } = require('../../../tools/build-component-docs');
const { readSettingEntries, commentBodies } = require('../../core/comment-directive');
const { recordValue } = require('../../core/meta-internal.mjs');
const { eachCssToken } = require('../../core/css-tokens.js');
const { cssRules } = require('../../core/css-rules.mjs');

const ROOT = path.join(__dirname, '..', '..', '..');
const COMPONENTS = path.join(ROOT, 'lib', 'components');
const ADDED = '2026-10-16';
const NOTE = 'engineering/decisions/2026-10-15-conformance-harness.md';
const CORPUS = path.join(ROOT, 'test', 'conformance', 'card-row-corpus.json');

/**
 * Physical (left/right) declarations: the properties that do not mirror under `dir="rtl"`
 * (§7: right-to-left is in scope, §12.5). Counted per declaration, read by the CSS tokenizer's
 * rules reader (lib/core/css-rules.mjs, Segno P5), so a property named in a comment, a string or a
 * selector (`.left:hover`) is not a declaration, and a custom property (`--x-left`) is not one. A
 * logical property (`margin-inline-start`, `inset-inline-end`, `text-align: start`) is not counted.
 */
const PHYSICAL_NAME = /^(?:(?:margin|padding|border|scroll-margin|scroll-padding)-(?:left|right)(?:-[a-z]+)*|border-(?:top|bottom)-(?:left|right)-radius|left|right)$/;
const SIDE_VALUE = new Set(['text-align', 'float', 'justify-content', 'justify-items', 'justify-self']);
const POSITION = new Set(['background-position', 'object-position', 'mask-position']);
/** Four-value shorthands whose left and right differ: `margin: 0 0 0 4px`, `inset: 0 auto 0 0`. */
const FOUR_VALUE = new Set(['margin', 'padding', 'inset', 'scroll-margin', 'scroll-padding', 'border-width', 'border-style', 'border-color']);
/** The words of a value at its top level: split at whitespace outside any `(…)`; a comment is no word. */
function topLevelWords(css, from, to) {
  const out = [];
  let depth = 0;
  let cur = '';
  eachCssToken(css, (type, a, b) => {
    if (type === 'function' || type === '(' || type === '[') depth++;
    else if ((type === ')' || type === ']') && depth > 0) depth--;
    if (type === 'comment') return;
    if (type === 'ws' && !depth) {
      if (cur) out.push(cur);
      cur = '';
    } else cur += css.slice(a, b);
  }, from, to);
  if (cur) out.push(cur);
  return out;
}
function physicalCount(css) {
  let n = 0;
  for (const rule of cssRules(css)) {
    for (const d of rule.decls) {
      const value = css.slice(d.valueFrom, d.valueTo);
      if (PHYSICAL_NAME.test(d.name)) n++;
      else if (SIDE_VALUE.has(d.name) && /^(?:left|right)\b/i.test(value)) n++;
      else if (POSITION.has(d.name) && /\b(?:left|right)\b/i.test(value)) n++;
      else if (FOUR_VALUE.has(d.name)) {
        const w = topLevelWords(css, d.valueFrom, d.valueTo);
        if (w.length === 4 && w[1].toLowerCase() !== w[3].toLowerCase()) n++;
      }
    }
  }
  return n;
}

// A gallery slide's `class` (its `layout` and `class` fields) and `footer`, read from its `@meta`
// records by the engine's reader (lib/core/comment-directive.mjs `readSettingEntries`) asked about
// those two keys, not by a local pattern. An old `_class:` comment sets nothing since the cut
// (meta-record §15), so it realizes nothing here either.
const CLASS_AND_FOOTER = { known: new Set(['class', 'footer']) };

/** `name` and `variant` as the classes of one record, or named in a slide's footer. */
function galleryRealizes(gallery, name, variant) {
  const spots = commentBodies(gallery).flatMap((b) => readSettingEntries(`<!--${b}-->`, CLASS_AND_FOOTER)).filter((d) => d.spot);
  for (const d of spots) {
    if (d.key !== 'class') continue;
    const tokens = d.value.split(/\s+/);
    if (tokens.includes(name) && tokens.includes(variant)) return true;
  }
  // A variant authored as CONTENT (cards-grid `numbered` is an ordered list, not a class) is shown
  // by a slide whose footer names it: `<!-- @meta{footer="… · cards-grid numbered — …"} -->`.
  const named = new RegExp(`(?<![\\w-])${name} ${variant}(?![\\w-])`);
  return spots.some((d) => d.key === 'footer' && named.test(d.value));
}

function context(root = COMPONENTS) {
  const { buildVocab, lintText } = require('../../authoring/lint');
  const vocab = buildVocab();
  const buildCss = fs.readFileSync(path.join(ROOT, 'tools', 'build-css.js'), 'utf8');
  const corpus = fs.existsSync(CORPUS) ? JSON.parse(fs.readFileSync(CORPUS, 'utf8')) : { labels: {} };
  const dirs = [];
  for (const b of fs.readdirSync(root, { withFileTypes: true })) {
    if (!b.isDirectory()) continue;
    // A FLAT component folder (lib/components/<name>/<name>.manifest.json) is read by the engine
    // like a bucketed one, so it is an instance with an empty bucket.
    if (fs.existsSync(path.join(root, b.name, `${b.name}.manifest.json`)) || fs.existsSync(path.join(root, b.name, `${b.name}.styles.css`))) {
      dirs.push({ bucket: '', name: b.name });
      continue;
    }
    for (const d of fs.readdirSync(path.join(root, b.name), { withFileTypes: true })) {
      if (d.isDirectory()) dirs.push({ bucket: b.name, name: d.name });
    }
  }
  // A plugin's kinds (the charts plugin's chart kinds) are component folders that live in their plugin.
  for (const k of pluginKindFolders(root)) {
    const dir = path.join(k.parent, k.name);
    const mf = path.join(dir, `${k.name}.manifest.json`);
    const bucket = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, 'utf8')).bucket || '' : '';
    dirs.push({ bucket, name: k.name, dir, rel: path.relative(ROOT, dir).split(path.sep).join('/') });
  }
  const lint = (source) => lintText(source, { vocab });
  const names = new Set(dirs.filter((d) => !d.name.startsWith('_')).map((d) => d.name));
  return { root, vocab, lint, buildCss, corpus, dirs, names };
}

const deck = (cls) => `---\nmarp: true\npalette: indaco\n---\n\n<!-- @meta{class=${recordValue(cls)}} -->\n\n## A\n\n- x\n`;

/** The facts an instance carries, measured. */
function measure({ bucket, name, dir: kindDir, rel: kindRel }, ctx) {
  const dir = kindDir || path.join(ctx.root, bucket, name);
  const rel = kindRel || ['lib/components', bucket, name].filter(Boolean).join('/');
  const shared = name.startsWith('_');
  const files = fs.readdirSync(dir);
  const manifestFile = path.join(dir, `${name}.manifest.json`);
  const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : null;
  const stylesFile = path.join(dir, `${name}.styles.css`);
  const css = files.filter((f) => f.endsWith('.css'));
  const galleryFile = path.join(dir, `${name}.gallery.md`);
  const gallery = fs.existsSync(galleryFile) ? fs.readFileSync(galleryFile, 'utf8') : '';
  const variants = manifest?.variants || [];
  return {
    name,
    bucket,
    shared,
    hasManifest: Boolean(manifest),
    hasStyles: fs.existsSync(stylesFile),
    // A stylesheet other than <name>.styles.css, and whether tools/build-css.js names it.
    strayCss: css.filter((f) => f !== `${name}.styles.css`).map((f) => ({ file: f, wired: ctx.buildCss.includes(`${rel}/${f}`) })),
    variants,
    unrenderedVariants: manifest?.galleryAuthored ? [] : variants.filter((v) => !galleryRealizes(gallery, name, v)),
    lintRefusedVariants: manifest ? variants.filter((v) => ctx.lint(deck(`${name} ${v}`)).some((x) => x.rule === 'unknown-class')) : [],
    axisProblems: manifest ? axisProblems(manifest) : [],
    capacityProblems: manifest ? capacityProblems(manifest, ctx) : [],
    physical: fs.existsSync(stylesFile) ? physicalCount(fs.readFileSync(stylesFile, 'utf8')) : 0,
    cardRowLabel: Object.hasOwn(ctx.corpus.labels, name) ? ctx.corpus.labels[name] : String(ctx.corpus.candidates?.[name] || '').trim() ? 'candidate' : null,
    declaresCards: Boolean(manifest?.align),
    // build-component-docs and build-galleries SKIP a manifest `isEnriched` rejects, and say nothing.
    enriched: manifest ? isEnriched(manifest) : true,
  };
}

/** `variantAxes` problems: members that are not variants, a default outside its axis, a variant in two exclusive axes. */
function axisProblems(m) {
  const out = [];
  const variants = new Set(m.variants || []);
  const exclusiveOwner = new Map();
  for (const a of m.variantAxes || []) {
    for (const v of a.members) if (!variants.has(v)) out.push(`axis '${a.label}' lists '${v}', which is not a variant`);
    if (a.default && !a.members.includes(a.default)) out.push(`axis '${a.label}' default '${a.default}' is not one of its members`);
    if (a.exclusive) {
      for (const v of a.members) {
        if (exclusiveOwner.has(v)) out.push(`'${v}' sits in two exclusive axes ('${exclusiveOwner.get(v)}' and '${a.label}')`);
        exclusiveOwner.set(v, a.label);
      }
    }
  }
  return out;
}

/** `capacity` problems: counts out of order, an `escalateTo` that names nothing real. */
function capacityProblems(m, ctx) {
  const c = m.capacity;
  if (!c) return [];
  const out = [];
  const order = ['min', 'sweet', 'soft', 'hard'].filter((k) => Number.isInteger(c[k]));
  for (let i = 1; i < order.length; i++) {
    if (c[order[i - 1]] > c[order[i]]) out.push(`capacity.${order[i - 1]} (${c[order[i - 1]]}) is above capacity.${order[i]} (${c[order[i]]})`);
  }
  const w = c.withCompact;
  if (w && Number.isInteger(w.soft) && Number.isInteger(w.hard) && w.soft > w.hard) out.push(`capacity.withCompact.soft (${w.soft}) is above its hard (${w.hard})`);
  // A claim only adds stage, so each claim's soft sits at or under its hard, and hero never holds less than quiet.
  const wc = c.withClaim || {};
  for (const k of ['quiet', 'hero']) {
    const b = wc[k];
    if (b && Number.isInteger(b.soft) && Number.isInteger(b.hard) && b.soft > b.hard) out.push(`capacity.withClaim.${k}.soft (${b.soft}) is above its hard (${b.hard})`);
  }
  if (wc.quiet?.hard > wc.hero?.hard) out.push(`capacity.withClaim.quiet.hard (${wc.quiet.hard}) is above hero's (${wc.hero.hard})`);
  for (const t of c.escalateTo || []) {
    // A sibling component, or the one prose move the Fit Ladder owns ('split across slides').
    const named = t.split(/[^a-z0-9-]+/i).filter((w2) => ctx.names.has(w2));
    if (!named.length && !/^split across slides\b/i.test(t)) out.push(`escalateTo '${t}' names no component and is not 'split across slides'`);
  }
  return out;
}

function enumerate(ctx) {
  return ctx.dirs.map((d) => measure(d, ctx)).sort((a, b) => a.name.localeCompare(b.name));
}

/** A fixture: the facts, defaults filled in. The default instance is a conforming component. */
function fromFixture(json) {
  return {
    name: 'fixture', bucket: 'fixture', shared: false, hasManifest: true, hasStyles: true, strayCss: [], variants: [],
    unrenderedVariants: [], lintRefusedVariants: [], axisProblems: [], capacityProblems: [], physical: 0,
    cardRowLabel: false, declaresCards: false, enriched: true, ...json,
  };
}

const real = (i) => !i.shared;

const clauses = [
  {
    id: 'component.files-both-ways',
    level: 'conditional',
    tier: 'static',
    applies: real,
    check: (i) => {
      if (i.hasManifest && !i.hasStyles) return `${i.name}.manifest.json has no ${i.name}.styles.css beside it: a component with no layout`;
      if (!i.hasManifest && i.hasStyles) return `${i.name}.styles.css has no ${i.name}.manifest.json beside it: CSS the engine never lists`;
      if (!i.hasManifest) return `${i.bucket ? `lib/components/${i.bucket}/${i.name}` : `lib/components/${i.name}`}/ holds no manifest: a folder with a name that is not a component (shared folders start with '_')`;
      return null;
    },
    fixtures: { fails: 'css-without-manifest', passes: 'conforming' },
    reach: 70,
    catches: [],
    catchesNone: 'All 75 components have both files on 2026-10-16 (measured). The note found the CSS-only case live in `_qr-card/`; that folder is a shared sheet, which `css-wired` checks instead.',
    added: ADDED,
    why: `${NOTE} §3.3`,
  },
  {
    id: 'component.css-wired',
    level: 'conditional',
    tier: 'static',
    applies: (i) => i.strayCss.length > 0,
    check: (i) => {
      const loose = i.strayCss.filter((s) => !s.wired).map((s) => s.file);
      return loose.length ? `${loose.join(', ')} is a stylesheet nothing in tools/build-css.js names, so it never ships` : null;
    },
    fixtures: { fails: 'stray-css-unwired', passes: 'stray-css-wired' },
    reach: 1,
    catches: [],
    catchesNone: 'Both stray sheets (`_qr-card/qr-general.css`, `_chart-family/marks.generated.css`) were wired on 2026-10-16. The audit found `_qr-card` invisible to every gate; this makes its wiring a checked fact. On 2026-11-02 the chart finish sheet became the charts plugin\'s declared `styles.generated.css` role, so `_qr-card` is the one stray sheet left.',
    added: ADDED,
    why: `${NOTE} §3.3`,
  },
  {
    id: 'component.variants-rendered',
    level: 'conditional',
    tier: 'static',
    applies: (i) => real(i) && i.variants.length > 0,
    check: (i) => (i.unrenderedVariants.length ? `no gallery slide shows ${i.unrenderedVariants.join(', ')}: the render tier never sees a variant the gallery does not draw` : null),
    fixtures: { fails: 'variant-not-in-gallery', passes: 'conforming-variant' },
    reach: 40,
    catches: [],
    catchesNone: 'All 224 variants are drawn on 2026-10-16 (cards-grid and cards-stack `numbered` by footer, since an ordered list is the variant). It is the reach guarantee for the render tier, which renders the galleries.',
    added: ADDED,
    why: `${NOTE} §6.2 Family A`,
  },
  {
    id: 'component.variant-known-to-lint',
    level: 'conditional',
    tier: 'static',
    applies: (i) => real(i) && i.variants.length > 0,
    check: (i) => (i.lintRefusedVariants.length ? `lint:deck calls ${i.lintRefusedVariants.join(', ')} an unknown class, though the manifest lists it` : null),
    fixtures: { fails: 'variant-lint-refuses', passes: 'conforming-variant' },
    reach: 40,
    catches: [],
    catchesNone: 'Every manifest variant lints clean on 2026-10-16. It keeps the manifest and the linter from drifting apart.',
    added: ADDED,
    why: `${NOTE} §6.2 Family A`,
  },
  {
    id: 'component.axes-coherent',
    level: 'if-present',
    tier: 'static',
    applies: (i) => real(i) && i.hasManifest,
    check: (i) => (i.axisProblems.length ? i.axisProblems.join('; ') : null),
    fixtures: { fails: 'axis-member-not-a-variant', passes: 'conforming' },
    reach: 70,
    catches: [],
    catchesNone: 'Every declared `variantAxes` is coherent on 2026-10-16. It keeps an exclusive axis from naming a variant that no longer exists.',
    added: ADDED,
    why: `${NOTE} §6.2 Family A`,
  },
  {
    id: 'component.capacity-coherent',
    level: 'if-present',
    tier: 'static',
    applies: (i) => real(i) && i.hasManifest,
    check: (i) => (i.capacityProblems.length ? i.capacityProblems.join('; ') : null),
    fixtures: { fails: 'capacity-out-of-order', passes: 'conforming' },
    reach: 70,
    catches: [],
    catchesNone: 'Every declared capacity is ordered and every escalateTo names something real on 2026-10-16. Whether the declared number is TRUE (measured at `soft`, §6.3 rule 3) needs a render and is not in this phase.',
    added: ADDED,
    why: `${NOTE} §6.3 rule 3`,
  },
  {
    id: 'component.logical-properties',
    level: 'conditional',
    tier: 'static',
    applies: (i) => real(i) && i.hasStyles,
    measure: (i) => i.physical,
    check: (i) => (i.physical ? `${i.physical} physical left/right declaration(s) in ${i.name}.styles.css: use margin-inline-*, padding-inline-*, inset-inline-*, text-align: start/end` : null),
    fixtures: { fails: 'physical-left-right', passes: 'conforming' },
    reach: 70,
    catches: ['2026-10-16: right-to-left text is in scope (§12.5) and component CSS carries hundreds of physical left/right declarations that do not mirror; the ratchet seeds today\'s count per component (see test/conformance/debt.json) and only lets it fall'],
    added: ADDED,
    why: `${NOTE} §12.5`,
  },
  {
    id: 'component.enriched',
    level: 'conditional',
    tier: 'static',
    applies: (i) => real(i) && i.hasManifest,
    check: (i) => (i.enriched ? null : `${i.name}.manifest.json has none of sample, whenToUse, antiPatterns, related or variantDocs, so tools/build-component-docs.js and tools/build-galleries.js skip it without a word: no docs page, no gallery`),
    fixtures: { fails: 'not-enriched', passes: 'conforming' },
    reach: 70,
    catches: [],
    catchesNone: 'All 75 manifests are enriched on 2026-10-17 (measured). `isEnriched` exists so a not-yet-migrated component does not fail a bulk run; this makes the skip a failure instead of a silent default, so a new component cannot ship with no page and no gallery.',
    added: '2026-10-17',
    why: `${NOTE} §9 row 2`,
  },
  {
    id: 'component.card-row-labeled',
    level: 'conditional',
    tier: 'static',
    applies: real,
    check: (i) => (typeof i.cardRowLabel === 'boolean' || i.cardRowLabel === 'candidate' ? null : `${i.cardRowLabel === null ? 'no label' : `label ${JSON.stringify(i.cardRowLabel)} is not true or false`} in test/conformance/card-row-corpus.json (labels, or candidates with a reason): say whether ${i.name} has a row of equal cards`),
    fixtures: { fails: 'card-row-unlabeled', passes: 'conforming' },
    reach: 70,
    catches: ['2026-10-15: nothing asked whether a component SHOULD declare `cards`; stats, actors and kpi had card rows and never did (§3.1 row 1)'],
    added: ADDED,
    why: `${NOTE} §12.2`,
  },
  {
    id: 'component.cards-declared',
    level: 'conditional',
    tier: 'static',
    applies: (i) => real(i) && i.cardRowLabel === true,
    check: (i) => (i.declaresCards ? null : `${i.name} has a card row (corpus) but no \`align\` default in its manifest, so a deck's \`align:\` does not place its row`),
    fixtures: { fails: 'card-row-undeclared', passes: 'card-row-declared' },
    reach: 20,
    catches: ['2026-10-15: stats, actors and kpi hard-code their own card alignment and ignore a deck\'s `align:` (resolve-align.js:31; stats.styles.css:147; actors.styles.css:31,48; kpi.styles.css:649); all three adopted `cards` on 2026-10-16 (owner ruling, demo deck examples/cards-stats-actors-kpi.md), so the clause passes on all 23 labeled components'],
    added: ADDED,
    why: `${NOTE} §12.2`,
  },
];

/**
 * The RENDER clauses: declared here so the checklist shows the whole contract, run by
 * tools/conformance-render.js, report-only until the owner sets the per-PR budget (§12.4).
 * Not evaluated by lib/conformance/run.js.
 */
const renderClauses = [
  { id: 'component.render.fits', axes: ['variant'], what: 'every variant slide fits its frame (the shared overflow oracle)', status: 'report-only', why: `${NOTE} §6.2 Family A` },
  { id: 'component.render.contrast', axes: ['variant', 'theme', 'scheme'], what: 'every text run meets WCAG AA in every shipped palette, light and dark (the shared contrast probe, large text not exempted)', status: 'report-only', why: `${NOTE} §3.1` },
  { id: 'component.render.axe', axes: ['variant'], what: 'axe-core finds no violation other than contrast on any variant slide', status: 'report-only', why: `${NOTE} §6.2 Family A` },
  { id: 'component.render.card-row', axes: ['variant'], what: 'the geometric card-row trigger agrees with the hand-labeled corpus; its hit and miss rate is published (§6.3 rule 6)', status: 'report-only', why: `${NOTE} §6.3 rule 6` },
];

module.exports = {
  kind: 'component',
  title: 'Component',
  summary: 'Every folder under lib/components/: manifest and stylesheet both ways, every variant drawn and known to lint, coherent axes and capacity, logical (RTL-safe) properties, a labeled card row that declares an `align` default. Rendered clauses run nightly, report-only, and on demand for the components a diff touches.',
  context: () => context(),
  contextAt: context,
  measure,
  enumerate,
  instanceId: (i) => i.name,
  fromFixture,
  clauses,
  renderClauses,
  physicalCount,
};
