/**
 * Integration: the CLI writes a `.lattice` project file (`lattice deck.md deck.lattice`), and `--reopenable` carries
 * the deck's photos, through the REAL CLI: as the source runs it and as npm ships it (dist/lattice.js).
 *
 * Which photos a CLI-written `.lattice` carries is ONE decision (lib/export/lattice-input.js `photosToCarry`):
 *
 *   FROM A .lattice   the photos the input carried pass through as their bytes: the Studio removed their location
 *                     and camera data when they were added, so they are what a Studio export would carry
 *   FROM assets/      left out, and the CLI says how many and why: a camera original can carry its location, and
 *                     the CLI has no metadata scrubber yet (owner, 2026-11-13). The deck and its packages still go
 *
 * A `.lattice` OUTPUT is the deck, not a render: no browser starts (the arms run with a browser path that does not
 * exist) and no package code runs, so an unapproved code package is carried as its files, not refused. From a
 * `.lattice` input, its title and review comments go back out with it.
 *
 * And a round trip: a `.md` deck with an installed theme becomes a `.lattice`, which renders on a machine whose
 * package store is EMPTY, with that theme.
 *
 * Slow tier: three CLI renders per CLI; the `.lattice` writes need no browser.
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
const CLIS = [['source', path.join(ROOT, 'lattice.js')], ['shipped bin', path.join(ROOT, 'dist', 'lattice.js')]];
const TIMEOUT = 300000;
const PHOTO = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'lattice-input', 'photo.jpg'));
const FIXTURES = path.join(ROOT, 'test', 'fixtures', 'lattice-input');
/** The tag numbers in a JPEG's EXIF IFD0 (0x0112 orientation, 0x8825 the GPS block, 0x010f the camera maker). */
function exifTags(jpeg) {
  for (let o = 2; o + 4 < jpeg.length && jpeg[o] === 0xff; o += 2 + jpeg.readUInt16BE(o + 2)) {
    if (jpeg[o + 1] !== 0xe1 || jpeg.toString('latin1', o + 4, o + 8) !== 'Exif') continue;
    const t = o + 10;
    const le = jpeg[t] === 0x49;
    const u16 = (p) => (le ? jpeg.readUInt16LE(p) : jpeg.readUInt16BE(p));
    const ifd = t + (le ? jpeg.readUInt32LE(t + 4) : jpeg.readUInt32BE(t + 4));
    return Array.from({ length: u16(ifd) }, (_, i) => u16(ifd + 2 + i * 12));
  }
  return [];
}
// Not the product's `lattice-input-` / `lattice-write-` prefixes: a test folder must never look like one the CLI left.
const made = [];
const tmp = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `lo-int-${p}-`));
  made.push(d);
  return d;
};
// Every folder a test makes is removed when the file ends, so runs do not pile up in the system temp folder.
after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});
const DECK = '---\npalette: indaco\n---\n\n## A photo\n\n![A gradient](asset:pic)\n';
const ROW = { name: 'pic', kind: 'image', scope: 'library', mime: 'image/jpeg', bytes: PHOTO.length, width: 320, height: 200, sourceName: 'pic.jpg', original: true, addedAt: 0, file: 'pic.jpg', caption: 'A gradient' };
const COMMENTS = [{ id: 'c1', slide: 1, text: 'Tighten the title', author: 'Ann', ts: 5 }];
/** No browser can start at this path: an arm that launches one fails. */
const NO_BROWSER = { CHROME_PATH: '/nonexistent/chrome', PUPPETEER_EXECUTABLE_PATH: '/nonexistent/chrome' };

async function studioLattice(dir, { source = DECK, packages = [] } = {}) {
  const file = path.join(dir, 'in.lattice');
  const zip = await reopenable.buildLatticeZip(JSZip, { source, title: 'Studio title', comments: COMMENTS, packages, media: { index: JSON.stringify([ROW]), files: { 'media/pic.jpg': new Uint8Array(PHOTO) } } });
  fs.writeFileSync(file, zip);
  return file;
}
/** The `.lattice` a PDF carries as its `deck.lattice` attachment, opened. */
async function attachedLattice(pdfFile) {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, decodePDFRawStream } = require('pdf-lib');
  const doc = await PDFDocument.load(fs.readFileSync(pdfFile));
  const names = doc.catalog.lookup(PDFName.of('Names'), PDFDict).lookup(PDFName.of('EmbeddedFiles'), PDFDict).lookup(PDFName.of('Names'), PDFArray);
  const spec = names.lookup(1, PDFDict);
  const stream = spec.lookup(PDFName.of('EF'), PDFDict).lookup(PDFName.of('F'), PDFRawStream);
  return JSZip.loadAsync(decodePDFRawStream(stream).decode());
}

for (const [label, bin] of CLIS) {
  const cli = (args, home, env = {}) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8', timeout: TIMEOUT, env: { ...process.env, LATTICE_HOME: home, ...env } });

  describe(`the CLI writes a .lattice (${label})`, () => {
    test('a .lattice in, a .lattice out: photo, title and comments pass through, and it renders again', { timeout: TIMEOUT }, async () => {
      const dir = tmp('pass');
      const home = tmp('home');
      const out = path.join(dir, 'out.lattice');
      const r = cli([await studioLattice(dir), out], home, NO_BROWSER);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Lattice project: .*out\.lattice \(1 photo\)/);
      const zip = await JSZip.loadAsync(fs.readFileSync(out));
      assert.equal(await zip.file('deck.md').async('string'), DECK);
      assert.deepEqual(Buffer.from(await zip.file('media/pic.jpg').async('uint8array')), PHOTO, 'the photo is the bytes the input carried');
      const rows = JSON.parse(await zip.file('media.json').async('string'));
      assert.deepEqual(rows.map((x) => [x.name, x.file, x.caption]), [['pic', 'pic.jpg', 'A gradient']], 'the row keeps what the Studio wrote');
      const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
      assert.equal(manifest.title, 'Studio title', "the input's title");
      assert.deepEqual(manifest.comments, COMMENTS, "the input's review comments");
      const pdf = path.join(dir, 'again.pdf');
      const again = cli([out, pdf], home);
      assert.equal(again.status, 0, again.stderr);
      assert.ok(fs.readFileSync(pdf).includes(PHOTO), 'the written .lattice renders with its photo');
      assert.deepEqual(fs.readdirSync(home), [], 'nothing is written to the user home');
    });

    test('a .lattice copy loses no package: one the deck does not use, and a finish, come back byte for byte', { timeout: TIMEOUT }, async () => {
      const dir = tmp('keep');
      const spare = { 'probe-spare.manifest.json': JSON.stringify({ name: 'probe-spare', type: 'component', format: 1 }), 'probe-spare.styles.css': 'section.probe-spare { outline: 1px solid var(--accent); } /* é → ✓ */\n', 'probe-spare.gallery.md': '<!-- @meta{class=probe-spare} -->\n\n## Spare\n' };
      const finish = { 'probe-finish.manifest.json': JSON.stringify({ name: 'probe-finish', type: 'finish', format: 1 }), 'probe-finish.recipe.json': JSON.stringify({ layers: [{ kind: 'grain', amount: 0.3 }] }, null, 2) };
      const input = await studioLattice(dir, { packages: [{ type: 'component', name: 'probe-spare', files: spare }, { type: 'finish', name: 'probe-finish', files: finish }] });
      const out = path.join(dir, 'out.lattice');
      const r = cli([input, out], tmp('home'), NO_BROWSER);
      assert.equal(r.status, 0, r.stderr);
      const [a, b] = await Promise.all([JSZip.loadAsync(fs.readFileSync(input)), JSZip.loadAsync(fs.readFileSync(out))]);
      const pkgs = (z) => Object.keys(z.files).filter((p) => p.startsWith('packages/') && !z.files[p].dir).sort();
      assert.deepEqual(pkgs(b), pkgs(a), 'the same package files');
      assert.equal(pkgs(a).length, 5);
      for (const p of pkgs(a)) assert.deepEqual(Buffer.from(await b.file(p).async('uint8array')), Buffer.from(await a.file(p).async('uint8array')), `${p} is byte-identical`);
    });

    test('--strip-notes and --strip-say scrub a .lattice copy, and its review comments stay out', { timeout: TIMEOUT }, async () => {
      const dir = tmp('strip');
      const source = '---\npalette: indaco\n---\n\n## A slide\n\nBody text.\n\n<!-- @note{Private note 51f0} -->\n\n<!-- my own comment 3e1b -->\n\n<!-- @say{private narration 7c2a} -->\n';
      const input = await studioLattice(dir, { source });
      const out = path.join(dir, 'out.lattice');
      const r = cli([input, out, '--strip-notes', '--strip-say'], tmp('home'), NO_BROWSER);
      assert.equal(r.status, 0, r.stderr);
      const zip = await JSZip.loadAsync(fs.readFileSync(out));
      const deck = await zip.file('deck.md').async('string');
      assert.notEqual(deck, source, 'a stripped copy is not the input byte for byte');
      assert.ok(!deck.includes('Private note 51f0') && !deck.includes('my own comment 3e1b') && !deck.includes('private narration 7c2a'), deck);
      assert.match(deck, /## A slide\n\nBody text\./, 'the slides stay');
      assert.deepEqual(JSON.parse(await zip.file('manifest.json').async('string')).comments, [], 'no review comments under a strip');
    });

    test('a .lattice output makes its folder, and says when -p themes it but the deck re-opens in another', { timeout: TIMEOUT }, async () => {
      const dir = tmp('nested');
      fs.writeFileSync(path.join(dir, 'deck.md'), '# No theme named\n');
      const out = path.join(dir, 'new', 'sub', 'deck.lattice');
      const r = cli([path.join(dir, 'deck.md'), out, '-p', 'indaco'], tmp('home'), NO_BROWSER);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(fs.existsSync(out), 'written into a folder that did not exist');
      assert.match(r.stderr, /\.lattice: -p indaco does not change the deck this \.lattice carries, which re-opens in the default palette, cuoio/);
    });

    test('a .lattice output carries a deck whose size this CLI does not know, and says nothing about a browser', { timeout: TIMEOUT }, async () => {
      const dir = tmp('size');
      const deck = '---\nsize: 32:9\npalette: indaco\n---\n\n## Wide\n';
      fs.writeFileSync(path.join(dir, 'deck.md'), deck);
      const out = path.join(dir, 'deck.lattice');
      const r = cli([path.join(dir, 'deck.md'), out], tmp('home'), NO_BROWSER);
      assert.equal(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stderr, /unknown size|No Chrome binary/);
      const zip = await JSZip.loadAsync(fs.readFileSync(out));
      assert.equal(await zip.file('deck.md').async('string'), deck, 'the deck rides as written');
    });

    test('a .lattice output starts no browser and runs no package code: an unapproved code package is carried', { timeout: TIMEOUT }, async () => {
      const dir = tmp('nocode');
      const code = { 'ticker.manifest.json': JSON.stringify({ name: 'ticker', type: 'component', format: 1, facts: 1 }), 'ticker.styles.css': 'section.ticker h2 { color: red; }\n', 'ticker.gallery.md': '<!-- @meta{class=ticker} -->\n\n## T\n', 'ticker.transform.js': 'function t(s) { return s.html; }\nexport { t as default };\n' };
      const input = await studioLattice(dir, { source: '---\npalette: indaco\n---\n\n<!-- @meta{class=ticker} -->\n\n## Ticker\n', packages: [{ type: 'component', name: 'ticker', files: code }] });
      const out = path.join(dir, 'out.lattice');
      const r = cli([input, out], tmp('home'), NO_BROWSER);
      assert.equal(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stderr, /not approved|Browser was not found/);
      const zip = await JSZip.loadAsync(fs.readFileSync(out));
      assert.equal(await zip.file('packages/component/ticker/ticker.transform.js').async('string'), code['ticker.transform.js'], 'the code rides as its file');
    });

    test('a .md carries the installed finishes it uses, by front matter and by slide class, and no other (LATTICE-FILE-1.0 §4)', { timeout: TIMEOUT }, async () => {
      const dir = tmp('finish');
      const home = tmp('home');
      const install = (name) => {
        const d = path.join(home, 'packages', 'finish', name);
        fs.mkdirSync(d, { recursive: true });
        fs.writeFileSync(path.join(d, `${name}.manifest.json`), JSON.stringify({ name, type: 'finish', format: 1 }));
        fs.writeFileSync(path.join(d, `${name}.recipe.json`), JSON.stringify({ layers: [{ kind: 'grain', amount: 0.3 }] }));
      };
      for (const n of ['probe-deck', 'probe-slide', 'probe-unused']) install(n);
      fs.writeFileSync(path.join(dir, 'deck.md'), '---\nfinish: probe-deck\n---\n\n## One\n\n<!-- @meta{class=finish-probe-slide} -->\n\n## Two\n');
      const out = path.join(dir, 'deck.lattice');
      const r = cli([path.join(dir, 'deck.md'), out], home, NO_BROWSER);
      assert.equal(r.status, 0, r.stderr);
      const zip = await JSZip.loadAsync(fs.readFileSync(out));
      const finishes = Object.keys(zip.files).filter((p) => p.startsWith('packages/finish/') && !zip.files[p].dir).sort();
      assert.deepEqual(finishes, [
        'packages/finish/probe-deck/probe-deck.manifest.json',
        'packages/finish/probe-deck/probe-deck.recipe.json',
        'packages/finish/probe-slide/probe-slide.manifest.json',
        'packages/finish/probe-slide/probe-slide.recipe.json',
      ]);
    });

    test('a .md with assets/: photos go cleaned as the Studio keeps an original, a refused one is named, the theme travels', { timeout: TIMEOUT }, async () => {
      const dir = tmp('md');
      const home = tmp('home');
      const theme = path.join(home, 'packages', 'palette', 'probe-brand');
      fs.mkdirSync(theme, { recursive: true });
      fs.writeFileSync(path.join(theme, 'probe-brand.manifest.json'), JSON.stringify({ name: 'probe-brand', type: 'palette', format: 1, label: 'probe-brand' }));
      fs.writeFileSync(path.join(theme, 'probe-brand.css'), "/* @theme probe-brand */\n@import 'lattice';\n:root { --accent: #2d4ed8; }\n");
      fs.mkdirSync(path.join(dir, 'assets'));
      fs.copyFileSync(path.join(FIXTURES, 'gps.jpg'), path.join(dir, 'assets', 'gps.jpg'));
      fs.copyFileSync(path.join(FIXTURES, 'text.png'), path.join(dir, 'assets', 'note.png'));
      fs.copyFileSync(path.join(FIXTURES, 'garbage.jpg'), path.join(dir, 'assets', 'junk.jpg'));
      fs.writeFileSync(path.join(dir, 'deck.md'), '---\npalette: probe-brand\n---\n\n## Photos\n\n![](asset:gps)\n\n![](asset:note)\n\n![](asset:junk)\n');
      const out = path.join(dir, 'deck.lattice');
      const r = cli([path.join(dir, 'deck.md'), out], home, NO_BROWSER);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Lattice project: .*deck\.lattice \(2 photos\)/);
      assert.match(r.stderr, /the photo junk is left out of the \.lattice: it does not read as a whole JPEG file, so its metadata cannot be removed/);
      const zip = await JSZip.loadAsync(fs.readFileSync(out));
      const jpeg = Buffer.from(await zip.file('media/gps.jpg').async('uint8array'));
      assert.ok(fs.readFileSync(path.join(FIXTURES, 'gps.jpg')).includes('ProbeCam'), 'the fixture carries camera data');
      assert.deepEqual(exifTags(fs.readFileSync(path.join(FIXTURES, 'gps.jpg'))).includes(0x8825), true, 'the fixture carries a GPS block');
      assert.deepEqual(exifTags(jpeg), [0x0112], 'only the orientation survives: no GPS block, no camera name');
      assert.equal(require('@laticent/lastra').readImage(new Uint8Array(jpeg)).orientation, 6, 'the orientation is kept');
      const png = Buffer.from(await zip.file('media/note.png').async('uint8array'));
      assert.ok(fs.readFileSync(path.join(FIXTURES, 'text.png')).includes('secret-place'), 'the fixture carries a text chunk');
      assert.ok(!png.includes('secret-place') && !png.includes('tEXt'), 'the text chunk is gone');
      assert.equal(zip.file('media/junk.jpg'), null, 'the refused file is not carried');
      const rows = JSON.parse(await zip.file('media.json').async('string'));
      assert.deepEqual(rows.map((x) => [x.name, x.mime, x.bytes, x.width, x.height, x.original, x.sourceName, x.file]), [
        // Orientation 6 is a quarter turn: the row holds the DISPLAY size, as the Studio records it.
        ['gps', 'image/jpeg', jpeg.length, 40, 64, true, 'gps.jpg', 'gps.jpg'],
        ['note', 'image/png', png.length, 32, 20, true, 'note.png', 'note.png'],
      ], "the Library's row for a photo kept as it was added");
      assert.ok(zip.file('packages/palette/probe-brand/probe-brand.css'), 'the installed palette travels');
      // The round trip: on a machine with an EMPTY store, the file renders with the theme it carries.
      const html = path.join(dir, 'elsewhere.html');
      const elsewhere = cli([out, html], tmp('empty-home'));
      assert.equal(elsewhere.status, 0, elsewhere.stderr);
      assert.match(fs.readFileSync(html, 'utf8'), /--accent:\s*#2d4ed8/i);
    });

    test('a photo the deck names only in an image plugin span (`@image{asset:…}`) is carried, written and read back', { timeout: TIMEOUT }, async () => {
      // The writer used to read the deck's photo names with assetRefs, which skips inline code, and `@image{…}` is
      // written in inline code: the photo was silently left out of the .lattice. The Studio counts any asset: name
      // (media-urls.ts assetNamesIn), and so does the CLI now, writing and reading.
      const dir = tmp('plugin-span');
      const home = tmp('home');
      fs.mkdirSync(path.join(dir, 'assets'));
      fs.writeFileSync(path.join(dir, 'assets', 'pic.jpg'), PHOTO);
      fs.writeFileSync(path.join(dir, 'deck.md'), '---\npalette: indaco\n---\n\n## A photo\n\n`@image{asset:pic, title="A gradient", sm}`\n');
      const out = path.join(dir, 'deck.lattice');
      const r = cli([path.join(dir, 'deck.md'), out], home, NO_BROWSER);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /\(1 photo/);
      const zip = await JSZip.loadAsync(fs.readFileSync(out));
      assert.ok(zip.file('media/pic.jpg'), 'the photo is in the file');
      // Read back: a .lattice to .lattice copy unpacks the file and carries the photos its deck names.
      const copy = path.join(dir, 'copy.lattice');
      const c = cli([out, copy], home, NO_BROWSER);
      assert.equal(c.status, 0, c.stderr);
      const back = await JSZip.loadAsync(fs.readFileSync(copy));
      assert.ok(back.file('media/pic.jpg'), 'the copy keeps the photo');
    });

    test('a deck with no title: names it by the first SHOWN slide, as every export does (deck facts note §8 Q1)', { timeout: TIMEOUT }, async () => {
      const dir = tmp('title');
      const home = tmp('home');
      fs.writeFileSync(path.join(dir, 'deck.md'), '<!-- @meta{hide} -->\n\n# Draft cover\n\n---\n\n# Shown cover\n\nwords\n');
      const out = path.join(dir, 'deck.lattice');
      const r = cli([path.join(dir, 'deck.md'), out], home, NO_BROWSER);
      assert.equal(r.status, 0, r.stderr);
      const manifest = JSON.parse(await (await JSZip.loadAsync(fs.readFileSync(out))).file('manifest.json').async('string'));
      assert.equal(manifest.title, 'Shown cover', 'a hidden slide names nothing');
    });

    test("a link in assets/ that points outside the deck's folder is not packed, and is named", { timeout: TIMEOUT }, async () => {
      const dir = tmp('link');
      const outside = tmp('outside');
      fs.copyFileSync(path.join(FIXTURES, 'gps.jpg'), path.join(outside, 'private-home.jpg'));
      fs.mkdirSync(path.join(dir, 'deck', 'assets'), { recursive: true });
      fs.symlinkSync(path.join(outside, 'private-home.jpg'), path.join(dir, 'deck', 'assets', 'logo.jpg'));
      fs.writeFileSync(path.join(dir, 'deck', 'deck.md'), '---\npalette: indaco\n---\n\n## Logo\n\n![](asset:logo)\n');
      const out = path.join(dir, 'deck.lattice');
      const r = cli([path.join(dir, 'deck', 'deck.md'), out], tmp('home'), NO_BROWSER);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /the photo logo is left out of the \.lattice: it points outside the deck's folder \(a link\), so it is not read/);
      const zip = await JSZip.loadAsync(fs.readFileSync(out));
      assert.equal(zip.file('media/logo.jpg'), null, 'the linked file is not carried');
      assert.equal(zip.file('media.json'), null);
    });

    test('a hand-built .lattice carrying a camera original is cleaned on the way out; a Studio-clean photo comes out byte for byte', { timeout: TIMEOUT }, async () => {
      const dir = tmp('raw-in');
      const raw = fs.readFileSync(path.join(FIXTURES, 'gps.jpg'));
      const clean = Buffer.from(require('@laticent/lastra').cleanJpeg(new Uint8Array(raw)));
      const row = (name, bytes) => ({ name, kind: 'image', scope: 'library', mime: 'image/jpeg', bytes: bytes.length, width: 40, height: 64, sourceName: `${name}.jpg`, original: true, addedAt: 0, file: `${name}.jpg` });
      const input = path.join(dir, 'in.lattice');
      fs.writeFileSync(input, await reopenable.buildLatticeZip(JSZip, { source: '---\npalette: indaco\n---\n\n## Two\n\n![](asset:raw)\n\n![](asset:clean)\n', title: 'T', media: { index: JSON.stringify([row('raw', raw), row('clean', clean)]), files: { 'media/raw.jpg': new Uint8Array(raw), 'media/clean.jpg': new Uint8Array(clean) } } }));
      const out = path.join(dir, 'out.lattice');
      const r = cli([input, out], tmp('home'), NO_BROWSER);
      assert.equal(r.status, 0, r.stderr);
      const zip = await JSZip.loadAsync(fs.readFileSync(out));
      const rawOut = Buffer.from(await zip.file('media/raw.jpg').async('uint8array'));
      assert.deepEqual(exifTags(raw).includes(0x8825), true, 'the input carries a GPS block');
      assert.deepEqual(exifTags(rawOut), [0x0112], 'the copy carries it without');
      assert.deepEqual(Buffer.from(await zip.file('media/clean.jpg').async('uint8array')), clean, 'a photo that was already clean is unchanged');
      const rows = JSON.parse(await zip.file('media.json').async('string'));
      assert.equal(rows.find((x) => x.name === 'raw').bytes, rawOut.length, 'the row says the size of what is carried');
      // And a render of the same file embeds the cleaned photo, not the camera's.
      const pdf = path.join(dir, 'raw.pdf');
      const rendered = cli([input, pdf], tmp('home'));
      assert.equal(rendered.status, 0, rendered.stderr);
      assert.ok(!fs.readFileSync(pdf).includes('ProbeCam'), 'the camera name does not reach the PDF');
    });

    test('--reopenable carries a cleaned assets/ photo inside the PDF', { timeout: TIMEOUT }, async () => {
      const dir = tmp('reopen-md');
      fs.mkdirSync(path.join(dir, 'assets'));
      fs.copyFileSync(path.join(FIXTURES, 'gps.jpg'), path.join(dir, 'assets', 'gps.jpg'));
      fs.writeFileSync(path.join(dir, 'deck.md'), '---\npalette: indaco\n---\n\n## A photo\n\n![](asset:gps)\n');
      const pdf = path.join(dir, 'deck.pdf');
      const r = cli([path.join(dir, 'deck.md'), pdf, '--reopenable'], tmp('home'));
      assert.equal(r.status, 0, r.stderr);
      const zip = await attachedLattice(pdf);
      const jpeg = Buffer.from(await zip.file('media/gps.jpg').async('uint8array'));
      assert.deepEqual(exifTags(jpeg), [0x0112], 'the re-openable copy carries the photo without its GPS block');
    });

    test('--reopenable carries the installed finishes the deck uses, inside the PDF, and no other (LATTICE-FILE-1.0 §4)', { timeout: TIMEOUT }, async () => {
      const dir = tmp('reopen-finish');
      const home = tmp('home');
      for (const name of ['probe-deck', 'probe-slide', 'probe-unused']) {
        const d = path.join(home, 'packages', 'finish', name);
        fs.mkdirSync(d, { recursive: true });
        fs.writeFileSync(path.join(d, `${name}.manifest.json`), JSON.stringify({ name, type: 'finish', format: 1 }));
        fs.writeFileSync(path.join(d, `${name}.recipe.json`), JSON.stringify({ layers: [{ kind: 'grain', amount: 0.3 }] }));
      }
      fs.writeFileSync(path.join(dir, 'deck.md'), '---\nfinish: probe-deck\n---\n\n## One\n\n<!-- @meta{class=finish-probe-slide} -->\n\n## Two\n');
      const pdf = path.join(dir, 'deck.pdf');
      const r = cli([path.join(dir, 'deck.md'), pdf, '--reopenable'], home);
      assert.equal(r.status, 0, r.stderr);
      const zip = await attachedLattice(pdf);
      const finishes = Object.keys(zip.files).filter((p) => p.startsWith('packages/finish/') && !zip.files[p].dir).sort();
      assert.deepEqual(finishes, [
        'packages/finish/probe-deck/probe-deck.manifest.json',
        'packages/finish/probe-deck/probe-deck.recipe.json',
        'packages/finish/probe-slide/probe-slide.manifest.json',
        'packages/finish/probe-slide/probe-slide.recipe.json',
      ]);
    });

    test('--reopenable carries the photos a .lattice input carried, inside the PDF', { timeout: TIMEOUT }, async () => {
      const dir = tmp('reopen');
      const pdf = path.join(dir, 'deck.pdf');
      const r = cli([await studioLattice(dir), pdf, '--reopenable'], tmp('home'));
      assert.equal(r.status, 0, r.stderr);
      const zip = await attachedLattice(pdf);
      assert.deepEqual(Buffer.from(await zip.file('media/pic.jpg').async('uint8array')), PHOTO, 'the re-openable PDF carries the photo');
      assert.ok(zip.file('media.json'));
    });
  });
}
