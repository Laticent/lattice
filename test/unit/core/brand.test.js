// lib/core/brand.mjs: the one brand constant (#4223, plan v2, S0). Every surface that names the product equals it:
// the two files that cannot import it are read and compared; the rest are shown to read it, and the CLI is run.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const load = () => import('../../../lib/core/brand.mjs');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('the constant names the product, the editor, the desktop app and the company', async () => {
  const { BRAND, PDF_CREATOR, PDF_PRODUCER } = await load();
  assert.ok(Object.isFrozen(BRAND));
  assert.equal(BRAND.studio, `${BRAND.product} Studio`);
  assert.equal(BRAND.desktop, `${BRAND.studio} Desktop`);
  assert.equal(BRAND.command, BRAND.product.toLowerCase());
  assert.notEqual(BRAND.company, BRAND.product, 'the company is not the product');
  assert.equal(PDF_CREATOR, BRAND.product);
  assert.ok(PDF_PRODUCER.startsWith(`${BRAND.product} `));
});

test('the PWA manifest and the desktop config equal the constant', async () => {
  const { BRAND } = await load();
  const manifest = JSON.parse(read('docs/public/site.webmanifest'));
  assert.equal(manifest.name, BRAND.studio);
  assert.equal(manifest.short_name, BRAND.product);
  const tauri = JSON.parse(read('desktop/src-tauri/tauri.conf.json'));
  assert.equal(tauri.productName, BRAND.studio);
  for (const w of tauri.app?.windows ?? []) assert.equal(w.title, BRAND.studio, 'each desktop window is titled with the editor name');
});

test('the site title, og:site_name and the schema.org records read the constant', () => {
  const uses = {
    'docs/astro.config.mjs': /title: BRAND\.product,/,
    'docs/src/components/site/PageMeta.astro': /<meta property="og:site_name" content=\{BRAND\.product\} \/>/,
    'docs/src/components/site/SiteSchema.astro': /name: BRAND\.product\b/,
    'docs/src/components/site/ArticleSchema.astro': /siteName = BRAND\.product\b/,
  };
  for (const [rel, re] of Object.entries(uses)) {
    const src = read(rel);
    assert.match(src, /import \{ BRAND \} from '[./]+(?:\.\.\/)*lib\/core\/brand\.mjs';/, `${rel} imports the constant`);
    assert.match(src, re, `${rel} reads it`);
  }
});

test('the PDF writer stamps Creator and Producer from the constant', () => {
  const src = read('lib/core/pdf-compose/write-pdf.mjs');
  assert.match(src, /doc\.setCreator\(PDF_CREATOR\);/);
  assert.match(src, /doc\.setProducer\(PDF_PRODUCER\);/);
  assert.doesNotMatch(src, /doc\.set(?:Creator|Producer)\(['"`]/, 'no literal name');
});

test('the CLI banner and version line print the constant', async () => {
  const { BRAND } = await load();
  const run = (...args) => execFileSync(process.execPath, [path.join(ROOT, `${BRAND.command}.js`), ...args], { cwd: ROOT, encoding: 'utf8' });
  assert.ok(run('--help').startsWith(`${BRAND.command} — `), 'the help banner');
  assert.match(run('--version'), new RegExp(`^${BRAND.command} \\d`), 'the version line');
});
