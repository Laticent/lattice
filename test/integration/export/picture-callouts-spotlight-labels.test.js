/**
 * Integration: a spotlight never darkens a label (owner, 2026-12-12). The spotlight's dim is part of the callout
 * drawing, so the drawing must paint UNDER the labels: a chip outside every lit opening shows the same plate as one
 * inside an opening. FALSIFIABLE: with the drawing inserted after the labels (the first build), the dim covered the
 * outside chip and its plate read far darker than the lit one.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');
const puppeteer = require('puppeteer');
const { PNG } = require('pngjs');

const ROOT = path.join(__dirname, '..', '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-spot-labels-'));
const DECK = path.join(tmp, 'spot.md');
const OUT = path.join(tmp, 'spot.html');
let browser;
let page;

before(async () => {
  fs.writeFileSync(
    DECK,
    '---\ntheme: indaco\n---\n\n<!-- @meta{image, class=full-bleed} -->\n\n## Spotlight\n\n![A lake](sample:photo-wide.jpg)\n\n' +
      '`@callout{[{Lit, x=20-40, y=20-45, spotlight}, {Outside, x=62-80, y=58-80}], style=chip}`\n',
  );
  const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), DECK, OUT, '--quiet'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  browser = await puppeteer.launch({ headless: 'new', executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  await page.goto(`file://${OUT}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.querySelector('ol.picture-callouts[data-placed]'));
});

after(async () => {
  await browser?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** The mean [r, g, b] of a small square of a chip's plate, just inside its far end (past the words). */
async function plate(li) {
  const b = await li.boundingBox();
  const shot = await page.screenshot({ clip: { x: b.x + b.width - 10, y: b.y + b.height / 2 - 2, width: 4, height: 4 } });
  const png = PNG.sync.read(Buffer.from(shot));
  const sum = [0, 0, 0];
  for (let i = 0; i < png.data.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += png.data[i + c];
  return sum.map((v) => v / (png.data.length / 4));
}

test('the drawing paints under the labels, and a chip outside the spotlight is not darkened', async () => {
  const order = await page.evaluate(() => {
    const sec = document.querySelector('ol.picture-callouts').closest('section');
    const art = sec.querySelector(':scope > .picture-callouts-art');
    const list = sec.querySelector(':scope > ol.picture-callouts');
    return {
      placed: list.getAttribute('data-placed'),
      // An opening is a black shape in the slide-wide dim's mask, or a cut in the picture dim's path (one Z per subpath,
      // the first being the picture's box).
      holes: art.querySelectorAll('mask [fill="black"]').length || Math.max(0, ((art.querySelector('path.cartiglio-dim')?.getAttribute('d') || '').match(/Z/g) || []).length - 1),
      before: !!(art.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING),
    };
  });
  assert.equal(order.placed, 'chip');
  assert.equal(order.holes, 1, 'one spotlit callout, one lit opening');
  assert.ok(order.before, 'the drawing comes before the labels in the slide');
  const [lit, outside] = await page.$$('ol.picture-callouts > .picture-callout');
  const a = await plate(lit);
  const z = await plate(outside);
  const gap = Math.max(...a.map((v, i) => Math.abs(v - z[i])));
  assert.ok(gap < 12, `the outside chip's plate ${z.map(Math.round)} differs from the lit one's ${a.map(Math.round)} by ${gap.toFixed(1)}`);
});
