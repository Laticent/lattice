// The requirements page's drift check (tools/build-requirements.js, issue #4109). The live YAML must
// validate clean and the committed page must be fresh; each check below is then shown to FAIL on a
// fixture repo that breaks exactly one thing (HARD RULE #34: a test proves it can fail).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { cell, findNamed, generated, pages, trustPage, resolveValue, validate, load, enforcementOf, lanes, laneFor, OUT } = require('../../../tools/build-requirements.js');

test('the live requirements YAML validates with no problems', () => {
  assert.deepEqual(validate(load()), []);
});

test('the committed requirements page matches its YAML', () => {
  assert.equal(fs.readFileSync(OUT, 'utf8'), generated(), 'stale page: run `npm run build` and commit it');
});

test('every committed Trust page matches its YAML, and each is a page the sidebar lists', () => {
  const trust = pages().slice(1);
  assert.deepEqual(trust.map(([f]) => path.basename(f)), ['security.md', 'accessibility.md', 'support.md']);
  const sidebar = fs.readFileSync(path.join(__dirname, '../../../docs/astro.config.mjs'), 'utf8');
  for (const [file, source] of trust) {
    assert.equal(fs.readFileSync(file, 'utf8'), source, `stale ${path.basename(file)}: run \`npm run build\` and commit it`);
    assert.ok(sidebar.includes(`slug: 'trust/${path.basename(file, '.md')}'`), `${path.basename(file)} is not in the sidebar`);
  }
  // And the reverse: every Trust slug in the sidebar is a page the YAML generates.
  const listed = [...sidebar.matchAll(/slug: 'trust\/([a-z-]+)'/g)].map((m) => `${m[1]}.md`);
  assert.deepEqual(listed, trust.map(([f]) => path.basename(f)));
});

test('the Accessibility page says the five accessibility palettes have no dark side checked yet', () => {
  const [, a11y] = pages().find(([f]) => f.endsWith('accessibility.md'));
  assert.match(a11y, /five accessibility palettes have no dark file yet, so only their light side is checked \(issue 1878\)/);
});

// ---------------------------------------------------------------- a fixture repo

const CI = `jobs:
  unit:
    steps:
      - run: npm run test:unit:shard
  integration:
    steps:
      - run: npm run test:integration:shard
  lint:
    steps:
      - run: npm run build:check
      - run: npm run lint:deck:all
  docs-test:
    steps:
      - run: npm test -- --maxWorkers=4
  docs-build:
    steps:
      - run: npm run build
  ci:
    needs: [unit, integration, lint, docs-test, docs-build]
`;

function fixture(over = {}) {
  const files = {
    'package.json': JSON.stringify({
      scripts: {
        'test:unit:shard': "node tools/shard-tests.js 'test/unit/*/*.test.js'",
        'test:integration:shard': "node tools/shard-tests.js 'test/integration/export/*.test.js'",
        'test:integration:nightly': "node --test 'test/integration/components/*.test.js'",
        'lint:deck:all': 'node tools/lint-deck.js --all --strict',
        regress: 'node tools/regression-gate.mjs',
      },
    }),
    'docs/package.json': JSON.stringify({ scripts: { build: 'astro build && node scripts/csp.mjs --check' } }),
    'docs/vitest.config.ts': "test: { include: ['src/**/*.test.{ts,tsx}'] }",
    '.github/workflows/ci.yml': CI,
    '.github/workflows/integration-nightly.yml': "on:\n  schedule: []\njobs:\n  a:\n    steps:\n      - run: npm run --silent test:integration:nightly\n      - run: npm run --silent regress\n",
    '.github/workflows/studio-e2e-nightly.yml': 'on:\n  schedule: []\njobs:\n  a:\n    steps:\n      - run: npm run test:e2e -- --grep-invert "@perf|@player-parity" x\n',
    '.github/workflows/perf-nightly.yml': 'on:\n  schedule: []\njobs:\n  a:\n    steps:\n      - run: npx playwright test --project=desktop --grep @perf\n',
    'docs/e2e/a.spec.ts': "test('studio opens', () => {});",
    'docs/e2e/p.spec.ts': "test('@perf preview stays fast', () => {});",
    'tools/check-ownership.js': 'function checkHexLiterals() {}',
    'test/unit/cli/a.test.js': "test('renders the thing', () => {});",
    'test/integration/components/b.test.js': "test('nightly thing', () => {});",
    'base.json': JSON.stringify({ a: { ms: 105.11 } }),
    'docs/src/content/docs/privacy.md': '# privacy',
    ...over.files,
  };
  const io = {
    exists: (p) => p in files || Object.keys(files).some((f) => f.startsWith(`${p}/`)),
    read: (p) => {
      if (!(p in files)) throw new Error(`ENOENT ${p}`);
      return files[p];
    },
    glob: (g) => Object.keys(files).filter((f) => path.matchesGlob(f, g)),
  };
  const req = {
    id: 'FR-AUTH-001',
    title: 'T',
    guarantee: 'G',
    value: 'Under {{base.json#a.ms}} ms',
    tests: [{ file: 'test/unit/cli/a.test.js', name: 'renders the thing' }],
    sources: ['/privacy/'],
    ...over.req,
  };
  const data = {
    categories: [{ id: 'FR-AUTH', kind: 'functional', title: 'Authoring' }],
    requirements: [req, ...(over.more || [])],
    retired: over.retired || [],
    ...(over.trust ? { trust: over.trust } : {}),
  };
  return { set: { data, ledger: over.ledger || ['FR-AUTH-001'] }, io, req };
}

const problems = (over) => {
  const { set, io } = fixture(over);
  return validate(set, io).join('\n');
};

test('the fixture itself is clean, so each arm below breaks exactly one thing', () => {
  assert.equal(problems(), '');
});

// ---------------------------------------------------------------- the derived label

test('a test in a merge-blocking job makes a requirement Gated', () => {
  const { req, io } = fixture();
  assert.equal(enforcementOf(req, lanes(io)), 'gated');
});

test('a test only the nightly runs makes it Nightly, never Gated', () => {
  const { req, io } = fixture({ req: { tests: [{ file: 'test/integration/components/b.test.js', name: 'nightly thing' }] } });
  assert.equal(enforcementOf(req, lanes(io)), 'nightly');
});

test('a test no CI lane runs (one folder too deep for the unit glob) makes it Documented', () => {
  const deep = 'test/unit/cli/deep/c.test.js';
  const { req, io } = fixture({ files: { [deep]: "test('x', () => {});" }, req: { tests: [{ file: deep, name: 'x' }], gap: 'g' } });
  assert.equal(enforcementOf(req, lanes(io)), 'documented');
});

test('a check function in check-ownership.js makes it Gated through build:check', () => {
  const { req, io } = fixture({ req: { tests: [], checks: [{ file: 'tools/check-ownership.js', name: 'checkHexLiterals' }] } });
  assert.equal(enforcementOf(req, lanes(io)), 'gated');
});

// ---------------------------------------------------------------- failing arms

test('fails on a malformed ID', () => {
  assert.match(problems({ req: { id: 'FR-1' }, ledger: [] }), /ID must look like/);
});

test('fails on a duplicate ID', () => {
  const { req } = fixture();
  assert.match(problems({ more: [req] }), /duplicate ID/);
});

test('fails on an ID missing from the ledger', () => {
  assert.match(problems({ ledger: [] }), /not in engineering\/requirements\/ids\.txt/);
});

test('fails on a ledger ID that was removed instead of retired', () => {
  assert.match(problems({ ledger: ['FR-AUTH-001', 'FR-AUTH-002'] }), /FR-AUTH-002: in the ledger but neither live nor retired/);
});

test('fails when a retired ID is reused', () => {
  assert.match(problems({ retired: ['FR-AUTH-001'] }), /retired and can't be reused/);
});

test('fails when a requirement declares its own enforcement label', () => {
  assert.match(problems({ req: { enforcement: 'gated' } }), /enforcement is derived/);
});

test('fails on a missing source path', () => {
  assert.match(problems({ req: { sources: ['engineering/nope.md'] } }), /source engineering\/nope\.md does not exist/);
});

test('fails on a docs route that has no page', () => {
  assert.match(problems({ req: { sources: ['/nope/'] } }), /source \/nope\/ does not exist/);
});

test('fails when a cited test name is not in its file', () => {
  assert.match(problems({ req: { tests: [{ file: 'test/unit/cli/a.test.js', name: 'renamed test' }] } }), /test "renamed test" not found/);
});

test('fails when a value key does not resolve', () => {
  assert.match(problems({ req: { value: '{{base.json#a.gone}} ms' } }), /does not resolve/);
});

test('fails when a count matches nothing', () => {
  assert.match(problems({ req: { value: '{{count:palettes/*.css}} palettes' } }), /matches nothing/);
});

test('fails when a Documented requirement does not say what is missing', () => {
  assert.match(problems({ req: { tests: [] } }), /documented, so it must say what is missing in gap/);
});

test('fails when a Gated requirement still lists a gap', () => {
  assert.match(problems({ req: { gap: 'stale' } }), /gated, so gap must go/);
});

test('fails when a gated job leaves the ci gate', () => {
  const ci = CI.replace('needs: [unit, ', 'needs: [');
  assert.match(problems({ files: { '.github/workflows/ci.yml': ci } }), /lane unit: job "unit" is not in the ci gate's needs/);
});

test('fails when a workflow stops running a lane script', () => {
  const ci = CI.replace('npm run lint:deck:all', 'echo skipped');
  assert.match(problems({ files: { '.github/workflows/ci.yml': ci } }), /lane lint:deck:all: job "lint" no longer runs/);
});

test('fails when a nightly workflow loses its schedule', () => {
  assert.match(
    problems({ files: { '.github/workflows/studio-e2e-nightly.yml': 'on:\n  workflow_dispatch: {}\njobs:\n  a:\n    steps:\n      - run: npm run test:e2e\n' } }),
    /lane e2e-nightly: studio-e2e-nightly\.yml has no schedule/,
  );
});

test('a table cell escapes backslashes before pipes, so YAML text never splits a row', () => {
  assert.equal(cell('a | b'), 'a \\| b');
  // A literal backslash-pipe: escaping only the pipe would give `\\|`, which Markdown reads as an
  // escaped backslash followed by a bare pipe, a new column.
  assert.equal(cell('a \\| b'), 'a \\\\\\| b');
});

// ---------------------------------------------------------------- the checker's arms (maker-checker on #4116)

test('fails on an unknown category', () => {
  assert.match(problems({ req: { id: 'FR-ZZZ-001' }, ledger: ['FR-ZZZ-001'] }), /unknown category FR-ZZZ/);
});

test('fails on a missing title, guarantee or value', () => {
  for (const k of ['title', 'guarantee', 'value']) assert.match(problems({ req: { [k]: '' } }), new RegExp(`missing ${k}`));
});

test('fails when an evidence file does not exist, or names no test', () => {
  assert.match(problems({ req: { tests: [{ file: 'test/unit/cli/gone.test.js', name: 'x' }] } }), /test file test\/unit\/cli\/gone\.test\.js does not exist/);
  assert.match(problems({ req: { tests: [{ file: 'test/unit/cli/a.test.js' }] } }), /names no test/);
});

test('fails when count-entries reads something that is not an array or object', () => {
  assert.match(problems({ files: { 'n.json': '7' }, req: { value: '{{count-entries:n.json}} misses' } }), /is not a JSON array or object/);
});

test('count-entries can count a list under a key, not the top-level keys', () => {
  const { io } = fixture({ files: { 's.json': JSON.stringify({ $comment: 'x', suites: [1, 2, 3] }) } });
  assert.equal(resolveValue('{{count-entries:s.json}}', io), '2');
  assert.equal(resolveValue('{{count-entries:s.json#suites}}', io), '3');
});

test('fails when a lane finds no globs', () => {
  const pkg = JSON.parse(fixture().io.read('package.json'));
  pkg.scripts['test:unit:shard'] = 'node tools/shard-tests.js';
  assert.match(problems({ files: { 'package.json': JSON.stringify(pkg) } }), /lane unit: no globs found/);
});

test('fails when an Unverified requirement does not say what is missing', () => {
  assert.match(problems({ req: { unverified: 'needs a real iPhone.' } }), /unverified, so it must say what is missing in gap/);
});

test('fails when the gated script runs in another job, not in its own', () => {
  // `npm run build` runs in several ci.yml jobs; only the docs-build job's copy counts for the docs-build lane.
  const ci = CI.replace('  docs-build:\n    steps:\n      - run: npm run build\n', '  docs-build:\n    steps:\n      - run: echo skipped\n').replace(
    '  unit:\n    steps:\n',
    '  unit:\n    steps:\n      - run: npm run build\n',
  );
  assert.match(problems({ files: { '.github/workflows/ci.yml': ci } }), /lane docs-build: job "docs-build" no longer runs/);
});

test('fails when the script is named only in a comment of its job', () => {
  const ci = CI.replace('      - run: npm run lint:deck:all\n', '      # npm run lint:deck:all moved out\n');
  assert.match(problems({ files: { '.github/workflows/ci.yml': ci } }), /lane lint:deck:all: job "lint" no longer runs/);
});

test('fails when a cited test is skipped', () => {
  const skipped = { 'test/unit/cli/a.test.js': "test.skip('renders the thing', () => {});" };
  assert.match(problems({ files: skipped }), /is skipped, so it proves nothing/);
  const flagged = { 'test/unit/cli/a.test.js': "test('renders the thing', { skip: true }, () => {});" };
  assert.match(problems({ files: flagged }), /is skipped, so it proves nothing/);
  const disabled = { 'test/unit/cli/a.test.js': "// disabled: flaky, see #1, owner X\ntest('renders the thing', () => {});" };
  assert.match(problems({ files: disabled }), /is skipped, so it proves nothing/);
});

test('fails when a cited test name is only in a comment', () => {
  const files = { 'test/unit/cli/a.test.js': "// renders the thing\ntest('something else', () => {});" };
  assert.match(problems({ files }), /not found as a live test name/);
});

test('fails when a cited check name is only in a comment', () => {
  const files = { 'tools/check-ownership.js': '// checkHexLiterals was here\nfunction other() {}' };
  assert.match(problems({ req: { tests: [], checks: [{ file: 'tools/check-ownership.js', name: 'checkHexLiterals' }] }, files }), /not found as a live code line/);
});

test('an e2e spec tagged for a different nightly takes that nightly, not the Studio one', () => {
  const { io } = fixture();
  const ls = lanes(io);
  const perf = { id: 'NFR-PERF-001', tests: [{ file: 'docs/e2e/p.spec.ts', name: '@perf preview stays fast' }] };
  const studio = { id: 'NFR-OFFL-001', tests: [{ file: 'docs/e2e/a.spec.ts', name: 'studio opens' }] };
  assert.equal(laneFor('docs/e2e/p.spec.ts', ls, io, '@perf preview stays fast').id, 'perf-nightly');
  assert.equal(laneFor('docs/e2e/a.spec.ts', ls, io, 'studio opens').id, 'e2e-weekly');
  assert.equal(enforcementOf(perf, ls, io), 'nightly');
  assert.equal(enforcementOf(studio, ls, io), 'weekly');
});

test('an e2e spec is Nightly with the critical line and Weekly without it', () => {
  const { io } = fixture({ files: { 'docs/e2e/a.spec.ts': "// @critical: open the Studio\ntest('studio opens', () => {});" } });
  const studio = { id: 'NFR-OFFL-001', tests: [{ file: 'docs/e2e/a.spec.ts', name: 'studio opens' }] };
  assert.equal(enforcementOf(studio, lanes(io), io), 'nightly');
});

test('the CLI exits 1 under --check when any one page is stale, and 0 when all are fresh', () => {
  const tool = path.join(__dirname, '../../../tools/build-requirements.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'req-'));
  const content = path.join(__dirname, '../../../docs/src/content/docs');
  const at = (file) => path.join(dir, path.relative(content, file));
  const run = () => spawnSync(process.execPath, [tool, '--check', '--out-dir', dir], { encoding: 'utf8' });
  try {
    const all = pages();
    const write = (stalePage) => {
      for (const [file, source] of all) {
        fs.mkdirSync(path.dirname(at(file)), { recursive: true });
        fs.writeFileSync(at(file), file === stalePage ? `${source}stale\n` : source);
      }
    };
    for (const [file] of all) {
      write(file);
      const stale = run();
      assert.equal(stale.status, 1, `${path.basename(file)} stale should fail`);
      assert.match(stale.stderr, new RegExp(`STALE: .*${path.basename(file)}`));
    }
    write(null);
    const fresh = run();
    assert.equal(fresh.status, 0, fresh.stderr);
    // A page the YAML no longer lists is an orphan the sidebar would still show.
    fs.writeFileSync(path.join(dir, 'trust', 'orphan.md'), '# orphan\n');
    const orphan = run();
    assert.equal(orphan.status, 1);
    assert.match(orphan.stderr, /STALE: .*orphan\.md has no `trust:` entry/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- the regrade's arms (maker-checker, round two)

const live = (src, name = 'renders the thing') => findNamed(src, name, 'test', 'x.test.js').found;

test('a commented-out test call is not a live test', () => {
  assert.equal(live("// test('renders the thing', () => {});"), 'missing');
  assert.equal(live("/*\ntest('renders the thing', () => {});\n*/"), 'missing');
});

test('a test under a skipped describe, or with skip or todo in multi-line options, is skipped', () => {
  assert.equal(live("describe.skip('group', () => {\n  test('renders the thing', () => {});\n});"), 'skipped');
  assert.equal(live("test('renders the thing',\n  { skip: true },\n  () => {});"), 'skipped');
  assert.equal(live("test('renders the thing', { todo: true }, () => {});"), 'skipped');
});

test('a disabled note anywhere in the comment run above a test switches it off', () => {
  assert.equal(live('// disabled: flaky on WebKit\n// owner: the flake desk\n// until: #123\n' + "test('renders the thing', () => {});"), 'skipped');
});

test('a regex .test() call is not a test, and a quote inside a regex literal does not hide one', () => {
  assert.equal(live("/x/.test('renders the thing');"), 'missing');
  assert.equal(live("const q = /'/;\ntest('renders the thing', () => {});"), 'ok');
});

test('a check name inside a block comment does not count', () => {
  assert.equal(findNamed('/* checkHexLiterals was here */\nfunction other() {}', 'checkHexLiterals', 'check', 'x.js').found, 'missing');
  assert.equal(findNamed("const rules = ['checkHexLiterals'];", 'checkHexLiterals', 'check', 'x.js').found, 'ok');
});

test('an e2e lane reads the cited test title, so a tag in a comment never moves a spec', () => {
  const files = { 'docs/e2e/c.spec.ts': "// a heavy spec, kept out of @perf on purpose\ntest('compose stays usable', () => {});" };
  const { io } = fixture({ files });
  assert.equal(laneFor('docs/e2e/c.spec.ts', lanes(io), io, 'compose stays usable').id, 'e2e-weekly');
  assert.equal(laneFor('docs/e2e/p.spec.ts', lanes(io), io, '@perf preview stays fast').id, 'perf-nightly');
});

test('a lane error names the command in words, not a regex', () => {
  const ci = CI.replace('      - run: npm run lint:deck:all\n', '');
  assert.match(problems({ files: { '.github/workflows/ci.yml': ci } }), /job "lint" no longer runs `npm run lint:deck:all`/);
});

// ---------------------------------------------------------------- round three (owner: fix them here)

test('a fixme test, or one skipped with a reason string, is skipped', () => {
  assert.equal(live("test.fixme('renders the thing', () => {});"), 'skipped');
  assert.equal(live("test.describe.fixme('group', () => {\n  test('renders the thing', () => {});\n});"), 'skipped');
  assert.equal(live("test('renders the thing', { skip: 'waits on #12' }, () => {});"), 'skipped');
  assert.equal(live("test('renders the thing', { todo: 'later' }, () => {});"), 'skipped');
  // A skip decided at run time stays live: CI decides.
  assert.equal(live("test('renders the thing', { skip: skipUnlessCI('x') }, () => {});"), 'ok');
});

test('a tag on an enclosing describe moves the spec to the nightly that runs it', () => {
  const files = {
    'docs/e2e/d.spec.ts': "test.describe('@perf typing', () => {\n  test('stays fast', () => {});\n});",
    'docs/e2e/t.spec.ts': "test.describe('typing', { tag: '@perf' }, () => {\n  test('keeps up', () => {});\n});",
  };
  const { io } = fixture({ files });
  assert.equal(laneFor('docs/e2e/d.spec.ts', lanes(io), io, 'stays fast').id, 'perf-nightly');
  assert.equal(laneFor('docs/e2e/t.spec.ts', lanes(io), io, 'keeps up').id, 'perf-nightly');
});

test('a bare --out-dir exits 2 with a usage line, not a stack trace', () => {
  const tool = path.join(__dirname, '../../../tools/build-requirements.js');
  const r = spawnSync(process.execPath, [tool, '--check', '--out-dir'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--out-dir needs a folder/);
  assert.doesNotMatch(r.stderr, /TypeError|at /);
});

test('a describe skipped by its options switches off the tests inside it', () => {
  assert.equal(live("describe('g', { skip: true }, () => {\n  test('renders the thing', () => {});\n});"), 'skipped');
  assert.equal(live("describe('g', { skip: 'waits on #12' }, () => {\n  test('renders the thing', () => {});\n});"), 'skipped');
});

test('a test with a named callback never reads the next call options', () => {
  assert.equal(live("test('renders the thing', run);\ntest('other', { skip: 'r' }, () => {});"), 'ok');
});

// ---------------------------------------------------------------- the Trust pages (issue #4109, option A)

const TRUST = { slug: 'authoring', title: 'Authoring', description: 'D', intro: 'I', categories: ['FR-AUTH'] };

test('a Trust entry with an unknown category, a duplicate slug, a bad slug or a missing field fails', () => {
  assert.equal(problems({ trust: [TRUST] }), '');
  assert.match(problems({ trust: [{ ...TRUST, categories: ['FR-NOPE'] }] }), /trust authoring: unknown category FR-NOPE/);
  assert.match(problems({ trust: [{ ...TRUST, categories: [] }] }), /lists no categories/);
  assert.match(problems({ trust: [TRUST, TRUST] }), /duplicate slug/);
  assert.match(problems({ trust: [{ ...TRUST, slug: 'Bad Slug' }] }), /slug must be lowercase/);
  for (const k of ['title', 'description', 'intro']) assert.match(problems({ trust: [{ ...TRUST, [k]: '' }] }), new RegExp(`missing ${k}`));
});

test('a Trust page links each ID to its entry, and names what is missing only for a requirement that is not Gated', () => {
  const { set, io } = fixture({ more: [{ id: 'FR-AUTH-002', title: 'Second', guarantee: 'G2', value: 'V2', gap: 'No test yet.' }] });
  const ls = lanes(io);
  const reqs = set.data.requirements.map((r) => ({ ...r, enf: enforcementOf(r, ls, io) }));
  const page = trustPage(TRUST, io, { data: set.data, ls, reqs });
  assert.match(page, /\[FR-AUTH-001\]\(\/reference\/requirements\/#fr-auth-001\)/);
  assert.match(page, /\[FR-AUTH-002\]\(\/reference\/requirements\/#fr-auth-002\)/);
  assert.match(page, /2 requirements: 1 Gated, 1 Documented\./);
  assert.match(page, /^title: "Authoring"$/m);
  assert.match(page, /Value:\*\* Under 105\.11 ms/);
  assert.equal((page.match(/What is missing/g) || []).length, 1);
  assert.match(page, /What is missing:\*\* No test yet\./);
  // One category: each requirement is a section of its own; two: each sits under its category.
  assert.match(page, /^## T$/m);
  const two = { ...set.data, categories: [...set.data.categories, { id: 'FR-RND', kind: 'functional', title: 'Rendering', intro: 'R' }] };
  const both = trustPage({ ...TRUST, categories: ['FR-AUTH', 'FR-RND'] }, io, { data: { ...two, categories: two.categories.map((c) => ({ intro: 'A', ...c })) }, ls, reqs });
  assert.match(both, /^## Authoring$/m);
  assert.match(both, /^### T$/m);
});
