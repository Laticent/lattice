/**
 * Unit: tools/lib/golden-affected.mjs — which goldens a PR's changed sources can affect.
 *
 * Under the bot-blessed design a PR commits no PDFs, so golden-diff renders the goldens
 * this mapping names. A MISS here means a reviewer is never shown a visual change; an
 * over-reach only costs render time. So the cases pin the misses hardest, and the real
 * corpus is checked too: every component directory must map to a gallery that exists.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');

const GALLERIES = [
  'lib/base/_logo/logo.gallery.md',
  'lib/plugins/chart-family/kinds/bar/bar.gallery.md',
  'lib/plugins/chart-family/kinds/bullet/bullet.gallery.md',
  'lib/components/chart/chart.gallery.md',
  'lib/components/statement/quote/quote.gallery.md',
  'lib/components/statement/statement.gallery.md',
];
const DECKS = ['examples/pricing.pdf', 'exemplars/finance/q3.pdf'];

let affectedGoldens;
const load = async () => {
  ({ affectedGoldens } = await import('../../../tools/lib/golden-affected.mjs'));
};
const run = (changed, cap) => affectedGoldens(changed, { galleries: GALLERIES, deckGoldens: DECKS, cap });

describe('golden-affected — targeted changes', () => {
  test('a component file renders its gallery and its bucket gallery', async () => {
    await load();
    const r = run(['lib/plugins/chart-family/kinds/bar/bar.styles.css']);
    assert.deepEqual(r.galleries, ['lib/components/chart/chart.gallery.md', 'lib/plugins/chart-family/kinds/bar/bar.gallery.md']);
    assert.equal(r.scope, 'targeted');
  });
  test("a plugin's shared kernel renders every gallery of its kinds, and their bucket gallery", async () => {
    await load();
    const r = run(['lib/plugins/chart-family/shared/axis.js']);
    assert.deepEqual(r.galleries.sort(), [
      'lib/components/chart/chart.gallery.md',
      'lib/plugins/chart-family/kinds/bar/bar.gallery.md',
      'lib/plugins/chart-family/kinds/bullet/bullet.gallery.md',
    ]);
  });
  test('a gallery markdown renders that gallery', async () => {
    await load();
    assert.deepEqual(run(['lib/base/_logo/logo.gallery.md']).galleries, ['lib/base/_logo/logo.gallery.md']);
  });
  test('a deck markdown with a committed PDF renders that deck', async () => {
    await load();
    const r = run(['examples/pricing.md', 'examples/no-golden.md']);
    assert.deepEqual(r.decks, ['examples/pricing.pdf']);
    assert.deepEqual(r.galleries, []);
  });
});

describe('golden-affected — a new deck with no committed PDF (goldens step 3)', () => {
  const newDeckPdf = (md) => (md === 'examples/brand-new.md' ? 'examples/brand-new.pdf' : null);
  test('renders it, through the classifier golden-diff passes in', async () => {
    await load();
    const r = affectedGoldens(['examples/brand-new.md'], { galleries: GALLERIES, deckGoldens: DECKS, newDeckPdf });
    assert.deepEqual(r.decks, ['examples/brand-new.pdf']);
    assert.equal(r.scope, 'targeted');
  });
  test('prose the classifier rejects renders nothing', async () => {
    await load();
    const r = affectedGoldens(['examples/README.md'], { galleries: GALLERIES, deckGoldens: DECKS, newDeckPdf });
    assert.equal(r.scope, 'none');
  });
  test('a design-system deck (a .gallery.md no gallery builder knows) renders as a deck', async () => {
    await load();
    const r = affectedGoldens(['design/forms.gallery.md', 'design/new.gallery.md'], {
      galleries: GALLERIES,
      deckGoldens: [...DECKS, 'design/forms.gallery.pdf'],
      newDeckPdf: (md) => (md === 'design/new.gallery.md' ? 'design/new.gallery.pdf' : null),
    });
    assert.deepEqual(r.decks.sort(), ['design/forms.gallery.pdf', 'design/new.gallery.pdf']);
    assert.deepEqual(r.galleries, []);
  });
  test('without a classifier, a deck with no PDF is not rendered (the old behavior)', async () => {
    await load();
    assert.equal(run(['examples/brand-new.md']).scope, 'none');
  });
});

describe('golden-affected — shared changes', () => {
  for (const f of [
    'lib/core/fit.js',
    'lib/base/base.tokens.css',
    'lib/engine/index.js',
    'palettes/indaco.css',
    'lattice.js',
    'package-lock.json',
    'tools/build-css.js',
    'lib/something-new/x.js',
  ]) {
    test(`${f} renders every gallery, bucket galleries first`, async () => {
      await load();
      const r = run([f], 100);
      assert.equal(r.scope, 'shared');
      assert.equal(r.galleries.length, GALLERIES.length);
      assert.deepEqual(r.galleries.slice(0, 2), ['lib/components/chart/chart.gallery.md', 'lib/components/statement/statement.gallery.md']);
    });
  }
  test('the cap bounds renders and reports what it dropped', async () => {
    await load();
    const r = run(['lib/core/fit.js'], 4); // 4 renders = 2 galleries × 2 moods
    assert.equal(r.galleries.length, 2);
    assert.equal(r.omitted.length, GALLERIES.length - 2);
    assert.deepEqual(r.galleries, ['lib/components/chart/chart.gallery.md', 'lib/components/statement/statement.gallery.md']);
  });
});

describe('golden-affected — the cap covers decks too (#2826 timed out on 130 decks)', () => {
  const deckNames = (n) => Array.from({ length: n }, (_, i) => `examples/d${String(i).padStart(3, '0')}`);
  const plan = (n, extra = [], opts = {}) =>
    affectedGoldens([...extra, ...deckNames(n).map((d) => `${d}.md`)], { galleries: [], deckGoldens: deckNames(n).map((d) => `${d}.pdf`), cap: 40, ...opts });
  for (const n of [50, 130]) {
    test(`${n} changed decks render at most the cap and report the rest`, async () => {
      await load();
      const r = plan(n);
      assert.equal(r.decks.length, 40);
      assert.equal(r.omittedDecks.length, n - 40);
      assert.equal(new Set([...r.decks, ...r.omittedDecks]).size, n, 'every deck is rendered or reported, none lost');
    });
  }
  test('a new deck is rendered first, even when a shared change and edited decks fill the cap', async () => {
    await load();
    const r = plan(130, ['lib/core/fit.js', 'examples/new.md'], {
      galleries: GALLERIES, cap: 6, newDeckPdf: (md) => (md === 'examples/new.md' ? 'examples/new.pdf' : null),
    });
    assert.ok(r.decks.includes('examples/new.pdf'));
    assert.equal(r.omittedDecks.includes('examples/new.pdf'), false);
    assert.equal(r.decks.length + r.galleries.length * 2, 6);
  });
  test('edited decks render beside a shared change and do not starve the galleries', async () => {
    await load();
    const one = plan(1, ['lib/core/fit.js'], { galleries: GALLERIES, cap: 6 });
    assert.deepEqual(one.decks, ['examples/d000.pdf']);
    assert.ok(one.galleries.length >= 1);
    const wide = plan(130, ['lib/core/fit.js'], { galleries: GALLERIES, cap: 6 });
    assert.ok(wide.galleries.length >= 1, 'edited decks leave room for galleries');
    assert.ok(wide.decks.length >= 1);
    assert.ok(wide.decks.length + wide.galleries.length * 2 <= 6);
  });
  test('with three renders left, edited decks leave a gallery its two', async () => {
    await load();
    const r = plan(130, ['lib/core/fit.js'], { galleries: GALLERIES, cap: 3 });
    assert.equal(r.decks.length, 1);
    assert.equal(r.galleries.length, 1);
  });
  test('under the cap nothing is omitted', async () => {
    await load();
    const r = plan(2);
    assert.deepEqual(r.decks, ['examples/d000.pdf', 'examples/d001.pdf']);
    assert.deepEqual(r.omittedDecks, []);
  });
});

describe('golden-affected — nothing to render', () => {
  for (const f of [
    'lib/authoring/lint-core.js',
    'lib/plugins/chart-family/kinds/bar/bar.docs.md',
    'docs/src/pages/index.astro',
    'engineering/workflow.md',
    'test/unit/x.test.js',
    'tools/golden-diff.mjs',
    'examples/pricing.pdf',
  ]) {
    test(f, async () => {
      await load();
      const r = run([f]);
      assert.equal(r.scope, 'none', f);
      assert.deepEqual(r.galleries, []);
      assert.deepEqual(r.decks, []);
    });
  }
});

test('on the real corpus, every component directory maps to its OWN gallery (not just the bucket one)', async () => {
  await load();
  const { galleryDecks } = await import('../../../tools/lib/golden-render.mjs');
  const galleries = galleryDecks(ROOT).map((g) => path.relative(ROOT, g));
  const dirs = execFileSync('git', ['ls-files', 'lib/components'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .map((f) => f.match(/^lib\/components\/([^/]+)\/([^_/][^/]*)\//))
    .filter(Boolean)
    .map((m) => `${m[1]}/${m[2]}`);
  const missing = [];
  for (const d of new Set(dirs)) {
    const [bucket, name] = d.split('/');
    const r = affectedGoldens([`lib/components/${bucket}/${name}/x.css`], { galleries, deckGoldens: [], cap: 1000 });
    if (!r.galleries.includes(`lib/components/${bucket}/${name}/${name}.gallery.md`)) missing.push(d);
  }
  assert.deepEqual(missing, [], `component directories with no gallery: ${missing.join(', ')}`);
});

// #2583: a one-line `scripts` edit read as a dependency change, widened the render to every
// gallery, and skipped the base render, so the PR comment listed 46 slides the PR never moved.
describe('golden-affected — a package.json edit is a dependency change only when it touches a render input', () => {
  const PKG = { name: 'lattice', version: '1.0.0', scripts: { build: 'node tools/build.js' }, dependencies: { 'markdown-it': '14.1.0' } };
  const text = (o) => JSON.stringify(o, null, 2);
  const withKey = (k, v) => text({ ...PKG, [k]: v });
  let packageJsonMovesRenders;
  let renderRelevantChanges;
  const loadPkg = async () => {
    ({ packageJsonMovesRenders, renderRelevantChanges } = await import('../../../tools/lib/golden-affected.mjs'));
  };

  test('a scripts-only edit drops package.json, so the scope is none and nothing reads it as a dependency', async () => {
    await load();
    await loadPkg();
    const head = withKey('scripts', { ...PKG.scripts, 'parser:bakeoff': 'node tools/parser-bakeoff/run.mjs' });
    const changed = renderRelevantChanges(['package.json', 'tools/parser-bakeoff/segno.mjs'], () => text(PKG), () => head);
    assert.deepEqual(changed, ['tools/parser-bakeoff/segno.mjs']);
    // golden-diff's depChange is this same test over the filtered list.
    assert.equal(changed.some((f) => /^package(-lock)?\.json$/.test(f)), false);
    assert.equal(run(changed).scope, 'none');
  });
  for (const [what, key, value] of [
    ['a dependency bump', 'dependencies', { 'markdown-it': '14.2.0' }],
    ['a devDependency added', 'devDependencies', { mermaid: '11.0.0' }],
    ['a version bump (lattice.js reads it)', 'version', '1.0.1'],
    ['a key nobody listed', 'exports', { '.': './index.js' }],
  ]) {
    test(`${what} keeps package.json, so every gallery renders`, async () => {
      await load();
      await loadPkg();
      const changed = renderRelevantChanges(['package.json'], () => text(PKG), () => withKey(key, value));
      assert.deepEqual(changed, ['package.json']);
      assert.equal(run(changed, 100).scope, 'shared');
    });
  }
  test('a lockfile change still counts whatever package.json did', async () => {
    await load();
    await loadPkg();
    const head = withKey('scripts', { ...PKG.scripts, x: 'y' });
    const changed = renderRelevantChanges(['package.json', 'package-lock.json'], () => text(PKG), () => head);
    assert.deepEqual(changed, ['package-lock.json']);
    assert.equal(run(changed, 100).scope, 'shared');
  });
  test('a package.json missing or unparsable on either side is not proven inert', async () => {
    await loadPkg();
    assert.equal(packageJsonMovesRenders(null, text(PKG)), true);
    assert.equal(packageJsonMovesRenders(text(PKG), '{ not json'), true);
    assert.equal(packageJsonMovesRenders(text(PKG), text(PKG)), false);
  });
  test('package.json is not read when it did not change', async () => {
    await loadPkg();
    const boom = () => { throw new Error('read'); };
    assert.deepEqual(renderRelevantChanges(['lib/core/fit.js'], boom, boom), ['lib/core/fit.js']);
  });
});
