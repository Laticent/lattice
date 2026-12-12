// Unit: tools/lib/split-index.js — the one-screen root page plus one page per area that the
// three generated agent indexes (capabilities, decisions, gotchas) are written as.

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeSplitIndex, areaTable, runs, rootProblems, ROOT_CAP } = require('../../../tools/lib/split-index');

describe('split-index', () => {
  describe('runs', () => {
    test('keeps a list under the cap as one run', () => {
      assert.deepEqual(runs(['a', 'b'], 100), [['a', 'b']]);
    });
    test('cuts a list over the cap into runs of at most the cap, in order, losing nothing', () => {
      const rows = Array.from({ length: 30 }, (_, i) => `row-${String(i).padStart(2, '0')}-${'x'.repeat(40)}`);
      const cut = runs(rows, 500);
      assert.ok(cut.length >= 3, `expected 3+ runs, got ${cut.length}`);
      assert.deepEqual(cut.flat(), rows);
      for (const r of cut) assert.ok(r.reduce((n, x) => n + x.length + 1, 0) <= 500, `a run is over the cap: ${r.length} rows`);
    });
    test('a single row over the cap gets a run of its own', () => {
      assert.deepEqual(runs(['a', 'x'.repeat(50), 'b'], 10), [['a'], ['x'.repeat(50)], ['b']]);
      assert.deepEqual(runs([], 10), []);
    });
  });

  describe('areaTable', () => {
    test('one row per page, linking into the page folder, with its row count and token cost', () => {
      const table = areaTable('gotchas', [{ slug: 'css', title: 'CSS', rows: 3, body: 'x'.repeat(400) }]);
      assert.match(table, /^\| CSS \| \[gotchas\/css\.md\]\(gotchas\/css\.md\) \| 3 \| 100 \|$/m);
    });
  });

  describe('rootProblems', () => {
    test('a root page inside the cap is silent', () => {
      assert.deepEqual(rootProblems('x', 'short'), []);
    });
    test('a root page over the cap is refused, naming the index', () => {
      const [problem] = rootProblems('gotchas', 'x'.repeat(ROOT_CAP + 1));
      assert.match(problem, /gotchas root page is \d+ bytes, over the 6000-byte cap/);
    });
  });

  describe('writeSplitIndex', () => {
    test('writes the root and its pages, and deletes a page no longer produced', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'split-index-'));
      try {
        const out = path.join(dir, 'gotchas.md');
        writeSplitIndex(out, 'root v1', [{ slug: 'a', body: 'A' }, { slug: 'b', body: 'B' }]);
        writeSplitIndex(out, 'root v2', [{ slug: 'a', body: 'A2' }]);
        assert.equal(fs.readFileSync(out, 'utf8'), 'root v2');
        assert.deepEqual(fs.readdirSync(path.join(dir, 'gotchas')), ['a.md']);
        assert.equal(fs.readFileSync(path.join(dir, 'gotchas', 'a.md'), 'utf8'), 'A2');
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  // The live capabilities catalog, rendered (not read from disk: dist/ is not committed).
  describe('the live capabilities index', () => {
    const { render, PAGE_CAP } = require('../../../tools/build-capabilities');
    const { root, parts } = render();
    test('the root page is one screen and lists every page', () => {
      assert.deepEqual(rootProblems('capabilities', root), []);
      for (const p of parts) assert.ok(root.includes(`(capabilities/${p.slug}.md)`), p.slug);
    });
    // Rows only (a page adds a fixed header): a row over the cap gets a page of its own, so a row is the limit.
    test('no page carries more rows than the page cap, unless one row alone is over it', () => {
      for (const p of parts) {
        const rows = p.body.split('\n').filter((l) => /^\| [`*]/.test(l));
        const bytes = rows.reduce((n, l) => n + Buffer.byteLength(l) + 1, 0);
        assert.ok(bytes <= PAGE_CAP || rows.length === 1, `${p.slug}: ${bytes} bytes of rows`);
      }
    });
    test('--check refuses a root page over its cap', () => {
      assert.match(render({ rootCap: 100 }).rootProblems.join(), /capabilities root page is \d+ bytes, over the 100-byte cap/);
    });
    test('every catalog row lands on exactly one page', () => {
      const rows = parts.flatMap((p) => p.body.split('\n').filter((l) => /^\| `/.test(l)));
      assert.equal(new Set(rows).size, rows.length);
      assert.ok(rows.some((r) => r.startsWith('| `build:check` |')), 'a known script is missing');
      assert.ok(rows.some((r) => r.startsWith('| `tools/build.js` |')), 'a known tool is missing');
    });
  });
});
