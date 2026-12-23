/**
 * Integration: a callout's mark leaves the spot it points at in view, unless the author asked for a dot.
 *
 * The first build drew every point callout as a ring with a filled center dot, so a small control (a toolbar pill, an
 * icon, a word) sat under its own mark (followups 4006-p2). Now a point takes a ring with no dot, and `mark=` picks a
 * box, a ring, brackets, an underline or a dot (lib/core/picture-callouts.js, Cartiglio's layout and svg). This renders
 * one slide per mark through the CLI export, paints each picture one flat color, hides the labels and the pin badges
 * (they are not the mark), and reads the pixels the export draws: the square at the spot must be the flat color.
 *
 * FALSIFIABLE: `mark=dot` must paint that square, and a wider square around the same spot must hold ink for every
 * mark, so a mark that drew nothing at all fails too. `opacity=` must lighten the ink it draws. Needs Chromium.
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-picture-marks-'));
const DECK = path.join(tmp, 'marks.md');
const OUT = path.join(tmp, 'marks.html');
/** One slide per case: the mark word ('' for the default), the opacity word, the color word, the style and the class. */
const CASES = [
  ['', ''],
  ['box', ''],
  ['ring', ''],
  ['brackets', ''],
  ['underline', ''],
  ['dot', ''],
  ['box', '40'],
  ['brackets', '', 'cat-3'],
  ['ring', '', 'cat-5', 'chip'],
  ['box', '', 'cat-2', 'leader', 'gallery'],
];
/** The flat paint under every mark: far from both inks and both halos. */
const FLAT = [255, 0, 255];
let browser;
let page;
let slides;

const deck = () =>
  `---\npalette: indaco\n---\n\n${CASES.map(
    ([mark, opacity, color, style = 'pin', cls = 'full-bleed'], i) =>
      `<!-- @meta{image, class=${cls}} -->\n\n## Slide ${i + 1}\n\n![A lake](sample:photo-wide.jpg)\n\n\`@callout{[{Here, x=${style === 'leader' ? 92 : 50}, y=50${mark ? `, mark=${mark}` : ''}${opacity ? `, opacity=${opacity}` : ''}${color ? `, color=${color}` : ''}}], style=${style}}\`\n`,
  ).join('\n---\n\n')}`;

/** The pixels of a square of side `size` around a point, in page pixels, as [r, g, b] triples. */
async function square(x, y, size) {
  const shot = await page.screenshot({ clip: { x: x - size / 2, y: y - size / 2, width: size, height: size }, captureBeyondViewport: true });
  const png = PNG.sync.read(Buffer.from(shot));
  const px = [];
  for (let i = 0; i < png.data.length; i += 4) px.push([png.data[i], png.data[i + 1], png.data[i + 2]]);
  return px;
}
const flat = (p) => Math.abs(p[0] - FLAT[0]) + Math.abs(p[1] - FLAT[1]) + Math.abs(p[2] - FLAT[2]) <= 12;
const off = (px) => px.filter((p) => !flat(p)).length;

before(async () => {
  fs.writeFileSync(DECK, deck());
  const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), DECK, OUT, '--quiet'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  browser = await puppeteer.launch({ headless: 'new', executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  await page.goto(`file://${OUT}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.querySelectorAll('ol.picture-callouts[data-placed]').length === document.querySelectorAll('ol.picture-callouts').length);
  // Flat paint under each mark; no words, badges or finish layers over it. The marks stay as the export drew them.
  slides = await page.evaluate((flatRgb) => {
    // Read every spot first: the flat paint below replaces the crop's background-position.
    const read = [...document.querySelectorAll('ol.picture-callouts')].map((ol) => {
      const section = ol.closest('section');
      const panel = section.querySelector(':scope > .lattice-bg');
      const svg = section.querySelector(':scope > .picture-callouts-art svg');
      // The spot: the model's point, through the crop the placer set (cover, at the panel's background-position).
      const model = JSON.parse(ol.getAttribute('data-cartiglio'));
      // The picture paints in the panel's content box (a gallery's mat is its border), covered or contained.
      const css = getComputedStyle(panel);
      const edge = (side) => (parseFloat(css[`border${side}Width`]) || 0) + (parseFloat(css[`padding${side}`]) || 0);
      const o = panel.getBoundingClientRect();
      const r = { left: o.left + edge('Left'), top: o.top + edge('Top'), width: o.width - edge('Left') - edge('Right'), height: o.height - edge('Top') - edge('Bottom') };
      const { natural } = model;
      const fit = /contain/.test(css.backgroundSize) ? Math.min : Math.max;
      const k = fit(r.width / natural.w, r.height / natural.h);
      const [fx, fy] = css.backgroundPosition.split(' ').map((v) => parseFloat(v) / 100);
      const ox = (r.width - natural.w * k) * fx;
      const oy = (r.height - natural.h * k) * fy;
      const spot = model.callouts[0].spot;
      // Each part's paint, and the colors it should take, read through the cascade the export ships.
      const probe = (v) => {
        const el = document.createElement('i');
        el.style.color = v;
        section.appendChild(el);
        const c = getComputedStyle(el).color;
        el.remove();
        return c;
      };
      const paint = (sel, prop) => {
        const el = section.querySelector(sel);
        return el ? getComputedStyle(el)[prop] : null;
      };
      const color = model.callouts[0].color;
      return {
        style: ol.getAttribute('data-placed'),
        want: probe(color ? `var(--${color})` : 'var(--accent)'),
        onWant: probe(color ? 'var(--on-cat)' : 'var(--on-accent)'),
        ink: paint('.picture-callouts-art .cartiglio-ink:not(.cartiglio-line), .picture-callouts-art .cartiglio-dot', 'stroke') ,
        dotFill: paint('.picture-callouts-art .cartiglio-dot', 'fill'),
        line: paint('.picture-callouts-art .cartiglio-ink.cartiglio-line', 'stroke'),
        leader: paint('.picture-callouts-art .cartiglio-leader', 'stroke'),
        badge: paint('.picture-callouts-art .cartiglio-number', 'fill'),
        badgeN: paint('.picture-callouts-art .cartiglio-number-digit', 'fill'),
        head: paint('.picture-callout-n', 'backgroundColor'),
        headN: paint('.picture-callout-n', 'color'),
        x: r.left + window.scrollX + ox + spot.x * natural.w * k,
        y: r.top + window.scrollY + oy + spot.y * natural.h * k,
        marks: svg ? svg.querySelectorAll('circle,ellipse,rect,path').length : 0,
        faded: svg ? svg.querySelectorAll('g[opacity]').length : 0,
      };
    });
    const css = document.createElement('style');
    css.textContent = `section > :not(.lattice-bg):not(.picture-callouts-art){visibility:hidden!important}
      section::before,section::after{display:none!important}
      .lattice-bg{background:rgb(${flatRgb.join(' ')})!important}.lattice-bg *{visibility:hidden!important}
      .cartiglio-number,.cartiglio-number-rim,.cartiglio-number-digit{display:none}`;
    document.head.appendChild(css);
    return read;
  }, FLAT);
});

after(async () => {
  await browser?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('every case renders one mark, where the model put its spot', async () => {
  assert.equal(slides.length, CASES.length);
  for (const [i, s] of slides.entries()) assert.ok(s.marks > 0, `slide ${i + 1} drew no mark`);
  // The default ring's center is the spot this test reads from the crop: the two agree to a pixel.
  const center = await page.evaluate(() => {
    const c = document.querySelector('.picture-callouts-art svg circle.cartiglio-ink');
    const r = c.getBoundingClientRect();
    return { x: r.left + window.scrollX + r.width / 2, y: r.top + window.scrollY + r.height / 2 };
  });
  assert.ok(Math.abs(center.x - slides[0].x) <= 1 && Math.abs(center.y - slides[0].y) <= 1, `ring at ${JSON.stringify(center)}, spot at ${JSON.stringify(slides[0])}`);
});

test('no mark but the dot covers the spot it points at', async () => {
  for (const [i, [mark]] of CASES.entries()) {
    const s = slides[i];
    const inner = off(await square(s.x, s.y, 10));
    const outer = off(await square(s.x, s.y, 90));
    assert.ok(outer > 20, `${mark || 'default'}: no ink near the spot at all (${outer} px)`);
    if (mark === 'dot') assert.ok(inner > 50, `the dot must cover the spot (${inner} of 100 px)`);
    else assert.equal(inner, 0, `${mark || 'default'} covers ${inner} of the 100 px at its spot`);
  }
});

test('opacity= fades the mark: it draws in a group at its opacity, and its ink sits closer to the paint under it', async () => {
  const full = slides[CASES.findIndex(([m, o]) => m === 'box' && !o)];
  const faint = slides[CASES.findIndex(([m, o]) => m === 'box' && o === '40')];
  assert.equal(full.faded, 0);
  assert.equal(faint.faded, 1);
  // The frame's darkest pixel: a halo at 40% lets more of the flat paint through.
  const strength = async (s) => Math.max(...(await square(s.x, s.y, 90)).map((p) => Math.abs(p[0] - FLAT[0]) + Math.abs(p[1] - FLAT[1]) + Math.abs(p[2] - FLAT[2])));
  const a = await strength(full);
  const b = await strength(faint);
  assert.ok(b < a * 0.7, `full ${a}, at 40% ${b}`);
});

test('color= paints every part of a callout, and the theme’s primary is the default', () => {
  for (const [i, [mark, , color, style = 'pin']] of CASES.entries()) {
    const s = slides[i];
    const name = `${mark || 'default'} ${color || 'accent'} ${style}`;
    assert.equal(s.style, style, name);
    assert.notEqual(s.want, s.onWant, name);
    // The mark: a stroke, or a dot's fill.
    if (mark === 'dot') assert.equal(s.dotFill, s.want, `${name}: dot`);
    else assert.equal(s.ink, s.want, `${name}: mark`);
    // The head: the pin's badge on the picture, or the number on a chip or a leader label.
    if (style === 'pin') {
      assert.equal(s.badge, s.want, `${name}: badge`);
      assert.equal(s.badgeN, s.onWant, `${name}: badge number`);
    } else {
      assert.equal(s.head, s.want, `${name}: head`);
      assert.equal(s.headN, s.onWant, `${name}: head number`);
    }
    // The line: a chip's tie, or a leader's run over the picture and beside it.
    if (style === 'chip') assert.equal(s.line, s.want, `${name}: tie`);
    if (style === 'leader') {
      assert.equal(s.line, s.want, `${name}: leader over the picture`);
      assert.equal(s.leader, s.want, `${name}: leader beside it`);
    }
  }
  // FALSIFIABLE: two categorical colors and the primary are three different paints.
  assert.equal(new Set(slides.slice(-3).map((s) => s.want).concat(slides[0].want)).size, 4);
});
