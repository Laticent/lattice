/**
 * Unit: `lattice layouts` (lib/cli/layouts.js over lib/components/catalog.js), the layout catalog a deck
 * author reads with no clone of this repository (the portable-skills plan, #3832, slice S3).
 *
 *   1. list      every layout once, under its function, with the pick list's capacity; the chart filters;
 *                --json; small enough for a small model's context
 *   2. skeleton  stdout is the manifest skeleton and nothing else, for every layout
 *   3. docs      the shipped file unchanged: every layout and chart kind, plugin/<name>, base, registers
 *   4. errors    unknown name exits 1 with a suggestion; a usage error exits 2
 *   5. dispatch  `lattice layouts …` reaches the command through lattice.js
 *
 * The in-process cases call main() with stdout captured; the dispatch cases spawn lattice.js.
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const { main } = require('../../../lib/cli/layouts.js');
const catalog = require('../../../lib/components/catalog.js');
const { loadAll, manifestBucket, FUNCTIONS } = require('../../../lib/components/index.js');

const MANIFESTS = loadAll();
const CHARTS = MANIFESTS.filter((m) => manifestBucket(m) === 'chart').map((m) => m.name);

function run(argv) {
  const out = [];
  const err = [];
  const o = process.stdout.write;
  const e = process.stderr.write;
  process.stdout.write = (c) => { out.push(String(c)); return true; };
  process.stderr.write = (c) => { err.push(String(c)); return true; };
  let code;
  try { code = main(argv); } finally {
    process.stdout.write = o;
    process.stderr.write = e;
  }
  return { code, stdout: out.join(''), stderr: err.join('') };
}

/** The listing's rows: name → { fn, line }. */
function rows(text) {
  const map = new Map();
  let fn = null;
  for (const line of text.split('\n')) {
    if (/^[A-Z]+$/.test(line)) fn = line.toLowerCase();
    const m = /^ {2}([a-z0-9-]+) {2}/.exec(line);
    if (m) {
      assert.ok(!map.has(m[1]), `${m[1]} listed twice`);
      map.set(m[1], { fn, line });
    }
  }
  return map;
}

describe('lattice layouts list', () => {
  test('lists every layout once, under its function, with its capacity', () => {
    const { code, stdout, stderr } = run([]);
    assert.equal(code, 0);
    assert.equal(stderr, '');
    const listed = rows(stdout);
    assert.deepEqual([...listed.keys()].sort(), MANIFESTS.map((m) => m.name).sort());
    for (const m of MANIFESTS) {
      const r = listed.get(m.name);
      assert.equal(r.fn, m.function, `${m.name} is under ${r.fn}, not ${m.function}`);
      assert.ok(r.line.includes(` ${catalog.capacityCell(m)} `), `${m.name}: capacity ${catalog.capacityCell(m)} missing from "${r.line}"`);
    }
    // `list` is the default command: the bare form and `list` print the same.
    assert.equal(run(['list']).stdout, stdout);
  });

  test('the capacity is the pick list\'s, for a flat and a per-deck-size budget', () => {
    const listed = rows(run([]).stdout);
    assert.match(listed.get('checklist').line, /item:6\/8\/9 /);
    assert.match(listed.get('cards-grid').line, /item:3\/4\/4\* /);
    assert.match(listed.get('title').line, / — /);
  });

  test('a layout past its hard capacity names where to go: the pick list\'s "escalates to"', () => {
    const listed = rows(run([]).stdout);
    assert.match(listed.get('cards-grid').line, / → list-tabular, split$/);
    assert.match(listed.get('q-and-a').line, / → split \(auto\)$/);
    assert.doesNotMatch(listed.get('title').line, /→/);
    for (const m of MANIFESTS) {
      const targets = catalog.capacityEntry(m).capacity?.escalateTo ?? [];
      const layouts = targets.filter((t) => MANIFESTS.some((x) => x.name === t));
      for (const t of layouts) assert.ok(listed.get(m.name).line.includes(t), `${m.name} does not name ${t}`);
      assert.equal(/→/.test(listed.get(m.name).line), targets.length > 0, m.name);
    }
  });

  test('stays small enough for a small model: under 4k tokens', () => {
    const { stdout } = run([]);
    // ~4 characters a token; the whole catalog measured 11.3k characters when this landed.
    assert.ok(stdout.length < 16000, `the listing grew to ${stdout.length} characters`);
    for (const line of stdout.split('\n')) assert.ok(line.length <= 200, `a line runs ${line.length} characters: ${line}`);
  });

  test('--charts lists only the chart kinds, --no-charts leaves them out, and every chart row is marked', () => {
    assert.ok(CHARTS.length >= 20, `only ${CHARTS.length} chart kinds found; the chart bucket moved`);
    const only = rows(run(['--charts']).stdout);
    assert.deepEqual([...only.keys()].sort(), [...CHARTS].sort());
    for (const { line } of only.values()) assert.match(line, / chart {2}/);
    const none = rows(run(['list', '--no-charts']).stdout);
    assert.equal(none.size, MANIFESTS.length - CHARTS.length);
    for (const [name, { line }] of none) {
      assert.ok(!CHARTS.includes(name), `${name} is a chart kind`);
      assert.doesNotMatch(line, / chart {2}/);
    }
  });

  test('--function keeps one function, in either spelling', () => {
    for (const argv of [['--function', 'comparison'], ['--function=comparison']]) {
      const listed = rows(run(argv).stdout);
      assert.deepEqual([...listed.keys()].sort(), MANIFESTS.filter((m) => m.function === 'comparison').map((m) => m.name).sort());
    }
  });

  test('--json: one record per layout, and each docs path is a shipped file', () => {
    const { code, stdout } = run(['--json']);
    assert.equal(code, 0);
    const records = JSON.parse(stdout);
    assert.equal(records.length, MANIFESTS.length);
    for (const r of records) {
      assert.deepEqual(Object.keys(r), ['name', 'function', 'bucket', 'chart', 'capacity', 'escalateTo', 'purpose', 'docs']);
      assert.ok(Array.isArray(r.escalateTo));
      assert.ok(FUNCTIONS.includes(r.function));
      assert.equal(r.chart, CHARTS.includes(r.name));
      assert.match(r.docs, /^lib\/.+\.docs\.md$/);
      assert.ok(fs.existsSync(path.join(ROOT, r.docs)), `${r.name}: ${r.docs} does not exist`);
    }
  });
});

describe('lattice layouts skeleton', () => {
  test('prints the manifest skeleton and nothing else, for every layout', () => {
    for (const m of MANIFESTS) {
      const { code, stdout, stderr } = run(['skeleton', m.name]);
      assert.equal(code, 0, m.name);
      assert.equal(stderr, '', m.name);
      assert.equal(stdout, m.skeleton.endsWith('\n') ? m.skeleton : `${m.skeleton}\n`, m.name);
      assert.match(stdout, new RegExp(`<!-- @meta\\{layout=${m.name}[,}]`), `${m.name}: no @meta record`);
    }
  });

  test('an unknown name exits 1, prints nothing on stdout and suggests near names', () => {
    const { code, stdout, stderr } = run(['skeleton', 'cards']);
    assert.equal(code, 1);
    assert.equal(stdout, '');
    assert.match(stderr, /did you mean: cards-grid, cards-stack\?/);
    assert.match(run(['skeleton', 'zzz-none']).stderr, /lattice layouts lists every layout/);
    assert.doesNotMatch(run(['docs', 'plugin/']).stderr, /did you mean/, 'an empty name suggests every name');
  });
});

describe('lattice layouts docs', () => {
  test('prints the shipped docs file unchanged, for every layout and chart kind', () => {
    for (const m of MANIFESTS) {
      const { code, stdout } = run(['docs', m.name]);
      assert.equal(code, 0, m.name);
      const hit = catalog.resolveDocs(m.name);
      assert.equal(hit.kind, 'layout', m.name);
      assert.equal(stdout, fs.readFileSync(hit.file, 'utf8'), m.name);
    }
    // A chart kind's docs live in its plugin's kinds/ folder, not under lib/components/.
    assert.equal(catalog.resolveDocs('bar').file, path.join(ROOT, 'lib/plugins/chart-family/kinds/bar/bar.docs.md'));
  });

  test('plugins, the base modifiers and the front-matter registers', () => {
    const cases = {
      'plugin/mermaid': 'lib/plugins/mermaid/mermaid.docs.md',
      'plugin/math': 'lib/plugins/math/math.docs.md',
      'plugin/chart-family': 'lib/plugins/chart-family/chart-family.docs.md',
      mermaid: 'lib/plugins/mermaid/mermaid.docs.md',
      base: 'lib/base/base.docs.md',
      registers: 'lib/base/base.registers.docs.md',
    };
    for (const [name, file] of Object.entries(cases)) {
      const { code, stdout } = run(['docs', name]);
      assert.equal(code, 0, name);
      assert.equal(stdout, fs.readFileSync(path.join(ROOT, file), 'utf8'), name);
    }
  });

  test('a name that is a layout AND a plugin is the layout; plugin/<name> is the plugin', () => {
    const both = catalog.pluginDocNames().filter((p) => MANIFESTS.some((m) => m.name === p));
    assert.ok(both.includes('code'), 'code is no longer both a layout and a plugin; pick another pair');
    for (const name of both) {
      assert.equal(catalog.resolveDocs(name).kind, 'layout', name);
      assert.equal(catalog.resolveDocs(`plugin/${name}`).file, path.join(ROOT, 'lib/plugins', name, `${name}.docs.md`), name);
    }
  });

  test('an unknown name exits 1 and suggests near names', () => {
    const { code, stdout, stderr } = run(['docs', 'mermaidd']);
    assert.equal(code, 1);
    assert.equal(stdout, '');
    assert.match(stderr, /did you mean: plugin\/mermaid\?/);
    assert.equal(run(['docs', 'plugin/cards-grid']).code, 1, 'plugin/ must not reach a layout');
  });
});

describe('lattice layouts usage', () => {
  test('a usage error exits 2 on stderr', () => {
    for (const argv of [['skeleton'], ['skeleton', 'quote', 'list'], ['docs', '--json', 'quote'], ['list', '--bogus'], ['list', 'quote'], ['--function', 'nope'], ['frobnicate'], ['--charts', '--no-charts'], ['skeleton', ''], ['--json', 'skeleton', 'quote']]) {
      const { code, stdout, stderr } = run(argv);
      assert.equal(code, 2, argv.join(' '));
      assert.equal(stdout, '', argv.join(' '));
      assert.match(stderr, /lattice layouts: /, argv.join(' '));
    }
  });

  test('--help prints the usage and exits 0', () => {
    const { code, stdout } = run(['docs', '--help']);
    assert.equal(code, 0);
    assert.match(stdout, /^usage: lattice layouts/);
  });
});

describe('dispatch: lattice layouts through lattice.js', () => {
  const lattice = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), 'layouts', ...args], { encoding: 'utf8' });

  test('list, skeleton and docs, with their exit codes', () => {
    const list = lattice('--charts');
    assert.equal(list.status, 0, list.stderr);
    assert.equal(rows(list.stdout).size, CHARTS.length);
    const skel = lattice('skeleton', 'quote');
    assert.equal(skel.status, 0, skel.stderr);
    assert.equal(skel.stdout, catalog.skeletonFor('quote'));
    const docs = lattice('docs', 'plugin/math');
    assert.equal(docs.status, 0, docs.stderr);
    assert.equal(docs.stdout, fs.readFileSync(path.join(ROOT, 'lib/plugins/math/math.docs.md'), 'utf8'));
    assert.equal(lattice('docs', 'nope-nope').status, 1);
    assert.equal(lattice('frobnicate').status, 2);
  });

  test('--help all and the short help name the command, fmt, migrate and packages new plugin', () => {
    const run2 = (...a) => spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), ...a], { encoding: 'utf8' }).stdout;
    const full = run2('--help', 'all');
    for (const s of ['lattice layouts [list]', 'lattice layouts skeleton <name>', 'lattice layouts docs <name>', 'lattice fmt <deck.md>', 'lattice migrate meta <deck.md>', 'lattice migrate notes <deck.md>', 'lattice packages new    plugin <name>']) {
      assert.ok(full.includes(s), `--help all is missing "${s}"`);
    }
    assert.match(run2('--help'), /lattice layouts …/);
  });
});
