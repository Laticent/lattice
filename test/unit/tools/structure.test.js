/**
 * tools/structure.js — the part map and the three rules build:check holds (no part loop, no upward
 * import, the plugin boundary), fed synthetic dependency-cruiser graphs so each rule is shown to
 * FAIL on the shape it exists to catch. The live tree is checked by build:check itself
 * (tools/check-structure.js); engineering/decisions/2026-10-11-codebase-structure.md.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { analyze, partOf, isSeam, structureProblems, unreadModules, SANCTIONED_PLUGIN_REACH, SANCTIONED_PLUGIN_ENTRY } = require('../../../tools/structure.js');

// Synthetic graphs carry none of the live tree's sanctions, so a run starts with an empty list.
const run = (g, opts = {}) => analyze(g, { pluginSanctioned: {}, entrySanctioned: {}, requires: new Map(), hostApi: new Map(), ...opts });

/** A graph from `[from, [to…]]` pairs, in dependency-cruiser's JSON shape. */
const graph = (pairs) => ({
  modules: pairs.map(([source, deps]) => ({ source, dependencies: deps.map((resolved) => ({ resolved })) })),
});

test('the part map: folders, the plugin split, schemas, libraries and the specific-before-general rule', () => {
  assert.equal(partOf('lib/core/color.js').name, 'lib/core');
  assert.equal(partOf('lib/plugins/host.js').name, 'lib/plugins');
  assert.equal(partOf('lib/plugins/mermaid/shared/render-diagrams.js').name, 'lib/plugins/mermaid');
  assert.equal(partOf('lib/plugins/mermaid/shared/render-diagrams.js').plugin, true);
  assert.equal(partOf('lib/components/manifest.schema.json').name, 'lib/schemas');
  assert.equal(partOf('docs/src/lib/segno/read.ts').name, '@laticent/segno');
  assert.equal(partOf('docs/src/lib/front-matter.ts').name, 'site/lib');
  assert.equal(partOf('docs/src/components/studio/StudioShell.tsx').name, 'site/studio');
  assert.equal(partOf('docs/src/components/site/CommandMenu.tsx').name, 'site/components');
  assert.equal(partOf('lattice.js').name, 'lattice.js');
  assert.equal(partOf('README.md'), null);
});

test('a generated file under lib/ is a seam; a built bundle in the site is not', () => {
  assert.equal(isSeam('lib/plugins/registry.generated.js'), true);
  assert.equal(isSeam('lib/forms/cell/pane/pane-catalog.generated.js'), true);
  assert.equal(isSeam('lib/plugins/host.js'), false);
  assert.equal(isSeam('docs/src/playground/theme-core.generated.js'), false);
});

test('a layered graph passes', () => {
  const r = run(graph([
    ['lib/engine/index.js', ['lib/core/a.js', 'lib/plugins/host.js']],
    ['lib/plugins/host.js', ['lib/core/a.js', 'lib/plugins/registry.generated.js']],
    ['lib/plugins/registry.generated.js', ['lib/plugins/math/math.render.js']],
    ['lib/plugins/math/math.render.js', []],
    ['lib/core/a.js', []],
  ]));
  assert.deepEqual(structureProblems(r), []);
});

test('an upward import fails, and names both ends and their layers', () => {
  const r = run(graph([
    ['lib/core/a.js', ['lib/engine/index.js']],
    ['lib/engine/index.js', []],
  ]));
  assert.equal(r.upward.length, 1);
  assert.match(r.upward[0], /lib\/core\/a\.js \(lib\/core, layer 1\) -> lib\/engine\/index\.js \(lib\/engine, layer 5\)/);
});

test('a loop between two parts on one layer fails, though neither import points up', () => {
  const r = run(graph([
    ['lib/components/x.js', ['lib/forms/y.js']],
    ['lib/forms/y.js', ['lib/components/x.js']],
  ]));
  assert.equal(r.upward.length, 0);
  assert.deepEqual(r.loops.map((l) => l.members), [['lib/components', 'lib/forms']]);
  assert.equal(structureProblems(r).length, 1);
});

test('a seam carries no edge: a lower layer may read a generated table the build writes from above', () => {
  const r = run(graph([
    ['lib/core/coda.js', ['lib/forms/cell/coda/coda-catalog.generated.js']],
    ['lib/forms/cell/coda/coda-catalog.generated.js', ['lib/forms/cell/coda/coda.js']],
    ['lib/forms/cell/coda/coda.js', ['lib/core/coda.js']],
  ]));
  assert.deepEqual(structureProblems(r), []);
});

test('the plugin boundary fails both ways: a plugin past the kit, and code into a plugin', () => {
  const r = run(graph([
    ['lib/plugins/math/math.render.js', ['lib/core/a.js']],
    ['lib/transformers/t.js', ['lib/plugins/math/math.render.js']],
    ['lib/core/a.js', []],
  ]));
  assert.deepEqual(r.pluginOut, ['lib/plugins/math/math.render.js -> lib/core/a.js']);
  assert.deepEqual(r.pluginIn, ['lib/transformers/t.js -> lib/plugins/math/math.render.js']);
});

test('a sanction admits its upward import, and a sanction nothing uses is stale', () => {
  const g = graph([
    ['lib/core/a.js', ['lib/engine/index.js']],
    ['lib/engine/index.js', []],
  ]);
  assert.deepEqual(run(g, { sanctioned: { 'lib/core -> lib/engine': 'reason' } }).upward, []);
  const stale = run(graph([['lib/core/a.js', []]]), { sanctioned: { 'lib/core -> lib/engine': 'reason' } });
  assert.deepEqual(stale.staleSanctions, ['lib/core -> lib/engine']);
  assert.equal(structureProblems(stale).length, 1);
});

test('a file in no part is a problem, so a new folder cannot slip past the map', () => {
  const r = run(graph([['lib/brand-new/x.js', []]]));
  assert.deepEqual(r.unmapped, ['lib/brand-new/x.js']);
  assert.match(structureProblems(r)[0], /belongs to no part/);
});

test('a file NAMED generated is not a seam: no generator writes it, so it bypasses nothing', () => {
  // The bypass the red team built: route an upward import, and a loop, through a shim.
  assert.equal(isSeam('lib/core/shim.generated.js'), false);
  const r = run(graph([
    ['lib/core/a.js', ['lib/core/shim.generated.js']],
    ['lib/core/shim.generated.js', ['lib/engine/index.js']],
    ['lib/engine/index.js', ['lib/core/a.js']],
  ]));
  assert.equal(r.upward.length, 1);
});

test('a generated JSON file is a seam (pure data), and a real generated module names its generator', () => {
  assert.equal(isSeam('lib/plugins/extension-points.generated.json'), true);
  assert.equal(isSeam('lib/plugins/dispatch.generated.js'), true);
  // Named through a folder constant: `path.join(PLUGINS_DIR, 'bake.generated.js')`.
  assert.equal(isSeam('lib/plugins/bake.generated.js'), true);
  // Named as `path.join(ROOT, 'lib', 'packages', 'chrome.generated.js')`.
  assert.equal(isSeam('lib/packages/chrome.generated.js'), true);
});

test('a seam is proved by its whole path: a borrowed base name, or a substring of one, is not a seam (#2997)', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const repo = path.join(__dirname, '../../..');
  // The planted files go into a copy of the three tools isSeam reads, under os.tmpdir(), never into the repo's lib/,
  // where the deck walkers list folders while this runs (HARD RULE #32, F7; testing.md §A test that writes into the tree).
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'structure-seam-'));
  const plant = (f, src) => {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), src);
  };
  try {
    for (const tool of ['tools/structure.js', 'tools/build-plugin-registry.js', 'tools/build-chart-registry.js']) {
      plant(tool, fs.readFileSync(path.join(repo, tool), 'utf8'));
    }
    // The control: each tool, read from the copy, still proves the seam it really writes. Without it, a copy that
    // proved nothing would pass every `false` below.
    plant('lib/plugins/dispatch.generated.js', '// Auto-generated by tools/build-plugin-registry.js\n');
    assert.equal(isSeam('lib/plugins/dispatch.generated.js', root), true, 'the copied tool proves its own output');
    // A tool whose COMMENT names the path proves nothing: tools/structure.js mentions this exact path in prose.
    const commented = 'lib/core/dispatch.generated.js';
    plant(commented, '// Auto-generated by tools/structure.js\n');
    assert.equal(isSeam(commented, root), false, 'named only in a comment');
    const planted = {
      // The plugin registry's tool writes lib/plugins/dispatch.generated.js, not this one.
      'lib/core/rt-borrow/dispatch.generated.js': '// tools/build-plugin-registry.js\n',
      // `registry.generated.js` is a substring of `chart-registry.generated.js`.
      'lib/core/rt-borrow/registry.generated.js': '// tools/build-chart-registry.js\n',
    };
    for (const [f, src] of Object.entries(planted)) {
      plant(f, src);
      assert.equal(isSeam(f, root), false, f);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a seam inside a plugin folder does not exempt the plugin: its reach needs a sanction', () => {
  const g = graph([
    ['lib/plugins/math/shared/table.generated.js', ['lib/components/x.js']],
    ['lib/components/x.js', []],
  ]);
  assert.equal(run(g, { pluginSanctioned: {} }).pluginOut.length, 1);
  const one = { 'lib/plugins/math -> lib/components': { why: 'reason', edges: ['lib/plugins/math/shared/table.generated.js -> lib/components/x.js'] } };
  assert.deepEqual(run(g, { pluginSanctioned: one }).pluginOut, []);
  assert.deepEqual(structureProblems(run(g, { pluginSanctioned: one })), []);
  const stale = run(graph([['lib/core/a.js', []]]), { pluginSanctioned: one });
  assert.match(structureProblems(stale)[0], /stale .*SANCTIONED_PLUGIN_REACH/);
});

test('a sanction admits exactly the imports it lists: a swapped import fails, and a gone one must be pruned', () => {
  const g = graph([
    ['lib/plugins/math/a.js', ['lib/core/x.js', 'lib/core/y.js']],
    ['lib/core/x.js', []],
    ['lib/core/y.js', []],
    ['lib/core/z.js', []],
  ]);
  const key = 'lib/plugins/math -> lib/core';
  const at = (edges) => structureProblems(run(g, { pluginSanctioned: { [key]: { why: 'reason', edges } } })).join('\n');
  assert.equal(at(['lib/plugins/math/a.js -> lib/core/x.js', 'lib/plugins/math/a.js -> lib/core/y.js']), '');
  // Same count, different import: the swap is caught by name.
  const swapped = at(['lib/plugins/math/a.js -> lib/core/x.js', 'lib/plugins/math/a.js -> lib/core/z.js']);
  assert.match(swapped, /a new import under a sanctioned pair .*: lib\/plugins\/math\/a\.js -> lib\/core\/y\.js/);
  assert.match(swapped, /a sanctioned import is gone; remove its line .*: lib\/plugins\/math\/a\.js -> lib\/core\/z\.js/);
  const entry = graph([
    ['lib/transformers/t.js', ['lib/plugins/math/m.js']],
    ['lib/plugins/math/m.js', []],
  ]);
  const inKey = 'lib/transformers -> lib/plugins/math';
  const inAt = (edges) => structureProblems(run(entry, { entrySanctioned: { [inKey]: { why: 'reason', edges } } })).join('\n');
  assert.equal(inAt(['lib/transformers/t.js -> lib/plugins/math/m.js']), '');
  assert.match(inAt([]), /a new import under a sanctioned pair \(lib\/transformers -> lib\/plugins\/math\)/);
});

test('a computed require or import is listed with its count: a new one, more, fewer and a stale entry all fail', () => {
  const r = run(graph([['lib/core/a.js', []]]), { computedListed: { 'lib/core/b.js': { count: 1, why: 'x' }, 'lib/core/gone.js': { count: 1, why: 'x' } } });
  r.computedImports = { 'lib/core/a.js': 1, 'lib/core/b.js': 2 };
  const p = structureProblems(r).join('\n');
  assert.match(p, /a computed require\/import the gate cannot follow \(1 in the file, 0 listed\).*lib\/core\/a\.js/);
  assert.match(p, /\(2 in the file, 1 listed\).*lib\/core\/b\.js/);
  assert.match(p, /stale entry in tools\/structure\.computed-imports\.json .*lib\/core\/gone\.js/);
  r.computedImports = { 'lib/core/b.js': 1 };
  r.computedListed = { 'lib/core/b.js': { count: 2, why: 'x' } };
  assert.match(structureProblems(r).join('\n'), /fewer computed imports than listed \(1, listed 2\)/);
});

test('every committed sanction names the follow-up that removes it and lists its imports', () => {
  for (const list of [SANCTIONED_PLUGIN_REACH, SANCTIONED_PLUGIN_ENTRY]) {
    for (const [key, v] of Object.entries(list)) {
      assert.ok(Array.isArray(v.edges) && v.edges.length > 0, `${key}: list its imports in tools/structure.sanctioned.json`);
      // The follow-up is a followups.d/ item (which must exist) or, once promoted, its tracked issue.
      const file = v.why.match(/followups\.d\/[\w-]+\.md/);
      const issue = /github\.com\/Laticent\/lattice\/issues\/\d+/.test(v.why);
      assert.ok(file || issue, `${key}: name the follow-up that removes it (a followups.d/ item or its issue)`);
      if (file) assert.ok(fs.existsSync(path.join(__dirname, '../../..', file[0])), `${key}: the follow-up exists`);
    }
  }
});

test('a file dependency-cruiser could not read is a problem, not a pass', () => {
  const g = graph([['lib/core/a.js', []]]);
  g.unread = ['lib/core/a.js'];
  assert.match(structureProblems(run(g)).join('\n'), /read no imports from a file that has some/);
});

test('a file the cruise does not follow is not unread; a lib/ module with a missed require still is', () => {
  // A site bundle under docs/src/playground is scanned but not followed (structure.cruise.cjs doNotFollow), so
  // dependency-cruiser lists it with no edges even though its source imports lib/ modules, as read-along-core does.
  // The rule reads sources from disk, so the bundle is a real file, in a temp copy of the three files involved. It
  // used to be written into the real docs/src/playground, where the tests that walk docs/src could list it and then
  // find it gone (HARD RULE #32, shape F7).
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'structure-unread-'));
  const rel = 'docs/src/playground/unread.generated.js';
  const put = (f, body) => {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), body);
  };
  put(rel, 'import { parseBoundaries } from "../../../lib/core/boundary-parser.mjs";\nexport { parseBoundaries };\n');
  for (const f of ['lib/core/boundary-parser.js', 'lib/core/boundary-parser.mjs']) put(f, fs.readFileSync(path.join(__dirname, '..', '..', '..', f), 'utf8'));
  try {
    const bundle = { source: rel, dependencies: [] };
    const door = { source: 'lib/core/boundary-parser.js', dependencies: [] }; // its one require went unlisted
    assert.deepEqual(unreadModules({ modules: [bundle, door] }, root), ['lib/core/boundary-parser.js']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a new folder under docs/src belongs to no part until it is placed on a layer', () => {
  assert.equal(partOf('docs/src/brand-new/x.ts'), null);
  assert.equal(partOf('docs/src/pages/index.astro').name, 'site/pages');
  assert.equal(partOf('lib/plugins/math/math.schema.json').name, 'lib/plugins/math');
});

test('an import that resolves to no file is a problem: a module moved and its importer did not', () => {
  const g = { modules: [{ source: 'lib/plugins/math/x.js', dependencies: [{ module: '../plugin-data.js', resolved: '../plugin-data.js', couldNotResolve: true }] }] };
  assert.match(structureProblems(run(g)).join('\n'), /resolves to no file .*x\.js -> \.\.\/plugin-data\.js/);
  // A path into node_modules is a dependency question (a CI job may skip that install), not this rule's.
  const dep = { modules: [{ source: 'tools/v.mjs', dependencies: [{ module: '../docs/node_modules/x/index.mjs', resolved: '', couldNotResolve: true }] }] };
  assert.deepEqual(run(dep).unresolved, []);
});

test('a plugin may import a workspace library, as it would any package; core-only code is still past the kit', () => {
  const r = run(graph([
    ['lib/plugins/pills/pills.inline.js', ['docs/src/lib/segno/read.ts', 'lib/core/segno-spec.js']],
    ['docs/src/lib/segno/read.ts', []],
    ['lib/core/segno-spec.js', []],
  ]), { requires: new Map() });
  assert.equal(partOf('docs/src/lib/segno/read.ts').library, true);
  assert.deepEqual(r.pluginOut.map((e) => e.split(' ')[0]), ['lib/plugins/pills/pills.inline.js']);
  assert.match(r.pluginOut[0], /lib\/core\/segno-spec\.js/);
});

test('a plugin may import a plugin its manifest requires, and no other', () => {
  const g = graph([
    ['lib/plugins/checks/checks.inline.js', ['lib/plugins/pills/pills.inline.js']],
    ['lib/plugins/video/video.inline.js', ['lib/plugins/pills/pills.inline.js']],
    ['lib/plugins/pills/pills.inline.js', []],
  ]);
  const r = run(g, { requires: new Map([['lib/plugins/checks', new Set(['lib/plugins/pills'])]]) });
  assert.equal(r.pluginOut.length, 1);
  assert.match(r.pluginOut[0], /^lib\/plugins\/video\/video\.inline\.js/);
  assert.equal(r.pluginIn.length, 1);
  assert.match(r.pluginIn[0], /^lib\/plugins\/video\/video\.inline\.js/);
});

test('the live manifests: checks requires pills, and the reader maps names to parts', () => {
  const { pluginRequires } = require('../../../tools/structure.js');
  assert.ok(pluginRequires().get('lib/plugins/checks').has('lib/plugins/pills'));
});

test('hostApi: a host tool above the plugins may import a listed file; an unlisted file, or code below, may not', () => {
  const hostApi = new Map([['lib/plugins/pills', new Set(['lib/plugins/pills/pills.inline.js'])]]);
  const r = run(graph([
    ['lib/authoring/lint-core.js', ['lib/plugins/pills/pills.inline.js', 'lib/plugins/pills/shared/x.js']],
    ['lib/core/glossary-slide.js', ['lib/plugins/pills/pills.inline.js']],
    ['lib/plugins/pills/pills.inline.js', []],
    ['lib/plugins/pills/shared/x.js', []],
  ]), { hostApi });
  assert.deepEqual(r.pluginIn.sort(), [
    'lib/authoring/lint-core.js -> lib/plugins/pills/shared/x.js',
    'lib/core/glossary-slide.js -> lib/plugins/pills/pills.inline.js',
  ]);
  assert.deepEqual(r.staleHostApi, []);
});

test('hostApi is for host tools: the engine, one layer above the plugins, may not use it (#2997)', () => {
  const hostApi = new Map([['lib/plugins/pills', new Set(['lib/plugins/pills/pills.inline.js'])]]);
  const r = run(graph([
    ['lib/engine/index.js', ['lib/plugins/pills/pills.inline.js']],
    ['lib/plugins/pills/pills.inline.js', []],
  ]), { hostApi });
  assert.deepEqual(r.pluginIn, ['lib/engine/index.js -> lib/plugins/pills/pills.inline.js']);
});

test('hostApi only shrinks: more files than the ceiling fail, and fewer ask for the ceiling to come down', () => {
  const hostApi = new Map([['lib/plugins/pills', new Set(['lib/plugins/pills/a.js', 'lib/plugins/pills/b.js'])]]);
  const g = graph([
    ['lib/authoring/lint-core.js', ['lib/plugins/pills/a.js', 'lib/plugins/pills/b.js']],
    ['lib/plugins/pills/a.js', []],
    ['lib/plugins/pills/b.js', []],
  ]);
  assert.deepEqual(structureProblems(run(g, { hostApi, hostApiCeiling: 2 })), []);
  assert.match(structureProblems(run(g, { hostApi, hostApiCeiling: 1 })).join('\n'), /hostApi grew: .* 2 files, over HOST_API_CEILING \(1\)/);
  assert.match(structureProblems(run(g, { hostApi, hostApiCeiling: 3 })).join('\n'), /lower HOST_API_CEILING .* from 3 to 2/);
});

test('the live manifests: the hostApi ceiling matches the lists', () => {
  const { pluginManifests, HOST_API_CEILING } = require('../../../tools/structure.js');
  const count = [...pluginManifests().hostApi.values()].reduce((n, set) => n + set.size, 0);
  assert.equal(count, HOST_API_CEILING);
});

test('an import into an excluded tree (tests, examples) is a problem below tools/, which may use test helpers (#2997)', () => {
  const g = graph([['lib/core/a.js', []]]);
  g.excludedImports = ['lib/core/a.js -> test/helpers/x.js'];
  assert.match(structureProblems(run(g)).join('\n'), /imports a file the gate does not read \(.*\): lib\/core\/a\.js -> test\/helpers\/x\.js/);
});

test('importing the repository by its own package name is a problem: Node resolves it, the graph does not (#2997)', () => {
  const g = { modules: [{ source: 'lib/core/a.js', dependencies: [{ module: '@laticent/lattice', resolved: '@laticent/lattice', couldNotResolve: true }] }] };
  assert.match(structureProblems(run(g)).join('\n'), /by its package name.*lib\/core\/a\.js -> @laticent\/lattice/);
  const sub = { modules: [{ source: 'lib/core/a.js', dependencies: [{ module: '@laticent/lattice/runtime', resolved: '', couldNotResolve: true }] }] };
  assert.equal(run(sub).selfImports.length, 1);
});

test('the lib/core single-consumer ceiling fails in both directions', () => {
  // lib/core needs 50+ files to be measured: 50 used inside core, plus one file only the engine uses.
  const pairs = [['lib/core/hub.js', Array.from({ length: 50 }, (_, i) => `lib/core/f${i}.js`)]];
  for (let i = 0; i < 50; i++) pairs.push([`lib/core/f${i}.js`, []]);
  pairs.push(['lib/core/single.js', []], ['lib/engine/index.js', ['lib/core/single.js']]);
  const g = graph(pairs);
  assert.equal(run(g).coreSingleConsumer, 1);
  assert.deepEqual(structureProblems(run(g, { coreSingleConsumerCeiling: 1 })), []);
  assert.match(structureProblems(run(g, { coreSingleConsumerCeiling: 5 })).join('\n'), /lower CORE_SINGLE_CONSUMER_CEILING in tools\/structure\.js from 5 to 1/);
  assert.match(structureProblems(run(g, { coreSingleConsumerCeiling: 0 })).join('\n'), /lib\/core grew a single-consumer file: 1 files .* CORE_SINGLE_CONSUMER_CEILING \(0\)/);
});

test('a grammar the grammar compiler reads is a build input, not a single-consumer file (#3002)', () => {
  const pairs = [['lib/core/hub.js', Array.from({ length: 50 }, (_, i) => `lib/core/f${i}.js`)]];
  for (let i = 0; i < 50; i++) pairs.push([`lib/core/f${i}.js`, []]);
  pairs.push(
    ['lib/core/x-grammar.js', []],
    ['tools/build-segno-grammar.js', ['lib/core/x-grammar.js']],
    ['tools/parser-bakeoff/x.mjs', ['lib/core/x-grammar.js']],
    ['lib/core/only-tools.js', []],
    ['tools/other.js', ['lib/core/only-tools.js']],
  );
  const single = run(graph(pairs)).inside['lib/core'].singleConsumer.map((x) => x.split(' <- ')[0]);
  // Read by the compiler and a benchmark, both in tools/: a build input.
  assert.ok(!single.includes('lib/core/x-grammar.js'), single.join(', '));
  // Read by another tool, not the compiler: still counted.
  assert.ok(single.includes('lib/core/only-tools.js'), single.join(', '));
});

test('hostApi only shrinks: an entry nothing outside imports is stale', () => {
  const hostApi = new Map([['lib/plugins/pills', new Set(['lib/plugins/pills/pills.inline.js'])]]);
  const r = run(graph([['lib/plugins/pills/pills.inline.js', []]]), { hostApi });
  assert.deepEqual(r.staleHostApi, ['lib/plugins/pills/pills.inline.js']);
  assert.ok(structureProblems(r).some((p) => /stale hostApi entry/.test(p)));
});

test('the live manifests: every hostApi entry is a file in its plugin folder', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { pluginManifests } = require('../../../tools/structure.js');
  for (const files of pluginManifests().hostApi.values()) for (const f of files) assert.ok(fs.existsSync(path.join(__dirname, '../../..', f)), `${f} is listed in hostApi but does not exist`);
});

// A missing build-made bundle (a `*.generated.*` file git ignores) is an unbuilt checkout, not a moved file: the check
// still fails and says what to do. Every other unresolved import, a committed generated file included, keeps "moved or
// misspelled" (owner, 2026-12-12, command center event ca3ab2e7). The .gitignore test is stubbed with the repo's own
// ignore rules for these paths, so the test runs on the code alone and not on the machine's git (HARD RULE #32).
test('an unresolved import fails, and names a missing build-made bundle as unbuilt', () => {
  const { unresolvedProblem } = require('../../../tools/structure.js');
  const ignored = (target) => /^docs\/src\/playground\/[^/]+\.generated\.js$/.test(target) || ['lib/core/dagre-bundle.generated.js', 'lib/core/callout-browser-bundle.generated.js', 'lib/export/picture-callouts-page.generated.js', 'lib/export/anima-player-bundle.generated.mjs', 'lib/export/chart-reveal-player-bundle.generated.mjs', 'lib/export/guide-player-bundle.generated.mjs', 'lib/export/speech-projection-bundle.generated.mjs'].includes(target);
  const r = run(graph([['lib/core/a.js', []]]));
  assert.equal(structureProblems({ ...r, unresolved: ['lib/core/a.js -> ./no-such-file.js'] }).length, 1, 'still one problem per unresolved import');
  for (const u of [
    'docs/src/components/studio/export/font-subset-jobs.js -> ../../../playground/player-fonts.generated.js',
    'docs/src/components/studio/x.ts -> @/playground/player-core.generated.js',
    'lattice.js -> ./lib/core/dagre-bundle.generated.js',
    'lib/core/callout.js -> ./callout-browser-bundle.generated.js',
    'lib/export/x.js -> ./picture-callouts-page.generated.js',
    // A misspelled bundle name is ignored too (git ignores any name in the folder), so the message names that case.
    'docs/src/components/studio/x.ts -> @/playground/player-fnts.generated.js',
  ]) {
    const p = unresolvedProblem(u, ignored);
    assert.match(p, /a file the build creates, and this checkout has not built it yet/, u);
    assert.match(p, /run `npm run build`, then push again; if the build does not create it, the import is misspelled/, u);
    assert.doesNotMatch(p, /moved or misspelled/, u);
  }
  for (const u of ['docs/src/components/studio/x.ts -> ./no-such-file.js', 'docs/src/components/studio/x.ts -> @/playground/editor-typo.js', 'lib/core/a.js -> ./axis-catalog.generated.js', 'lib/core/a.js -> ./b.generated.js']) {
    assert.match(unresolvedProblem(u, ignored), /^import resolves to no file \(moved or misspelled\): /, u);
  }
});
