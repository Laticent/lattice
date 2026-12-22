// A slide a deck's CSS picks by its place lands on the authored slide in every export (lib/core/positional-css.mjs,
// lib/engine/positional.js; the plan on #4461, S1). Measured on main before the change: right in HTML only, never in
// PNG, and on the slide after once a slide was hidden. The real CLI, one deck, four formats; each page is read for the
// two marker colors in its top band. Needs Chromium and poppler (pdftoppm).
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const JSZip = require('jszip');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { PNG } = require('pngjs');
const { after, describe, test } = require('node:test');

const ROOT = path.join(__dirname, '..', '..', '..');
const EMULATOR = path.join(ROOT, 'lattice.js');

// Slide 2 is hidden. The front matter's rule picks the third slide as written ("Three", page 2 of the export); the
// in-slide rule picks the last ("Four", page 3). Red and blue headings, so a page says which rule reached it.
const DECK = `---
palette: indaco
style: "section:nth-of-type(3) h2 { color: rgb(220, 0, 0) !important; }"
---

<style>
section:last-of-type h2 { color: rgb(0, 0, 220) !important; }
</style>

## One

---

<!-- @meta{hide} -->

## Two

---

## Three

---

## Four
`;

/** 'red', 'blue' or '' for the top quarter of an RGB(A) image. */
function marker({ width, height, data, channels }) {
  let red = 0;
  let blue = 0;
  for (let y = 0; y < height / 4; y++) {
    for (let x = 0; x < width / 2; x++) {
      const i = (y * width + x) * channels;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      if (r > 180 && g < 70 && b < 70) red++;
      if (b > 180 && r < 70 && g < 70) blue++;
    }
  }
  return red > 20 ? 'red' : blue > 20 ? 'blue' : '';
}
const pngMarker = (buf) => {
  const p = PNG.sync.read(buf);
  return marker({ width: p.width, height: p.height, data: p.data, channels: 4 });
};

describe('positional CSS in every export', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-positional-'));
  const deck = path.join(dir, 'deck.md');
  fs.writeFileSync(deck, DECK);
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (out) => spawnSync(process.execPath, [EMULATOR, deck, path.join(dir, out), '--quiet'], { cwd: ROOT, encoding: 'utf8', timeout: 180000 });
  const WANT = ['', 'red', 'blue'];

  test('PNG: each slide alone still takes its rule', () => {
    const r = run('deck.png');
    assert.equal(r.status, 0, r.stderr);
    const pages = fs.readdirSync(dir).filter((f) => /^deck\.\d+\.png$/.test(f)).sort();
    assert.deepEqual(pages.map((f) => pngMarker(fs.readFileSync(path.join(dir, f)))), WANT);
  });

  test('PDF: the hidden slide does not move the rule onto the next slide', () => {
    const r = run('deck.pdf');
    assert.equal(r.status, 0, r.stderr);
    execFileSync('pdftoppm', ['-r', '24', '-png', path.join(dir, 'deck.pdf'), path.join(dir, 'pdf')]);
    const pages = fs.readdirSync(dir).filter((f) => /^pdf-\d+\.png$/.test(f)).sort();
    assert.deepEqual(pages.map((f) => pngMarker(fs.readFileSync(path.join(dir, f)))), WANT);
  });

  test('PowerPoint: each slide picture carries its rule', async () => {
    const r = run('deck.pptx');
    assert.equal(r.status, 0, r.stderr);
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(dir, 'deck.pptx')));
    const got = [];
    for (let k = 1; k <= 3; k++) {
      const rels = await zip.file(`ppt/slides/_rels/slide${k}.xml.rels`).async('string');
      const media = /Target="\.\.\/media\/([^"]+\.png)"/.exec(rels)[1];
      got.push(pngMarker(await zip.file(`ppt/media/${media}`).async('nodebuffer')));
    }
    assert.deepEqual(got, WANT);
  });

  test('HTML: the slides carry their place as a class, and the rules read it', () => {
    const r = run('deck.html');
    assert.equal(r.status, 0, r.stderr);
    const html = fs.readFileSync(path.join(dir, 'deck.html'), 'utf8');
    const sections = html.match(/<section\b[^>]*>/g).map((t) => (/\sclass="([^"]*)"/.exec(t)?.[1] ?? '').split(/\s+/).filter((c) => c.startsWith('lattice-pos-')).join(' '));
    assert.deepEqual(sections, ['', 'lattice-pos-n0p3', 'lattice-pos-l0p1']);
    assert.match(html, /section\.lattice-pos-n0p3 h2/);
    assert.match(html, /section\.lattice-pos-l0p1 h2/);
    assert.doesNotMatch(html, /nth-of-type\(3\)|last-of-type h2/);
  });
});
