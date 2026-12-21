/**
 * The package spine (lib/packages/) — engineering/decisions/2026-09-23-portable-packages.md §3.
 *
 * The contract, in the order a package meets it:
 *   - kinds.js names four types and their role files;
 *   - read.js finds each file's role by SUFFIX and checks every projection (folder
 *     name, file prefix, a theme's `@theme`) against the manifest's `name` —
 *     strictly for the repo, leniently for an import;
 *   - write.js puts the manifest back in charge of every projection;
 *   - the registry reserves shipped names (§3.7);
 *   - the build's walk + `checkPackageIdentity` fail a RENAMED FOLDER (the failing arm).
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const spine = require('../../../lib/packages/index.js');
const { discoverPackages, listComponentFolders } = require('../../../lib/packages/fs.js');
const { checkPackageIdentity } = require('../../../tools/check-ownership.js');

const { readPackage, writePackage, createRegistry, buildIndex, KINDS, TYPES } = spine;

const componentFiles = (name = 'probe-card', prefix = name) => ({
  [`${prefix}.manifest.json`]: JSON.stringify({ name, function: 'statement' }),
  [`${prefix}.styles.css`]: `section.${name} { display: grid; }`,
  [`${prefix}.gallery.md`]: `<!-- @meta{class=${name}} -->\n\n## Probe`,
  [`${prefix}.gallery.light.pdf`]: null,
  'portrait.svg': '<svg/>',
});

const themeFiles = (name = 'harbor', directive = name) => ({
  [`${name}.manifest.json`]: JSON.stringify({ name, role: 'base', family: 'brand', modes: ['light'] }),
  [`${name}.css`]: `/* @theme ${directive} */\n@import 'lattice';\n:root { --accent: #123456; }`,
});

describe('kinds', () => {
  test('five types, each with a manifest role', () => {
    assert.deepEqual(TYPES, ['palette', 'component', 'finish', 'motion', 'plugin']);
    for (const t of TYPES) assert.ok(KINDS[t].required.includes('manifest.json'), t);
  });
  test('a transform.js is a component\'s one code role', () => {
    assert.deepEqual(KINDS.component.code, ['transform.js']);
  });
  test('a plugin\'s code roles are its grammar, its renderers, its browser half, its bake, its highlight grammar, its dispatch, its inline-code kinds, its services, its three draw-frame halves, its page in the host\'s locked page, its lint rules, its source hook, its check, its figure, its narrator and its editor grammar (plugin-system §4.1, inline-icons § 6a, first-party-plugins-in-the-sandbox §3.x, plugin-contract-hollywood §2, charts-one-plugin §7, meta-record §5.0, LPM §4.8-4.11)', () => {
    assert.deepEqual(KINDS.plugin.code, ['syntax.mjs', 'render.js', 'hydrate.js', 'bake.js', 'highlight.js', 'dispatch.js', 'inline.js', 'services.js', 'draw-frame.js', 'draw-host.mjs', 'draw-shim.mjs', 'page.js', 'lint.js', 'source.mjs', 'check.mjs', 'figure.mjs', 'narrate.js', 'editor.mjs']);
    assert.ok(KINDS.plugin.optional.includes('styles.css'), 'a plugin may ship token-only CSS');
    assert.deepEqual(KINDS.plugin.required, ['manifest.json', 'docs.md', 'fixtures.md']);
  });
});

describe('readPackage — strict (the repo gate)', () => {
  test('a well-formed component reads, with its assets and outputs set apart', () => {
    const r = readPackage(componentFiles(), { type: 'component', folder: 'probe-card', strict: true });
    assert.equal(r.ok, true, r.errors.join('\n'));
    assert.equal(r.pkg.name, 'probe-card');
    assert.deepEqual(r.pkg.assets, ['portrait.svg']);
    assert.deepEqual(r.pkg.outputs, ['probe-card.gallery.light.pdf']);
    assert.equal(r.pkg.code, false);
  });

  test('a RENAMED FOLDER fails: the folder is a projection of the manifest name', () => {
    const r = readPackage(componentFiles(), { type: 'component', folder: 'probe-cards', strict: true });
    assert.equal(r.ok, false);
    assert.match(r.errors.join('\n'), /folder "probe-cards" → "probe-card"/);
  });

  test('a file left behind by a rename fails', () => {
    const files = { ...componentFiles(), 'old-card.docs.md': '# old' };
    const r = readPackage(files, { type: 'component', folder: 'probe-card', strict: true });
    assert.match(r.errors.join('\n'), /old-card\.docs\.md should be probe-card\.docs\.md/);
  });

  test('a missing required role fails', () => {
    const files = componentFiles();
    delete files['probe-card.gallery.md'];
    assert.match(readPackage(files, { type: 'component', strict: true }).errors.join('\n'), /missing probe-card\.gallery\.md/);
  });

  test('a theme whose @theme disagrees with its manifest fails', () => {
    const r = readPackage(themeFiles('harbor', 'harbour'), { type: 'palette', strict: true });
    assert.match(r.errors.join('\n'), /declares `@theme harbour`/);
  });

  test('a manifest type that contradicts the location fails', () => {
    const files = componentFiles();
    files['probe-card.manifest.json'] = JSON.stringify({ name: 'probe-card', type: 'palette' });
    assert.match(readPackage(files, { type: 'component' }).errors.join('\n'), /sits where component packages live/);
  });

  test('a newer format is refused, not half-read', () => {
    const files = componentFiles();
    files['probe-card.manifest.json'] = JSON.stringify({ name: 'probe-card', type: 'component', format: 2 });
    assert.match(readPackage(files).errors.join('\n'), /made by a newer Lattice/);
  });

  test('a loose package with no type anywhere is refused', () => {
    assert.match(readPackage(componentFiles()).errors.join('\n'), /no "type"/);
  });

  test('a transform.js makes it a code package', () => {
    const r = readPackage({ ...componentFiles(), 'probe-card.transform.js': 'module.exports = {}' }, { type: 'component', strict: true });
    assert.equal(r.pkg.code, true);
  });
});

describe('readPackage — lenient (import) and writePackage', () => {
  test('a renamed zip reads, reports the renames, and writes back under the manifest name', () => {
    // A browser saved `brand (1)`: every file prefix is wrong, the manifest is right.
    const files = themeFiles('harbor', 'brand (1)');
    const renamed = Object.fromEntries(Object.entries(files).map(([k, v]) => [k.replace('harbor', 'brand (1)'), v]));
    const r = readPackage(renamed, { type: 'palette' });
    assert.equal(r.ok, true, r.errors.join('\n'));
    assert.ok(r.renames.some((x) => x.includes('brand (1).css → harbor.css')));
    const out = writePackage(r.pkg);
    assert.deepEqual(Object.keys(out).sort(), ['harbor.css', 'harbor.manifest.json']);
    const m = JSON.parse(out['harbor.manifest.json']);
    assert.deepEqual([m.name, m.type, m.format], ['harbor', 'palette', 1]);
    // …and what it wrote passes the STRICT read the repo gate runs.
    assert.equal(readPackage(out, { strict: true }).ok, true);
  });

  test('a theme imported as BYTES round-trips too (a zip hands over bytes)', () => {
    const enc = (t) => new TextEncoder().encode(t);
    const r = readPackage({ 'x.manifest.json': enc(JSON.stringify({ name: 'brand' })), 'x.css': enc('/* @theme x */\n:root{}') }, { type: 'palette' });
    assert.equal(r.ok, true, r.errors.join('\n'));
    assert.equal(readPackage(writePackage(r.pkg), { strict: true }).ok, true);
  });

  test('an asset that merely ends in a role suffix stays an asset beside the real role file', () => {
    const files = { ...componentFiles(), 'probe-card.docs.md': '# docs', 'logo.docs.md': 'a caption' };
    const r = readPackage(files, { type: 'component' });
    assert.equal(r.ok, true, r.errors.join('\n'));
    assert.equal(r.pkg.roles['docs.md'], 'probe-card.docs.md');
    assert.ok(r.pkg.assets.includes('logo.docs.md'));
    assert.ok('logo.docs.md' in writePackage(r.pkg));
  });

  test('an import leaves a stray README behind instead of failing', () => {
    const r = readPackage({ ...themeFiles('harbor'), 'README.md': '# hi' }, { type: 'palette' });
    assert.equal(r.ok, true, r.errors.join('\n'));
    assert.deepEqual(r.pkg.dropped, ['README.md']);
    assert.ok(!('README.md' in writePackage(r.pkg)));
    // …while the repo gate still refuses it.
    assert.equal(readPackage({ ...themeFiles('harbor'), 'README.md': '# hi' }, { type: 'palette', strict: true }).ok, false);
  });

  test('write drops build outputs and keeps assets', () => {
    const r = readPackage(componentFiles(), { type: 'component' });
    const out = writePackage(r.pkg);
    assert.ok(!('probe-card.gallery.light.pdf' in out));
    assert.ok('portrait.svg' in out);
  });

  test('the manifest keeps every field, with name, type and format first', () => {
    const r = readPackage(componentFiles(), { type: 'component' });
    const m = JSON.parse(writePackage(r.pkg)['probe-card.manifest.json']);
    assert.deepEqual(Object.keys(m), ['name', 'type', 'format', 'function']);
  });

  test('a shipped theme, exported through the spine, is still a valid palettes/ manifest (phase 5)', () => {
    // writePackage stamps `type` and `format` on every package. Until the theme schema
    // declared them, `additionalProperties: false` rejected the stamped manifest, so a theme
    // that left the repo in a zip could not come back into palettes/ as it was written.
    const { makeAjv } = require('../../../tools/manifest-schemas.js');
    const root = path.resolve(__dirname, '../../..');
    const validate = makeAjv().compile(JSON.parse(fs.readFileSync(path.join(root, 'palettes/theme.schema.json'), 'utf8')));
    for (const name of ['indaco', 'indaco-dark']) {
      const dir = path.join(root, 'palettes', name);
      const files = Object.fromEntries(fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
      const r = readPackage(files, { type: 'palette', strict: true });
      assert.equal(r.ok, true, r.errors.join('\n'));
      const written = JSON.parse(writePackage(r.pkg)[`${name}.manifest.json`]);
      assert.equal(written.type, 'palette');
      assert.equal(written.format, 1);
      assert.equal(validate(written), true, `${name}: ${JSON.stringify(validate.errors)}`);
      // …and the shipped manifest already says the same thing, so the round trip changes no field.
      assert.deepEqual(written, JSON.parse(files[`${name}.manifest.json`]));
    }
    // THE FAILING ARMS: another type, or another format, is refused by the schema itself.
    const indaco = JSON.parse(fs.readFileSync(path.join(root, 'palettes/indaco/indaco.manifest.json'), 'utf8'));
    assert.equal(validate({ ...indaco, type: 'finish' }), false);
    assert.equal(validate({ ...indaco, format: 2 }), false);
  });
});

describe('registry', () => {
  const index = buildIndex([{ pkg: readPackage(themeFiles('indaco'), { type: 'palette' }).pkg, path: 'palettes/indaco' }]);

  test('a user package under a shipped name is registered as <name>-custom (§3.7)', () => {
    const reg = createRegistry(index);
    const e = reg.add(readPackage(themeFiles('indaco'), { type: 'palette' }).pkg);
    assert.equal(e.name, 'indaco-custom');
    assert.equal(e.renamedFrom, 'indaco');
    assert.equal(e.pkg.manifest.name, 'indaco-custom');
    assert.ok('indaco-custom.css' in writePackage(e.pkg));
    assert.equal(reg.add(readPackage(themeFiles('indaco'), { type: 'palette' }).pkg).replaced, true);
    assert.equal(reg.get('palette', 'indaco').source, 'shipped');
  });

  test('names are reserved PER TYPE', () => {
    assert.equal(createRegistry(index).unreservedName('finish', 'indaco'), 'indaco');
  });

  test('a shipped package cannot be removed; a user one can', () => {
    const reg = createRegistry(index);
    assert.throws(() => reg.remove('palette', 'indaco'), /shipped with Lattice/);
    reg.add(readPackage(themeFiles('harbor'), { type: 'palette' }).pkg);
    assert.equal(reg.remove('palette', 'harbor'), true);
    assert.deepEqual(reg.list({ type: 'palette' }).map((p) => p.name), ['indaco']);
  });
});

describe('the build walk and the identity gate', () => {
  function fixtureRepo() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-packages-'));
    const write = (rel, files) => {
      fs.mkdirSync(path.join(root, rel), { recursive: true });
      for (const [f, v] of Object.entries(files)) fs.writeFileSync(path.join(root, rel, f), v ?? '');
    };
    write('lib/components/statement/probe-card', componentFiles());
    write('palettes/harbor', themeFiles('harbor'));
    write('palettes', { 'README.md': '# not a package file' });
    return root;
  }

  test('discovers themes and components through the spine, reading each strictly', () => {
    const root = fixtureRepo();
    const found = discoverPackages({ root });
    assert.deepEqual(found.map((f) => [f.type, f.path, f.result.ok]), [
      ['palette', 'palettes/harbor', true],
      ['component', 'lib/components/statement/probe-card', true],
    ]);
  });

  test('THE FAILING ARM: a renamed component folder fails checkPackageIdentity', () => {
    const root = fixtureRepo();
    const clean = [];
    checkPackageIdentity(clean, { root });
    assert.deepEqual(clean, []);
    fs.renameSync(path.join(root, 'lib/components/statement/probe-card'), path.join(root, 'lib/components/statement/probe-cards'));
    const errors = [];
    checkPackageIdentity(errors, { root });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /lib\/components\/statement\/probe-cards: folder "probe-cards" → "probe-card"/);
  });

  test('one stray manifest in a bucket does not hide the bucket’s components', () => {
    const root = fixtureRepo();
    fs.writeFileSync(path.join(root, 'lib/components/statement/notes.manifest.json'), '{}');
    const got = listComponentFolders(path.join(root, 'lib/components')).map((f) => f.label);
    assert.deepEqual(got, ['statement/probe-card/probe-card.manifest.json']);
  });

  test('listComponentFolders keeps loadAll’s legacy shapes', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-components-'));
    fs.mkdirSync(path.join(root, 'legacy'));
    fs.writeFileSync(path.join(root, 'legacy', 'manifest.json'), '{}');
    fs.writeFileSync(path.join(root, 'flat.json'), '{}');
    fs.writeFileSync(path.join(root, 'manifest.schema.json'), '{}');
    fs.mkdirSync(path.join(root, '_private'));
    const got = listComponentFolders(root, { isBucket: () => false }).map((f) => f.label).sort();
    assert.deepEqual(got, ['flat.json', 'legacy/manifest.json']);
  });
});

describe('the committed index', () => {
  const committed = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../lib/packages/packages.generated.json'), 'utf8'));
  test('carries every shipped component, and flags exactly the ones with a transform as code', () => {
    // Derived, not pinned: adding a component must not break this test, only a
    // disagreement between the index and the tree should.
    const { loadAll } = require('../../../lib/components/index.js');
    assert.equal(committed.counts.component, loadAll().length);
    const transforms = listComponentFolders(path.join(__dirname, '../../../lib/components')).filter((f) => f.dir && fs.existsSync(path.join(f.dir, `${f.folder}.transform.js`))).length;
    assert.equal(committed.packages.filter((p) => p.type === 'component' && p.code).length, transforms);
  });
});

const ROOT = path.resolve(__dirname, '../../..');

describe('motion packages (phase 5)', () => {
  const found = discoverPackages().filter((f) => f.type === 'motion');

  test('the shipped library is seeded, and every package reads strictly', () => {
    assert.ok(found.length >= 4, `expected the seeded scenes in lib/motion/, saw ${found.length}`);
    for (const f of found) assert.equal(f.result.ok, true, `${f.path}: ${(f.result.errors || []).join('; ')}`);
  });

  test('a SHIPPED scene carries its poster, and an svg scene its drawing (kinds.js leaves both optional for imports)', () => {
    for (const { path: where, result: { pkg } } of found) {
      assert.ok(pkg.roles['poster.svg'], `${where} has no poster: a PDF of a deck it was inserted into has no still`);
      const spec = JSON.parse(fs.readFileSync(path.join(ROOT, where, pkg.roles['scene.json']), 'utf8'));
      if (spec.source === 'svg') assert.ok(pkg.roles['art.svg'], `${where} is an svg scene with no art.svg`);
      assert.equal(pkg.manifest.engine, spec.source === 'svg' ? 'anime' : 'zdog', `${where}: "engine" disagrees with the scene's source`);
    }
  });

  test('the generated list the Studio reads matches the packages, in order', () => {
    const { MOTION_SCENES } = require('../../../lib/motion/scenes.generated.js');
    const byOrder = found.map((f) => f.result.pkg).sort((a, b) => a.manifest.order - b.manifest.order).map((p) => p.name);
    assert.deepEqual(MOTION_SCENES.map((s) => s.name), byOrder);
  });
});

describe('finish packages', () => {
  const { checkFinishPackages } = require('../../../tools/check-ownership.js');
  const { BUILTIN_FINISHES } = require('../../../lib/finishes/builtin-finishes.generated.js');
  const { FINISH_NAMES } = require('../../../lib/core/resolve-finish.js');

  test('the register is exactly `none` plus every finish package, in the packages’ order', () => {
    assert.deepEqual(FINISH_NAMES, ['none', ...BUILTIN_FINISHES.map((p) => p.name)]);
    assert.equal(BUILTIN_FINISHES.length, discoverPackages({ types: ['finish'] }).length);
  });

  function finishRepo(css) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-finishes-'));
    fs.mkdirSync(path.join(root, 'lib/finishes/velvet'), { recursive: true });
    fs.writeFileSync(path.join(root, 'lib/finishes/velvet/velvet.manifest.json'), JSON.stringify({ name: 'velvet', type: 'finish', format: 1 }));
    fs.writeFileSync(path.join(root, 'lib/finishes/velvet/velvet.recipe.json'), '{}');
    fs.writeFileSync(path.join(root, 'base.finish.css'), css);
    return root;
  }

  test('a package with its rule passes', () => {
    const root = finishRepo('/* ── BEGIN GENERATED FINISH PRESETS */\nsection.finish-velvet {\n  --fin-wash: none;\n}\n/* ── END GENERATED FINISH PRESETS ── */\n');
    const errors = [];
    checkFinishPackages(errors, { root, css: path.join(root, 'base.finish.css') });
    assert.deepEqual(errors, []);
  });

  test('THE FAILING ARMS: a package with no rule, and a rule with no package', () => {
    const root = finishRepo('/* ── BEGIN GENERATED FINISH PRESETS */\n/* section.finish-velvet { } is only a comment */\nsection.finish-ghost {\n}\n/* ── END GENERATED FINISH PRESETS ── */\n');
    const errors = [];
    checkFinishPackages(errors, { root, css: path.join(root, 'base.finish.css') });
    assert.equal(errors.length, 2);
    assert.match(errors[0], /velvet\/ is a finish package, but .* has no `section\.finish-velvet \{` rule/);
    assert.match(errors[1], /`section\.finish-ghost` preset rule but no lib\/finishes\/ghost\/ package/);
  });

  test('THE FAILING ARMS: a hand rule outside the region, a doubled rule, and lost markers', () => {
    const check = (css) => {
      const root = finishRepo(css);
      const errors = [];
      checkFinishPackages(errors, { root, css: path.join(root, 'base.finish.css') });
      return errors;
    };
    const rule = 'section.finish-velvet {\n}\n';
    const outside = check(`/* ── BEGIN GENERATED FINISH PRESETS */\n${rule}/* ── END GENERATED FINISH PRESETS ── */\n${rule}`);
    assert.equal(outside.length, 1);
    assert.match(outside[0], /hand-written `section\.finish-velvet \{` rule outside the generated region/);
    assert.match(check(`/* ── BEGIN GENERATED FINISH PRESETS */\n${rule}${rule}/* ── END GENERATED FINISH PRESETS ── */\n`)[0], /2 `section\.finish-velvet \{` rules in its generated region/);
    assert.match(check(rule)[0], /lost its generated-region markers/);
    // A strength or mask class (`finish-40`, `finish-clear`) shares the prefix but is no preset: its hand-written rule
    // is the axis's own. Failing arm: drop the RESERVED_FINISH_AXIS_WORDS skip in check-ownership.js and these fail.
    const region = `/* ── BEGIN GENERATED FINISH PRESETS */\n${rule}/* ── END GENERATED FINISH PRESETS ── */\n`;
    assert.deepEqual(check(`${region}section.finish-40 {\n}\nsection.finish-clear {\n}\nsection.finish-spot-tr {\n}\n`), []);
  });
});

test('a folder of components that is not a known bucket fails the walk instead of vanishing', () => {
  const os = require('node:os');
  const { listComponentFolders } = require('../../../lib/packages/fs.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spine-bucket-'));
  fs.mkdirSync(path.join(root, 'newbucket', 'foo'), { recursive: true });
  fs.writeFileSync(path.join(root, 'newbucket', 'foo', 'foo.manifest.json'), '{"name":"foo"}');
  assert.throws(() => listComponentFolders(root, { isBucket: (n) => n === 'statement' }), /newbucket\/ holds component folders but is not a known bucket/);
  // The arm: registered as a bucket, the same folder is walked.
  assert.equal(listComponentFolders(root, { isBucket: (n) => n === 'newbucket' }).length, 1);
});

// A plugin's `shared/` folder (lib/packages/kinds.js `plugin.codeDirs`, plugin-system §11, #2509 P5):
// in-tree only. The strict repo walk admits exactly the declared folder, holding modules. The
// importers read top-level files only, so an import never brings one (and a strict read of a file map
// that names one fails).
describe('plugin shared/ — the one subfolder a plugin may carry, in-tree only', () => {
  const pluginFiles = (name = 'probe') => ({
    [`${name}.manifest.json`]: JSON.stringify({ type: 'plugin', format: 1, name, api: 1 }),
    [`${name}.docs.md`]: '# probe',
    [`${name}.fixtures.md`]: '## a case',
  });
  function repoWith(extra) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-plugin-dirs-'));
    const dir = path.join(root, 'lib/plugins/probe');
    fs.mkdirSync(dir, { recursive: true });
    for (const [f, v] of Object.entries(pluginFiles())) fs.writeFileSync(path.join(dir, f), v);
    for (const [rel, v] of Object.entries(extra)) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), v);
    }
    return discoverPackages({ root, types: ['plugin'] })[0].result;
  }

  test('the kind declares shared/ and vendor/ and nothing else', () => {
    assert.deepEqual(KINDS.plugin.codeDirs, ['shared', 'vendor']);
  });

  test('a vendor/ holding the plugin\'s library copy reads clean', () => {
    const r = repoWith({ 'vendor/lib.min.js': '/* a library */' });
    assert.equal(r.ok, true, JSON.stringify(r.errors));
  });

  test('a shared/ of modules and a README reads clean', () => {
    const r = repoWith({ 'shared/reorient.js': 'module.exports = {};', 'shared/README.md': '# shared' });
    assert.equal(r.ok, true, JSON.stringify(r.errors));
  });

  test('THE FAILING ARMS: another folder, or a non-module in shared/, fails the walk', () => {
    assert.match(repoWith({ 'lib/x.js': '' }).errors.join('\n'), /lib\/ is not a plugin folder \(a plugin may carry shared\/, vendor\/\)/);
    assert.match(repoWith({ 'shared/data.json': '{}' }).errors.join('\n'), /shared\/data\.json is not a module/);
    assert.match(repoWith({ 'shared/deep/x.js': '' }).errors.join('\n'), /shared\/deep is not a module/);
    assert.match(repoWith({ 'shared/_huge.png': '' }).errors.join('\n'), /shared\/_huge\.png is not a module/);
    assert.match(repoWith({ 'shared/.env': '' }).errors.join('\n'), /shared\/\.env is not a module/);
  });

  test('a symlink in a plugin folder is refused, never followed', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-plugin-link-'));
    const dir = path.join(root, 'lib/plugins/probe');
    fs.mkdirSync(dir, { recursive: true });
    for (const [f, v] of Object.entries(pluginFiles())) fs.writeFileSync(path.join(dir, f), v);
    fs.mkdirSync(path.join(root, 'elsewhere'));
    fs.symlinkSync(path.join(root, 'elsewhere'), path.join(dir, 'shared'));
    const r = discoverPackages({ root, types: ['plugin'] })[0].result;
    assert.match(r.errors.join('\n'), /shared is a symlink/);
  });

  test('a strict read of a file map naming shared/ fails: it is no role', () => {
    const files = { ...pluginFiles(), 'shared/reorient.js': 'module.exports = {};' };
    assert.equal(readPackage(files, { type: 'plugin', strict: true }).ok, false);
  });
});

// A palette package was type `theme` before the vocabulary rename (engineering/decisions/2026-12-16-vocabulary-rename.md
// §6.3). The spine knows `palette` only; lib/packages/legacy.js converts old saved data once, where it comes in.
describe('the old `theme` type', () => {
  const OLD = 'theme'; // rename-vocabulary: keep
  const oldManifest = (name = 'harbor') => JSON.stringify({ name, type: OLD, format: 1, label: 'Harbor' }, null, 2);

  test('the spine refuses it, and the refusal names palette', () => {
    const r = readPackage({ ...themeFiles('harbor'), 'harbor.manifest.json': oldManifest() });
    assert.equal(r.ok, false);
    assert.match(r.errors.join('\n'), /"type" must be one of palette, .*a theme package is a palette package now: write "type": "palette"/);
    assert.throws(() => spine.kindOf(OLD), /unknown package type "theme".*use "palette"/);
  });

  test('upgradeManifestText rewrites the top-level type only, keeps every other byte, and is idempotent', () => {
    const text = oldManifest();
    const once = spine.upgradeManifestText(text);
    assert.equal(once, text.replace(`"type": "${OLD}"`, '"type": "palette"'));
    assert.equal(spine.upgradeManifestText(once), once);
    // Not JSON, or no old type: the same text, for the spine to judge on its own terms.
    assert.equal(spine.upgradeManifestText('{ not json'), '{ not json');
    const odd = JSON.stringify({ name: 'harbor', type: 'colors' });
    assert.equal(spine.upgradeManifestText(odd), odd);
  });

  test('upgradeManifestText changes the top-level type, never a nested member or a string that says the same', () => {
    const text = `{"meta": {"type": "${OLD}"}, "label": "a \\"type\\": \\"${OLD}\\"", "type": "${OLD}", "name": "harbor", "format": 1}`;
    const once = spine.upgradeManifestText(text);
    assert.equal(JSON.parse(once).type, 'palette');
    assert.deepEqual(JSON.parse(once).meta, { type: OLD }, 'the nested member is the author\'s');
    assert.equal(JSON.parse(once).label, JSON.parse(text).label);
    assert.equal(once, text.replace(`, "type": "${OLD}"`, ', "type": "palette"'), 'every other byte kept');
    // A nested old type under another top-level type is no old manifest at all.
    const nested = `{"type": "component", "x": {"type": "${OLD}"}}`;
    assert.equal(spine.upgradeManifestText(nested), nested);
  });

  test('a converted file map reads as a palette', () => {
    const files = { ...themeFiles('harbor'), 'harbor.manifest.json': oldManifest() };
    const r = readPackage(spine.upgradePackageFiles(files), { strict: true });
    assert.equal(r.ok, true, r.errors.join('; '));
    assert.equal(r.pkg.type, 'palette');
    const fresh = themeFiles('harbor');
    assert.equal(spine.upgradePackageFiles(fresh), fresh, 'nothing to convert: the same object back');
  });

  test('upgradeType and upgradePackagePath map the old folder and leave every other one alone', () => {
    assert.equal(spine.upgradeType(OLD), 'palette');
    assert.equal(spine.upgradeType('component'), 'component');
    assert.equal(spine.upgradeType('colors'), 'colors');
    assert.deepEqual(spine.upgradePackagePath(`${OLD}/harbor/harbor.css`, 'x'), ['palette/harbor/harbor.css', 'x']);
    assert.deepEqual(spine.upgradePackagePath(`${OLD}/harbor/harbor.manifest.json`, oldManifest()), ['palette/harbor/harbor.manifest.json', spine.upgradeManifestText(oldManifest())]);
    assert.deepEqual(spine.upgradePackagePath('component/card/card.css', 'x'), ['component/card/card.css', 'x']);
  });
});
