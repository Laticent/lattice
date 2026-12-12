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
  `---\ntheme: indaco\n---\n\n<!-- @meta{image, class=gallery} -->\n\n## Two frames level with each other\n\n![A shore](sample:photo-square.jpg)\n\n\`${callout}\`\n`;
const DECKS = {
  unlit: '@callout{[{The figure, x=24-34, y=30-62}, {The moon, x=62-82, y=18-42}]}',
  picture: '@callout{[{The figure, x=24-34, y=30-62, spotlight}, {The moon, x=62-82, y=18-42}]}',
  slide: '@callout{[{The figure, x=24-34, y=30-62, spotlight}, {The moon, x=62-82, y=18-42}], dim=slide}',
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
    // Where the dim shows: the dim's own box (a path over the picture, or the masked rect over the slide).
    const rect = sec.querySelector('.picture-callouts-art .cartiglio-dim');
    const s = sec.getBoundingClientRect();
    const d = rect ? rect.getBoundingClientRect() : null;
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

// The PDF draws what the page draws. FALSIFIABLE: a masked dim sized to the picture (and a clipped one) drew on the page
// but not in the composed PDF, which leaves masked shapes in its captured photo: the PDF's picture read as bright as the
// unlit deck's.
test('the PDF dims the picture by default and leaves the ground beside it', async () => {
  const geo = await read('picture');
  for (const name of ['unlit', 'picture']) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), path.join(tmp, `${name}.md`), path.join(tmp, `${name}.pdf`), '--quiet'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  }
  const s = geo.slide;
  const rel = (x, y, w, h) => ({ x: x - s.x, y: y - s.y, w, h });
  // Low in the picture, centered, away from both callouts' openings (they sit in its upper two thirds).
  const inPicture = rel(geo.box.x + geo.box.w * 0.45, geo.box.y + geo.box.h * 0.85, 12, 12);
  const ground = rel(geo.outer.x - 120, geo.outer.y + geo.outer.h / 2, 6, 6);
  const unlitPic = pdfMean(path.join(tmp, 'unlit.pdf'), inPicture);
  const litPic = pdfMean(path.join(tmp, 'picture.pdf'), inPicture);
  assert.ok(unlitPic - litPic > 8, `the PDF's picture is not dimmed: ${litPic.toFixed(1)} against ${unlitPic.toFixed(1)} unlit`);
  const unlitGround = pdfMean(path.join(tmp, 'unlit.pdf'), ground);
  const litGround = pdfMean(path.join(tmp, 'picture.pdf'), ground);
  assert.ok(Math.abs(unlitGround - litGround) < 3, `the PDF's ground dimmed: ${litGround.toFixed(1)} against ${unlitGround.toFixed(1)} unlit`);
});
