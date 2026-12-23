/**
 * Integration: every export of a deck shows its photos, decoded, even when the photos are big and cold.
 *
 * No other test read an exported photo's pixels back. This renders three big, cold, distinctly tinted photos (one a
 * slide, written fresh to disk so no cache holds them) to PNG, to the composed PDF and to Chrome's own print, and
 * reads the photo's pixels back from each page.
 *
 * What holds it, measured while writing this (#3644, the decoding slice): the export never reads the page's decoded
 * picture. The PNG and the composed PDF are painted by the camera from bytes Node reads itself (lib/export/cli-camera.js
 * `__latticeCameraRead`), and Chrome's printer decodes a picture synchronously. Removing the CLI's `img.decode()` wait
 * (lattice.js `settleDeferredMedia`), then also navigating on `domcontentloaded` instead of `load`, then also marking
 * every picture `loading="lazy"` or `decoding="async"`, left every page here correct. So this test pins the outcome,
 * not one wait: whatever changes underneath, a photo that is not drawn fails it.
 *
 * FALSIFIABLE: the same reader over a deck whose photo is truncated (the file a browser starts and cannot finish
 * decoding) reads the slide's paper, not the tint, and `photoShows` says so. That arm runs below, so the check is shown
 * to bite on every run rather than once on a branch. Needs Chromium and poppler (pdftoppm).
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');
const { PNG } = require('pngjs');

const ROOT = path.join(__dirname, '..', '..', '..');
const EMULATOR = path.join(ROOT, 'lattice.js');
// Distinct, saturated tints: a slide's paper (cream in Cuoio light) is far from all three.
const TINTS = [
  [220, 40, 40],
  [40, 200, 60],
  [40, 70, 230],
];
// The photo is noise over its tint (+0..39 per channel), so its mean sits about 20 above the tint. A frame without the
// photo reads the paper, 100+ away on at least one channel.
const TOLERANCE = 30;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-cold-photos-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** A 3200 x 2000 PNG of seeded noise over a tint: big enough that decoding it takes real time, and not compressible. */
function bigPhoto(file, [r, g, b], seed) {
  const W = 3200;
  const H = 2000;
  const png = new PNG({ width: W, height: H });
  let s = seed >>> 0 || 1;
  for (let p = 0; p < W * H * 4; p += 4) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const n = s % 40;
    png.data[p] = Math.min(255, r + n);
    png.data[p + 1] = Math.min(255, g + n);
    png.data[p + 2] = Math.min(255, b + n);
    png.data[p + 3] = 255;
  }
  fs.writeFileSync(file, PNG.sync.write(png, { deflateLevel: 1 }));
}

function deckOf(dir, names) {
  const md = `---\npalette: cuoio\ncolor-mode: light\n---\n\n${names.map((n, i) => `## Photo ${i + 1}\n\n![Photo ${i + 1}](${n})`).join('\n\n---\n\n')}\n`;
  const file = path.join(dir, 'deck.md');
  fs.writeFileSync(file, md);
  return file;
}

function render(deck, out, extra = []) {
  const r = spawnSync(process.execPath, [EMULATOR, deck, out, '--quiet', ...extra], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}

/** One PNG per page of a PDF, at 72 dpi. */
function pagesOf(pdf) {
  const base = pdf.replace(/\.pdf$/, '-pg');
  const r = spawnSync('pdftoppm', ['-png', '-r', '72', pdf, base], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const dir = path.dirname(pdf);
  const stem = path.basename(base);
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(`${stem}-`) && f.endsWith('.png'))
    .sort()
    .map((f) => path.join(dir, f));
}

/** The mean color of the band the photo fills: under the title, across the left half of the slide. */
function photoBand(file) {
  const im = PNG.sync.read(fs.readFileSync(file));
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = Math.round(im.height * 0.45); y < im.height * 0.75; y += 2) {
    for (let x = Math.round(im.width * 0.1); x < im.width * 0.5; x += 2) {
      const p = (y * im.width + x) * 4;
      sum[0] += im.data[p];
      sum[1] += im.data[p + 1];
      sum[2] += im.data[p + 2];
      n++;
    }
  }
  return sum.map((v) => Math.round(v / n));
}

/** Whether a page shows the photo of this tint: every channel within TOLERANCE of the noise's mean. */
function photoShows(file, tint) {
  const band = photoBand(file);
  return { ok: band.every((v, i) => Math.abs(v - Math.min(255, tint[i] + 20)) <= TOLERANCE), band };
}

let deck;
before(() => {
  const names = TINTS.map((t, i) => {
    const name = `big-${i}.png`;
    bigPhoto(path.join(tmp, name), t, i + 1);
    return name;
  });
  deck = deckOf(tmp, names);
});

for (const [label, ext, extra] of [
  ['PNG image set', 'png', []],
  ['composed PDF (the default)', 'pdf', []],
  ["Chrome's own print (--chrome-pdf)", 'pdf', ['--chrome-pdf']],
]) {
  test(`a cold ${label} shows every photo, decoded`, () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'out-'));
    const out = path.join(dir, `deck.${ext}`);
    render(deck, out, extra);
    const pages = ext === 'pdf' ? pagesOf(out) : TINTS.map((_, i) => path.join(dir, `deck.${String(i + 1).padStart(3, '0')}.png`));
    assert.equal(pages.length, TINTS.length);
    pages.forEach((page, i) => {
      const { ok, band } = photoShows(page, TINTS[i]);
      assert.ok(ok, `${label} slide ${i + 1}: the photo band reads rgb(${band}), not the photo's tint`);
    });
  });
}

test('FALSIFIABLE: a photo the browser cannot finish decoding reads as missing', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'broken-'));
  const whole = fs.readFileSync(path.join(tmp, 'big-0.png'));
  // A third of the file: the header parses, the pixels never arrive.
  fs.writeFileSync(path.join(dir, 'cut.png'), whole.subarray(0, Math.floor(whole.length / 3)));
  const out = path.join(dir, 'deck.png');
  render(deckOf(dir, ['cut.png']), out);
  const { ok, band } = photoShows(path.join(dir, 'deck.001.png'), TINTS[0]);
  assert.equal(ok, false, `the reader must see a missing photo, but read rgb(${band}) as the tint`);
});
