/**
 * Integration: in a CLI PDF, a picture callout's leader paints over a gallery's mat, as it does on screen.
 *
 * The shared writer draws HTML borders after every SVG shape, and its hit test cannot see the callout overlay
 * (`pointer-events: none`), so the mat (the gallery panel's border) was drawn over the leaders that cross it and they
 * vanished there. read-slide.mjs `borderCovered` now keeps a border that the overlay's shapes reach in the photo, under
 * them, and does so for that overlay alone (`.picture-callouts-art`): any other SVG keeps the hit test's answer.
 *
 * FALSIFIABLE: the same gallery slide with no callout draws its mat as a vector (no `border-covered`), and the
 * checker's probe, an SVG stacked UNDER a bordered box (`z-index: -1`), leaves that border a vector too. Needs Chromium
 * and poppler.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawnSync, execFileSync } = require('child_process');
const puppeteer = require('puppeteer');

const ROOT = path.join(__dirname, '..', '..', '..');
const CLI = path.join(ROOT, 'lattice.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-leader-mat-'));
fs.copyFileSync(path.join(ROOT, 'examples', 'media', 'studio-craft.png'), path.join(dir, 'studio.png'));

const slide = (callout) =>
  ['<!-- @meta{image, class=gallery} -->', '', '## The Studio', '', '![The Lattice Studio](studio.png)', '', callout ? `\`${callout}\`` : '', ''].join('\n');
// A control on the picture's top edge: its leader leaves up through the mat and runs round to the lane.
const WITH = ['---', 'palette: indaco', '---', '', slide('@callout{[{Present, x=79-87, y=0.3-5.7}], mark=box}')].join('\n');
const WITHOUT = ['---', 'palette: indaco', '---', '', slide(null)].join('\n');
const PROBE = ['---', 'palette: indaco', '---', '', '## Probe', '',
  '<div style="position:relative;height:130px">',
  '<div style="height:80px;border:6px solid #333"></div>',
  '<svg width="200" height="40" style="position:absolute;left:0;top:70px;z-index:-1"><rect x="0" y="0" width="200" height="40" fill="#c33"/></svg>',
  '</div>', ''].join('\n');

function render(name, md, out) {
  const file = path.join(dir, `${name}.md`);
  fs.writeFileSync(file, md);
  const report = path.join(dir, `${name}.json`);
  const r = spawnSync(process.execPath, [CLI, file, '-o', path.join(dir, `${name}.${out}`), '--quiet'], {
    cwd: ROOT, encoding: 'utf8', timeout: 180000, env: { ...process.env, LATTICE_PDF_REPORT: report },
  });
  assert.equal(r.status, 0, r.stderr);
  return out === 'pdf' ? JSON.parse(fs.readFileSync(report, 'utf8')).refusedShapes || {} : null;
}

function readPnm(file) {
  const buf = fs.readFileSync(file);
  const head = buf.toString('latin1', 0, 64).match(/^P([56])\s+(\d+)\s+(\d+)\s+(\d+)\s/);
  return { w: Number(head[2]), h: Number(head[3]), ch: head[1] === '6' ? 3 : 1, px: buf.subarray(head[0].length) };
}

let band; // the leader's level run across the mat, in the slide's CSS pixels
let mat; // the mat's own ink at a point beside the run
before(async () => {
  render('with-html', WITH, 'html');
  const browser = await puppeteer.launch({ headless: 'new', executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    await page.goto(`file://${path.join(dir, 'with-html.html')}`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('ol.picture-callouts[data-placed]'));
    ({ band, mat } = await page.evaluate(() => {
      const section = document.querySelector('ol.picture-callouts').closest('section');
      const s = section.getBoundingClientRect();
      const k = s.width / section.offsetWidth;
      const panel = section.querySelector(':scope > .lattice-bg').getBoundingClientRect();
      const top = parseFloat(getComputedStyle(section.querySelector(':scope > .lattice-bg')).borderTopWidth) * k;
      const d = section.querySelector('.picture-callouts-art .cartiglio-leader').getAttribute('d');
      const pts = d.slice(1).split('L').map((p) => p.split(' ').map(Number));
      // The level segment above the picture, inside the mat's top band.
      const seg = pts.slice(1).map((p, i) => [pts[i], p]).find(([a, b]) => Math.abs(a[1] - b[1]) < 0.5 && (a[1] * k + s.top) < panel.top + top);
      return {
        band: seg && { x0: Math.min(seg[0][0], seg[1][0]), x1: Math.max(seg[0][0], seg[1][0]), y: seg[0][1], w: section.offsetWidth },
        mat: { x: (panel.left - s.left) / k + 40, y: (panel.top - s.top) / k + top / k / 2, w: section.offsetWidth },
      };
    }));
  } finally {
    await browser.close();
  }
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('pdf-callout-leader-mat', () => {
  test('the leader crosses the mat on screen, so the case is real', () => {
    assert.ok(band, 'no level run of the leader inside the mat');
    assert.ok(band.x1 - band.x0 > 20, `run ${JSON.stringify(band)}`);
  });

  test('in the PDF the leader paints over the mat, and the mat it crosses stays under it', () => {
    const refused = render('with', WITH, 'pdf');
    assert.ok((refused['border-covered'] || 0) >= 1, JSON.stringify(refused));
    execFileSync('pdftoppm', ['-gray', '-r', '96', '-f', '1', '-l', '1', path.join(dir, 'with.pdf'), path.join(dir, 'p')]);
    const img = readPnm(path.join(dir, fs.readdirSync(dir).find((f) => /^p-0*1\.pgm$/.test(f))));
    const s = img.w / band.w;
    const lum = (x, y) => img.px[Math.round(y * s) * img.w + Math.round(x * s)];
    const matInk = lum(mat.x, mat.y);
    // Along the run's middle half, the page carries the leader's ink, not the mat's.
    let inked = 0;
    let n = 0;
    for (let x = band.x0 + (band.x1 - band.x0) / 4; x <= band.x1 - (band.x1 - band.x0) / 4; x += 2) {
      n++;
      if ([-1, 0, 1].some((dy) => Math.abs(lum(x, band.y + dy) - matInk) > 40)) inked++;
    }
    assert.ok(inked >= n * 0.8, `${inked} of ${n} points on the run carry ink over the mat (${matInk})`);
  });

  test('FALSIFIABLE: without a callout, and for an SVG stacked under a border, the border stays a vector', () => {
    assert.equal(render('without', WITHOUT, 'pdf')['border-covered'] || 0, 0);
    assert.equal(render('probe', PROBE, 'pdf')['border-covered'] || 0, 0);
  });
});
