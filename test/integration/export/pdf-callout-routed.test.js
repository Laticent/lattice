/**
 * Integration: a picture whose callout leaders the fixed templates tangle exports with the routed lines, in HTML and
 * in the PDF.
 *
 * Two frames level with each other on a gallery picture, both labelled in the right lane: the far one's template ran
 * level, straight through the near one's frame. The placer (lib/transformers/picture-callouts-place.js) draws the
 * templates first, sees the tangle, and asks Trama's router in a worker; the list reads `data-routing`, not
 * `data-placed`, until the answer is placed, and the CLI waits for it before any capture (lattice.js
 * awaitPictureRouting). So the export must carry the routed line: square runs, none through the near frame.
 *
 * FALSIFIABLE: the PDF is read in pixels, on a flat picture. Every point sampled along the routed line's runs off the
 * frames must carry ink, and the point on the template's level run midway between the frames must not: an export that
 * captured the stand-in lines fails both. Needs Chromium and poppler.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawnSync, execFileSync } = require('child_process');
const puppeteer = require('puppeteer');
const { PNG } = require('pngjs');

const ROOT = path.join(__dirname, '..', '..', '..');
const CLI = path.join(ROOT, 'lattice.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-callout-routed-'));
const FLAT = [255, 0, 255];
const DECK = [
  '---',
  'palette: indaco',
  '---',
  '',
  '<!-- @meta{image, class=gallery} -->',
  '',
  '## Two frames level with each other',
  '',
  '![A flat picture](flat.png)',
  '',
  '`@callout{[{Near, x=88.5-92.7, y=51.3-55.3}, {Far, x=71.8-75.9, y=51.4-55.4}], mark=box}`',
  '',
].join('\n');

function render(out) {
  const r = spawnSync(process.execPath, [CLI, path.join(dir, 'deck.md'), '-o', path.join(dir, `deck.${out}`), '--quiet'], { cwd: ROOT, encoding: 'utf8', timeout: 180000 });
  assert.equal(r.status, 0, r.stderr);
}

const pointsOf = (d) => d.slice(1).split('L').map((p) => p.split(' ').map(Number));
const segmentsOf = (pts) => pts.slice(1).map((p, i) => [pts[i], p]);

let drawn; // what the HTML export drew, in the slide's CSS pixels
before(async () => {
  const png = new PNG({ width: 1600, height: 900 });
  for (let i = 0; i < png.data.length; i += 4) png.data.set([...FLAT, 255], i);
  fs.writeFileSync(path.join(dir, 'flat.png'), PNG.sync.write(png));
  fs.writeFileSync(path.join(dir, 'deck.md'), DECK);
  render('html');
  const browser = await puppeteer.launch({ headless: 'new', executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    await page.goto(`file://${path.join(dir, 'deck.html')}`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('ol.picture-callouts[data-placed]'), { timeout: 15000 });
    drawn = await page.evaluate(() => {
      const section = document.querySelector('ol.picture-callouts').closest('section');
      const art = section.querySelector('.picture-callouts-art');
      const frames = [...art.querySelectorAll('rect.cartiglio-ink')].map((r) => ['x', 'y', 'width', 'height'].map((a) => Number(r.getAttribute(a))));
      // Each leader: its run over the picture (the ink path) and its run beside it (the plain hairline).
      const ink = [...art.querySelectorAll('path.cartiglio-ink.cartiglio-line')].map((p) => p.getAttribute('d'));
      const off = [...art.querySelectorAll('path.cartiglio-leader')].map((p) => p.getAttribute('d'));
      return { w: section.offsetWidth, frames, ink, off, routing: document.querySelectorAll('ol.picture-callouts[data-routing]').length };
    });
  } finally {
    await browser.close();
  }
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('pdf-callout-routed', () => {
  test('the HTML export draws the routed leaders: square runs, none through the other frame', () => {
    assert.equal(drawn.routing, 0);
    assert.equal(drawn.frames.length, 2);
    const lines = drawn.ink.map((d, i) => [...pointsOf(d), ...pointsOf(drawn.off[i]).slice(1)]);
    for (const pts of lines) {
      for (const [a, b] of segmentsOf(pts)) assert.ok(Math.abs(a[0] - b[0]) < 0.02 || Math.abs(a[1] - b[1]) < 0.02, `square: ${JSON.stringify(pts)}`);
      const [x0] = pts[0];
      // The line leaves its own frame: every other frame stays clear of it (a pixel in from its edge).
      for (const [fx, fy, fw, fh] of drawn.frames) {
        if (x0 >= fx - 3 && x0 <= fx + fw + 3) continue;
        for (const [a, b] of segmentsOf(pts)) {
          const hit = Math.max(a[0], b[0]) > fx + 1 && Math.min(a[0], b[0]) < fx + fw - 1 && Math.max(a[1], b[1]) > fy + 1 && Math.min(a[1], b[1]) < fy + fh - 1;
          assert.ok(!hit, `a leader runs through a frame: ${JSON.stringify(pts)}`);
        }
      }
    }
    // The far frame's leader turns: the template's would have run level.
    assert.ok(lines.some((pts) => pts.length > 2), JSON.stringify(lines));
  });

  test('the PDF carries the routed line, not the template it replaced', () => {
    render('pdf');
    execFileSync('pdftoppm', ['-r', '96', '-f', '1', '-l', '1', path.join(dir, 'deck.pdf'), path.join(dir, 'p')]);
    const file = path.join(dir, fs.readdirSync(dir).find((f) => /^p-0*1\.ppm$/.test(f)));
    const buf = fs.readFileSync(file);
    const head = buf.toString('latin1', 0, 64).match(/^P6\s+(\d+)\s+(\d+)\s+(\d+)\s/);
    const W = Number(head[1]);
    const px = buf.subarray(head[0].length);
    const s = W / drawn.w;
    const rgb = (x, y) => {
      const i = (Math.round(y * s) * W + Math.round(x * s)) * 3;
      return [px[i], px[i + 1], px[i + 2]];
    };
    const flatAt = (x, y) => [-1, 0, 1].every((d) => {
      const c = rgb(x, y + d);
      return Math.abs(c[0] - FLAT[0]) + Math.abs(c[1] - FLAT[1]) + Math.abs(c[2] - FLAT[2]) <= 30;
    }) && [-1, 0, 1].every((d) => {
      const c = rgb(x + d, y);
      return Math.abs(c[0] - FLAT[0]) + Math.abs(c[1] - FLAT[1]) + Math.abs(c[2] - FLAT[2]) <= 30;
    });
    const inFrame = (x, y) => drawn.frames.some(([fx, fy, fw, fh]) => x > fx - 4 && x < fx + fw + 4 && y > fy - 4 && y < fy + fh + 4);
    // Sample the routed line's runs over the picture, off the frames.
    let n = 0;
    let inked = 0;
    for (const d of drawn.ink) {
      for (const [a, b] of segmentsOf(pointsOf(d))) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let t = 4; t < len - 4; t += 3) {
          const x = a[0] + ((b[0] - a[0]) * t) / len;
          const y = a[1] + ((b[1] - a[1]) * t) / len;
          if (inFrame(x, y)) continue;
          n++;
          if (!flatAt(x, y)) inked++;
        }
      }
    }
    assert.ok(n > 10, `sampled ${n}`);
    assert.ok(inked >= n * 0.9, `${inked} of ${n} points on the routed line carry ink`);
    // The template's level run went from the far frame straight through the near one: midway between them, at the far
    // frame's middle height, the PDF shows the flat picture.
    const [far, near] = drawn.frames.slice().sort((p, q) => p[0] - q[0]);
    const mid = [(far[0] + far[2] + near[0]) / 2, far[1] + far[3] / 2];
    assert.ok(flatAt(mid[0], mid[1]), `ink at ${mid} where only the template ran`);
  });
});
