/**
 * Unit: tools/pr-overlap-core.mjs, the pure half of `npm run conflicts`.
 *
 * Plain objects in, decisions out: which files count, which PR pairs overlap, which
 * files are hot, which PRs the cache must refetch, the merge order, and the ~25-line
 * report. No gh and no git, so the test needs no network and no fixture repository.
 */
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

let core;
before(async () => {
  core = await import(path.join(__dirname, '..', '..', '..', 'tools', 'pr-overlap-core.mjs'));
});

const pr = (number, files, extra = {}) => ({
  number,
  files,
  head: `b${number}`,
  base: 'main',
  changes: 10,
  created_at: `2026-11-${String(number).padStart(2, '0')}`,
  ...extra,
});

describe('excludedBy', () => {
  test('changesets and whole-file generated outputs are excluded', () => {
    for (const f of [
      '.changeset/bright-owls.md',
      'lib/plugins/registry.generated.js',
      'lib/core/projection-catalog.generated.mjs',
      'docs/src/lib/theme-catalog.generated.ts',
      'tools/regex-census.json',
      'docs/route-budget.d/2035-studio-shell-flakes.md',
      '.vscode/lattice.code-snippets',
      'docs/src/lib/ltt/ltt.schema.json',
    ]) {
      assert.ok(core.excludedBy(f), `${f} should be excluded`);
    }
  });

  test('hand-edited source counts, including files with only a generated region', () => {
    for (const f of [
      'lib/runtime/index.js',
      'themes/carta/carta.css',
      'lib/base/base.tokens.css',
      'tools/generated-notes.md',
      'docs/changeset-guide.md',
      'engineering/decisions/README.md',
    ]) {
      assert.equal(core.excludedBy(f), null, `${f} should count`);
    }
  });
});

describe('selectPrs', () => {
  const prs = [{ number: 1 }, { number: 2, draft: true }, { number: 3, bot: true }];
  test('drafts in and bots out by default', () => {
    assert.deepEqual(core.selectPrs(prs).map((p) => p.number), [1, 2]);
  });
  test('--no-drafts and --bots', () => {
    assert.deepEqual(core.selectPrs(prs, { drafts: false, bots: true }).map((p) => p.number), [1, 3]);
  });
});

describe('stalePrs', () => {
  test('refetches only a PR whose head moved or that the cache lacks', () => {
    const cache = { 1: { sha: 'a', files: [] }, 2: { sha: 'old', files: [] } };
    const stale = core.stalePrs(
      [
        { number: 1, sha: 'a' },
        { number: 2, sha: 'new' },
        { number: 3, sha: 'c' },
      ],
      cache,
    );
    assert.deepEqual(stale.map((p) => p.number), [2, 3]);
  });
});

describe('overlapPairs', () => {
  test('counts shared files per pair, most shared first, excluded paths ignored', () => {
    const m = core.analyze([
      pr(1, ['a.js', 'b.js', 'c.js', '.changeset/x.md', 'x.generated.js']),
      pr(2, ['a.js', 'b.js', '.changeset/x.md', 'x.generated.js']),
      pr(3, ['c.js', 'z.js']),
      pr(4, ['solo.js']),
    ]);
    assert.deepEqual(
      m.pairs.map((p) => [p.a, p.b, p.files]),
      [
        [1, 2, ['a.js', 'b.js']],
        [1, 3, ['c.js']],
      ],
    );
  });

  test('a file listed twice in one PR counts once', () => {
    const m = core.analyze([pr(1, ['a.js', 'a.js']), pr(2, ['a.js'])]);
    assert.equal(m.pairs[0].files.length, 1);
  });

  test('atRisk lists pairs sharing more than AT_RISK_SHARED files', () => {
    const many = Array.from({ length: core.AT_RISK_SHARED + 1 }, (_, i) => `f${i}.js`);
    const m = core.analyze([pr(1, many), pr(2, many), pr(3, many.slice(0, core.AT_RISK_SHARED))]);
    assert.deepEqual(m.atRisk, [{ a: 1, b: 2, shared: core.AT_RISK_SHARED + 1 }]);
  });
});

describe('hotFiles', () => {
  test('a file in HOT_MIN or more PRs is hot', () => {
    const m = core.analyze([pr(1, ['hot.js', 'a.js']), pr(2, ['hot.js', 'a.js']), pr(3, ['hot.js'])]);
    assert.deepEqual(m.hot, [{ file: 'hot.js', prs: [1, 2, 3] }]);
  });
});

describe('mergeOrder', () => {
  test('independent PRs first, oldest first; each cluster smaller-first', () => {
    const m = core.analyze([
      pr(5, ['solo-b.js']),
      pr(1, ['shared.js', 'big.js'], { changes: 900 }),
      pr(2, ['shared.js'], { changes: 20 }),
      pr(3, ['solo-a.js']),
    ]);
    assert.deepEqual(m.order.independent, [3, 5]);
    assert.deepEqual(m.order.clusters.map((c) => c.order), [[2, 1]]);
    assert.deepEqual(m.order.clusters[0].rebaseAfter, { 1: [2] });
  });

  test('a chain of overlaps is one cluster, met once per pair', () => {
    const m = core.analyze([
      pr(1, ['a.js'], { changes: 30 }),
      pr(2, ['a.js', 'b.js'], { changes: 20 }),
      pr(3, ['b.js'], { changes: 10 }),
      pr(4, ['x.js']),
      pr(6, ['y.js'], { changes: 5 }),
      pr(7, ['y.js'], { changes: 50 }),
    ]);
    assert.deepEqual(m.order.independent, [4]);
    assert.deepEqual(m.order.clusters.map((c) => c.order), [
      [3, 2, 1],
      [6, 7],
    ]);
  });
});

describe('whoElse', () => {
  test('lists other PRs in my files, marks hot ones, leaves out my own PR', () => {
    const prs = [pr(1, ['hot.js', 'mine.js']), pr(2, ['hot.js']), pr(3, ['hot.js']), pr(9, ['hot.js', 'mine.js'])];
    const rows = core.whoElse(prs, ['mine.js', 'hot.js', '.changeset/a.md'], 9);
    assert.deepEqual(
      rows.map((r) => [r.number, r.files, r.hot]),
      [
        [1, ['hot.js', 'mine.js'], ['hot.js']],
        [2, ['hot.js'], ['hot.js']],
        [3, ['hot.js'], ['hot.js']],
      ],
    );
    const text = core.formatWhoElse(rows, { branch: 'feat/x', files: ['mine.js', 'hot.js', '.changeset/a.md'] });
    assert.match(text, /^feat\/x: 2 counted file\(s\); 3 open PR\(s\) share them\./);
    assert.match(text, /#1 {2}2 {2}hot\.js\*, mine\.js$/m);
  });
});

describe('formatReport', () => {
  // 30 PRs, each overlapping its neighbor on three files and sharing one hot file.
  const prs = Array.from({ length: 30 }, (_, i) =>
    pr(i + 1, [`p${i}.js`, `p${i}-b.js`, `p${i}-c.js`, `p${i + 1}.js`, `p${i + 1}-b.js`, `p${i + 1}-c.js`, 'hot.js']),
  );
  const model = () => core.analyze(prs);

  test('the default report fits in about 25 lines and caps each pair at 3 file names', () => {
    const text = core.formatReport(model(), { header: 'header' });
    const lines = text.split('\n');
    assert.ok(lines.length <= 25, `got ${lines.length} lines`);
    const pairLines = lines.filter((l) => / × /.test(l));
    assert.equal(pairLines.length, 8);
    for (const l of pairLines) assert.ok(l.split(', ').length <= 4, l);
    assert.match(text, /more pairs \(--verbose\)/);
  });

  test('--verbose lifts every cap', () => {
    const m = model();
    const text = core.formatReport(m, { verbose: true });
    assert.equal(text.split('\n').filter((l) => / × /.test(l)).length, m.pairs.length);
    assert.doesNotMatch(text, /--verbose/);
  });

  test('no overlap reads as none, and every PR is independent', () => {
    const text = core.formatReport(core.analyze([pr(1, ['a.js']), pr(2, ['b.js'])]));
    assert.match(text, /Overlapping pairs \(0, shared files\):\n {2}none/);
    assert.match(text, /independent, oldest first: #1 #2/);
  });
});

describe('checker findings (2026-11-30)', () => {
  test('a cache entry without a files list is refetched, not misread', () => {
    const stale = core.stalePrs([{ number: 1, sha: 'a' }], { 1: { sha: 'a' } });
    assert.deepEqual(stale.map((p) => p.number), [1]);
  });

  test('a PR built on another PR joins its cluster and lands after it', () => {
    const m = core.analyze([
      pr(1, ['shared.js'], { changes: 5 }),
      pr(2, ['shared.js'], { changes: 50 }),
      pr(3, ['child-only.js'], { base: 'b1' }),
    ]);
    assert.deepEqual(m.order.independent, []);
    const order = m.order.clusters[0].order;
    assert.ok(order.indexOf(1) < order.indexOf(3), `got ${order}`);
  });

  test('a PR listed on two pages is counted once', () => {
    const rows = core.dedupePrs([{ number: 1 }, { number: 2 }, { number: 1 }]);
    assert.deepEqual(rows.map((p) => p.number), [1, 2]);
  });

  test('the skill index outputs are generated; the README table stays counted', () => {
    assert.ok(core.excludedBy('.claude/skills/lattice-deck/SKILL.md'));
    assert.ok(core.excludedBy('design/skills/index.json'));
    assert.equal(core.excludedBy('.claude/skills/fleet/SKILL.md'), null);
    assert.equal(core.excludedBy('design/skills/README.md'), null);
  });
});
