// The requirements page's drift check (tools/build-requirements.js, issue #4109). The live YAML must
// validate clean and the committed page must be fresh; each check below is then shown to FAIL on a
// fixture repo that breaks exactly one thing (HARD RULE #34: a test proves it can fail).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cell, generated, validate, load, enforcementOf, lanes, OUT } = require('../../../tools/build-requirements.js');

test('the live requirements YAML validates with no problems', () => {
  assert.deepEqual(validate(load()), []);
});

test('the committed requirements page matches its YAML', () => {
  assert.equal(fs.readFileSync(OUT, 'utf8'), generated(), 'stale page: run `npm run build` and commit it');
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
    '.github/workflows/studio-e2e-nightly.yml': 'on:\n  schedule: []\njobs:\n  a:\n    steps:\n      - run: npm run test:e2e -- x\n',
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
  };
  if ('ledger' in over) files['engineering/requirements/ids.txt'] = over.ledger.join('\n');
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
  assert.match(problems({ req: { value: '{{count:themes/*.css}} palettes' } }), /matches nothing/);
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
  assert.match(problems({ files: { '.github/workflows/ci.yml': ci } }), /lane lint:deck:all: ci\.yml no longer runs/);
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
