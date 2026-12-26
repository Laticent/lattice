/**
 * Integration: the CLI renders a `.feybon` project file (lib/export/feybon-input.js), through the REAL CLI, both as
 * the source runs it (feybon.js) and as npm ships it (the bundled dist/feybon.js, which once started itself again
 * forever on a `.feybon`, because the unpack child was `__filename`: inside the bundle, the CLI).
 *
 * The file is built here with the writer the Studio and the CLI share (lib/core/reopenable.js), carrying what a
 * Studio export carries: the deck, a photo in `media/` with its `media.json` row, and packages in `packages/`.
 *
 *   PHOTO      `asset:pic` resolves to the file's photo, and the PDF holds that JPEG's own bytes
 *   THEME      a theme carried in the file renders, and wins over an installed theme of the same name
 *   INSTALLED  a layout the user installed still renders when the input is a `.feybon` (the file's own
 *              packages are searched first, the user's store after; nothing is linked)
 *   CODE       a code layout carried in the file fails the render without consent, naming it, and renders
 *              with `--trust`; nothing is written to the trust store or the package store
 *   PLUGINS    `feybon-plugins.json` is looked up from the `.feybon`'s own folder, not the private folder
 *   REFUSED    bytes that are not a deck or a zip are refused at once, never parsed as Markdown; a zip that is
 *              not a .feybon fails with the shared reader's own message
 *
 * Every render runs with its own FEYBON_HOME, and every arm that renders checks that folder afterwards:
 * "for this render only" (owner ruling, 2026-11-13) means nothing appears there.
 *
 * Slow tier: eight CLI renders per CLI.
 */
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const JSZip = require('jszip');
const reopenable = require('../../../lib/core/reopenable');

const ROOT = path.join(__dirname, '..', '..', '..');
const CLIS = [['source', path.join(ROOT, 'feybon.js')], ['shipped bin', path.join(ROOT, 'dist', 'feybon.js')]];
const TIMEOUT = 300000;
const PHOTO = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'feybon-input', 'photo.jpg'));
// Not the product's own `feybon-input-` prefix: a test folder must never look like one the CLI left behind.
const made = [];
const tmp = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `li-int-${p}-`));
  made.push(d);
  return d;
};
// Every folder a test makes is removed when the file ends, so runs do not pile up in the system temp folder.
after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

const photoMedia = () => ({
  index: JSON.stringify([{ name: 'pic', kind: 'image', scope: 'library', mime: 'image/jpeg', bytes: PHOTO.length, width: 320, height: 200, sourceName: 'pic.jpg', original: true, addedAt: 0, file: 'pic.jpg' }]),
  files: { 'media/pic.jpg': new Uint8Array(PHOTO) },
});
const themeFiles = (name, accent) => ({ [`${name}.manifest.json`]: JSON.stringify({ name, type: 'palette', format: 1, label: name }), [`${name}.css`]: `/* @theme ${name} */\n@import 'feybon';\n:root { --accent: ${accent}; }\n` });
const compFiles = (name, css) => ({
  [`${name}.manifest.json`]: JSON.stringify({ name, type: 'component', format: 1 }),
  [`${name}.styles.css`]: css,
  [`${name}.gallery.md`]: `<!-- @meta{class=${name}} -->\n\n## ${name}\n`,
});
/** A third-party code layout: its transform marks the slide it draws, and nothing else. */
const codeFiles = {
  'ticker.manifest.json': JSON.stringify({ name: 'ticker', type: 'component', format: 1, facts: 1 }),
  'ticker.styles.css': 'section.ticker-drawn h2 { color: var(--accent); }\n',
  'ticker.gallery.md': '<!-- @meta{class=ticker} -->\n\n## Ticker\n',
  'ticker.transform.js': 'function ticker(slide) { return slide.html.replace(\' class="\', \' class="ticker-drawn \'); }\nexport { ticker as default };\n',
};

async function writeFeybon(dir, { source, packages = [], media }) {
  const file = path.join(dir, 'deck.feybon');
  fs.writeFileSync(file, await reopenable.buildFeybonZip(JSZip, { source, title: 'Probe', packages, media }));
  return file;
}

/** Every file under `dir`, relative: what a render left in the user's home. */
function filesUnder(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort();
}

for (const [label, bin] of CLIS) {
  const cli = (args, home) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8', timeout: TIMEOUT, env: { ...process.env, FEYBON_HOME: home } });

  describe(`the CLI renders a .feybon project file (${label})`, () => {
    test('a photo the deck names renders from the file, as its own bytes', { timeout: TIMEOUT }, async () => {
      const dir = tmp('photo');
      const home = tmp('home');
      const file = await writeFeybon(dir, { source: '---\npalette: indaco\n---\n\n## A photo\n\n![A gradient](asset:pic)\n', media: photoMedia() });
      const out = path.join(dir, 'deck.pdf');
      const r = cli([file, out], home);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /photos: 1 from the \.feybon/);
      assert.ok(Buffer.from(fs.readFileSync(out)).includes(PHOTO), 'the PDF carries the photo file as it is');
      assert.deepEqual(filesUnder(home), [], 'nothing is written to the user home');
    });

    test('a theme the file carries renders, and wins over an installed one of the same name', { timeout: TIMEOUT }, async () => {
      const dir = tmp('theme');
      const home = tmp('home');
      const installed = path.join(home, 'packages', 'palette', 'probe-brand');
      fs.mkdirSync(installed, { recursive: true });
      for (const [f, b] of Object.entries(themeFiles('probe-brand', '#111111'))) fs.writeFileSync(path.join(installed, f), b);
      const before = filesUnder(home);
      const file = await writeFeybon(dir, { source: '---\npalette: probe-brand\n---\n\n# Branded\n', packages: [{ type: 'palette', name: 'probe-brand', files: themeFiles('probe-brand', '#2d4ed8') }] });
      const out = path.join(dir, 'deck.html');
      const r = cli([file, out], home);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /the \.feybon carries the palette probe-brand, so its copy is used instead of the installed one/);
      assert.match(r.stdout, /palette: probe-brand \(from the \.feybon\)/);
      const html = fs.readFileSync(out, 'utf8');
      assert.match(html, /--accent:\s*#2d4ed8/i, "the file's theme is the one in the document");
      assert.doesNotMatch(html, /--accent:\s*#111111/i, 'the installed copy is not used');
      assert.deepEqual(filesUnder(home), before, 'the installed store is unchanged');
    });

    test('a layout the user installed still renders when the input is a .feybon', { timeout: TIMEOUT }, async () => {
      const dir = tmp('installed');
      const home = tmp('home');
      const comp = path.join(home, 'packages', 'component', 'probe-box');
      fs.mkdirSync(comp, { recursive: true });
      for (const [f, b] of Object.entries(compFiles('probe-box', 'section.probe-box { outline: 7px solid var(--accent); }'))) fs.writeFileSync(path.join(comp, f), b);
      const file = await writeFeybon(dir, { source: '---\npalette: indaco\n---\n\n<!-- @meta{class=probe-box} -->\n\n## Boxed\n' });
      const out = path.join(dir, 'deck.html');
      const r = cli([file, out], home);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /layouts: probe-box \(installed packages\)/);
      assert.match(fs.readFileSync(out, 'utf8'), /section\.probe-box \{ outline: 7px solid var\(--accent\); \}/, 'the installed layout is embedded');
    });

    test("a .feybon's package that does not read is refused with its reason, and never falls back to an installed one", { timeout: TIMEOUT }, async () => {
      const dir = tmp('broken');
      const home = tmp('home');
      // A working installed layout and theme, under the names the file's broken copies take.
      const comp = path.join(home, 'packages', 'component', 'probe-box');
      fs.mkdirSync(comp, { recursive: true });
      for (const [f, b] of Object.entries(compFiles('probe-box', 'section.probe-box { outline: 7px solid #111111; }'))) fs.writeFileSync(path.join(comp, f), b);
      const theme = path.join(home, 'packages', 'palette', 'probe-brand');
      fs.mkdirSync(theme, { recursive: true });
      for (const [f, b] of Object.entries(themeFiles('probe-brand', '#111111'))) fs.writeFileSync(path.join(theme, f), b);
      const newer = (files) => Object.fromEntries(Object.entries(files).map(([f, b]) => [f, f.endsWith('.manifest.json') ? JSON.stringify({ ...JSON.parse(b), format: 99 }) : b]));
      const compFile = await writeFeybon(dir, { source: '---\npalette: indaco\n---\n\n<!-- @meta{class=probe-box} -->\n\n## Boxed\n', packages: [{ type: 'component', name: 'probe-box', files: newer(compFiles('probe-box', 'section.probe-box { outline: 9px solid red; }')) }] });
      const out = path.join(dir, 'c.html');
      const r = cli([compFile, out], home);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /the \.feybon's layout probe-box cannot be read and is not used: .*"format": 99/);
      assert.doesNotMatch(r.stderr, /so its copy is used/, 'the note is only for a copy that is used');
      assert.doesNotMatch(fs.readFileSync(out, 'utf8'), /7px solid #111111/, 'the installed copy is not drawn in its place');
      fs.rmSync(path.join(dir, 'deck.feybon'));
      const themeFile = await writeFeybon(dir, { source: '---\npalette: probe-brand\n---\n\n# Branded\n', packages: [{ type: 'palette', name: 'probe-brand', files: newer(themeFiles('probe-brand', '#2d4ed8')) }] });
      const t = cli([themeFile, path.join(dir, 't.html')], home);
      assert.equal(t.status, 1);
      assert.match(t.stderr, /the \.feybon's palette probe-brand cannot be read: .*"format": 99/);
      assert.doesNotMatch(t.stderr, /so its copy is used/);
    });

    test('a code layout in the file fails without consent and renders with --trust, writing nothing', { timeout: TIMEOUT }, async () => {
      const dir = tmp('code');
      const home = tmp('home');
      const file = await writeFeybon(dir, { source: '---\npalette: indaco\n---\n\n<!-- @meta{class=ticker} -->\n\n## Stamped\n', packages: [{ type: 'component', name: 'ticker', files: codeFiles }] });
      const out = path.join(dir, 'deck.html');
      const refused = cli([file, out], home);
      assert.notEqual(refused.status, 0);
      assert.match(refused.stderr, /the deck uses the code package ticker, and you have not approved its code \(sha256 [0-9a-f]{64}\)/);
      assert.equal(fs.existsSync(out), false, 'no file is written');
      const trusted = cli([file, out, '--trust'], home);
      assert.equal(trusted.status, 0, trusted.stderr);
      assert.match(trusted.stdout, /--trust: the code in the component ticker runs for this render only/);
      assert.match(trusted.stdout, /layouts: ticker \(from the \.feybon\)/);
      assert.match(fs.readFileSync(out, 'utf8'), /<section[^>]*class="[^"]*\bticker-drawn\b/, 'the transform drew the slide');
      assert.deepEqual(filesUnder(home), [], 'no approval and no package is written to the user home');
    });

    test("feybon-plugins.json is looked up from the .feybon's own folder", { timeout: TIMEOUT }, async () => {
      const dir = tmp('plugins');
      // A list the deck asks from, and broken: the CLI says so only if it FOUND the list.
      fs.writeFileSync(path.join(dir, 'feybon-plugins.json'), '{}');
      const file = await writeFeybon(dir, { source: '---\npalette: indaco\nplugins: probe-npm-plugin\n---\n\n# Plugins\n' });
      const r = cli([file, path.join(dir, 'deck.html')], tmp('home'));
      assert.match(r.stderr, new RegExp(`${path.join(dir, 'feybon-plugins.json').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} has no "plugins" list`));
    });

    test('bytes that are not a deck are refused at once, and a zip that is not a .feybon fails with its reason', { timeout: TIMEOUT }, async () => {
      const dir = tmp('refused');
      const home = tmp('home');
      const pdf = path.join(dir, 'not-a-deck.md');
      fs.writeFileSync(pdf, Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(64)]));
      const binary = cli([pdf, path.join(dir, 'out.pdf')], home);
      assert.equal(binary.status, 1);
      assert.match(binary.stderr, /is not a Markdown deck or a \.feybon project file/);
      const zip = new JSZip();
      zip.file('deck.md', '# no manifest\n');
      const bare = path.join(dir, 'bare.feybon');
      fs.writeFileSync(bare, await zip.generateAsync({ type: 'nodebuffer' }));
      const missing = cli([bare, path.join(dir, 'out.pdf')], home);
      assert.equal(missing.status, 1);
      assert.match(missing.stderr, /That \.feybon file is missing its deck or manifest\./);
      assert.equal(fs.existsSync(path.join(dir, 'out.pdf')), false);
    });
  });
}
