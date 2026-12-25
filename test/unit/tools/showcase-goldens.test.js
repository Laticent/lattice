/**
 * Unit: the showcase decks (examples/<id>-gallery.md) are gallery goldens.
 *
 * Their PDFs used to sit outside the golden corpus: the bless re-rendered them only when
 * their deck or a bucket layout was committed after them, so an engine or writer change
 * (a rename's Creator and Producer) never reached them, and no gate scored them. Each test
 * here fails if one of the tools that reads the corpus loses them again.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const SET = '../../../tools/lib/golden-set.mjs';
const RENDER = '../../../tools/lib/golden-render.mjs';
const AFFECTED = '../../../tools/lib/golden-affected.mjs';
const VERDICT = '../../../tools/lib/golden-bless-verdict.mjs';
const { SHOWCASES } = require('../../../tools/build-showcase-galleries.js');

const SHOWCASE_MD = 'examples/data-viz-gallery.md';
const SHOWCASE_LIGHT = 'examples/data-viz-gallery.light.pdf';
const SHOWCASE_DARK = 'examples/data-viz-gallery.dark.pdf';

describe('golden-set: a showcase PDF is a gallery golden', () => {
  test('both moods classify as gallery; look-alikes do not', async () => {
    const { isGalleryGolden, classifyChangedPdf, isExcludedDeckGolden } = await import(SET);
    for (const f of [SHOWCASE_LIGHT, SHOWCASE_DARK, 'lib/layouts/chart/chart.gallery.dark.pdf']) {
      assert.equal(isGalleryGolden(f), true, f);
      assert.equal(classifyChangedPdf(f, () => false), 'gallery', f);
      assert.equal(isExcludedDeckGolden(f), true, `${f} must not also count as a deck`);
    }
    for (const f of [
      'examples/pricing.pdf',
      'examples/chart-theme-gallery/chart-onyx-light.pdf', // a frozen theme set, not a showcase
      'examples/sub/x-gallery.light.pdf', // showcases live at the top of examples/
      'lib/layouts/chart/x-gallery.light.pdf', // only examples/ holds showcases
      'examples/data-viz-gallery.pdf',
    ]) {
      assert.equal(isGalleryGolden(f), false, f);
    }
  });

  test('the golden and its deck map both ways, for a showcase and a gallery alike', async () => {
    const { galleryGoldenFor, galleryMdFor } = await import(SET);
    assert.equal(galleryGoldenFor(SHOWCASE_MD, 'dark'), SHOWCASE_DARK);
    assert.equal(galleryMdFor(SHOWCASE_LIGHT), SHOWCASE_MD);
    assert.equal(galleryGoldenFor('lib/layouts/chart/chart.gallery.md', 'light'), 'lib/layouts/chart/chart.gallery.light.pdf');
    assert.equal(galleryMdFor('lib/layouts/chart/chart.gallery.light.pdf'), 'lib/layouts/chart/chart.gallery.md');
  });
});

describe('golden-render: the gate and golden-diff render the showcases', () => {
  test('every committed gallery-shaped PDF is the golden of a deck galleryDecks returns', async () => {
    // The corpus is whole when no committed golden is left without a deck the gate walks.
    const { galleryDecks, goldenForGallery, THEMES } = await import(RENDER);
    const { isGalleryGolden } = await import(SET);
    const walked = new Set(galleryDecks(ROOT).flatMap((md) => THEMES.map((t) => path.relative(ROOT, goldenForGallery(md, t)))));
    const committed = execFileSync('git', ['ls-files', '*.pdf'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(isGalleryGolden);
    assert.ok(committed.includes(SHOWCASE_LIGHT) && committed.includes(SHOWCASE_DARK), 'the data-viz showcase PDFs moved');
    assert.deepEqual(committed.filter((f) => !walked.has(f)), []);
  });

  test('each showcase in build-showcase-galleries is walked, under a name no other gallery has', async () => {
    const { galleryDecks, galleryName } = await import(RENDER);
    const decks = galleryDecks(ROOT).map((md) => path.relative(ROOT, md));
    for (const s of SHOWCASES) assert.ok(decks.includes(`examples/${s.id}-gallery.md`), s.id);
    // A bucket and its one layout already share a name (code, diagram, inventory, math); a showcase must not.
    const others = new Set(decks.filter((d) => !d.startsWith('examples/')).map(galleryName));
    assert.equal(galleryName(SHOWCASE_MD), 'data-viz-gallery');
    for (const s of SHOWCASES) assert.equal(others.has(galleryName(`examples/${s.id}-gallery.md`)), false, s.id);
  });

  test('a showcase takes the floor of the buckets it surveys', async () => {
    const { failFractionForGallery, FAIL_FRACTION_MERMAID } = await import(RENDER);
    assert.deepEqual(SHOWCASES.find((s) => s.id === 'data-viz').buckets, ['chart']);
    assert.equal(failFractionForGallery(path.join(ROOT, SHOWCASE_MD)), failFractionForGallery(path.join(ROOT, 'lib/layouts/chart/chart.gallery.md')));
    assert.equal(failFractionForGallery(path.join(ROOT, SHOWCASE_MD)), FAIL_FRACTION_MERMAID);
  });
});

describe('golden-affected: golden-diff shows a showcase the change reaches', () => {
  const GALLERIES = ['lib/layouts/chart/chart.gallery.md', 'lib/layouts/chart/bar/bar.gallery.md', 'lib/plugins/chart-family/kinds/bar/bar.gallery.md', 'lib/layouts/anchor/anchor.gallery.md', SHOWCASE_MD];
  const run = async (changed) => (await import(AFFECTED)).affectedGoldens(changed, { galleries: GALLERIES, deckGoldens: [] }).galleries;

  test('a layout in a bucket the showcase surveys renders the showcase', async () => {
    assert.ok((await run(['lib/layouts/chart/bar/bar.css'])).includes(SHOWCASE_MD));
    assert.ok((await run(['lib/layouts/chart/_chart-family/axis.js'])).includes(SHOWCASE_MD));
    assert.ok((await run(['lib/layouts/chart/chart.css'])).includes(SHOWCASE_MD));
  });

  test('a chart kind or the chart plugin shared kernel renders the showcase (the chart kinds live in lib/plugins)', async () => {
    assert.ok((await run(['lib/plugins/chart-family/kinds/bar/bar.css'])).includes(SHOWCASE_MD));
    assert.ok((await run(['lib/plugins/chart-family/shared/scale.js'])).includes(SHOWCASE_MD));
  });

  test('an edit to the showcase deck renders it; a bucket it does not survey does not', async () => {
    assert.deepEqual(await run([SHOWCASE_MD]), [SHOWCASE_MD]);
    assert.deepEqual(await run(['lib/layouts/anchor/title/title.css']), ['lib/layouts/anchor/anchor.gallery.md']);
  });
});

describe('golden-bless verdict: a showcase is re-recorded and held like any golden', () => {
  test('a gallery-scope report row for a showcase names its real golden', async () => {
    const { goldenRows } = await import(VERDICT);
    const rows = goldenRows([{ deck: SHOWCASE_MD, name: 'data-viz-gallery', themes: { light: { status: 'DRIFT', pages: 33 }, dark: { status: 'ok', pages: 33 } } }]);
    assert.deepEqual(rows.map((r) => r.golden).sort(), [SHOWCASE_DARK, SHOWCASE_LIGHT]);
  });

  test('a drifted showcase is blessed, and one that gained a page is held', async () => {
    const { partition } = await import(VERDICT);
    const row = (golden, extra = {}) => ({ golden, status: 'DRIFT', pages: 33, drifted: [], ...extra });
    const part = partition([row(SHOWCASE_LIGHT), row(SHOWCASE_DARK, { pageShapeChanged: true })], [SHOWCASE_LIGHT, SHOWCASE_DARK]);
    assert.deepEqual(part.bless, [SHOWCASE_LIGHT]);
    assert.deepEqual(part.held.map((h) => [h.golden, h.kind]), [[SHOWCASE_DARK, 'shape']]);
  });
});
