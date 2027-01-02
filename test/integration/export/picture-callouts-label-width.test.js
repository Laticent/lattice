/**
 * Integration: a picture callout's label is as wide as its words and its padding, and a chip stays clear of its box.
 *
 * Two faults made labels too wide. The placer measured a label with its padding and set that as the width, and the
 * browser added the padding again (20 to 23px), which pushed a chip on the left over the box it names. And an exported
 * page could place its labels before it had asked for its fonts, so a label kept the width of the fallback face.
 *
 * FALSIFIABLE: the second page answers `document.fonts.ready` at once, which is what a browser does when it is read
 * before any text is laid out; a placer that trusts it measures the fallback face every time, not one run in some.
 * The last page runs the runtime's placer and holds its fonts back until the labels are placed without them, then lets them go: a placer that
 * never looks again keeps the fallback widths.
 * Needs Chromium.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawnSync } = require('child_process');
const { buildSync } = require('esbuild');
const puppeteer = require('puppeteer');
const { PNG } = require('pngjs');

const ROOT = path.join(__dirname, '..', '..', '..');
/** Plain on the left and striped on the right. A 16:9 one puts a chip beside a box on the right; a tall one leaves room
 *  for labels on its left. */
const picture = (name, width, height) => {
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) {
    const x = i % width;
    png.data.fill(x > width * 0.68 && (x >> 3) % 2 ? 40 : 230, i * 4, i * 4 + 3);
    png.data[i * 4 + 3] = 255;
  }
  fs.writeFileSync(path.join(tmp, name), PNG.sync.write(png));
};
const DECK = `---
palette: cuoio
---

<!-- @meta{image, class=full-bleed image-card-bottom-left image-card-sm} -->

## Chips beside their boxes.

![A test picture](picture.png)

\`@callout{[{Edit it together, x=69.4-99.1, y=8.9-24.9}, {"PDF, PowerPoint and more", x=69.4-99.1, y=26.3-99}]}\`

---

<!-- @meta{image, class=gallery} -->

## Labels on a plate and a tag.

![A test picture](picture.png)

\`@callout{[{"On a plate", x=82-90, y=0.3-5.7, label=plate}, {"On a tag", x=90-99.4, y=83.8-90.4, label=tag}], mark=box}\`

---

<!-- @meta{image, class=gallery} -->

## A label on the left, and one on two lines.

![A test picture](tall.png)

\`@callout{[{"A tag on the left", x=2-10, y=20-28, label=tag}, {"A plate with words that wrap onto a second line", x=2-10, y=60-68, label=plate}], mark=box}\`
`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fey-callout-width-'));
const OUT = path.join(tmp, 'deck.html');
let browser;

const open = async (fontsAnswerEarly) => {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  if (fontsAnswerEarly) await page.evaluateOnNewDocument(() => Object.defineProperty(FontFaceSet.prototype, 'ready', { get() { return Promise.resolve(this); } }));
  await page.goto(`file://${OUT}`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelectorAll('ol.picture-callouts[data-placed]').length === document.querySelectorAll('ol.picture-callouts').length);
  return page;
};

/** Each label: its style and look, the width it is drawn at, and the width its words and padding need in the real face. */
const labels = (page) =>
  page.evaluate(async () => {
    const drawn = [...document.querySelectorAll('li.picture-callout')].map((li) => [li, li.getBoundingClientRect().width]);
    await Promise.all([...document.fonts].map((f) => f.load()));
    return drawn.map(([li, width]) => {
      const set = li.style.width;
      li.style.width = '';
      const needs = li.getBoundingClientRect().width;
      li.style.width = set;
      return { text: li.textContent.trim(), align: li.dataset.align, tall: li.getBoundingClientRect().height, style: li.parentElement.dataset.style, look: li.dataset.look, width, needs };
    });
  });

before(async () => {
  picture('picture.png', 640, 360);
  picture('tall.png', 360, 640);
  fs.writeFileSync(path.join(tmp, 'deck.md'), DECK);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'feybon.js'), path.join(tmp, 'deck.md'), OUT, '--quiet'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  browser = await puppeteer.launch({ headless: 'new', executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
});

after(async () => {
  await browser?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const fits = (rows) => {
  assert.deepEqual([...new Set(rows.map((l) => (l.style === 'chip' ? 'chip' : `${l.style} ${l.look}`)))].sort(), ['chip', 'leader plate', 'leader tag']);
  assert.ok(rows.some((l) => l.align === 'end'), 'a label on the left of the picture');
  assert.ok(Math.max(...rows.map((l) => l.tall)) > 1.2 * Math.min(...rows.map((l) => l.tall)), 'a label on more than one line');
  // The placer rounds a width up to a whole pixel.
  for (const l of rows) assert.ok(l.width >= l.needs - 0.5 && l.width <= l.needs + 1.5, `"${l.text}" (${l.style}, ${l.look}) is ${l.width}px wide and needs ${l.needs}px`);
};

test('a label is as wide as its words and its padding', async () => {
  fits(await labels(await open(false)));
});

test('a page whose fonts answer early still measures its labels in their own face', async () => {
  fits(await labels(await open(true)));
});

test('a chip stops short of the box it names', async () => {
  const page = await open(false);
  const gaps = await page.evaluate(() => {
    const list = document.querySelector('ol.picture-callouts[data-style="chip"]');
    const marks = [...list.parentElement.querySelectorAll('.picture-callouts-art rect.cartiglio-ink')].map((r) => r.getBoundingClientRect());
    return [...list.children].map((li, i) => marks[i].left - li.getBoundingClientRect().right);
  });
  assert.equal(gaps.length, 2);
  for (const g of gaps) assert.ok(g >= 10 && g <= 20, `gap to the box: ${g}px`);
});

test('where the runtime places the labels, a font that lands after the labels are placed sizes them again', async () => {
  const fonts = [];
  const html = fs
    .readFileSync(OUT, 'utf8')
    .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/gi, '')
    .replace(/url\((["']?)data:(?:font|application)[^)"',]*,([^)"']+)\1\)/g, (_m, _q, data) => `url(/font/${fonts.push(Buffer.from(data, 'base64')) - 1})`)
    // In the page itself: a browser opens six connections to a host, and the held fonts take them all.
    .replace(/file:[^'")]*\/((?:picture|tall)\.png)/g, (_m, name) => `data:image/png;base64,${fs.readFileSync(path.join(tmp, name), 'base64')}`);
  assert.ok(fonts.length > 0, 'the export carries its fonts');
  const placer = buildSync({ entryPoints: [path.join(ROOT, 'lib', 'transformers', 'picture-callouts.js')], bundle: true, write: false, format: 'iife', globalName: 'placer', platform: 'browser', logLevel: 'silent' }).outputFiles[0].text;
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  const server = http.createServer(async (req, res) => {
    if (req.url.startsWith('/font/')) {
      await released;
      res.setHeader('content-type', 'font/woff2');
      return res.end(fonts[Number(req.url.slice(6))]);
    }
    // The export's own script places the labels too: the browser runs none of the page's scripts, only the test's.
    res.setHeader('content-security-policy', "script-src 'none'");
    res.setHeader('content-type', 'text/html; charset=utf-8');
    return res.end(html);
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(`${placer};globalThis.placer = placer;`);
    assert.equal(await page.evaluate(() => document.querySelectorAll('ol.picture-callouts[data-placed]').length), 0, 'nothing is placed yet');
    // One pass and no more: the whole runtime can run a second one of its own, which would hide a placer that never looks again.
    await page.evaluate(() => globalThis.placer.applyToDom(document));
    const chip = () => page.evaluate(() => document.querySelector('ol.picture-callouts[data-style="chip"] li').style.width);
    const fallback = await chip();
    release();
    await page.waitForFunction((was) => document.querySelector('ol.picture-callouts[data-style="chip"] li')?.style.width !== was, { timeout: 10000 }, fallback);
    fits(await labels(page));
  } finally {
    release();
    server.closeAllConnections();
    server.close();
  }
});
