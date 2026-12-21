#!/usr/bin/env node
/**
 * conformance-render — the RENDER tier of the component contract, report-only.
 *
 * Design: engineering/decisions/2026-10-15-conformance-harness.md §6.2 (component row), §6.4,
 * §9 phase 2, §12.4. The static clauses of `lib/conformance/kinds/component.contract.js` read
 * files; the clauses here need a browser. They share ONE deck and ONE render:
 *
 *   deck      every slide of every component's generated gallery (75 galleries, one slide per
 *             variant — the tier `component.variants-rendered` keeps honest), joined into a single
 *             Marp deck. Not the hand-written baseline gallery, which misses 18 components.
 *   render    once, through the same emulator every integration test uses (`runEmulator`).
 *   themes    `tools/palette-sweep.js` re-themes the rendered page in place for every shipped
 *             palette (33 files; light and dark are separate palettes), so theme × scheme costs
 *             a probe per palette, not a render. The sweep proves it matches a native render
 *             (`tools/palette-native.js` is the nightly referee).
 *   probes    the contrast PROBE every contrast gate shares (`tools/check-slide-contrast.js`, HARD
 *             RULE #15), the overflow oracle (`lib/core/overflow-probe.js`, HARD RULE #1), axe-core
 *             with its contrast rule off (the PROBE owns contrast), and the card-row trigger.
 *
 * REPORT-ONLY. Nothing here blocks a PR: `component.render.*` clauses are marked
 * `status: 'report-only'`. The nightly (`integration-nightly.yml`) runs the whole matrix through
 * `test/integration/components/component-conformance.test.js` with `CONFORMANCE_RENDER=1`, and CI
 * runs `--changed` per PR. The test fails only when the harness itself is blind or a probe cannot
 * bite — never on a finding. §12.4 says the per-PR render
 * budget is measured here and brought to the owner before any of it blocks.
 *
 * PER PR (`--changed`, owner ruling 2026-10-16): only the components whose folder the diff touches,
 * every cheap probe, and the contrast sweep over three palettes (`PR_THEMES`: light, dark, and the
 * concrete palette that trips the most near-misses) instead of all 33, which the nightly runs.
 * Measured: `list-steps` (21 slides) takes 8 s wall across the three; the heaviest component (`map`) extrapolates to about 25 s. A shared
 * file (lib/core, lattice.css) is NOT mapped to components here: the nightly covers it.
 *
 * THE COMPONENT MATRIX (engineering/decisions/2026-11-29-check-the-seam.md §5, §6 C1–C2). The same
 * harness, crossed with the deck settings that change geometry. A cell is one component × variant
 * (its manifest sample: 340 cells); a profile is a few settings at their worst (tools/lib/
 * matrix-settings.js); one deck per profile × size family. Every flag is report-only, like the rest:
 *   --settings   render every setting value ALONE on the 340 cells and check its class (legibility
 *                leaves geometry alone, adds-room moves no slot); `--write` records the verdicts and
 *                each value's reach in test/conformance/matrix-reach.json, which prunes the profiles.
 *   --plan       profile A, pruned by that record: cells per profile × family (`--capacity-count`).
 *   --profiles   run the plan: per cell, the engine's clip stamp, text out of frame, the type floor,
 *                and a clip lint did not announce (`silent-clip`). `--repeat=3` checks every cell is
 *                stable; `--profile=a,b`, `--families=wide,tall`, `--with-capacity`;
 *                `--cells-from=<deck.md>` or `--cells=galleries` run those slides as cells instead
 *                (`--cells=all`: the catalog and the galleries). At the reference profile each
 *                cell's page count is checked against test/conformance/matrix-pages.json: more
 *                pages is `split-grew`; `--write-pages` re-records it from a whole, stable run.
 *   --capacity   the content-length axis alone: each count-budgeted cell at lint's limit and one past.
 *   --seam       check-seam's ground-unknown rows, scored on the rendered cells in every palette.
 *
 * Usage:
 *   node tools/conformance-render.js [--only=a,b] [--themes=a,b] [--json=out.json]
 *                                    [--no-axe] [--no-themes] [--changed[=<base ref>]]
 *   node tools/conformance-render.js --settings [--write] [--sizes=wide,…] [--keys=a,b] [--jobs=N]
 *   node tools/conformance-render.js --plan | --profiles | --capacity | --seam [--only=a,b] [--json=f]
 */
const fs = require('node:fs');
const { classEntries } = require('../lib/core/class-entries.mjs');
const { metaComment } = require('../lib/core/meta-comment.mjs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

/** The palettes the per-PR run sweeps: a light one, a dark one, and the one with the most near-misses. */
const PR_THEMES = ['indaco', 'indaco-dark', 'concrete'];

/**
 * The components a diff touches: every `lib/components/<bucket>/<name>/` path (or a flat
 * `lib/components/<name>/`) between `base` and HEAD. `null` when git cannot say (no such ref).
 */
function changedComponents(base = 'origin/main') {
  const { execFileSync } = require('node:child_process');
  let out;
  try {
    out = execFileSync('git', ['diff', '--name-only', base, 'HEAD'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
  const { classifyPath } = require('../lib/conformance/changed-paths');
  const names = new Set();
  for (const f of out.split('\n')) {
    const c = classifyPath(f);
    if (c.kind === 'component') names.add(c.name);
  }
  return [...names].sort();
}

/** Every component directory with a generated gallery, as `{ name, bucket, file }`, sorted. */
function galleryFiles(only = null) {
  // Every component (`loadAll`: the buckets AND the plugins' kinds, where the chart kinds live), its
  // gallery beside its manifest (`componentDir`).
  const { loadAll, componentDir, manifestBucket } = require('../lib/components');
  const out = [];
  for (const m of loadAll()) {
    const file = path.join(componentDir(m), `${m.name}.gallery.md`);
    if (fs.existsSync(file) && (!only || only.includes(m.name))) out.push({ name: m.name, bucket: manifestBucket(m), file });
  }
  return out.sort((a, c) => a.name.localeCompare(c.name));
}

/** A gallery without its front matter. */
function galleryBody(file) {
  const src = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = src.match(/^---\n[\s\S]*?\n---\n/);
  return (m ? src.slice(m[0].length) : src).trim();
}

/** A gallery's front-matter `header:` — "Lattice · <component>" — which names it on every slide. */
function galleryHeader(file) {
  const m = fs.readFileSync(file, 'utf8').match(/^header:\s*"([^"]*)"/m);
  return m ? m[1] : null;
}

/**
 * The matrix deck: every gallery's slides, in component order, under one front matter. `form: on`
 * matches the deck-wide default (component-invariants.test.js explains why it is not optional).
 *
 * A gallery's own `header:` is what the real gallery prints on each of its slides, and it names
 * the component. Joining 75 galleries loses their separate front matter, so each slide gets a
 * local `_header` directive carrying it. The rendered `<header>` then names the slide's component
 * exactly — on every page auto-split makes too — with no counting of slides, and no extra class
 * for the engine to mistake for a component (it warns on one).
 */
function buildMatrixDeck(files) {
  const headers = new Map();
  const parts = files.map((f) => {
    const header = galleryHeader(f.file);
    if (!header) throw new Error(`conformance-render: ${path.relative(ROOT, f.file)} has no front-matter header:`);
    if (headers.has(header)) throw new Error(`conformance-render: galleries ${headers.get(header)} and ${f.name} share the header "${header}"`);
    headers.set(header, f.name);
    // The header goes above every slide's class line, in either spelling, and is written as a record (record note §15,
    // slice C): the generators write their own slides as records, the samples still as `<!-- _class: … -->`.
    const lead = metaComment({ header });
    return galleryBody(f.file)
      .split('\n')
      .map((l) => (classEntries(l).length ? `${lead}\n${l}` : l))
      .join('\n');
  });
  // `size: 4k` is the canvas the shared contrast exemptions are calibrated to (a watermark counts as
  // decoration at fs >= 200, which a 1280 px hd canvas never reaches) and the one palette-sweep's
  // gallery deck uses; the galleries ship at hd, and cqi units keep layout the same across sizes.
  const md = `---\nmarp: true\nsize: 4k\npalette: indaco\nform: on\npagination: true\n---\n\n${parts.join('\n\n---\n\n')}\n`;
  return { md, headers };
}

// ── browser-side probes (serialized into the page; no closures) ──────────────────────────────

/** Per slide: overflow verdict from the shared probe. Evaluated once; geometry is palette-blind. */
const OVERFLOW_PAGE = (src, clipSel, ignoreSel) => {
  // eslint-disable-next-line no-new-func
  const probe = new Function(`return (${src})`)();
  return [...document.querySelectorAll('section[data-lattice-slide]')].map((s) => {
    const r = probe(s, clipSel, 12, ignoreSel);
    return { slide: Number(s.getAttribute('data-lattice-slide')), cls: [...s.classList].join(' '), over: Boolean(r.over), scrollH: r.scrollH, clientH: r.clientH };
  });
};

/**
 * The card-row trigger (§6.3 rule 6: geometry, not markup). A card row is sibling boxes that
 * (1) are visibly boxes: a painted background, or a border on at least THREE sides (a one-sided
 * rule is a rail, not a box), (2) are at least 60 x 40 px, (3) share one parent, and either
 * (a) THREE OR MORE have the same height to within 1 px (a flex row of cards hugs its text, so
 * widths differ: `stats`), or (b) two or more have the same width AND height (a pair of panels:
 * `decision`, `compare-prose`). Per slide it returns the largest group.
 * Scored 2026-10-17 against test/conformance/card-row-corpus.json with the component-level
 * rule in `summarize` (a third of the component's own slides): see the decision note §13.5.
 */
const CARD_ROW_PAGE = () => {
  const paintsBox = (cs) => {
    const bg = cs.backgroundColor;
    const filled = bg && bg !== 'transparent' && !/^rgba\(0, 0, 0, 0\)/.test(bg);
    const sides = ['Top', 'Right', 'Bottom', 'Left'].filter((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none').length;
    return filled || sides >= 3;
  };
  const out = [];
  for (const s of document.querySelectorAll('section[data-lattice-slide]')) {
    let best = 0;
    for (const parent of s.querySelectorAll('*')) {
      const rects = [...parent.children].filter((k) => {
        const r = k.getBoundingClientRect();
        return r.width >= 60 && r.height >= 40 && paintsBox(getComputedStyle(k));
      }).map((k) => k.getBoundingClientRect());
      if (rects.length < 2) continue;
      const most = (same) => Math.max(...rects.map((a) => rects.filter((b) => same(a, b)).length));
      const equal = most((a, b) => Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1);
      const sameHeight = most((a, b) => Math.abs(a.height - b.height) <= 1);
      best = Math.max(best, equal, sameHeight >= 3 ? sameHeight : 0);
    }
    out.push({ slide: Number(s.getAttribute('data-lattice-slide')), cls: [...s.classList].join(' '), cardRow: best >= 2, size: best });
  }
  return out;
};

/** A component "has a card row" when at least this share of its own slides trigger. One slide in a
 *  gallery (a diagram's table, a glossary's grid) is not the component's form. */
const CARD_ROW_SHARE = 1 / 3;

/** Per slide, section classes and slide number — to attribute rows to a component. */
const SLIDE_INDEX_PAGE = () => [...document.querySelectorAll('section[data-lattice-slide]')].map((s) => ({
  slide: Number(s.getAttribute('data-lattice-slide')), cls: [...s.classList], header: (s.querySelector(':scope > header')?.textContent || '').trim(),
}));

/** The classes a gallery generates on its own slides: the title, the closing, the anti-pattern. */
const GENERATED_CLASSES = new Set(['title', 'closing', 'cards-stack']);

/**
 * Which component owns a slide: the gallery named by its `<header>`, unless the slide is one the
 * gallery generates. Owned = it carries the host's class, OR it carries none of the GENERATED
 * classes. The second clause exists because a LAYOUT consumes its own class: `columns` and `rows`
 * never reach the rendered `<section class>`, so a class test credited them with zero slides
 * (found by the first nightly run in CI, 2026-10-16).
 * @param {{header: string, cls: string[]}} s one slide from SLIDE_INDEX_PAGE
 * @param {Map<string, string>} headers gallery header text → component name
 * @returns {string | null} the component, or null for a generated or headerless slide
 */
function ownerOf(s, headers) {
  const host = headers.get(s.header) ?? null;
  return host && (s.cls.includes(host) || !s.cls.some((c) => GENERATED_CLASSES.has(c))) ? host : null;
}

/** The overflow verdict for every slide of the page, from the shared probe. */
function probeOverflow(page) {
  const { PROBE_SRC, CLIP_CELL_SELECTOR, IGNORED_CLIP_SELECTOR } = require('../lib/core/overflow-probe');
  return page.evaluate(OVERFLOW_PAGE, PROBE_SRC, CLIP_CELL_SELECTOR, IGNORED_CLIP_SELECTOR);
}

/** The card-row trigger on every slide of the page. */
function probeCardRows(page) {
  return page.evaluate(CARD_ROW_PAGE);
}

/**
 * axe-core on every slide, contrast off (the contrast PROBE owns it), in chunks.
 *
 * axe flattens the WHOLE document on every run, so one run per slide on an 858-slide page is
 * quadratic: 57 ms a run on 73 slides, and the full page overran puppeteer's 180 s call limit.
 * So the sections are lifted out (a comment marks each one's place), put back one chunk at a time,
 * and axe runs on a document only a chunk long. Structural rules (alt text, names, roles, order)
 * do not depend on the slides that are absent. Everything is restored before this returns.
 */
async function probeAxe(page, chunk = 40) {
  const axeSrc = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  await page.evaluate(axeSrc);
  const total = await page.evaluate(() => {
    window.__confHeld = [...document.querySelectorAll('section[data-lattice-slide]')].map((node) => {
      const mark = document.createComment('conf-slot');
      node.replaceWith(mark);
      return { node, mark };
    });
    return window.__confHeld.length;
  });
  const out = [];
  try {
    for (let from = 0; from < total; from += chunk) {
      out.push(...await page.evaluate(async (a, b) => {
        const held = window.__confHeld.slice(a, b);
        for (const h of held) h.mark.replaceWith(h.node);
        const found = [];
        try {
          const r = await window.axe.run(document, {
            // The same rule set test/integration/invariants/axe-a11y.test.js runs. Contrast is the
            // PROBE's job. `page-has-heading-one`, `landmark-one-main` and `region` judge a whole
            // PAGE, and a slide is a section of one: a deck's slides lead with h2 by design, so they
            // would fire on every gallery and say nothing about a component.
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
            rules: { 'color-contrast': { enabled: false }, 'page-has-heading-one': { enabled: false }, 'landmark-one-main': { enabled: false }, region: { enabled: false } },
            resultTypes: ['violations'],
          });
          for (const v of r.violations) {
            for (const n of v.nodes) {
              const sec = document.querySelector(n.target[0])?.closest('section[data-lattice-slide]');
              found.push({ slide: sec ? Number(sec.getAttribute('data-lattice-slide')) : null, id: v.id, impact: v.impact, html: n.html.slice(0, 120) });
            }
          }
        } finally {
          for (const h of held) { const m = document.createComment('conf-slot'); h.node.replaceWith(m); h.mark = m; }
        }
        return found;
      }, from, from + chunk));
    }
  } finally {
    await page.evaluate(() => { for (const h of window.__confHeld) h.mark.replaceWith(h.node); delete window.__confHeld; });
  }
  return out;
}

/**
 * Render a deck to the emulator's HTML, without the PDF. The PDF is the slow, fragile half: an
 * 858-slide deck's PDF write timed out at Chromium's 30 s protocol limit, and nothing here reads
 * it. An `.html` output stops after the page the PDF would have been printed from.
 */
function renderHtmlOnly(mdFile, { timeout = 600000 } = {}) {
  // `LATTICE_CSS_TRIM=off`: the palette sweep swaps the whole sheet between its sentinels, which the
  // plain `.html`'s trim would drop (lib/core/export-shell-marks.js). The same applies in renderCellDeck.
  const { execFileSync } = require('node:child_process');
  const out = mdFile.replace(/\.md$/, '.html');
  fs.rmSync(out, { force: true }); // never let a stale page pass the size check below
  execFileSync(process.execPath, [path.join(ROOT, 'lattice.js'), mdFile, path.join(ROOT, 'dist', 'lattice.css'), out, 'indaco', '-q'], { cwd: ROOT, env: { ...process.env, LATTICE_CSS_TRIM: 'off' }, stdio: ['ignore', 'pipe', 'pipe'], timeout, maxBuffer: 1 << 28 });
  if (!fs.existsSync(out) || fs.statSync(out).size < 10000) throw new Error(`conformance-render: no HTML at ${out}`);
  return out;
}

// ── the run ──────────────────────────────────────────────────────────────────────────────────

const now = () => Number(process.hrtime.bigint() / 1000000n);

/** How many slides one page carries. The palette sweep is superlinear in page size (measured: 2.0 s
 *  a palette at 73 slides, 4.7 s at 200, 85.7 s at 858), so the deck is cut into pages of about this. */
const CHUNK_SLIDES = Number(process.env.CONF_CHUNK) || 150;

/** Slides a gallery contributes: one per `_class` directive (the galleries are generated). */
const slideCount = (file) => classEntries(galleryBody(file)).filter((e) => e.spot).length;

/** Pack galleries, in order, into chunks of at most `max` slides (one gallery is never split). */
function chunkFiles(files, max = CHUNK_SLIDES) {
  const chunks = [];
  let cur = [];
  let n = 0;
  for (const f of files) {
    const c = slideCount(f.file);
    if (cur.length && n + c > max) { chunks.push(cur); cur = []; n = 0; }
    cur.push(f);
    n += c;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

/**
 * Render the matrix and run every probe. Returns a plain report; prints nothing.
 *
 * The deck is rendered and probed in pages (`CHUNK_SLIDES`); slide numbers in the report are GLOBAL
 * (a page's offset added), so a slide is one number whichever page held it.
 *
 * @param {{ only?: string[]|null, themes?: string[]|null, axe?: boolean, sweepThemes?: boolean, chrome?: string, log?: (s: string) => void }} [opts]
 */
async function runMatrix(opts = {}) {
  const { only = null, axe = true, sweepThemes = true, log = () => {} } = opts;
  const puppeteer = require('puppeteer');
  const { sweep, offenders, listSweepThemes } = require('./palette-sweep');
  const { paneClasses } = require('../lib/core/pane-css');
  // The adjudicated decorative runs (a 440 px watermark letter, a quote glyph, an image backdrop the
  // probe cannot measure): the SAME ledger every other rendered contrast gate subtracts (HARD RULE #15).
  const { SANCTIONED_CONTRAST_EXEMPTIONS } = require('./contrast-exemptions');

  const timing = { renderMs: 0, loadMs: 0, overflowMs: 0, cardRowMs: 0, axeMs: axe ? 0 : null, sweepMs: sweepThemes ? 0 : null, pages: 0 };
  const files = galleryFiles(only);
  const themes = sweepThemes ? opts.themes || listSweepThemes() : [];
  if (sweepThemes) timing.themes = themes.length;
  const out = { generated: 0, files, index: [], slideOwner: new Map(), overflow: [], cardRows: [], axeViolations: axe ? [] : null, swept: null, timing };
  const perTheme = new Map(themes.map((th) => [th, { theme: th, rows: 0, applied: true, signature: new Set(), offenders: [] }]));
  let offset = 0;

  const browser = await puppeteer.launch({
    executablePath: opts.chrome || process.env.CHROME_PATH,
    args: ['--no-sandbox', '--font-render-hinting=none'],
  });
  try {
    for (const [ci, group] of chunkFiles(files).entries()) {
      const { md, headers } = buildMatrixDeck(group);
      const deckFile = path.join(ROOT, '.scratch', 'conformance-render', `component-matrix-${ci}.md`);
      fs.mkdirSync(path.dirname(deckFile), { recursive: true });
      fs.writeFileSync(deckFile, md);

      let t = now();
      const html = renderHtmlOnly(deckFile);
      timing.renderMs += now() - t;

      const page = await browser.newPage();
      try {
        await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
        t = now();
        await page.goto(`file://${html}`, { waitUntil: 'networkidle0' });
        await page.evaluate(async () => { try { await Promise.all([...document.fonts].map((f) => f.load().catch(() => {}))); await document.fonts.ready; } catch { /* no Font Loading API */ } });
        timing.loadMs += now() - t;

        const index = await page.evaluate(SLIDE_INDEX_PAGE);
        // A gallery also holds slides it GENERATES: a title, a closing, and a `cards-stack` anti-pattern
        // slide on 73 of 75. Those carry the gallery's header but not the component's own class, so
        // crediting them to the component would charge it with another component's markup. They are
        // probed (their findings are counted and printed as `generated`) but never credited to the component.
        for (const s of index) {
          const owner = ownerOf(s, headers);
          out.index.push({ ...s, slide: s.slide + offset });
          out.slideOwner.set(s.slide + offset, owner);
          if (headers.has(s.header) && !owner) out.generated++;
        }
        const shift = (rows) => rows.map((r) => ({ ...r, slide: r.slide + offset }));

        t = now();
        out.overflow.push(...shift(await probeOverflow(page)));
        timing.overflowMs += now() - t;

        t = now();
        out.cardRows.push(...shift(await probeCardRows(page)));
        timing.cardRowMs += now() - t;

        if (axe) {
          t = now();
          out.axeViolations.push(...(await probeAxe(page)).map((v) => ({ ...v, slide: v.slide == null ? null : v.slide + offset })));
          timing.axeMs += now() - t;
        }

        if (sweepThemes) {
          t = now();
          const swept = await sweep(page, themes, paneClasses(fs.readFileSync(html, 'utf8')));
          timing.sweepMs += now() - t;
          for (const p of swept.palettes) {
            const agg = perTheme.get(p.theme);
            agg.rows += p.rows.length;
            agg.applied = agg.applied && p.applied;
            agg.signature.add(p.signature);
            for (const r of offenders(p.rows, swept.unswept)) {
              if (SANCTIONED_CONTRAST_EXEMPTIONS.some((e) => e.match(r))) continue;
              const row = { ...r, page: String(Number(r.page) + offset) };
              agg.offenders.push(row);
            }
          }
        }
        offset += index.length;
        timing.pages++;
        log(`page ${ci + 1}: ${group.length} components, ${index.length} slides`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  if (sweepThemes) {
    out.swept = {
      palettes: [...perTheme.values()].map((p) => ({ theme: p.theme, rows: p.rows, applied: p.applied })),
      // Distinct painted canvases, over the palettes: the check that a swap which silently failed
      // would leave every palette identical.
      distinctPaints: new Set([...perTheme.values()].map((p) => [...p.signature].sort().join('+'))).size,
      offenders: new Map([...perTheme.values()].map((p) => [p.theme, p.offenders])),
    };
  }
  return out;
}

/**
 * Fold a matrix run into per-component findings and the card-row trigger's hit and miss rate
 * against the hand-labeled corpus (§6.3 rule 6). Pure: takes the report, returns plain data.
 *
 * @param {Awaited<ReturnType<typeof runMatrix>>} r
 * @param {Record<string, boolean>} labels  component → has a card row (test/conformance/card-row-corpus.json)
 */
function summarize(r, labels = {}) {
  const per = new Map(r.files.map((f) => [f.name, {
    name: f.name, slides: 0, overflow: [], cardRowSlides: 0, axe: [], contrast: new Map(), worst: null,
  }]));
  const at = (slide) => per.get(r.slideOwner.get(slide));
  // Findings on slides a gallery GENERATES (title, closing, anti-pattern) belong to no component, but
  // they are findings: counted here and printed, never dropped.
  const generated = { overflow: 0, contrast: 0, axe: 0 };
  // A slide with no `<header>` is a harness fault, UNLESS it is one the gallery generates and chose to
  // blank: the `diagram` gallery sets `_header: ''` on its own title and closing. Those are generated
  // slides like any other (their findings are counted, not dropped).
  const faulty = (s) => !s.header && !s.cls.some((c) => GENERATED_CLASSES.has(c));
  const headerless = new Set(r.index.filter(faulty).map((s) => s.slide));
  for (const s of r.index) { const o = at(s.slide); if (o) o.slides++; }
  // `unowned` = slides with no gallery header at all (a harness fault); generated slides are counted apart.
  const unowned = r.index.filter(faulty).map((s) => s.slide);
  for (const o of r.overflow) if (o.over) { const c = at(o.slide); if (c) c.overflow.push(o.slide); else if (!headerless.has(o.slide)) generated.overflow++; }
  for (const c of r.cardRows) if (c.cardRow) { const o = at(c.slide); if (o) o.cardRowSlides++; }
  const axeUnplaced = [];
  for (const v of r.axeViolations || []) { const o = at(v.slide); if (o) o.axe.push(v); else if (v.slide != null && !headerless.has(v.slide)) generated.axe++; else axeUnplaced.push(v); }
  if (r.swept) {
    for (const [theme, rows] of r.swept.offenders) {
      for (const row of rows) {
        const o = at(Number(row.page));
        if (!o) { if (!headerless.has(Number(row.page))) generated.contrast++; continue; }
        o.contrast.set(theme, (o.contrast.get(theme) || 0) + 1);
        if (!o.worst || row.r < o.worst.r) o.worst = { r: row.r, theme, slide: Number(row.page), text: row.text, tag: row.tag };
      }
    }
  }
  const trigger = { tp: [], fn: [], fp: [], tn: [] };
  for (const o of per.values()) {
    if (!Object.hasOwn(labels, o.name)) continue;
    const hit = o.slides > 0 && o.cardRowSlides / o.slides >= CARD_ROW_SHARE;
    trigger[labels[o.name] ? (hit ? 'tp' : 'fn') : (hit ? 'fp' : 'tn')].push(o.name);
  }
  const rate = (a, b) => (a + b ? a / (a + b) : null);
  return {
    components: [...per.values()],
    unowned,
    generated,
    axeUnplaced,
    trigger: { ...trigger, hitRate: rate(trigger.tp.length, trigger.fn.length), falseAlarmRate: rate(trigger.fp.length, trigger.tn.length) },
  };
}

/** The nightly log: timing, then findings by component, then the card-row trigger's rates. */
function formatReport(r, summary) {
  const t = r.timing;
  const sec = (ms) => (ms == null ? 'skipped' : `${(ms / 1000).toFixed(1)} s`);
  const lines = [
    '── component conformance, render tier (report-only) ──',
    `slides ${r.index.length} · components ${r.files.length} · palettes ${t.themes ?? 'not swept'}`,
    `time   render ${sec(t.renderMs)} · load ${sec(t.loadMs)} · overflow ${sec(t.overflowMs)} · card-row ${sec(t.cardRowMs)} · axe ${sec(t.axeMs)} · palette sweep ${sec(t.sweepMs)}`,
  ];
  lines.push(`slides: ${r.index.length - r.generated} component slides + ${r.generated} generated (title, closing, anti-pattern; probed, credited to no component)`);
  const unapplied = (r.swept?.palettes || []).filter((p) => !p.applied).map((p) => p.theme);
  if (unapplied.length) lines.push(`WARNING: the palette swap did not take for ${unapplied.join(', ')}`);
  if (summary.axeUnplaced?.length) lines.push(`axe: ${summary.axeUnplaced.length} violation(s) outside any slide: ${[...new Set(summary.axeUnplaced.map((v) => v.id))].join(', ')}`);
  if (summary.unowned.length) lines.push(`WARNING: ${summary.unowned.length} slide(s) with no gallery header`);
  const g = summary.generated;
  if (g && (g.overflow || g.contrast || g.axe)) lines.push(`findings on generated slides (credited to no component): overflow ${g.overflow} · contrast ${g.contrast} run-palette(s) · axe ${g.axe}`);
  const flagged = summary.components.filter((c) => c.overflow.length || c.axe.length || c.contrast.size);
  lines.push(`findings in ${flagged.length} of ${summary.components.length} components:`);
  for (const c of flagged) {
    const bits = [];
    if (c.overflow.length) bits.push(`overflow on ${c.overflow.length} slide(s)`);
    if (c.axe.length) bits.push(`axe ${[...new Set(c.axe.map((v) => v.id))].join(', ')}`);
    if (c.contrast.size) bits.push(`contrast under AA in ${c.contrast.size} palette(s), worst ${c.worst.r}:1 (${c.worst.theme}, "${String(c.worst.text).slice(0, 28)}")`);
    lines.push(`  ${c.name.padEnd(20)} ${bits.join(' · ')}`);
  }
  const tr = summary.trigger;
  const pct = (x) => (x == null ? 'n/a' : `${Math.round(x * 100)}%`);
  lines.push(`card-row trigger vs corpus: hit ${pct(tr.hitRate)} (${tr.tp.length} of ${tr.tp.length + tr.fn.length}) · false alarm ${pct(tr.falseAlarmRate)} (${tr.fp.length} of ${tr.fp.length + tr.tn.length})`);
  if (tr.fn.length) lines.push(`  missed:  ${tr.fn.join(', ')}`);
  if (tr.fp.length) lines.push(`  extra:   ${tr.fp.join(', ')}`);
  return lines.join('\n');
}

// ── the component matrix (engineering/decisions/2026-11-29-check-the-seam.md §5, §6 C1–C2) ─────
//
// The galleries above are the CORPUS the nightly probes; the matrix is the CATALOG: one cell per
// component × variant (its manifest `sample`, bare and under each declared variant: 80 base forms +
// 260 variants = 340 cells), rendered under a few worst-case PROFILES of the deck settings that
// change geometry (tools/lib/matrix-settings.js), at each size family. One deck per profile × size:
// cell i is slide i, and an auto-split page keeps its cell's number (`data-lattice-slide="i.k"`).

const SETTINGS_REACH = path.join(ROOT, 'test', 'conformance', 'matrix-reach.json');
/** The page-count baseline (§6 C2): each cell's pages at the reference profile, per family. Fenced. */
const PAGE_BASELINE = path.join(ROOT, 'test', 'conformance', 'matrix-pages.json');

/**
 * Every cell: `{ id, component, variant, cls, body }`, in catalog order. `id` is the component, or
 * `component variant`. A component with no `sample` has no cell, and is returned in `missing`.
 * @param {string[]|null} [only]
 */
function matrixCells(only = null) {
  const { loadAll } = require('../lib/components');
  const { splitSample } = require('./lib/modifier-probe');
  const cells = [];
  const missing = [];
  for (const m of loadAll()) {
    if (only && !only.includes(m.name)) continue;
    if (!m.sample) { missing.push(m.name); continue; }
    const s = splitSample(m.sample, m.name);
    for (const v of [null, ...(m.variants || [])]) {
      const cls = [m.name, ...s.tokens, ...(v && !s.tokens.includes(v) ? v.split(/\s+/) : [])].join(' ');
      cells.push({ id: v ? `${m.name} ${v}` : m.name, component: m.name, variant: v, cls, body: s.body });
    }
  }
  return { cells, missing };
}

/**
 * Any deck's slides as cells (`--cells-from=<deck.md>`; `--cells=galleries` for every component's
 * generated gallery): each slide that names a class is a cell, its first class token the component.
 * This is how a recorded escape is replayed as a cell on its pre-fix commit (#2059's ledger slide,
 * #3131's roadmap gallery at portrait), and the seed of the deck corpus C4 keeps (§6 C4).
 * @param {string} file
 */
function deckCells(file) {
  const { splitSample } = require('./lib/modifier-probe');
  // The authoring cores' own splitter (a `---` inside a code fence is not a slide break).
  const { splitTopLevel } = require('../lib/authoring/slide-split');
  const src = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const chunks = splitTopLevel(src);
  const slides = /^---\n/.test(src) ? chunks.slice(2) : chunks;
  const name = path.basename(file, '.md');
  const cells = [];
  slides.forEach((s, n) => {
    if (!classEntries(s).length) return;
    // splitSample reads a sample's first slide, cutting at a `---` line; this chunk is already one
    // slide, so a `---` inside it (a Mermaid block's own front matter) is guarded through the call.
    const sp = splitSample(s.replace(/^---([ \t]*)$/gm, '\uE000$1'), '\u0000');
    if (!sp.tokens.length) return;
    const body = sp.body.replace(/^\uE000/gm, '---');
    // `key`: the slide by content, not position, so inserting a gallery slide does not renumber what
    // `--delta` compares (an id is `p<n>`, and every slide after an insert moves).
    const key = require('node:crypto').createHash('sha256').update(`${name}\n${sp.tokens.join(' ')}\n${body}`).digest('hex').slice(0, 12);
    cells.push({ id: `${name} p${n + 1}`, key, component: sp.tokens[0], variant: sp.tokens.slice(1).join(' ') || null, cls: sp.tokens.join(' '), body });
  });
  return cells;
}

/** Every component gallery's slides as cells, the generated title, closing and anti-pattern slides left out. */
function galleryCells(only = null) {
  return galleryFiles(only).flatMap((g) => deckCells(g.file).filter((c) => c.component === g.name || !GENERATED_CLASSES.has(c.component)));
}

/** Front matter for a profile at a size: the reference theme unless the profile names one. */
function profileFrontMatter(fm, size) {
  const lines = { palette: 'indaco', size, ...fm };
  return `---\n${Object.entries(lines).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n`;
}

/**
 * A panes slide can become several SLIDES, not pages of one: on a square, portrait or mobile deck
 * every panes slide splits into one slide per pane at the markdown (lib/core/panes.js
 * `installPaneSplit`, even under `--no-split`), and at 16:9 when its panes do not fit. Each new
 * slide takes the next slide number, so every cell after it was read as its neighbour's: a
 * catalog `columns` cell is 3 slides at portrait. The deck therefore closes each panes cell with a
 * BOUNDARY slide, and `cellBySlide` gives each cell its run of slide numbers from them. A cell
 * that may hold panes (the engine's `mayHavePanes`) gets one, whether or not it splits.
 */
const CELL_BOUNDARY = 'matrix-cell-boundary';
// The engine's own test (lib/core/pane-spec.js `mayHavePanes`), on the slide as the deck writes it:
// a `columns` or `rows` class splits its `###` panes with no `pane=` marker at all (#3674's checker:
// `columns.gallery p3`). It over-matches on purpose, and an extra boundary is harmless.
const hasPanes = (c) => require('../lib/core/pane-spec').mayHavePanes(`<!-- @meta{class="${c.cls}"} -->\n\n${c.slide ?? c.body}`);

/**
 * One deck: cell i is slide i (1-based), a panes cell then a boundary slide (`boundaries: false`
 * leaves them out, for lint, which numbers the source slides). `slides` overrides a cell's body
 * (the capacity profile).
 */
function buildCellDeck(cells, fm, size, { boundaries = true } = {}) {
  const slides = [];
  for (const c of cells) {
    slides.push(`<!-- @meta{class="${c.cls}"} -->\n\n${c.slide ?? c.body}\n`);
    if (boundaries && hasPanes(c)) slides.push(`<!-- @meta{footer="${CELL_BOUNDARY}"} -->\n\n## ${CELL_BOUNDARY}\n`);
  }
  return `${profileFrontMatter(fm, size)}\n${slides.join('\n---\n\n')}`;
}

/**
 * Slide number → 1-based cell index, from the rendered slides in order (`{id, boundary}`, as
 * GEOMETRY_PAGE reads them; `.2` pages share their slide's number). A cell without panes is one
 * slide; a panes cell is every slide up to its boundary. FAILS CLOSED: a count that does not add
 * up throws, because a shifted map would judge every later cell by its neighbour. Pure; unit-tested.
 * @returns {Map<number, number>}
 */
function cellBySlide(slides, cells) {
  const nums = [];
  const boundary = new Set();
  for (const sl of slides) {
    const n = Math.floor(Number(sl.id));
    if (nums.at(-1) !== n) nums.push(n);
    if (sl.boundary) boundary.add(n);
  }
  const map = new Map();
  let k = 0;
  const fail = (why) => { throw new Error(`component matrix: slides do not map to cells (${why}): ${nums.length} slides, ${cells.length} cells`); };
  cells.forEach((c, i) => {
    if (!hasPanes(c)) {
      if (k >= nums.length || boundary.has(nums[k])) fail(`cell ${i + 1} (${c.id}) has no slide`);
      map.set(nums[k++], i + 1);
      return;
    }
    const start = k;
    while (k < nums.length && !boundary.has(nums[k])) map.set(nums[k++], i + 1);
    if (k === start || k >= nums.length) fail(`panes cell ${i + 1} (${c.id}) has no slide or no boundary`);
    k++; // the boundary
  });
  if (k !== nums.length) fail(`${nums.length - k} slides past the last cell`);
  return map;
}

/** GEOMETRY_PAGE's pages with each page's `cell` mapped through `cellBySlide`; a boundary page's cell is null. */
function assignCells(pages, cells) {
  const map = cellBySlide(pages, cells);
  return pages.map((p) => ({ ...p, cell: p.boundary ? null : (map.get(Math.floor(Number(p.id))) ?? null) }));
}

/**
 * Per page: its cell (the integer part of `data-lattice-slide`), the engine's own clip stamp, and
 * the GEOMETRY of its slots: every box down to depth 2 under the section, chrome skipped, as
 * {d, p, t, x, y, w, h} relative to the section (p = the parent's index in the list, -1 for the
 * section). Half-pixel rounding: sub-pixel text noise is not a slot move.
 */
const GEOMETRY_PAGE = () => {
  const r2 = (n) => Math.round(n * 2) / 2;
  const CHROME = 'header, footer, style, script, .finish-layer, [data-lattice-chrome], [data-lattice-berth], .lattice-pagination, [data-lattice-pagination], .fit-berth, .fit-tab';
  return [...document.querySelectorAll('section[data-lattice-slide]')].map((s) => {
    const sr = s.getBoundingClientRect();
    const boxes = [];
    const walk = (el, depth, pi) => {
      for (const k of el.children) {
        if (k.matches(CHROME)) continue;
        const r = k.getBoundingClientRect();
        const i = boxes.length;
        if (r.width || r.height) boxes.push({ d: depth, p: pi, t: k.tagName, x: r2(r.x - sr.x), y: r2(r.y - sr.y), w: r2(r.width), h: r2(r.height) });
        if (depth < 2 && (r.width || r.height)) walk(k, depth + 1, i);
      }
    };
    walk(s, 0, -1);
    const id = s.getAttribute('data-lattice-slide');
    return {
      id, cell: Math.floor(Number(id)), boundary: s.getAttribute('data-footer') === 'matrix-cell-boundary', w: r2(sr.width), h: r2(sr.height),
      clipped: s.classList.contains('overflow') || s.classList.contains('clip-marked'),
      boxes,
    };
  });
};

/** Pages grouped by cell (1-based index → page rows, in order). */
function pagesByCell(pages) {
  const by = new Map();
  for (const p of pages) { if (!by.has(p.cell)) by.set(p.cell, []); by.get(p.cell).push(p); }
  return by;
}

const GEO_TOL = 1.5;
/** The most any setting scales type: hall labels about 1.95× (§3). An inset or gap grown past this did not grow with the type. */
const TYPE_SCALE_MAX = 2;
/** True when a length grew, by no more than the type's scale (a 0 inset cannot grow with the type). */
const grewWithType = (was, now) => was > GEO_TOL && now >= was - GEO_TOL && now <= was * TYPE_SCALE_MAX + GEO_TOL;

/**
 * A cell's verdict over all its slides: the first slide, then each later one (a panes cell's), the
 * first that is not "same" deciding. The page count is compared first, as `compareGeometry` does.
 */
function compareCell(ref, got) {
  const first = compareGeometry(ref, got);
  if (first.verdict !== 'same') return first;
  for (let k = 0; k < (ref.rest || []).length; k++) {
    const v = compareGeometry(ref.rest[k], got.rest[k]);
    if (v.verdict !== 'same') return { ...v, why: `slide ${k + 2}: ${v.why}` };
  }
  return first;
}

/**
 * Compare a cell's geometry under a setting with its reference geometry (each the cell's FIRST page,
 * plus the page count). Returns `same` (every box within half a pixel, same structure and pages),
 * `grows` (boxes grew or shrank, but every slot kept an anchor), or `moves` (a slot lost every
 * anchor, or two siblings changed from beside to below each other). Pure; unit-tested.
 *
 * A box keeps its horizontal anchor when its left inset, right inset, center offset (all against
 * its parent) or the gap to the sibling on its left is unchanged within GEO_TOL, or when that
 * sibling grew rightward and the gap did not shrink (room added before it). The same holds
 * vertically with the sibling above. So a bigger heading that pushes the list down GROWS; `align:
 * middle`, which moves the first block down with nothing above it growing, MOVES.
 *
 * `overflows` when content spills out of its box or the engine stamps the slide clipped (a capacity
 * finding, not an anchor one).
 *
 * @returns {{verdict: 'same'|'grows'|'moves'|'overflows', why: string|null}}
 */
function compareGeometry(ref, got) {
  if (ref.pages !== got.pages) return { verdict: 'moves', why: `pages ${ref.pages} → ${got.pages}` };
  const a = ref.boxes;
  const b = got.boxes;
  const sameShape = a.length === b.length && a.every((x, i) => x.t === b[i].t && x.p === b[i].p && x.d === b[i].d);
  // Content pushed past its box (or the engine's clip stamp): the cell ran out of room. That is a
  // capacity finding, reported apart: anchors stop meaning anything once a box overflows.
  const spill = (g) => g.boxes.reduce((m, x) => {
    if (x.p < 0) return m;
    const P = g.boxes[x.p];
    return Math.max(m, (x.y + x.h) - (P.y + P.h), (x.x + x.w) - (P.x + P.w), P.y - x.y, P.x - x.x);
  }, 0);
  if ((got.clipped && !ref.clipped) || spill(got) > spill(ref) + GEO_TOL) return { verdict: 'overflows', why: got.clipped ? 'the engine stamped it clipped' : 'a box spills out of its parent' };
  if (sameShape && a.every((x, i) => ['x', 'y', 'w', 'h'].every((k) => Math.abs(x[k] - b[i][k]) <= 0.5))) return { verdict: 'same', why: null };
  if (!sameShape) {
    // Boxes appeared or vanished (a chart dropped a label, a line wrapped into a new span). The
    // depth-0 slots must still line up one for one to be compared; if they do not, it moved.
    const top = (xs) => xs.filter((x) => x.d === 0).map((x) => x.t).join(',');
    if (top(a) !== top(b)) return { verdict: 'moves', why: 'the top-level slots changed' };
  }
  // Compare the boxes both sides have at the same position in the walk, depth 0 and 1 only when
  // the shape differs (deeper indexes no longer line up).
  const pairs = [];
  if (sameShape) a.forEach((x, i) => { pairs.push([i, x, b[i]]); });
  else {
    const at = (xs) => xs.map((x, i) => ({ x, i })).filter((o) => o.x.d === 0);
    const A = at(a);
    const B = at(b);
    A.forEach((o, k) => { pairs.push([o.i, o.x, B[k].x, B[k].i]); });
  }
  const parentOf = (xs, x) => (x.p >= 0 ? xs[x.p] : { x: 0, y: 0, w: ref.w, h: ref.h });
  const near = (u, v) => Math.abs(u - v) <= GEO_TOL;
  // The union box of a node and its siblings (same parent, same depth), or null for an only child.
  const groupOf = (xs, node) => {
    const sib = xs.filter((o) => o.p === node.p && o.d === node.d);
    if (sib.length < 2) return null;
    const x0 = Math.min(...sib.map((o) => o.x)); const y0 = Math.min(...sib.map((o) => o.y));
    return { x: x0, y: y0, w: Math.max(...sib.map((o) => o.x + o.w)) - x0, h: Math.max(...sib.map((o) => o.y + o.h)) - y0 };
  };
  const idxB = (pair) => (pair[3] ?? pair[0]);
  for (const pair of pairs) {
    const [ia, x, y] = pair;
    const ib = idxB(pair);
    const px = parentOf(a, x);
    const py = parentOf(b, y);
    // The previous sibling in the walk with the same parent, on each side.
    const prev = (xs, i, node) => { for (let j = i - 1; j >= 0; j--) if (xs[j].p === node.p && xs[j].d === node.d) return j; return -1; };
    const pa = prev(a, ia, x);
    const pb = prev(b, ib, y);
    const sa = pa >= 0 ? a[pa] : null;
    const sb = pb >= 0 ? b[pb] : null;
    // Reflow: the sibling relation (beside vs below) flipped.
    if (sa && sb) {
      const beside = (s, n) => n.x >= s.x + s.w - GEO_TOL && n.y < s.y + s.h - GEO_TOL;
      if (beside(sa, x) !== beside(sb, y)) return { verdict: 'moves', why: `${x.t} reflowed against its sibling` };
    }
    // The anchors of a box `n` inside a frame `f` (lead, trail, center offset) on one axis.
    const anchored = (pos, len, n, f, m, g) => {
      const lead = (u, w) => u[pos] - w[pos];
      const trail = (u, w) => (w[pos] + w[len]) - (u[pos] + u[len]);
      const mid = (u, w) => (u[pos] + u[len] / 2) - (w[pos] + w[len] / 2);
      // Padding written in type units grows with the type (a venue scales it): a leading inset
      // that grew by at most the type's own scale is room added, not a move.
      return near(lead(n, f), lead(m, g)) || near(trail(n, f), trail(m, g)) || near(mid(n, f), mid(m, g)) || grewWithType(lead(n, f), lead(m, g));
    };
    const keeps = (axis) => {
      const [pos, len] = axis === 'x' ? ['x', 'w'] : ['y', 'h'];
      if (anchored(pos, len, x, px, y, py)) return true;
      // A group of siblings centered or packed as one (a grid of cards, centered in its list): the
      // box holds its place in the group, and the group holds its anchor in the parent.
      const ua = groupOf(a, x);
      const ub = groupOf(b, y);
      if (ua && ub && anchored(pos, len, x, ua, y, ub) && anchored(pos, len, ua, px, ub, py)) return true;
      if (sa && sb) {
        const gapA = x[pos] - (sa[pos] + sa[len]);
        const gapB = y[pos] - (sb[pos] + sb[len]);
        if (near(gapA, gapB) || grewWithType(gapA, gapB)) return true;
        // Room added before it: the sibling's far edge moved on and the gap did not shrink.
        if ((sb[pos] + sb[len]) > (sa[pos] + sa[len]) + GEO_TOL && gapB >= gapA - GEO_TOL) return true;
      }
      return false;
    };
    if (!keeps('x')) return { verdict: 'moves', why: `${x.t} (depth ${x.d}) lost its horizontal anchor` };
    if (!keeps('y')) return { verdict: 'moves', why: `${x.t} (depth ${x.d}) lost its vertical anchor` };
  }
  return { verdict: 'grows', why: sameShape ? null : 'boxes appeared or vanished' };
}

/** The palette a cell deck renders in: its own `palette:` (the CLI argument outranks it, so it must say the same). */
function deckTheme(md) {
  const fm = md.match(/^---\n([\s\S]*?)\n---/);
  return (fm?.[1].match(/^palette:\s*(\S+)/m) || [null, 'indaco'])[1];
}

/**
 * Body cuts on an engine older than the fit report. Its CONTENT CLIPPED line counts a cut inside the
 * running footer too, which the current engine lists apart (`footerOnly`) and the matrix ignores, so
 * reading that line failed #3131's pre-fix cells on their `_footer:` text. Instead the engine's OWN
 * kernel (lib/core/overflow-probe.js) runs on its page, with the engine's own walk: a page past the
 * frame is the OVERFLOW line's, and a clip suspect counts only when a cut sits outside the footer
 * band (`chromeOnly`). A kernel too old to classify chrome counts every cut: wrong toward a fail.
 * Returns 1-based page numbers, as the log does.
 */
const BODY_CUTS_PAGE = ({ probeSrc, ccSrc, slidesSrc, clipSel, ignoreSel, bearerSel, tol }) => {
  const probe = new Function(`return (${probeSrc})`)();
  const cc = new Function(`return (${ccSrc})`)();
  const sections = new Function(`return (${slidesSrc})`)()(document);
  const out = [];
  sections.forEach((s, i) => {
    const p = probe(s, clipSel, tol, ignoreSel);
    if (p.over || !p.clipSuspect) return;
    const c = cc(s, ignoreSel, tol, bearerSel);
    if (c.cut && !c.chromeOnly) out.push(i + 1);
  });
  return out;
};
function bodyCutsArgs() {
  const o = require(path.join(ROOT, 'lib', 'core', 'overflow-probe'));
  const { DECK_SLIDES_SRC } = require(path.join(ROOT, 'lib', 'core', 'deck-slides'));
  return { probeSrc: o.PROBE_SRC, ccSrc: o.CONTENT_CLIPPED_SRC, slidesSrc: DECK_SLIDES_SRC, clipSel: o.CLIP_CELL_SELECTOR, ignoreSel: o.IGNORED_CLIP_SELECTOR, bearerSel: o.IGNORED_BEARER_SELECTOR, tol: o.FRAME_TOLERANCE };
}

/** Whether this checkout's engine writes LATTICE_FIT_REPORT (lattice.js, lib/cli/): only then does a missing report mean a failed render. */
let engineWritesFitReport;
function engineWritesFitReportNow() {
  if (engineWritesFitReport !== undefined) return engineWritesFitReport;
  const cli = path.join(ROOT, 'lib', 'cli');
  const files = [path.join(ROOT, 'lattice.js'), ...(fs.existsSync(cli) ? fs.readdirSync(cli).filter((f) => f.endsWith('.js')).map((f) => path.join(cli, f)) : [])];
  engineWritesFitReport = files.some((f) => fs.readFileSync(f, 'utf8').includes('LATTICE_FIT_REPORT'));
  return engineWritesFitReport;
}

/** Render a cell deck to HTML (split on unless `noSplit`), in its own temp directory. */
function renderCellDeck(md, tag, { noSplit = false, timeout = 600000 } = {}) {
  const os = require('node:os');
  const { spawn } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmatrix-'));
  const src = path.join(dir, `${tag}.md`);
  const out = path.join(dir, `${tag}.html`);
  fs.writeFileSync(src, md);
  return new Promise((resolve, reject) => {
    // `--size deck`: the deck's own `size:` decides, as in calibrate-core's renderProbe. The palette
    // argument outranks a deck's `palette:` (resolve-palette), so it is the profile's own theme, never a
    // fixed one: passing `indaco` rendered the second reference theme as indaco.
    const args = [path.join(ROOT, 'lattice.js'), src, out, deckTheme(md), '-q', '--size', 'deck', ...(noSplit ? ['--no-split'] : [])];
    // The engine's machine-readable fit verdict (LATTICE_FIT_REPORT, the one reader the export keeps
    // in step with its warnings), and no fit-grace re-render: the advice costs ~1.75× and nobody reads it here.
    const report = path.join(dir, 'fit.json');
    const env = { ...process.env, LATTICE_FIT_REPORT: report, LATTICE_FIT_GRACE: 'off', LATTICE_CSS_TRIM: 'off' };
    const p = spawn(process.execPath, args, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    p.stdout.on('data', (d) => { log += d; });
    p.stderr.on('data', (d) => { log += d; });
    let killed = false;
    const timer = setTimeout(() => { killed = true; p.kill('SIGKILL'); }, timeout);
    p.on('close', (code) => {
      clearTimeout(timer);
      // The HTML is written BEFORE the browser pass, so its presence proves nothing: a killed render
      // leaves an unsplit, unmeasured page. The fit report is written at the end of measurement, so
      // only a run that reached it, and was not killed, is a render.
      // An engine older than the report (it landed 2026-11-28, #3599) never writes it: a clean exit
      // with the HTML is then a render (`fit: null`), measured by `BODY_CUTS_PAGE` above, so a
      // pre-fix commit of an older escape still runs (#3131's did not before this).
      if (killed) { const e = new Error(`component matrix: ${tag} timed out after ${timeout} ms`); e.timeout = true; reject(e); return; }
      if (fs.existsSync(out) && fs.existsSync(report)) resolve({ html: out, dir, log, code, fit: JSON.parse(fs.readFileSync(report, 'utf8')) });
      else if (fs.existsSync(out) && code === 0 && !engineWritesFitReportNow()) resolve({ html: out, dir, log, code, fit: null });
      else reject(new Error(`component matrix: no HTML for ${tag} (exit ${code}): ${(log.match(/^\s*\w*Error:[^\n]*/m) || [''])[0].trim()}\n${log.slice(-800)}`));
    });
  });
}

/** Open a rendered page, fonts loaded, at the deck's own pixel size. */
async function openRendered(browser, html) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  await page.goto(`file://${html}`, { waitUntil: 'networkidle0', timeout: 300000 });
  await page.evaluate(async () => { try { await Promise.all([...document.fonts].map((f) => f.load().catch(() => {}))); await document.fonts.ready; } catch { /* no Font Loading API */ } });
  return page;
}

/** Per cell (index 1..n): { pages, clipped, boxes, w, h } from the first page. */
function cellGeometry(pages, n) {
  const by = pagesByCell(pages);
  const out = [];
  for (let i = 1; i <= n; i++) {
    const ps = by.get(i) || [];
    // Every slide's own geometry: a panes cell is 2 or 3 slides at square, tall and strip, and a
    // value that moves only the second pane must not read as "same" (#3674's checker).
    const rest = ps.slice(1).map((p) => ({ pages: 1, clipped: p.clipped, boxes: p.boxes, w: p.w, h: p.h }));
    out.push(ps.length ? { pages: ps.length, clipped: ps.some((p) => p.clipped), boxes: ps[0].boxes, w: ps[0].w, h: ps[0].h, rest } : { pages: 0, clipped: false, boxes: [], w: 0, h: 0, rest: [] });
  }
  return out;
}

/** Run `fn` over `items` with at most `jobs` in flight; results in item order. */
async function pooled(items, jobs, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, items.length)) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

/**
 * The cells whose render throws in the engine (the whole deck fails, so one cell would take 339
 * others with it). Halves the list until each failing half is one cell. Resolves to the crashing
 * cells with the engine's first error line; [] when the deck renders.
 */
async function findCrashCells(cells, fm, size, { noSplit = false } = {}) {
  const fails = async (list) => {
    try { const { dir } = await renderCellDeck(buildCellDeck(list, fm, size), 'crash', { noSplit }); fs.rmSync(dir, { recursive: true, force: true }); return null; } catch (e) {
      if (e.timeout) return 'timeout';
      return (String(e.message).match(/\w*Error:[^\n]*/) || ['the render failed'])[0];
    }
  };
  const walk = async (list) => {
    const why = await fails(list);
    if (!why) return [];
    if (list.length === 1) return [{ cell: list[0].id, error: why.trim() }];
    const mid = Math.ceil(list.length / 2);
    return [...await walk(list.slice(0, mid)), ...await walk(list.slice(mid))];
  };
  const found = await walk(cells);
  // The deck failed but no one cell does: two cells meeting, or something global. Named as such, never dropped.
  if (!found.length && await fails(cells)) return cells.map((c) => ({ cell: c.id, error: 'the deck fails but no single cell does (an interaction, or a global failure)', interaction: true }));
  return found;
}

/** What a value's render must show, by its class: legibility leaves geometry alone; adds-room moves no slot. */
const EXPECT = Object.freeze({
  legibility: 'same', 'non-visual': 'same', 'needs-content': 'same',
  'adds-room': 'grows', 'slot-moving': 'any', 'non-monotone': 'any', 'deck-level': 'any', bundle: 'any', reference: 'any',
});

/** A value's render, judged against its class. Pure. */
function judgeValue(cls, verdicts) {
  const moved = verdicts.filter((v) => v.verdict === 'moves').length;
  const grew = verdicts.filter((v) => v.verdict === 'grows').length;
  const overflowed = verdicts.filter((v) => v.verdict === 'overflows').length;
  const want = EXPECT[cls];
  // Running out of room is what adding room can do; it is the capacity profile's finding, not a slot move.
  const holds = want === 'any' || (want === 'same' ? moved + grew + overflowed === 0 : moved === 0);
  return { holds, moved, grew, overflowed, behaves: moved ? 'moves' : grew || overflowed ? 'grows' : 'same' };
}

/**
 * C1's proof: render every value of every classified register ALONE on the 340 reference cells and
 * compare each cell with the reference render. Returns, per value, its class, what its render did,
 * whether that holds, and the components it reaches (any cell not `same`). Movers and max-room are
 * also probed against max-room and at every size family, which is what prunes the profiles.
 *
 * @param {{ sizes?: string[], only?: string[]|null, jobs?: number, keys?: string[]|null, log?: (s: string) => void }} [opts]
 */
async function probeSettings(opts = {}) {
  const { only = null, jobs = 3, keys = null, log = () => {} } = opts;
  const ms = require('./lib/matrix-settings');
  const puppeteer = require('puppeteer');
  const { cells } = matrixCells(only);
  const families = opts.sizes || Object.keys(ms.SIZE_FAMILIES);
  const all = ms.classifyAll().rows.filter((r) => !keys || keys.includes(r.key));
  // The probes: every non-default value alone at the wide family (the classification); and, at
  // every family, max-room, the second reference theme and each mover (the reach). Each mover is
  // also rendered ON max-room and compared with max-room (owner, 2026-11-30, event 0f006eff): its
  // max-room profile then runs only the components it changes there (`planMatrix`).
  const room = ms.maxRoom();
  const jobsList = [];
  for (const fam of families) {
    jobsList.push({ fam, base: 'reference', fm: {}, tag: 'reference' });
    jobsList.push({ fam, base: 'max-room', fm: room, tag: 'max-room' });
  }
  for (const r of all) {
    if (r.isDefault) continue;
    const mover = r.class === 'slot-moving' || r.class === 'non-monotone';
    // The other 31 themes are paint: the sweep scores them, and no setting probe needs them.
    if (r.key === 'palette' && !ms.REFERENCE_THEMES.includes(r.value)) continue;
    for (const fam of families) {
      if (fam === 'wide' || mover || (r.key === 'palette' && ms.REFERENCE_THEMES.includes(r.value))) {
        jobsList.push({ fam, base: 'reference', fm: { [r.key]: r.value }, tag: `${r.key}=${r.value}`, row: r });
      }
    }
  }
  for (const p of ms.profiles()) {
    if (p.base !== 'max-room' || !p.mover) continue;
    const row = all.find((r) => r.key === p.mover.key && r.value === p.mover.value);
    if (row) for (const fam of families) jobsList.push({ fam, base: 'max-room', fm: p.fm, tag: p.id, row });
  }
  log(`${jobsList.length} renders of ${cells.length} cells`);
  const t0 = now();
  // A cell the engine cannot render at a family even on the reference is a finding of its own,
  // and is left out of that family's decks so the other cells still run (findCrashCells).
  const crashCells = {};
  const famCells = {};
  for (const fam of families) {
    crashCells[fam] = await findCrashCells(cells, {}, ms.SIZE_FAMILIES[fam], { noSplit: true });
    const out = new Set(crashCells[fam].map((c) => c.cell));
    famCells[fam] = cells.filter((c) => !out.has(c.id));
    if (out.size) log(`${fam}: ${[...out].join(', ')} crash the engine on the reference; left out at ${fam}`);
  }
  const browser = await puppeteer.launch({ executablePath: opts.chrome || process.env.CHROME_PATH, args: ['--no-sandbox', '--font-render-hinting=none'] });
  const crashes = [];
  const render = async (j) => {
    const md = buildCellDeck(famCells[j.fam], j.fm, ms.SIZE_FAMILIES[j.fam]);
    let rendered;
    try { rendered = await renderCellDeck(md, 'probe', { noSplit: true }); } catch (e) {
      // The engine threw on a value: a finding (the deck does not render at all), never a skip.
      const error = e.timeout ? 'timeout' : (String(e.message).match(/\w*Error:[^\n]*/) || ['the render failed'])[0];
      crashes.push({ fam: j.fam, tag: j.tag, error });
      return { crash: error };
    }
    const { html, dir } = rendered;
    try {
      const page = await openRendered(browser, html);
      try { return cellGeometry(assignCells(await page.evaluate(GEOMETRY_PAGE), famCells[j.fam]), famCells[j.fam].length); } finally { await page.close(); }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  };
  const verdictsOf = (fam, refG, gotG) => famCells[fam].map((c, i) => ({ cell: c.id, component: c.component, ...compareCell(refG[i], gotG[i]) }));
  const reachedBy = (verdicts) => [...new Set(verdicts.filter((v) => v.verdict !== 'same').map((v) => v.component))].sort();
  // The two bases first, so every other render is compared the moment it lands and dropped:
  // 700 renders of 340 cells' boxes do not fit in memory at once.
  const bases = new Map();
  const values = [];
  const reach = Object.fromEntries(families.map((f) => [f, {}]));
  try {
    const baseJobs = jobsList.filter((j) => !j.row);
    await pooled(baseJobs, jobs, async (j) => { const g = await render(j); bases.set(`${j.fam}|${j.tag}`, g.crash ? null : g); });
    // A base that crashes (max-room makes some other cell throw) is in `crashes`; what compares against it is skipped.
    for (const fam of families) reach[fam]['max-room'] = bases.get(`${fam}|max-room`) ? reachedBy(verdictsOf(fam, bases.get(`${fam}|reference`), bases.get(`${fam}|max-room`))) : null;
    let done = baseJobs.length;
    await pooled(jobsList.filter((j) => j.row), jobs, async (j) => {
      if (!bases.get(`${j.fam}|${j.base}`)) return;
      const got = await render(j);
      if (got.crash) {
        // A value that crashes reaches everything as far as pruning knows: its reach stays unset, which
        // the plan reads as "run unpruned" (planMatrix), never as "reaches nothing".
        if (j.base === 'reference' && j.fam === 'wide') values.push({ key: j.row.key, value: j.row.value, class: j.row.class, holds: false, behaves: 'crashes', moved: 0, grew: 0, overflowed: 0, reached: [], counterExamples: [got.crash] });
        return;
      }
      const verdicts = verdictsOf(j.fam, bases.get(`${j.fam}|${j.base}`), got);
      const reached = reachedBy(verdicts);
      const mover = j.row.class === 'slot-moving' || j.row.class === 'non-monotone';
      const isTheme = j.row.key === 'palette';
      if (mover || isTheme) reach[j.fam][j.base === 'reference' ? `reference+${j.tag}` : j.tag] = reached;
      if (j.base === 'reference' && j.fam === 'wide') {
        const want = EXPECT[j.row.class];
        const counter = verdicts.filter((v) => (want === 'same' ? v.verdict !== 'same' : want === 'grows' && v.verdict === 'moves')).slice(0, 5).map((v) => `${v.cell}: ${v.why || v.verdict}`);
        values.push({ key: j.row.key, value: j.row.value, class: j.row.class, ...judgeValue(j.row.class, verdicts), reached, counterExamples: counter });
      }
      if (++done % 10 === 0) log(`${done}/${jobsList.length} renders, ${((now() - t0) / 1000).toFixed(0)} s`);
    });
  } finally { await browser.close(); }
  const order = new Map(all.map((r, i) => [`${r.key}=${r.value}`, i]));
  values.sort((x, y) => order.get(`${x.key}=${x.value}`) - order.get(`${y.key}=${y.value}`));
  return { cells: cells.length, renders: jobsList.length, ms: now() - t0, values, reach, crashes, crashCells };
}

// ── the seam cells: check-seam's ground-unknown rows, rendered (§6 T2 → C1) ────────────────────
//
// `node tools/check-seam.js --cells` lists the text rules whose ground the CSS cannot show (637
// inherited, 33 on a ground that changes by variant, 3 translucent). Static analysis never passes
// them. Here each row's selector runs against every rendered cell; every text run its rule inks
// (the matched element and the descendants that inherit its ink) is joined to the row of the
// SHARED contrast probe (check-slide-contrast's PROBE, through palette-sweep, HARD RULE #15) with
// the same page, tag and glyph box, and scored in every swept palette. A row no cell renders is
// `unreached`: named, never a pass.

/** Pseudo-elements the probe scores (it reads ::before and ::after content); others it cannot see. */
const SEAM_PSEUDO = /::?(before|after)$/;
const SEAM_UNSCORED = /::?(marker|placeholder|selection|first-line|first-letter)$|:(hover|focus|focus-visible|focus-within|active|visited)\b/;

/**
 * In the page: for each seam row, the text runs its rule inks, as join keys `page|tag|x|y|w|h`
 * (the probe's own glyph box: a Range over the run owner's first text node; for a pseudo-element,
 * the owner's box). A run is the rule's when its owner is the matched element, or a descendant
 * whose painted ink (SVG `fill`, else `color`) equals the matched element's (it inherits it).
 * Returns { keys: {row: string[]}, bad: {row: why} }.
 */
const SEAM_PAGE = (rows, pseudoSrc) => {
  const pseudoRe = new RegExp(pseudoSrc);
  const r2 = (n) => Math.round(n * 2) / 2;
  const key = (page, tag, r) => `${page}|${tag}|${r2(r.x)}|${r2(r.y)}|${r2(r.w ?? r.width)}|${r2(r.h ?? r.height)}`;
  const inkOf = (el) => {
    const cs = getComputedStyle(el);
    const inSvg = el.ownerSVGElement != null;
    return inSvg && cs.fill && cs.fill !== 'none' ? `fill:${cs.fill}` : `color:${cs.color}`;
  };
  const firstText = (el) => { for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) return n; return null; };
  const keys = {};
  const bad = {};
  for (const row of rows) {
    const pseudo = (row.selector.match(pseudoRe) || [])[0] || null;
    const sel = pseudo ? row.selector.slice(0, -pseudo.length) : row.selector;
    let els;
    try { els = [...document.querySelectorAll(sel)]; } catch (e) { bad[row.i] = `unparseable: ${String(e.message).slice(0, 80)}`; continue; }
    const out = new Set();
    for (const el of els) {
      const sec = el.closest('section[data-lattice-slide]');
      if (!sec) continue;
      const page = sec.getAttribute('data-lattice-slide');
      if (pseudo) {
        const r = el.getBoundingClientRect();
        out.add(key(page, `${el.tagName.toLowerCase()}::${pseudo.replace(/^:+/, '')}`, r));
        continue;
      }
      const ink = inkOf(el);
      for (const d of [el, ...el.querySelectorAll('*')]) {
        const t = firstText(d);
        if (!t || (d !== el && inkOf(d) !== ink)) continue;
        const rg = document.createRange();
        rg.selectNodeContents(t);
        out.add(key(page, d.tagName.toLowerCase(), rg.getBoundingClientRect()));
      }
    }
    keys[row.i] = [...out];
  }
  return { keys, bad };
};

/**
 * A census row's selector as `querySelectorAll` takes it. A rule inside `@supports` reaches the census
 * with the condition in front of its selector (the 4 chart-finish tone rows); the condition is the
 * browser's to decide, so it is dropped (balanced parentheses) and the selector kept.
 */
function seamSelector(sel) {
  const m = /^@supports\s*/.exec(sel);
  if (!m) return sel;
  let depth = 0;
  for (let i = m[0].length; i < sel.length; i++) {
    if (sel[i] === '(') depth++;
    else if (sel[i] === ')' && --depth === 0) return sel.slice(i + 1).trim();
  }
  return sel;
}

/** A probe row's join key: the same shape SEAM_PAGE writes. */
function seamRunKey(r) {
  const r2 = (n) => Math.round(n * 2) / 2;
  return `${r.page}|${r.tag}|${r2(r.rect.x)}|${r2(r.rect.y)}|${r2(r.rect.w)}|${r2(r.rect.h)}`;
}

/**
 * Render the 340 reference cells and score every ground-unknown seam row in each palette.
 * Returns per row: `pass` (reached; every run at or above its bar in every palette), `fail` (a run
 * below it: the worst ratio, palette, cell and text), `unreached` (no rendered cell inks text with
 * it), or `unscored` (a state or pseudo-element no static render paints: `:hover`, `::marker`).
 *
 * @param {{ themes?: string[]|null, only?: string[]|null, chunk?: number, log?: (s: string) => void }} [opts]
 */
async function runSeamCells(opts = {}) {
  const { only = null, log = () => {} } = opts;
  const chunk = opts.chunk || CHUNK_SLIDES;
  const puppeteer = require('puppeteer');
  const { census } = require('./check-seam');
  const { sweep, listSweepThemes, runKey } = require('./palette-sweep');
  const { paneClasses } = require('../lib/core/pane-css');
  const { SANCTIONED_CONTRAST_EXEMPTIONS } = require('./contrast-exemptions');
  const rows = census().filter((r) => r.cls === 'ground-unknown').map((r, i) => ({ i, ...r }));
  const themes = opts.themes || listSweepThemes();
  const { cells } = matrixCells(only);
  const state = new Map(rows.map((r) => [r.i, { runs: 0, worst: null, cells: new Set(), bad: null }]));
  const t0 = now();
  const browser = await puppeteer.launch({ executablePath: opts.chrome || process.env.CHROME_PATH, args: ['--no-sandbox', '--font-render-hinting=none'] });
  try {
    for (let from = 0; from < cells.length; from += chunk) {
      const group = cells.slice(from, from + chunk);
      const { html, dir } = await renderCellDeck(buildCellDeck(group, {}, '4k'), 'seam', { noSplit: true });
      try {
        const page = await openRendered(browser, html);
        try {
          const probeRows = rows.filter((r) => !SEAM_UNSCORED.test(r.selector)).map((r) => ({ i: r.i, selector: seamSelector(r.selector) }));
          const { keys, bad } = await page.evaluate(SEAM_PAGE, probeRows, SEAM_PSEUDO.source);
          const slideCell = cellBySlide(await page.evaluate(GEOMETRY_PAGE), group);
          for (const [i, why] of Object.entries(bad)) state.get(Number(i)).bad = why;
          const want = new Map();
          for (const [i, ks] of Object.entries(keys)) for (const k of ks) { if (!want.has(k)) want.set(k, []); want.get(k).push(Number(i)); }
          const swept = await sweep(page, themes, paneClasses(fs.readFileSync(html, 'utf8')));
          for (const p of swept.palettes) {
            for (const r of p.rows) {
              const hits = want.get(seamRunKey(r));
              if (!hits) continue;
              // Third-party paint and ambiguous keys are not this tier's to score (palette-sweep's
              // own rule), and an adjudicated decorative run is the shared ledger's (HARD RULE #15).
              if (swept.unswept.has(runKey(r)) || r.exempt || SANCTIONED_CONTRAST_EXEMPTIONS.some((e) => e.match(r))) continue;
              const cell = group[(slideCell.get(Math.floor(Number(r.page))) ?? 0) - 1];
              if (!cell) continue; // a boundary slide is no cell's
              for (const i of hits) {
                const st = state.get(i);
                st.runs++;
                st.cells.add(cell.id);
                if (!st.worst || r.r - r.need < st.worst.r - st.worst.need) st.worst = { r: r.r, need: r.need, theme: p.theme, cell: cell.id, text: r.text };
              }
            }
          }
        } finally { await page.close(); }
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
      log(`seam cells: ${Math.min(from + chunk, cells.length)}/${cells.length} cells, ${((now() - t0) / 1000).toFixed(0)} s`);
    }
  } finally { await browser.close(); }
  const out = rows.map((r) => {
    const st = state.get(r.i);
    const verdict = SEAM_UNSCORED.test(r.selector) ? 'unscored' : st.bad ? 'unparseable' : !st.runs ? 'unreached' : st.worst.r < st.worst.need ? 'fail' : 'pass';
    return { file: r.file, line: r.line, selector: r.selector, ink: r.ink, why: r.why, verdict, runs: st.runs, cells: st.cells.size, worst: st.worst, note: st.bad };
  });
  return { rows: out, themes: themes.length, cells: cells.length, ms: now() - t0 };
}

/** The seam cells, for a person: the tally, then every fail and every unreached row. */
function formatSeamCells(r) {
  const by = (v) => r.rows.filter((x) => x.verdict === v);
  const lines = [`── seam cells: ${r.rows.length} ground-unknown rows, rendered on ${r.cells} cells × ${r.themes} palettes, ${(r.ms / 1000).toFixed(0)} s ──`];
  lines.push(['pass', 'fail', 'unreached', 'unscored', 'unparseable'].map((v) => `${v} ${by(v).length}`).join(' · '));
  for (const x of by('fail')) lines.push(`  ✗ ${x.file}:${x.line} ${x.ink} ${x.worst.r}:1 < ${x.worst.need} (${x.worst.theme}, ${x.worst.cell}, "${String(x.worst.text).slice(0, 24)}")`);
  for (const x of [...by('unreached'), ...by('unscored'), ...by('unparseable')]) lines.push(`  · ${x.verdict} ${x.file}:${x.line} ${x.ink}  ${x.selector.slice(0, 90)}`);
  return lines.join('\n');
}

// ── the capacity profile: content at the budget, and one past it (§6 C1) ───────────────────────
//
// The content-length axis no settings profile has. For each component with a count budget
// (`venueCapacity.byWords`), its OWN sample items are repeated to N, so the cell carries the shape an
// author writes (the meta line #2059's cap squeezed included), not a synthetic row. N is where
// `lint:deck` stops being silent at that venue: the limit is the largest count lint passes, and
// limit + 1 is the first it flags. The render then decides: at the limit nothing may clip (lint said
// it fits); past it the slide may split or clip, but only with lint's finding. A clip lint did not
// announce is a SILENT CLIP, the one failure this profile exists to find.

/**
 * The lint rules whose finding tells the author this slide LOSES content (each one's own message
 * says it is cut, clipped or does not fit). A clip one of them names on its slide is announced.
 * Not here, on purpose: the "crowded" suggestions (`capacity-crowd`, `pane-crowd`,
 * `pill-shape-crowded`), whose message says the slide still renders whole, so a clip beside one is
 * silent. Read from lint-core's rules by name (lib/authoring/lint-core.js); a new rule that announces
 * a cut is added here, and `CLIP_RULES` is pinned by test/unit/tools/component-matrix.test.js.
 */
const CLIP_RULES = Object.freeze(new Set(['capacity-overflow', 'capacity-scale', 'venue-prose', 'code-line-clipped', 'pane-overflow', 'tag-budget', 'trail-budget', 'spark-too-big', 'ep-curve-too-many']));
const CAPACITY_RULE = { test: (rule) => CLIP_RULES.has(rule) };
const ROOM_RULE = CAPACITY_RULE;
const CAPACITY_MAX = 40;

/** The repeatable items of a sample body: its top-level list items, or a table's body rows. Null when it has neither. */
function sampleItems(body) {
  const lines = body.split('\n');
  const table = lines.findIndex((l, i) => /^\s*\|/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || ''));
  if (table >= 0) {
    let end = table + 2;
    while (end < lines.length && /^\s*\|/.test(lines[end])) end++;
    const rows = lines.slice(table + 2, end);
    return rows.length ? { kind: 'table', head: lines.slice(0, table + 2), items: rows.map((r) => [r]), tail: lines.slice(end) } : null;
  }
  const first = lines.findIndex((l) => /^(?:[-*]|\d+\.)\s/.test(l));
  if (first < 0) return null;
  const items = [];
  let end = first;
  for (let i = first; i < lines.length; i++) {
    const l = lines[i];
    if (/^(?:[-*]|\d+\.)\s/.test(l)) { items.push([l]); end = i + 1; continue; }
    if (/^\s+\S/.test(l) && items.length) { items.at(-1).push(l); end = i + 1; continue; }
    if (!l.trim() && /^\s+\S/.test(lines[i + 1] || '')) { items.at(-1).push(l); continue; }
    break;
  }
  return { kind: 'list', head: lines.slice(0, first), items, tail: lines.slice(end) };
}

/** The sample body with its items repeated to `n` (ordered items renumbered). */
function withItems(shape, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const item = shape.items[i % shape.items.length];
    out.push(...item.map((l, k) => (k === 0 && shape.kind === 'list' ? l.replace(/^\d+\./, `${i + 1}.`) : l)));
  }
  return [...shape.head, ...out, ...shape.tail].join('\n').trim();
}

/** Does lint flag this slide's count at this venue? (A `capacity-*` finding on slide 1.) */
function lintSpeaks(cls, body, venue) {
  const { lintText } = require('../lib/authoring/lint.js');
  const src = `---\nvenue: ${venue}\n---\n\n<!-- @meta{class="${cls}"} -->\n\n${body}\n`;
  return lintText(src).some((f) => f.slide === 1 && CAPACITY_RULE.test(f.rule));
}

/**
 * The capacity cells: per count-budgeted component × variant × venue, the content at lint's limit
 * and at limit + 1, as cells with a `slide` body. `skipped` names every budgeted component the
 * profile cannot build, and why (no repeatable items; lint never flags it below CAPACITY_MAX).
 * @param {string[]|null} [only]
 */
function capacityCells(only = null) {
  const { loadAll } = require('../lib/components');
  const { VENUES, hardCap, authoredRow } = require('./lib/venue-capacity');
  const manifests = new Map(loadAll().filter((m) => m.venueCapacity?.byWords).map((m) => [m.name, m]));
  const budgeted = new Set(manifests.keys());
  const cells = [];
  const skipped = [];
  for (const c of matrixCells(only).cells) {
    if (!budgeted.has(c.component)) continue;
    // A budget that counts columns (roadmap's horizons) is not the axis repeating items grows.
    if (manifests.get(c.component).venueCapacity.axis === 'col') { if (!c.variant) skipped.push({ component: c.component, why: 'its budget counts columns; repeating rows does not grow that axis' }); continue; }
    const shape = sampleItems(c.body);
    if (!shape) { if (!c.variant) skipped.push({ component: c.component, why: 'its sample has no list or table to repeat' }); continue; }
    for (const venue of VENUES) {
      let limit = null;
      for (let n = 1; n <= CAPACITY_MAX; n++) {
        if (lintSpeaks(c.cls, withItems(shape, n), venue)) { limit = n - 1; break; }
      }
      // Lint silent at every count: the limit is the manifest's own row (the one an author is told
      // to write for, capped by `hard`), and both cells run with lint silent, so a clip at either
      // is a silent clip by definition.
      let source = 'lint';
      if (limit == null) {
        const m = manifests.get(c.component);
        const vc = m.venueCapacity.variants?.[c.variant]?.byWords ? m.venueCapacity.variants[c.variant] : m.venueCapacity;
        const row = authoredRow(vc, m.density?.soft).row;
        const cap = hardCap(m);
        limit = cap != null ? Math.min(cap, row[venue]) : row[venue];
        source = 'manifest';
      }
      for (const [at, n] of [['limit', limit], ['limit+1', limit + 1]]) {
        if (n < 1) continue;
        cells.push({ ...c, id: `${c.id} @${venue} ${at}`, venue, at, n, limitFrom: source, slide: withItems(shape, n) });
      }
    }
  }
  return { cells, skipped };
}

// ── C2: the batched runner (one deck per profile × size) ────────────────────────────────────────

/**
 * Render one deck of cells and read each cell's invariants (§4 tiers):
 *   block  `crash` (the engine threw on it), `clipped` (the engine's own clip stamp, or its OVERFLOW /
 *          CONTENT CLIPPED line), `escaped` (text or a figure outside the slide or a clipping box:
 *          check-venue-conformance's V2 reader), `type-floor` (the engine's TYPE FLOOR line);
 *   flag   `labels-dropped`, `overprint` (the chart kernel's lines), and the page count.
 * A capacity cell also carries whether lint flagged its count (`lint`), so a clip lint did not
 * announce reads as `silent-clip`. Timing is kept per stage: the cost of one bucket is C2's first exit.
 *
 * @param {import('puppeteer').Browser} browser
 * @returns {Promise<{rows: object[], timing: {renderMs: number, probeMs: number, lintMs: number, cells: number, pages: number}, crashes: object[]}>}
 */
async function runCellDeck(browser, cells, fm, size) {
  const { parseProbeLog } = require('./lib/calibrate-core');
  const { inspectInPage } = require('./check-venue-conformance');
  const timing = { renderMs: 0, probeMs: 0, lintMs: 0, cells: cells.length, pages: 0 };
  let t = now();
  let crashes = [];
  let live = cells;
  let rendered;
  try { rendered = await renderCellDeck(buildCellDeck(live, fm, size), 'cells'); } catch {
    crashes = await findCrashCells(cells, fm, size, { noSplit: false });
    const out = new Set(crashes.map((c) => c.cell));
    live = cells.filter((c) => !out.has(c.id));
    rendered = live.length ? await renderCellDeck(buildCellDeck(live, fm, size), 'cells') : null;
  }
  timing.renderMs = now() - t;
  const keyOf = new Map(cells.filter((c) => c.key).map((c) => [c.id, c.key]));
  const rows = crashes.map((c) => ({ cell: c.cell, ...(keyOf.has(c.cell) ? { key: keyOf.get(c.cell) } : {}), verdict: 'fail', block: ['crash'], flag: [], pages: 0, detail: c.error }));
  if (!rendered) return { rows, timing, crashes };
  try {
    t = now();
    const page = await openRendered(browser, rendered.html);
    let pages;
    let inspected;
    let bodyCut = [];
    try {
      pages = assignCells(await page.evaluate(GEOMETRY_PAGE), live);
      inspected = await page.evaluate(inspectInPage);
      if (!rendered.fit) bodyCut = await page.evaluate(BODY_CUTS_PAGE, bodyCutsArgs());
    } finally { await page.close(); }
    timing.probeMs = now() - t;
    timing.pages = pages.length;
    // V2's reader numbers EVERY <section> in order; the cell pages are those sections, in order.
    if (Object.keys(inspected).length !== pages.length) throw new Error(`component matrix: ${Object.keys(inspected).length} sections, ${pages.length} slide pages`);
    const log = parseProbeLog(rendered.log);
    const onPage = (list) => new Set(list.map((n) => pages[n - 1]?.cell).filter(Boolean));
    // The engine's fit verdict: pages past the frame, and pages that lose BODY content in a box that
    // clips (a cut inside the running footer alone is listed apart by the engine, and not a loss here).
    const clippedCells = rendered.fit
      ? onPage([...(rendered.fit.overflow || []), ...(rendered.fit.clipped || [])])
      : onPage([...log.clipped, ...bodyCut]); // an engine before the report: its OVERFLOW line, and its own probe's body cuts
    const floorCells = onPage(log.underFloor);
    const droppedCells = onPage(log.labelsDropped);
    const overCells = onPage(log.overprint);
    t = now();
    // What lint says about each slide's room: a clip it announced is the contract (the sample is a
    // laptop demo, so hall clips it by design and lint says so); a clip it did not is the defect.
    const lintBy = new Map();
    const { lintText } = require('../lib/authoring/lint.js');
    for (const f of lintText(buildCellDeck(live, fm, size, { boundaries: false }))) {
      if (!ROOM_RULE.test(f.rule)) continue;
      if (!lintBy.has(f.slide)) lintBy.set(f.slide, new Set());
      lintBy.get(f.slide).add(f.rule);
    }
    timing.lintMs = now() - t;
    const by = pagesByCell(pages);
    live.forEach((c, k) => {
      const i = k + 1;
      const ps = by.get(i) || [];
      const idx = pages.map((p, n) => (p.cell === i ? n + 1 : 0)).filter(Boolean);
      const escaped = idx.flatMap((n) => inspected[String(n)].escaped);
      const block = [];
      const flag = [];
      if (!ps.length) block.push('no-page');
      if (ps.some((p) => p.clipped) || clippedCells.has(i)) block.push('clipped');
      if (escaped.length) block.push('escaped');
      if (floorCells.has(i)) block.push('type-floor');
      if (droppedCells.has(i)) flag.push('labels-dropped');
      if (overCells.has(i)) flag.push('overprint');
      const row = { cell: c.id, ...(c.key ? { key: c.key } : {}), pages: ps.length, block, flag };
      if (escaped.length) row.detail = escaped.slice(0, 2).map((e) => `"${e.label}" ${e.why}`).join('; ');
      row.lint = lintBy.has(i) ? [...lintBy.get(i)].sort() : [];
      Object.assign(row, judgeCell({ block, flag, lint: row.lint }));
      rows.push(row);
    });
  } finally { fs.rmSync(rendered.dir, { recursive: true, force: true }); }
  return { rows, timing, crashes };
}

/**
 * A cell's verdict from what was read. A loss (`clipped`, `escaped`) with a lint finding that
 * announces a cut on the slide (CLIP_RULES) is the contract and is flagged `announced-clip`; a loss
 * lint never announced is `silent-clip`, the defect this matrix exists to find. Pure; unit-tested.
 * @returns {{block: string[], flag: string[], verdict: 'pass'|'flag'|'fail'}}
 */
function judgeCell({ block, flag, lint }) {
  const lost = block.includes('clipped') || block.includes('escaped');
  const announced = lint.some((r) => CLIP_RULES.has(r));
  let b = block;
  let f = flag;
  if (lost && !announced) b = [...block, 'silent-clip'];
  else if (lost) { f = [...flag, 'announced-clip']; b = block.filter((x) => x !== 'clipped' && x !== 'escaped'); }
  return { block: b, flag: f, verdict: b.length ? 'fail' : f.length ? 'flag' : 'pass' };
}

/**
 * A cell's page count against the baseline (§6 C2). A clip is not the only way a layout escapes: on
 * #3131's commit the roadmap cards grew too tall for a phone page and the slides split instead of
 * clipping (10 cells, 29 pages at mobile; 14 on `main`), and no clip probe can see that. A cell that
 * takes MORE pages than it recorded is blocked (`split-grew`); fewer is flagged (`split-shrank`), a
 * change to look at, not a loss. A cell the baseline does not hold is not judged. The baseline is
 * compared on any engine, like a golden: a change that splits on purpose re-records it
 * (`--profiles --write-pages`), and the owner approves the new file (it is fenced). Pure; unit-tested.
 */
function judgePages(row, expected) {
  if (!Number.isInteger(expected) || !row.pages || row.pages === expected) return row;
  const grew = row.pages > expected;
  const block = grew ? [...row.block, 'split-grew'] : row.block;
  const flag = grew ? row.flag : [...row.flag, 'split-shrank'];
  const note = `${row.pages} pages, baseline ${expected}`;
  return { ...row, block, flag, detail: row.detail ? `${row.detail}; ${note}` : note, verdict: block.length ? 'fail' : flag.length ? 'flag' : 'pass' };
}

/**
 * A digest of what decides a cell's geometry under a setting: the whole engine (every lib/ sheet,
 * manifest and module, lattice.js), the two reference themes, how a cell's body is cut from its
 * sample (tools/lib/modifier-probe.js), the setting classes, and the probe's own render and judgment
 * code. The reach record carries the digest it was probed at; a plan from a record with another
 * digest is stale and prunes nothing. All of lib/, not a list of folders: a list missed lib/fonts,
 * lib/export and lib/palette (#3674's checker), and a stale record fails closed, so over-hashing
 * costs a re-probe while under-hashing prunes on a dead measurement.
 */
const REFERENCE_THEME_DIRS = () => require('./lib/matrix-settings').REFERENCE_THEMES.map((t) => `palettes/${t}`);

function matrixInputsDigest() {
  const crypto = require('node:crypto');
  const h = crypto.createHash('sha256');
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(css|json|js|mjs)$/.test(e.name) && !/\.generated\.|\.gallery\.|\.test\./.test(e.name)) { h.update(path.relative(ROOT, f)); h.update(fs.readFileSync(f)); }
    }
  };
  // The engine and the two reference themes the probe renders in.
  for (const d of ['lib', ...REFERENCE_THEME_DIRS()]) walk(path.join(ROOT, d));
  h.update(fs.readFileSync(path.join(ROOT, 'lattice.js')));
  for (const f of ['matrix-settings.js', 'modifier-probe.js']) h.update(fs.readFileSync(path.join(__dirname, 'lib', f)));
  // The probe's own render and judgment: how a deck is built and rendered, what a cell's geometry
  // is, and how two are compared. Hashing these, not the whole runner, keeps a CLI or report edit
  // from voiding a 2-hour probe.
  h.update([GEOMETRY_PAGE, cellGeometry, compareGeometry, compareCell, buildCellDeck, hasPanes, cellBySlide, profileFrontMatter, deckTheme, renderCellDeck, openRendered].map(String).join('\n'));
  h.update(`${GEO_TOL}|${TYPE_SCALE_MAX}`);
  return h.digest('hex').slice(0, 16);
}

/**
 * Why a `--write-pages` run may not replace the baseline, or null. Only a whole, stable run at the
 * reference may: a partial one would drop families or cells, and a cell the baseline lacks is never
 * judged again (#3674's checker). Pure; unit-tested.
 */
function pageWriteRefusal({ only, from, cells, families, profiles, runs, unstable }) {
  const fams = Object.keys(require('./lib/matrix-settings').SIZE_FAMILIES);
  if (only || from || cells !== 'all') return 'needs --cells=all and no --only or --cells-from';
  if (families && !fams.every((f) => families.includes(f))) return `needs every family (${fams.join(', ')})`;
  if (profiles && profiles.join() !== 'reference') return 'needs the reference profile only';
  if (runs < 2) return 'needs --repeat=2 or more, so stability is checked';
  if (unstable) return `${unstable} unstable cell(s)`;
  return null;
}

/** The page-count baseline (test/conformance/matrix-pages.json), or null when none is recorded. */
function readPageBaseline() {
  return fs.existsSync(PAGE_BASELINE) ? JSON.parse(fs.readFileSync(PAGE_BASELINE, 'utf8')) : null;
}

/** A run's page counts at the reference profile, as the baseline file holds them (crashed cells left out). */
function pageBaselineFrom(run, head) {
  const pages = {};
  for (const b of run.results) {
    if (b.profile !== 'reference') continue;
    pages[b.family] = { ...(pages[b.family] || {}) };
    for (const row of b.rows) if (row.pages && !row.block.includes('crash')) pages[b.family][row.cell] = row.pages;
  }
  for (const f of Object.keys(pages)) pages[f] = Object.fromEntries(Object.entries(pages[f]).sort(([a], [b]) => a.localeCompare(b)));
  return { _about: 'Written by `node tools/conformance-render.js --profiles --profile=reference --cells=all --write-pages`: each cell\'s page count at the reference profile, per size family (check-the-seam §6 C2). A cell that takes more pages fails `split-grew`. Do not edit by hand; this file is fenced.', head, pages };
}

/** The reach record (test/conformance/matrix-reach.json), or null when C1's probe has not been written. */
function readReach() {
  return fs.existsSync(SETTINGS_REACH) ? JSON.parse(fs.readFileSync(SETTINGS_REACH, 'utf8')) : null;
}

/**
 * Profile A, pruned (§6 C1): per family, the components each profile renders. The reference runs every
 * cell; the second theme and max-room run the components their probe reached; a mover on the
 * reference runs what it reached against the reference, and on max-room what it reached against
 * max-room itself (a component the mover leaves as max-room has it, and max-room leaves as the
 * reference has it, renders as on the reference). The capacity profile runs at
 * the wide family, where `venueCapacity` is measured.
 *
 * @returns {{buckets: {profile: string, family: string, fm: object, components: string[]|null, cells: number}[], totals: object}}
 */
function planMatrix(reachRecord, { only = null } = {}) {
  const ms = require('./lib/matrix-settings');
  const { cells } = matrixCells(only);
  const perComponent = new Map();
  for (const c of cells) perComponent.set(c.component, (perComponent.get(c.component) || 0) + 1);
  const count = (comps) => (comps == null ? cells.length : comps.reduce((n, k) => n + (perComponent.get(k) || 0), 0));
  const buckets = [];
  const unpruned = [];
  // A record written from other inputs prunes nothing: the components may reach new settings now.
  const digest = matrixInputsDigest();
  const stale = Boolean(reachRecord && reachRecord.inputs !== digest);
  for (const fam of Object.keys(ms.SIZE_FAMILIES)) {
    const reach = reachRecord?.reach?.[fam];
    for (const p of ms.profiles()) {
      // FAIL CLOSED: a reach the probe never recorded (a crash, a value added since, a family not
      // probed, a stale record) runs the profile unpruned. Only a recorded list prunes.
      const known = (k) => (reach && Array.isArray(reach[k]) && !stale ? reach[k] : null);
      let comps = null;
      if (p.id === 'reference-a11y') comps = known('reference+palette=a11y-base');
      else if (p.id === 'max-room') comps = known('max-room');
      else if (p.base === 'reference' && p.mover) comps = known(p.id);
      else if (p.mover) comps = known(p.id); // its reach measured against max-room itself
      if (p.id !== 'reference' && comps == null) unpruned.push(`${p.id}@${fam}`);
      if (comps && only) comps = comps.filter((k) => only.includes(k));
      const n = count(comps);
      if (n) buckets.push({ profile: p.id, family: fam, fm: p.fm, components: comps, cells: n });
    }
  }
  // The component galleries, at the reference, at every family: the corpus that caught #3131, which
  // the manifest samples alone miss (a roadmap sample splits cleanly where its gallery clipped).
  const gal = galleryCells(only).length;
  if (gal) for (const fam of Object.keys(ms.SIZE_FAMILIES)) buckets.push({ profile: 'galleries', family: fam, fm: {}, components: null, cells: gal, source: 'galleries' });
  const unprunedCells = ms.profiles().length * Object.keys(ms.SIZE_FAMILIES).length * cells.length;
  const total = buckets.reduce((n, b) => n + b.cells, 0);
  return { buckets, unprunedProfiles: unpruned, stale, totals: { profiles: ms.profiles().length, families: Object.keys(ms.SIZE_FAMILIES).length, cellsPerProfile: cells.length, unpruned: unprunedCells, pruned: total, decks: buckets.length } };
}

/** The plan, for a person: totals, then cells per profile across the four families. */
function formatPlan(plan, cap) {
  const t = plan.totals;
  const lines = [`── component matrix, profile A pruned: ${t.pruned} cells in ${t.decks} decks (unpruned ${t.unpruned}: ${t.profiles} profiles × ${t.families} families × ${t.cellsPerProfile} cells) ──`];
  if (cap) lines.push(`capacity profile: ${cap.cells.length} cells (limit and limit + 1, 4 venues, wide) · skipped ${cap.skipped.length}`);
  const fams = ['wide', 'square', 'tall', 'strip'];
  const rows = new Map();
  for (const b of plan.buckets) { if (!rows.has(b.profile)) rows.set(b.profile, {}); rows.get(b.profile)[b.family] = b.cells; }
  lines.push(`${'profile'.padEnd(44)}${fams.map((f) => f.padStart(7)).join('')}`);
  for (const [p, r] of rows) lines.push(`${p.padEnd(44)}${fams.map((f) => String(r[f] ?? 0).padStart(7)).join('')}`);
  return lines.join('\n');
}

/**
 * Run the matrix: every bucket of the plan (or `profiles`, `families` to narrow it), the capacity
 * profile when asked, `repeat` times. A cell's signature is its verdict, its reasons and its page
 * count; a cell whose signature differs between runs is UNSTABLE, which fails the run (HARD RULE #32).
 *
 * @param {{ only?: string[]|null, profiles?: string[]|null, families?: string[]|null, capacity?: boolean, settings?: boolean, repeat?: number, jobs?: number, log?: (s: string) => void }} [opts]
 */
async function runProfiles(opts = {}) {
  const { only = null, repeat = 1, jobs = 3, log = () => {} } = opts;
  const ms = require('./lib/matrix-settings');
  const puppeteer = require('puppeteer');
  const plan = planMatrix(readReach(), { only });
  // Cells from a deck or the galleries: the plan's pruning is for the catalog's cells, so these run
  // unpruned, on the profiles named (the reference by default) at each family named.
  if (opts.cells) {
    const fams = opts.families || Object.keys(ms.SIZE_FAMILIES);
    const named = ms.profiles().filter((p) => (opts.profiles || ['reference']).includes(p.id));
    plan.buckets = named.flatMap((p) => fams.map((f) => ({ profile: p.id, family: f, fm: p.fm, components: null, cells: opts.cells.length })));
  }
  const buckets = opts.settings === false ? [] : plan.buckets.filter((b) => (!opts.profiles || opts.profiles.includes(b.profile)) && (!opts.families || opts.families.includes(b.family)));
  const cells = opts.cells || matrixCells(only).cells;
  const galleries = buckets.some((b) => b.source === 'galleries') ? galleryCells(only) : [];
  const jobsList = buckets.map((b) => ({ ...b, cells: b.source === 'galleries' ? galleries : b.components ? cells.filter((c) => b.components.includes(c.component)) : cells, size: ms.SIZE_FAMILIES[b.family] }));
  if (opts.capacity) {
    const t = now();
    const cap = capacityCells(only);
    log(`capacity: ${cap.cells.length} cells built in ${((now() - t) / 1000).toFixed(0)} s`);
    for (const venue of ['laptop', 'huddle', 'conference', 'hall']) {
      const vc = cap.cells.filter((c) => c.venue === venue);
      if (vc.length) jobsList.push({ profile: `capacity@${venue}`, family: 'wide', fm: { venue }, cells: vc, size: ms.SIZE_FAMILIES.wide });
    }
  }
  const baseline = opts.pageBaseline === undefined ? readPageBaseline() : opts.pageBaseline;
  const browser = await puppeteer.launch({ executablePath: opts.chrome || process.env.CHROME_PATH, args: ['--no-sandbox', '--font-render-hinting=none'] });
  const runs = [];
  try {
    for (let r = 0; r < repeat; r++) {
      const t0 = now();
      const results = await pooled(jobsList, jobs, async (j) => {
        const out = await runCellDeck(browser, j.cells, j.fm, j.size);
        // The page-count baseline is recorded at the reference profile, so only reference buckets
        // and the gallery buckets (the galleries at the reference) are judged against it: another
        // profile's settings move page counts by design. Judged before the log line, so the line's
        // fail count is the run's.
        if (baseline && (j.profile === 'reference' || j.profile === 'galleries')) {
          const want = baseline.pages?.[j.family] || {};
          out.rows = out.rows.map((row) => judgePages(row, want[row.cell]));
        }
        log(`run ${r + 1}: ${j.profile} @${j.family}: ${j.cells.length} cells, ${out.rows.filter((x) => x.verdict === 'fail').length} fail · render ${(out.timing.renderMs / 1000).toFixed(1)} s, probe ${(out.timing.probeMs / 1000).toFixed(1)} s`);
        return { profile: j.profile, family: j.family, ...out };
      });
      runs.push({ ms: now() - t0, results });
    }
  } finally { await browser.close(); }
  // Stability: every cell's signature, across runs.
  const sig = (row) => `${row.verdict}|${row.block.join(',')}|${row.flag.join(',')}|${row.pages}`;
  const keyed = (run) => new Map(run.results.flatMap((b) => b.rows.map((row) => [`${b.profile}@${b.family}|${row.cell}`, sig(row)])));
  const first = keyed(runs[0]);
  const unstable = [];
  for (const run of runs.slice(1)) {
    const k = keyed(run);
    for (const key of new Set([...first.keys(), ...k.keys()])) if (k.get(key) !== first.get(key)) unstable.push({ key, first: first.get(key) ?? 'missing', later: k.get(key) ?? 'missing' });
  }
  return { plan: plan.totals, runs, unstable };
}

/** A run, for a person: per bucket cost, then every failing cell, then stability. */
function formatRun(r) {
  const last = r.runs.at(-1);
  const rows = last.results.flatMap((b) => b.rows.map((x) => ({ ...x, bucket: `${b.profile}@${b.family}` })));
  const fails = rows.filter((x) => x.verdict === 'fail');
  const flags = rows.filter((x) => x.verdict === 'flag');
  const lines = [`── component matrix run: ${rows.length} cells in ${last.results.length} decks, ${r.runs.length} run(s), last ${(last.ms / 1000).toFixed(0)} s ──`];
  lines.push(`pass ${rows.length - fails.length - flags.length} · flag ${flags.length} · fail ${fails.length} · unstable ${r.unstable.length}`);
  for (const b of last.results) {
    const t = b.timing;
    const per = t.cells ? (t.renderMs + t.probeMs + t.lintMs) / t.cells : 0;
    lines.push(`  ${`${b.profile}@${b.family}`.padEnd(48)} ${String(t.cells).padStart(4)} cells ${String(t.pages).padStart(4)} pages · render ${(t.renderMs / 1000).toFixed(1)} s · probe ${(t.probeMs / 1000).toFixed(1)} s · lint ${(t.lintMs / 1000).toFixed(1)} s · ${per.toFixed(0)} ms/cell`);
  }
  for (const x of fails) lines.push(`  ✗ ${x.bucket} · ${x.cell}: ${x.block.join(', ')}${x.detail ? ` (${x.detail})` : ''}`);
  for (const u of r.unstable.slice(0, 30)) lines.push(`  ≠ unstable ${u.key}: ${u.first} then ${u.later}`);
  return lines.join('\n');
}

module.exports = { newFailures, formatNewFailures, cellCount, pageWriteRefusal, compareCell, hasPanes, cellBySlide, assignCells, CELL_BOUNDARY, BODY_CUTS_PAGE, judgePages, pageBaselineFrom, readPageBaseline, PAGE_BASELINE, deckTheme, judgeCell, CLIP_RULES, matrixInputsDigest, deckCells, galleryCells, seamSelector, runCellDeck, planMatrix, formatPlan, runProfiles, formatRun, readReach, findCrashCells, capacityCells, sampleItems, withItems, runSeamCells, formatSeamCells, SEAM_PAGE, seamRunKey, matrixCells, buildCellDeck, profileFrontMatter, GEOMETRY_PAGE, compareGeometry, judgeValue, cellGeometry, renderCellDeck, probeSettings, pooled, SETTINGS_REACH, ownerOf, GENERATED_CLASSES, PR_THEMES, changedComponents, runMatrix, chunkFiles, CHUNK_SLIDES, summarize, formatReport, renderHtmlOnly, galleryFiles, buildMatrixDeck, galleryBody, probeOverflow, probeCardRows, probeAxe, OVERFLOW_PAGE, CARD_ROW_PAGE, CARD_ROW_SHARE };

/**
 * The matrix CLI (C1–C2). `--settings [--write] [--sizes=wide,…] [--keys=a,b] [--jobs=N]` renders
 * every setting value alone and checks its class; `--write` records the verdicts and the reach in
 * test/conformance/matrix-reach.json. `--plan` prints profile A, pruned by that file.
 */
/**
 * The cells a change made fail (engineering/decisions/2026-11-29-check-the-seam.md §6 C3): `fail`
 * at the head and `pass`, `flag` or absent at the parent, keyed by profile, size family and cell.
 * Both are `--profiles --json` reports; the last run of each is read. A cell that failed before and
 * still fails is not new, whatever its reasons now. Pure; unit-tested.
 */
function newFailures(head, parent) {
  // A gallery or deck cell is matched by its content `key` (deckCells), a catalog cell by its id.
  // Two slides with the same content in one bucket are told apart by their order. Keys count only
  // when both reports carry them: a report from before keys existed is matched by id throughout.
  const keyed = (r) => r.runs.at(-1).results.some((b) => b.rows.some((x) => x.key));
  const useKey = keyed(head) && keyed(parent);
  const keysOf = (b) => {
    const seen = new Map();
    return b.rows.map((x) => {
      const k = (useKey && x.key) || x.cell;
      const n = (seen.get(k) || 0) + 1;
      seen.set(k, n);
      return `${b.profile}\u0000${b.family}\u0000${k}\u0000${n}`;
    });
  };
  const before = new Map();
  for (const b of parent.runs.at(-1).results) {
    for (const [i, k] of keysOf(b).entries()) before.set(k, b.rows[i].verdict);
  }
  const out = [];
  for (const b of head.runs.at(-1).results) {
    const keys = keysOf(b);
    for (const [i, x] of b.rows.entries()) {
      // A keyed slide with no match is new or edited (its content changed), not a cell that vanished.
      const was = before.get(keys[i]) || (useKey && x.key ? 'new or edited slide' : 'absent');
      if (x.verdict === 'fail' && was !== 'fail') out.push({ profile: b.profile, family: b.family, cell: x.cell, block: x.block || [], detail: x.detail || '', was });
    }
  }
  return out;
}

/** Cells judged in a `--profiles --json` report's last run. */
function cellCount(report) {
  return report.runs.at(-1).results.reduce((n, b) => n + b.rows.length, 0);
}

/**
 * The after-merge report: markdown for a PR comment and a job summary. One row per cell, with the
 * sizes it fails at and how many profiles, because one defect fails a cell on most of the 110
 * profiles and a row per profile buries it. At most `max` rows. Pure.
 */
function formatNewFailures(found, { cells, scope, head, parent, max = 40 }) {
  const what = `${cells} cells, ${scope} scope, ${head} compared with ${parent}`;
  if (!found.length) return `### Component matrix: no new failures\n\n${what}.\n`;
  // A markdown table cell: backslashes first, so an escape in the text cannot undo the pipe's.
  const esc = (t) => String(t).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
  const byCell = new Map();
  for (const f of found) {
    const g = byCell.get(f.cell) || { cell: f.cell, families: new Set(), profiles: new Set(), why: new Set(), was: new Set() };
    g.families.add(f.family); g.profiles.add(f.profile); g.was.add(f.was);
    for (const b of f.block) g.why.add(b);
    byCell.set(f.cell, g);
  }
  const groups = [...byCell.values()];
  const profiles = (g) => (g.profiles.size === 1 ? [...g.profiles][0] : `${g.profiles.size} profiles${g.profiles.has('reference') ? ', reference among them' : ''}`);
  const rows = groups.slice(0, max).map((g) => `| ${esc(g.cell)} | ${esc([...g.families].join(', '))} | ${esc(profiles(g))} | ${esc([...g.why].join(', '))} | ${esc([...g.was].join(', '))} |`);
  const more = groups.length > max ? `\n${groups.length - max} more cells in the job's artifact.\n` : '';
  const n = groups.length;
  return [
    `### Component matrix: ${n} cell${n === 1 ? '' : 's'} newly failing`,
    '',
    `${what}. ${found.length} cell × profile × size result${found.length === 1 ? '' : 's'}. A cell is new when it fails here and passed, flagged or did not exist in the comparison. Report-only: nothing is blocked.`,
    '',
    '| cell | sizes | profiles | why | before |',
    '|---|---|---|---|---|',
    ...rows,
    more,
  ].join('\n');
}

async function matrixMain(mode, { only, arg, list }) {
  const log = (m) => process.stderr.write(`  · ${m}\n`);
  if (mode === '--settings') {
    const r = await probeSettings({ only, sizes: list('sizes'), keys: list('keys'), jobs: Number(arg('jobs')) || 3, log });
    process.stdout.write(`${formatSettings(r)}\n`);
    if (process.argv.includes('--write')) {
      const { execFileSync } = require('node:child_process');
      const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
      // A narrowed probe would overwrite the whole record with a part of it, and the plan would read the
      // missing reach as unpruned only by luck of the key. Refused, not merged.
      if (list('keys') || list('sizes') || only) throw new Error('component matrix: --write records the whole probe; drop --keys, --sizes and --only');
      const record = { inputs: matrixInputsDigest(), crashCells: r.crashCells, crashes: r.crashes, _about: 'Written by `node tools/conformance-render.js --settings --write`: every setting value rendered alone on the 340 reference cells, its geometry compared with the reference (check-the-seam §6 C1). Do not edit by hand; this file is fenced.', head, cells: r.cells, renders: r.renders, values: r.values, reach: r.reach };
      fs.writeFileSync(SETTINGS_REACH, `${JSON.stringify(record, null, 1)}\n`);
      log(`wrote ${path.relative(ROOT, SETTINGS_REACH)}`);
    }
    return;
  }
  if (mode === '--plan') {
    const plan = planMatrix(readReach(), { only });
    const cap = process.argv.includes('--capacity-count') ? capacityCells(only) : null;
    process.stdout.write(`${formatPlan(plan, cap)}\n`);
    if (plan.stale) process.stdout.write('the reach record was probed at other inputs: STALE, every profile runs unpruned\n');
    else if (plan.unprunedProfiles.length) process.stdout.write(`unpruned (no recorded reach): ${plan.unprunedProfiles.length} profile × family buckets\n`);
    if (!readReach()) process.stdout.write(`(no ${path.relative(ROOT, SETTINGS_REACH)}: unpruned; run --settings --write first)\n`);
    return;
  }
  if (mode === '--profiles' || mode === '--capacity') {
    const from = arg('cells-from');
    const cellsArg = arg('cells');
    const cellsOpt = from ? deckCells(path.resolve(from)) : cellsArg === 'galleries' ? galleryCells(only) : cellsArg === 'all' ? [...matrixCells(only).cells, ...galleryCells(only)] : null;
    const writePages = process.argv.includes('--write-pages');
    // A `--cells-from` deck's cell ids can repeat a gallery's (an edited copy), so it is never judged against the baseline.
    const r = await runProfiles({ pageBaseline: writePages || from ? null : undefined,
      only, cells: cellsOpt, profiles: list('profile'), families: list('families'), capacity: mode === '--capacity' || process.argv.includes('--with-capacity'),
      settings: mode !== '--capacity', repeat: Number(arg('repeat')) || 1, jobs: Number(arg('jobs')) || 3, log,
    });
    process.stdout.write(`${formatRun(r)}\n`);
    if (arg('json')) fs.writeFileSync(arg('json'), `${JSON.stringify(r, null, 1)}\n`);
    if (writePages) {
      // Only from one stable run of the whole catalog at the reference, so a partial run never
      // shrinks the baseline: `--only`, `--cells-from` or an unstable cell refuses the write.
      const why = pageWriteRefusal({ only, from, cells: cellsArg, families: list('families'), profiles: list('profile'), runs: r.runs.length, unstable: r.unstable.length });
      if (why) throw new Error(`component matrix: --write-pages refused: ${why}`);
      const head = require('node:child_process').execFileSync('git', ['rev-parse', '--short=8', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
      fs.writeFileSync(PAGE_BASELINE, `${JSON.stringify(pageBaselineFrom(r.runs.at(-1), head), null, 1)}\n`);
      process.stdout.write(`wrote ${path.relative(ROOT, PAGE_BASELINE)}\n`);
    }
    // Report-only by default, like the rest of this harness (§12.4 of the conformance note: blocking is
    // the owner's call, C3). An unstable cell always fails the run; `--strict` also fails on a block.
    const failing = r.runs.at(-1).results.some((b) => b.rows.some((x) => x.verdict === 'fail'));
    if (r.unstable.length || (process.argv.includes('--strict') && failing)) process.exitCode = 1;
    return;
  }
  if (mode === '--seam') {
    const r = await runSeamCells({ only, themes: list('themes'), log });
    process.stdout.write(`${formatSeamCells(r)}\n`);
    if (arg('json')) fs.writeFileSync(arg('json'), `${JSON.stringify(r, null, 1)}\n`);
    return;
  }
  throw new Error(`component matrix: ${mode} is not built yet`);
}

/** The settings probe, for a person: contradictions first, then one line per key. */
function formatSettings(r) {
  const lines = [`── component matrix: every setting value alone, ${r.cells} cells, ${r.renders} renders, ${(r.ms / 1000).toFixed(0)} s ──`];
  const bad = r.values.filter((v) => !v.holds);
  lines.push(`${r.values.length} values · ${r.values.length - bad.length} hold their class · ${bad.length} contradicted`);
  for (const v of bad) lines.push(`  ✗ ${v.key}=${v.value} is ${v.class} but ${v.behaves} (moved ${v.moved}, grew ${v.grew}, overflowed ${v.overflowed}): ${v.counterExamples.slice(0, 2).join('; ')}`);
  const byKey = new Map();
  for (const v of r.values) { if (!byKey.has(v.key)) byKey.set(v.key, []); byKey.get(v.key).push(v); }
  for (const [k, vs] of byKey) lines.push(`  ${k.padEnd(16)} ${vs.map((v) => `${v.value}:${v.behaves}${v.reached.length ? `(${v.reached.length})` : ''}`).join(' ')}`);
  return lines.join('\n');
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────
if (require.main === module) {
  const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1];
  const list = (k) => (arg(k) ? arg(k).split(',').filter(Boolean) : null);
  const corpusFile = path.join(ROOT, 'test', 'conformance', 'card-row-corpus.json');
  const labels = fs.existsSync(corpusFile) ? JSON.parse(fs.readFileSync(corpusFile, 'utf8')).labels : {};
  let only = list('only');
  let themes = list('themes');
  const matrixMode = ['--settings', '--plan', '--profiles', '--capacity', '--seam'].find((f) => process.argv.includes(f));
  if (arg('delta')) {
    // `--delta=<head.json> --against=<parent.json> [--scope-name=local] [--head-sha=…] [--parent-sha=…]`:
    // the cells this change made fail, as markdown. Always exits 0: the report never blocks.
    const head = JSON.parse(fs.readFileSync(arg('delta'), 'utf8'));
    const against = arg('against');
    if (!against || !fs.existsSync(against)) {
      process.stdout.write(`### Component matrix: no comparison\n\nThere is no finished render to compare with, so no cell can be called new. ${cellCount(head)} cells ran at the head.\n`);
    } else {
      const found = newFailures(head, JSON.parse(fs.readFileSync(against, 'utf8')));
      process.stdout.write(formatNewFailures(found, { cells: cellCount(head), scope: arg('scope-name') || 'a', head: arg('head-sha') || 'the head', parent: arg('parent-sha') || '' }));
      if (arg('json')) fs.writeFileSync(arg('json'), `${JSON.stringify(found, null, 1)}\n`);
    }
  } else if (matrixMode) {
    matrixMain(matrixMode, { only, arg, list }).catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exitCode = 1; });
  } else {
    const changedArg = process.argv.find((x) => x === '--changed' || x.startsWith('--changed='));
    if (changedArg) {
      const base = changedArg.includes('=') ? changedArg.split('=')[1] : 'origin/main';
      const names = changedComponents(base);
      if (names === null) { process.stdout.write(`conformance-render: cannot diff against ${base}; nothing run.\n`); process.exit(0); }
      const known = new Set(galleryFiles().map((f) => f.name));
      only = names.filter((n) => known.has(n));
      if (!only.length) { process.stdout.write('conformance-render: no component changed; nothing to render.\n'); process.exit(0); }
      themes = themes || PR_THEMES;
      process.stdout.write(`conformance-render: changed ${only.join(', ')} against ${base}; palettes ${themes.join(', ')}\n`);
    }
    runMatrix({ only, themes, axe: !process.argv.includes('--no-axe'), sweepThemes: !process.argv.includes('--no-themes'), log: (m) => process.stderr.write(`  · ${m}\n`) })
      .then((r) => {
        const summary = summarize(r, only ? {} : labels);
        process.stdout.write(`${formatReport(r, summary)}\n`);
        if (arg('json')) {
          fs.writeFileSync(arg('json'), JSON.stringify({ timing: r.timing, summary: { ...summary, components: summary.components.map((c) => ({ ...c, contrast: Object.fromEntries(c.contrast) })) }, overflow: r.overflow.filter((o) => o.over), axe: r.axeViolations, cardRows: r.cardRows }, null, 1));
        }
      })
      .catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
  }
}
