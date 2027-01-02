// The per-area quality ratchet (tools/quality-areas.js) and the rule that a number may only go down
// (tools/quality-assessment.js compareMetric). engineering/quality-assessment.md has the contract.
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { areaOf, tally, HUB_FAN_OUT } = require('../../../tools/quality-areas.js');
const { compareMetric } = require('../../../tools/quality-assessment.js');
const { analyzeFile } = require('../../../tools/complexity-report.js');

test('areaOf puts tests first, wherever they live', () => {
  assert.equal(areaOf('docs/src/components/studio/StudioShell.test.tsx'), 'tests');
  assert.equal(areaOf('test/unit/tools/x.test.js'), 'tests');
  assert.equal(areaOf('docs/e2e/smoke.spec.ts'), 'tests');
});

test('areaOf names the shipped trees', () => {
  assert.equal(areaOf('lib/core/relationship.js'), 'lib/core');
  assert.equal(areaOf('lib/plugins/resolve.js'), 'lib/plugins');
  assert.equal(areaOf('lib/integrations/markdown-it/plugins.js'), 'lib/other');
  assert.equal(areaOf('lib/cli/lint-deck.js'), 'cli');
  assert.equal(areaOf('feybon.js'), 'cli');
  assert.equal(areaOf('docs/src/components/studio/studio-store.ts'), 'studio');
  assert.equal(areaOf('docs/src/lib/studio-boot.ts'), 'studio');
  assert.equal(areaOf('docs/src/lib/lente/doc.ts'), 'site');
  assert.equal(areaOf('tools/check-jank.js'), 'tools');
  assert.equal(areaOf('desktop/scripts/bundle.mjs'), 'tools');
});

test('tally counts a clone once per area it touches, and each side its own lines', () => {
  const duplication = {
    duplicates: [
      { firstFile: { name: 'lib/core/a.js', start: 1, end: 10 }, secondFile: { name: 'lib/core/b.js', start: 5, end: 14 } },
      { firstFile: { name: 'lib/core/a.js', start: 20, end: 25 }, secondFile: { name: 'tools/x.js', start: 1, end: 6 } },
    ],
  };
  const rows = tally({ duplication, functions: [], cruises: [] });
  assert.equal(rows['lib/core'].clones, 2);
  assert.equal(rows['lib/core'].duplicatedLines, 26);
  assert.equal(rows.tools.clones, 1);
  assert.equal(rows.tools.duplicatedLines, 6);
});

test('tally reads complexity, cycles and hubs per area, and skips vendored modules', () => {
  const deps = (n, prefix) => Array.from({ length: n }, (_, i) => ({ resolved: `${prefix}/m${i}.js`, coreModule: false, couldNotResolve: false }));
  const rows = tally({
    duplication: { duplicates: [] },
    functions: [
      { file: 'lib/plugins/resolve.js', complexity: 185 },
      { file: 'lib/plugins/x.js', complexity: 15 },
      { file: 'lib/plugins/y.js', complexity: 14 },
    ],
    cruises: [
      {
        owns: () => true,
        cruise: {
        summary: { violations: [{ rule: { name: 'no-circular' }, from: 'docs/src/lib/lente/doc.ts', to: 'docs/src/lib/lente/apply.ts' }, { rule: { name: 'core-no-component-imports' }, from: 'lib/core/a.js', to: 'lib/layouts/b.js' }] },
        modules: [
          { source: 'lib/runtime/index.js', dependencies: deps(HUB_FAN_OUT + 1, 'lib/core') },
          { source: 'lib/runtime/small.js', dependencies: deps(HUB_FAN_OUT, 'lib/core') },
          { source: 'lib/plugins/mermaid/vendor/esm/mermaid.esm.min.mjs', dependencies: deps(50, 'lib/plugins/mermaid/vendor') },
        ],
        },
      },
      // The docs cruise follows imports into lib/: it must not count lib/runtime/index.js a second time.
      { owns: (src) => src.startsWith('docs/src/'), cruise: { summary: { violations: [] }, modules: [{ source: 'lib/runtime/index.js', dependencies: deps(HUB_FAN_OUT + 1, 'lib/core') }] } },
    ],
  });
  assert.equal(rows['lib/plugins'].complexOver15, 2);
  assert.equal(rows['lib/plugins'].worstComplexity, 185);
  assert.equal(rows['lib/plugins'].hubModules, 0);
  assert.equal(rows.site.cycles, 1);
  assert.equal(rows['lib/core']?.cycles ?? 0, 0);
  assert.equal(rows['lib/runtime'].hubModules, 1);
});

// A library of ours names its built `dist/` in its package.json, and that folder is there only after a build. Read through it, an
// import of the library vanished from the count in CI and counted on a fresh checkout (#4916: 16 hubs there, 17 here).
test('an import of a library of ours is read from its source, built or not', () => {
  const { paths } = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../tsconfig.depcruise-docs.json'), 'utf8')).compilerOptions;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-count-'));
  const put = (name, body) => {
    fs.mkdirSync(path.join(dir, path.dirname(name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  };
  try {
    put('tsconfig.depcruise-docs.json', JSON.stringify({ compilerOptions: { baseUrl: 'docs', allowJs: true, paths } }));
    put('docs/src/lib/ours/package.json', '{ "main": "./dist/index.mjs" }');
    for (const file of ['ours/index.ts', 'ours/dist/index.mjs', 'plain.ts']) put(`docs/src/lib/${file}`, 'export const a = 1;');
    put('docs/src/app.ts', "import { a } from '@/lib/ours';\nimport { a as b } from '@/lib/plain';\nconsole.log(a, b);");
    const config = path.join(__dirname, '../../../.dependency-cruiser.docs.cjs');
    const bin = path.join(__dirname, '../../../node_modules/dependency-cruiser/bin/dependency-cruiser.mjs');
    const run = spawnSync(process.execPath, [bin, '--config', config, '--output-type', 'json', 'docs/src'], { cwd: dir, encoding: 'utf8' });
    const app = JSON.parse(run.stdout).modules.find((m) => m.source.endsWith('app.ts'));
    assert.deepEqual(app.dependencies.map((d) => d.resolved).sort(), ['docs/src/lib/ours/index.ts', 'docs/src/lib/plain.ts']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('compareMetric: a rise regresses; a big unrecorded drop is stale; a small drop passes', () => {
  assert.equal(compareMetric(470, 471), 'regressed');
  assert.equal(compareMetric(0, 1), 'regressed');
  assert.equal(compareMetric(470, 470), 'unchanged');
  assert.equal(compareMetric(470, 468), 'improved'); // 0.4%: two PRs can each remove one without both editing the baseline
  assert.equal(compareMetric(470, 440), 'stale'); // 6.4%
  assert.equal(compareMetric(20, 18), 'stale'); // 10%, and 2 or more
  assert.equal(compareMetric(1, 0), 'improved'); // under the 2-unit floor
});

test('complexity-report reads TypeScript and TSX, class fields included', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cx-ts-'));
  const file = path.join(dir, 'x.tsx');
  fs.writeFileSync(
    file,
    [
      'type T = { a: number };',
      'export function f(t: T): number { if (t.a > 1) return 1; return t.a ?? 2; }',
      'export class C { handle = (n: number) => { for (const x of [n]) { if (x) return x; } return 0; }; }',
      'export const View = ({ on }: { on: boolean }) => (on ? <b>on</b> : <i>off</i>);',
    ].join('\n'),
  );
  const r = analyzeFile(file);
  assert.equal(r.error, undefined);
  const by = Object.fromEntries(r.functions.map((fn) => [fn.name, fn]));
  assert.equal(by.f.complexity, 3);
  assert.equal(by.f.line, 2);
  assert.equal(by.handle.complexity, 3);
  assert.equal(by.View.complexity, 2);
});

test('complexFunctionMap keys each complex function by file, name and its place among same-named ones', () => {
  const { complexFunctionMap } = require('../../../tools/quality-areas.js');
  const map = complexFunctionMap([
    { file: 'a.js', name: '(anonymous)', line: 40, complexity: 20 },
    { file: 'a.js', name: '(anonymous)', line: 10, complexity: 3 },
    { file: 'a.js', name: 'big', line: 5, complexity: 15 },
    { file: 'b.ts', name: 'big', line: 1, complexity: 14 },
  ]);
  // The simple handler at line 10 still takes #0, so the complex one stays #1 when a line above it moves.
  assert.deepEqual(map, { 'a.js::(anonymous)#1': 20, 'a.js::big#0': 15 });
});

test('compareComplexFunctions: new and worse fail; gone and stale fail except in the merge queue; small drops pass', () => {
  const { compareComplexFunctions } = require('../../../tools/quality-assessment.js');
  const recorded = { 'a.ts::big#0': 481, 'b.js::f#0': 20 };
  const verdict = (now, opts) => compareComplexFunctions(recorded, now, opts);
  assert.equal(verdict({ ...recorded }).failed, false);
  assert.equal(verdict({ ...recorded, 'a.ts::big#0': 480 }).failed, false);
  const worse = verdict({ ...recorded, 'a.ts::big#0': 482 });
  assert.equal(worse.failed, true);
  assert.match(worse.lines[0], /481 → 482 {2}REGRESSED/);
  const added = verdict({ ...recorded, 'c.js::g#0': 16 });
  assert.equal(added.failed, true);
  assert.match(added.lines[0], /NEW over 15/);
  const gone = verdict({ 'a.ts::big#0': 481 });
  assert.equal(gone.failed, true);
  assert.match(gone.lines[0], /GONE/);
  assert.equal(verdict({ 'a.ts::big#0': 481 }, { staleWarnsOnly: true }).failed, false);
  assert.match(verdict({ ...recorded, 'a.ts::big#0': 400 }).lines[0], /STALE/);
  assert.equal(verdict({ ...recorded, 'a.ts::big#0': 482 }, { staleWarnsOnly: true }).failed, true);
});
