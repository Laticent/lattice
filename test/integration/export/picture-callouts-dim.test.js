/**
 * Integration: what a spotlight dims (owner, 2026-12-12: "we should have a parameter in callout so an author can choose
 * the look they want"). `dim=picture`, the default, darkens the photo alone, so the slide's ground and words keep their
 * strength; `dim=slide` darkens the whole slide. Read off a real export: the dim's box, and the slide's ground beside the
 * picture against the same deck with no spotlight. FALSIFIABLE: before `dim=`, the default dim was the section's size
 * and the ground beside a gallery picture read far darker than the unlit deck's.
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-spot-dim-'));
const deck = (callout) =>
  `---\npalette: indaco\n---\n\n<!-- @meta{image, class=gallery} -->\n\n## Two frames level with each other\n\n![A shore](sample:photo-square.jpg)\n\n\`${callout}\`\n`;
const DECKS = {
  unlit: '@callout{[{The figure, x=24-34, y=30-62}, {The moon, x=62-82, y=18-42}]}',
  picture: '@callout{[{The figure, x=24-34, y=30-62, spotlight}, {The moon, x=62-82, y=18-42}]}',
  slide: '@callout{[{The figure, x=24-34, y=30-62, spotlight}, {The moon, x=62-82, y=18-42}], dim=slide}',
  // A point spotlight in the picture's corner: its opening runs past the picture onto the mat.
  edge: '@callout{[{Corner, x=96, y=4, spotlight}, {The moon, x=62-82, y=18-42}]}',
  edgeUnlit: '@callout{[{Corner, x=96, y=4}, {The moon, x=62-82, y=18-42}]}',
};
let browser;
let page;

before(async () => {
  for (const [name, callout] of Object.entries(DECKS)) {
    fs.writeFileSync(path.join(tmp, `${name}.md`), deck(callout));
    const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), path.join(tmp, `${name}.md`), path.join(tmp, `${name}.html`), '--quiet'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  }
  browser = await puppeteer.launch({ headless: 'new', executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
});

after(async () => {
  await browser?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Open one export, placed, and read the dim's box, the picture's content box and the ground beside the picture. */
async function read(name) {
  await page.goto(`file://${path.join(tmp, `${name}.html`)}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.querySelector('ol.picture-callouts[data-placed]') && !document.querySelector('ol.picture-callouts[data-routing]'));
  const geo = await page.evaluate(() => {
    const sec = document.querySelector('section');
    const bg = sec.querySelector(':scope > .lattice-bg');
    const cs = getComputedStyle(bg);
    const o = bg.getBoundingClientRect();
    const n = (k) => parseFloat(cs[k]) || 0;
    const box = { x: o.left + n('borderLeftWidth') + n('paddingLeft'), y: o.top + n('borderTopWidth') + n('paddingTop') };
    box.w = o.right - n('borderRightWidth') - n('paddingRight') - box.x;
    box.h = o.bottom - n('borderBottomWidth') - n('paddingBottom') - box.y;
    // Where the dim shows: the mask's white rect, read from its attributes (a mask is never rendered, so it has no client
    // box). The overlay's viewBox is the section's own pixels.
    const art = sec.querySelector('.picture-callouts-art');
    const s = sec.getBoundingClientRect();
    const white = art?.querySelector('rect.cartiglio-dim') ? art.querySelector('mask rect[fill="white"]') : null;
    const k = s.width / (art?.querySelector('svg')?.viewBox.baseVal.width || s.width);
    const a = (el, n) => parseFloat(el.getAttribute(n)) || 0;
    const d = white ? { left: s.left + a(white, 'x') * k, top: s.top + a(white, 'y') * k, width: a(white, 'width') * k, height: a(white, 'height') * k } : null;
    return { box, dim: d ? { x: d.left, y: d.top, w: d.width, h: d.height } : null, slide: { x: s.left, y: s.top, w: s.width, h: s.height }, outer: { x: o.left, y: o.top, w: o.width, h: o.height } };
  });
  // The ground: a small square well left of the picture's mat, halfway down it.
  const g = { x: Math.round(geo.outer.x - 120), y: Math.round(geo.outer.y + geo.outer.h / 2) };
  const shot = await page.screenshot({ clip: { x: g.x, y: g.y, width: 6, height: 6 } });
  const png = PNG.sync.read(Buffer.from(shot));
  let sum = 0;
  for (let i = 0; i < png.data.length; i += 4) sum += (png.data[i] + png.data[i + 1] + png.data[i + 2]) / 3;
  return { ...geo, ground: sum / (png.data.length / 4) };
}

const near = (a, b) => Math.abs(a - b) <= 1.5;

/** The mean gray of a box of page 1 of a PDF, rasterized at 96 dpi (one PDF pixel per CSS pixel on a 1280x720 page). */
function pdfMean(pdf, r) {
  const base = `${pdf}-crop`;
  const out = spawnSync('pdftoppm', ['-r', '96', '-f', '1', '-l', '1', '-singlefile', '-png', '-x', String(Math.round(r.x)), '-y', String(Math.round(r.y)), '-W', String(Math.round(r.w)), '-H', String(Math.round(r.h)), pdf, base]);
  assert.equal(out.status, 0, String(out.stderr));
  const png = PNG.sync.read(fs.readFileSync(`${base}.png`));
  let sum = 0;
  for (let i = 0; i < png.data.length; i += 4) sum += (png.data[i] + png.data[i + 1] + png.data[i + 2]) / 3;
  return sum / (png.data.length / 4);
}

test('a spotlight dims the picture alone by default, and the whole slide with dim=slide', async () => {
  const unlit = await read('unlit');
  const pic = await read('picture');
  const slide = await read('slide');
  assert.equal(unlit.dim, null, 'no spotlight, no dim');
  // Default: the dim is the picture's content box, and the ground beside it reads as it does with no spotlight.
  assert.ok(pic.dim, 'the default deck draws a dim');
  for (const k of ['x', 'y', 'w', 'h']) assert.ok(near(pic.dim[k], pic.box[k]), `dim ${k} ${pic.dim[k]} is not the picture's ${pic.box[k]}`);
  assert.ok(Math.abs(pic.ground - unlit.ground) < 3, `the ground beside the picture dimmed: ${pic.ground.toFixed(1)} against ${unlit.ground.toFixed(1)} unlit`);
  // dim=slide: the dim covers the slide, and the ground beside the picture is darker.
  for (const k of ['x', 'y', 'w', 'h']) assert.ok(near(slide.dim[k], slide.slide[k]), `dim=slide ${k} ${slide.dim[k]} is not the slide's ${slide.slide[k]}`);
  assert.ok(unlit.ground - slide.ground > 20, `dim=slide left the ground at ${slide.ground.toFixed(1)} against ${unlit.ground.toFixed(1)} unlit`);
});

// The PDF draws what the page draws, for both values. FALSIFIABLE: the composer drew the picture as its own image over its
// captured photo, so a dim left in that photo (the slide-wide mask) never darkened the picture; and a masked or clipped
// picture-sized dim drew on the page but not in the PDF. Either way the PDF's picture read as bright as the unlit deck's.
test('the PDF dims the picture for both values, and the ground only for dim=slide', async () => {
  const geo = await read('picture');
  for (const name of ['unlit', 'picture', 'slide']) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), path.join(tmp, `${name}.md`), path.join(tmp, `${name}.pdf`), '--quiet'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  }
  const s = geo.slide;
  const rel = (x, y, w, h) => ({ x: x - s.x, y: y - s.y, w, h });
  // Low in the picture, centered, away from the lit opening (it sits in the picture's upper two thirds).
  const inPicture = rel(geo.box.x + geo.box.w * 0.45, geo.box.y + geo.box.h * 0.85, 12, 12);
  const ground = rel(geo.outer.x - 120, geo.outer.y + geo.outer.h / 2, 6, 6);
  const at = (name, r) => pdfMean(path.join(tmp, `${name}.pdf`), r);
  const unlitPic = at('unlit', inPicture);
  for (const name of ['picture', 'slide']) {
    const p = at(name, inPicture);
    assert.ok(unlitPic - p > 8, `${name}: the PDF's picture is not dimmed: ${p.toFixed(1)} against ${unlitPic.toFixed(1)} unlit`);
  }
  const unlitGround = at('unlit', ground);
  assert.ok(Math.abs(at('picture', ground) - unlitGround) < 3, 'dim=picture: the PDF dimmed the ground beside the picture');
  assert.ok(unlitGround - at('slide', ground) > 20, 'dim=slide: the PDF left the ground beside the picture undimmed');
});

// The checker's find: a picture dim drawn as the box with each opening cut out (even-odd) painted the part of an opening
// that ran past the picture, a dark crescent on the mat. FALSIFIABLE: that build left the mat beside a corner spotlight
// darker than the unlit deck's, on the page and in the PDF.
test('an opening that runs past the picture paints nothing outside it, on the page and in the PDF', async () => {
  const lit = await read('edge');
  const unlit = await read('edgeUnlit');
  // Just above the picture's top edge, under the corner opening: on the mat.
  const spot = { x: Math.round(lit.box.x + lit.box.w * 0.96 - 3), y: Math.round(lit.box.y - 10), w: 6, h: 6 };
  const pageMean = async (name) => {
    await read(name);
    const shot = await page.screenshot({ clip: { x: spot.x, y: spot.y, width: spot.w, height: spot.h } });
    const png = PNG.sync.read(Buffer.from(shot));
    let sum = 0;
    for (let i = 0; i < png.data.length; i += 4) sum += (png.data[i] + png.data[i + 1] + png.data[i + 2]) / 3;
    return sum / (png.data.length / 4);
  };
  const a = await pageMean('edge');
  const b = await pageMean('edgeUnlit');
  assert.ok(Math.abs(a - b) < 3, `the page's mat beside a corner spotlight dimmed: ${a.toFixed(1)} against ${b.toFixed(1)} unlit`);
  for (const name of ['edge', 'edgeUnlit']) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), path.join(tmp, `${name}.md`), path.join(tmp, `${name}.pdf`), '--quiet'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  }
  const rel = { x: spot.x - lit.slide.x, y: spot.y - lit.slide.y, w: spot.w, h: spot.h };
  const pa = pdfMean(path.join(tmp, 'edge.pdf'), rel);
  const pb = pdfMean(path.join(tmp, 'edgeUnlit.pdf'), rel);
  assert.ok(Math.abs(pa - pb) < 3, `the PDF's mat beside a corner spotlight dimmed: ${pa.toFixed(1)} against ${pb.toFixed(1)} unlit`);
  assert.ok(unlit.dim === null, 'no spotlight, no dim');
});

// The composer keeps back only the picture the callouts sit on (checker, #4124): another raster on a spotlit slide keeps
// its own bytes. FALSIFIABLE: the first rule matched every raster in a section that held a spotlight dim, so the inline
// image below joined the photo too (two images kept back, none embedded).
test('a spotlit slide keeps back only the callouts\' picture; another image keeps its own bytes', () => {
  // A 4x4 opaque blue PNG, well formed, so the export's metadata cleaner keeps it (export-formats.test.js).
  fs.writeFileSync(path.join(tmp, 'blue.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGNgYPiPhIjiAACOsw/xs6MvMwAAAABJRU5ErkJggg==', 'base64'));
  const src = path.join(tmp, 'mixed.md');
  fs.writeFileSync(
    src,
    '---\npalette: indaco\nhtml: true\npagination: false\n---\n\n<!-- @meta{image, class=gallery} -->\n\n## Two frames level with each other\n\n<img src="blue.png" style="width:40px;height:40px">\n\n![A shore](sample:photo-square.jpg)\n\n`@callout{[{The figure, x=24-34, y=30-62, spotlight}]}`\n',
  );
  const report = path.join(tmp, 'mixed-report.json');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), src, path.join(tmp, 'mixed.pdf'), '--quiet'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, LATTICE_PDF_REPORT: report } });
  assert.equal(r.status, 0, r.stderr);
  const rep = JSON.parse(fs.readFileSync(report, 'utf8'));
  assert.equal(rep.refusedImages.covered, 1, `only the callouts' picture stays in the photo: ${JSON.stringify(rep.refusedImages)}`);
  assert.ok(rep.images >= 1, `the inline image is embedded at its own bytes: ${rep.images} embedded`);
});
