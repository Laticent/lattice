// Every public package (not `private`; a superset of tools/release-packages.js PUBLISH_SET, so a
// library that joins the release already complies) names its page on lattice.style as its npm homepage, and the README
// links the docs on lattice.style, not the retired laticent.github.io/lattice/ host (which only
// 301s). An npm "Homepage" link and a README link are the two external links we control; each one
// that lands on a redirect or on GitHub instead of the site is a link the site does not get.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const SITE = 'https://lattice.style/';

/** The source file that builds a site path, or null. Only the routes a homepage may name. */
function pageSource(pathname) {
  if (pathname === '/') return 'docs/src/pages/index.astro';
  const m = pathname.match(/^\/libraries\/([a-z-]+)\/$/);
  return m ? `docs/src/pages/libraries/${m[1]}/index.astro` : null;
}

/** Published manifests: the engine, plus every library under docs/src/lib that is not private. */
function publishedManifests() {
  const out = ['packages/lattice/package.json'];
  const libs = path.join(ROOT, 'docs/src/lib');
  for (const dir of fs.readdirSync(libs)) {
    const rel = `docs/src/lib/${dir}/package.json`;
    if (!fs.existsSync(path.join(ROOT, rel))) continue;
    if (!JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')).private) out.push(rel);
  }
  return out;
}

/** Problems with one manifest's homepage; [] when it names a lattice.style page that exists. */
function homepageProblems(rel, pkg, exists = (p) => fs.existsSync(path.join(ROOT, p))) {
  const home = pkg.homepage;
  if (typeof home !== 'string' || !home.startsWith(SITE)) return [`${rel}: homepage ${home} is not on ${SITE}`];
  const src = pageSource(new URL(home).pathname);
  if (!src) return [`${rel}: homepage ${home} names no page this test knows (/ or /libraries/<name>/)`];
  if (!exists(src)) return [`${rel}: homepage ${home} has no page source ${src}`];
  return [];
}

test('every published package names its lattice.style page as its homepage', () => {
  const manifests = publishedManifests();
  assert.ok(manifests.length > 10, `found only ${manifests.length} published manifests`);
  const problems = manifests.flatMap((rel) => homepageProblems(rel, JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))));
  assert.deepEqual(problems, []);
});

test('the homepage check fails a GitHub homepage, a dead page and an unknown route', () => {
  assert.equal(homepageProblems('x', { homepage: 'https://github.com/Laticent/lattice' }).length, 1);
  assert.equal(homepageProblems('x', { homepage: 'https://lattice.style/libraries/nope/' }, () => false).length, 1);
  assert.equal(homepageProblems('x', { homepage: 'https://lattice.style/guides/' }).length, 1);
  assert.deepEqual(homepageProblems('x', { homepage: 'https://lattice.style/' }), []);
});

test('the README links the docs on lattice.style, not the retired github.io host', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.doesNotMatch(readme, /laticent\.github\.io\/lattice/, 'README.md links laticent.github.io/lattice/, which only redirects to lattice.style');
  assert.match(readme, /\(https:\/\/lattice\.style\/components\/\)/, 'README.md lost its component-reference link');
});
