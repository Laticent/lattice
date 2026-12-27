/**
 * The README npmjs.com shows for `@laticent/feybon` comes from the manifest `npm publish` sends.
 *
 * `npm publish` (npm 10 and 11, lib/commands/publish.js) reads the manifest, runs `pack` (prepack,
 * pack, postpack), then READS THE MANIFEST AGAIN through `@npmcli/package-json` `prepare()` and
 * sends that second read as the version document. `prepare()` fills `readme` and `readmeFilename`
 * from a README file it finds beside package.json at that moment. The engine's publish folder commits
 * no README: its `prepack` stages the root README in and its `postpack` (`--clean`) used to remove
 * it, so the second read found none and 1.0.0-rc.1 went out with `readmeFilename: ""`
 * ("This package does not have a README" on npmjs.com).
 *
 * This test runs the same sequence on a private copy of the folder: stage, the postpack clean, then
 * npm's own `prepare()`, loaded from the npm that runs this test, and fails if the manifest npm would
 * send carries no README.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const stager = require('../../../tools/stage-engine-package.js');

const ROOT = path.resolve(__dirname, '..', '..', '..');

/** npm's bundled @npmcli/package-json: the code `npm publish` itself runs. */
function npmPackageJson() {
  const bin = path.dirname(process.execPath);
  const candidates = [path.join(bin, '..', 'lib', 'node_modules', 'npm'), path.join(bin, 'node_modules', 'npm')];
  for (const npm of candidates) {
    const lib = path.join(npm, 'node_modules', '@npmcli', 'package-json');
    if (fs.existsSync(lib)) return require(lib);
  }
  throw new Error(`no npm beside ${process.execPath}: looked in ${candidates.join(', ')}`);
}

test('the postpack clean leaves the README npm reads when it re-reads the manifest to publish', async (t) => {
  const engine = JSON.parse(fs.readFileSync(stager.MANIFEST, 'utf8'));
  // The lifecycle this test mirrors: if either script changes, read publish.js again and update the test.
  assert.match(engine.scripts.prepack, /node tools\/stage-engine-package\.js$/);
  assert.equal(engine.scripts.postpack, 'node ../../tools/stage-engine-package.js --clean');

  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-readme-'));
  t.after(() => fs.rmSync(dest, { recursive: true, force: true }));
  fs.copyFileSync(stager.MANIFEST, path.join(dest, 'package.json'));
  const entries = stager.stagedEntries();
  // Stage only the top-level files: the README is the one prepare() looks for, and lib/ and dist/
  // cost seconds without changing what it reads.
  stager.stage(entries.filter((e) => !e.includes('/') && fs.statSync(path.join(ROOT, e)).isFile()), dest);
  stager.postpack(dest); // what `--clean` runs

  const PackageJson = npmPackageJson();
  const { content } = await (await PackageJson.load(dest)).prepare();
  assert.equal(content.readmeFilename, 'README.md', 'npm publish would send no README: the postpack clean removed it before npm re-read the manifest');
  assert.equal(content.readme, fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8'));
});

test('staging after a pack replaces the README left behind, and never writes through to the root README', (t) => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-readme-'));
  t.after(() => fs.rmSync(dest, { recursive: true, force: true }));
  fs.copyFileSync(stager.MANIFEST, path.join(dest, 'package.json'));
  const root = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  // A pack, then another: the kept README may be a hard link to the root one.
  stager.stage(['README.md'], dest);
  stager.postpack(dest);
  assert.ok(fs.existsSync(path.join(dest, 'README.md')), 'the postpack removed README.md');
  stager.stage(['README.md'], dest);
  assert.equal(fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8'), root, 'restaging changed the root README');
  assert.equal(fs.readFileSync(path.join(dest, 'README.md'), 'utf8'), root);
  // A stale copy (an edited root README since the last pack) is replaced, not kept.
  fs.rmSync(path.join(dest, 'README.md'));
  fs.writeFileSync(path.join(dest, 'README.md'), 'stale\n');
  stager.stage(['README.md'], dest);
  assert.equal(fs.readFileSync(path.join(dest, 'README.md'), 'utf8'), root);
});

/**
 * The root README is the page npmjs.com shows, and npm serves it with no repository around it, so a
 * relative image or link resolves against npmjs.com and breaks. Code samples are left alone: a path in
 * a fenced block or an inline code span is text the reader copies, not a link.
 */
function proseOutsideCode(md) {
  const prose = [];
  let fenced = false;
  for (const line of md.split('\n')) {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (!fenced) prose.push(line.split('`').filter((_, i) => i % 2 === 0).join(' '));
  }
  return prose.join('\n');
}
const ABSOLUTE = /^(https?:\/\/|#|mailto:)/;

test('every image source and link in the shipped README is absolute, so it works on npmjs.com', () => {
  const prose = proseOutsideCode(fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8'));
  const targets = [
    ...[...prose.matchAll(/\b(?:src|srcset|href)="([^"]+)"/g)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+/)[0])),
    ...[...prose.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]),
  ];
  assert.ok(targets.length > 10, `found only ${targets.length} links: the scan is broken`);
  const relative = targets.filter((t) => !ABSOLUTE.test(t));
  assert.deepEqual(relative, [], 'make these absolute: raw.githubusercontent.com/Laticent/feybon/main/... for an image, github.com/Laticent/feybon/blob/main/... for a doc');
});
