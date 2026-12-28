// A plain `.html` export skips far slides while it opens, then lays them out in short idle steps
// (lib/export/offscreen-layout.js, engineering/decisions/2026-12-05-css-architecture.md slice L). While they are skipped a
// reader can still reach them and print them; when the page is done it is the page it would be without the rule.
// Each test holds the idle steps until it releases them, so what is skipped never depends on the machine's speed.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { PDFDocument } = require('pdf-lib');
const { resolveChrome, skipWithoutChrome } = require('../../helpers/chrome.js');
const { ROOT, EMULATOR, tmpFile } = require('../../helpers/render.js');
const { runNodeSync, EXPORT_WATCH } = require('../../helpers/spawn-progress.js');
const { OFFSCREEN_LAYOUT_HEAD } = require('../../../lib/export/offscreen-layout.js');

const SLIDES = 20;
// The last slide carries a speaker note, which the CSS hides, and far more text than fits, so the watcher must mark it.
const DECK = Array.from({ length: SLIDES }, (_, i) => `## Slide ${i + 1}\n\nThe marker word is zebra${i + 1}end.\n`).join('\n---\n\n')
  + `\n${'A long paragraph that cannot fit on one slide. '.repeat(120)}\n\n<!-- @note{A private quokka note.} -->\n`;
const chrome = resolveChrome();
const skip = skipWithoutChrome(chrome);
const made = []; // every file these tests write
let browser;
let file;

function write(suffix, text) {
  made.push(tmpFile(suffix));
  fs.writeFileSync(made.at(-1), text);
  return made.at(-1);
}
function render(args = [], env = {}) {
  const deck = write('.md', DECK);
  const out = write('.html', '');
  const r = runNodeSync(EMULATOR, [deck, out, '-q', ...args], { cwd: ROOT, env: { ...process.env, ...env }, ...EXPORT_WATCH });
  assert.equal(r.status, 0, r.stderr);
  return out;
}

before(async () => {
  if (skip) return;
  file = render();
  browser = await require('puppeteer').launch({ executablePath: chrome,
    // The accessibility mode a real screen reader turns on. Without it DevTools' tree leaves skipped content out.
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-renderer-accessibility'] });
}, { timeout: 240000 });
after(async () => {
  await browser?.close();
  for (const f of made) fs.rmSync(f, { force: true });
});

const SLIDE = 'main#deck>section';
/** Is slide `n` (1-based) laid out, that is, not skipped? */
const laidOut = (page, n) => page.evaluate((s, i) => document.querySelectorAll(s)[i].querySelector('h2').checkVisibility({ contentVisibilityAuto: true }), SLIDE, n - 1);
/** Resolves when slide `n` has dropped the rule. */
const shown = (page, n) => page.waitForFunction((s, i) => getComputedStyle(document.querySelectorAll(s)[i]).contentVisibility === 'visible', {}, SLIDE, n - 1);

/** The page with its idle steps held: far slides stay skipped until `release`. */
async function open(target = file, slide = 1, waitUntil = 'load') {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  await page.evaluateOnNewDocument(() => {
    const held = [];
    window.requestIdleCallback = (fn, opts) => held.push(fn) && (window.idleTimeout = opts?.timeout);
    window.releaseIdle = () => {
      window.requestIdleCallback = (fn) => setTimeout(fn, 0); // later steps run on their own
      for (const fn of held.splice(0)) fn();
    };
  });
  await page.goto((target.startsWith('http') ? target : pathToFileURL(target).href) + (slide > 1 ? `#${slide}` : ''), { waitUntil });
  await page.evaluate(() => document.fonts.ready);
  await shown(page, slide);
  return page;
}
/** Lets the page finish opening. */
async function finish(page) {
  // On a timer, not per frame: a page behind another tab gets no frames, and it must finish opening there too.
  await page.waitForFunction(() => 'idleTimeout' in window, { polling: 50 }); // the first step is held
  await page.evaluate(() => window.releaseIdle());
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-fey-opening'), { polling: 50 });
}
/** What a screen reader is given, in order: one `role: name` line per node. */
async function axTree(page) {
  const lines = (node) => [`${node.role}: ${node.name ?? ''}`, ...(node.children ?? []).flatMap(lines)];
  return lines(await page.accessibility.snapshot({ interestingOnly: false })).join('\n');
}

test('while it opens, a far slide is skipped and the page already has its full height', { skip }, async () => {
  const page = await open();
  assert.equal(await laidOut(page, SLIDES), false, 'the last slide is laid out: nothing is skipped');
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), SLIDES * 720);
  await page.close();
});

test('a link to a far slide lands on it and shows it', { skip }, async () => {
  const page = await open(file, SLIDES - 3);
  await shown(page, SLIDES - 3);
  assert.equal(await page.evaluate(() => scrollY), (SLIDES - 4) * 720);
  await page.close();
});

test('End and fast scrolling show the slides they reach, and the page never changes height', { skip }, async () => {
  const page = await open();
  const height = () => page.evaluate(() => document.documentElement.scrollHeight);
  await page.keyboard.press('End');
  await page.waitForFunction((y) => scrollY === y, { polling: 50 }, (SLIDES - 1) * 720);
  await shown(page, SLIDES);
  for (const n of [3, 17, 6, 12]) {
    await page.evaluate((y) => scrollTo(0, y), (n - 1) * 720);
    await shown(page, n);
    assert.equal(await page.evaluate(() => scrollY), (n - 1) * 720);
    assert.equal(await height(), SLIDES * 720);
  }
  await finish(page);
  assert.equal(await page.evaluate(() => scrollY), 11 * 720, 'the page moved while the rest was laid out');
  assert.equal(await height(), SLIDES * 720);
  await page.close();
});

test('with scripts off every slide is laid out, also in a page saved while it was opening', { skip }, async () => {
  const opening = await open();
  const saved = write('.html', await opening.evaluate(() => document.documentElement.outerHTML));
  assert.ok(fs.readFileSync(saved, 'utf8').includes('data-fey-opening=""'), 'witness: it was saved mid-opening');
  await opening.close();
  for (const [what, target] of [['the export', file], ['the saved page', saved]]) {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.goto(pathToFileURL(target).href);
    assert.equal(await laidOut(page, SLIDES), true, what);
    await page.close();
  }
});

test('find-in-page reaches text on a skipped slide', { skip }, async () => {
  const page = await open();
  assert.equal(await laidOut(page, SLIDES), false, 'witness: the slide is skipped before the search');
  assert.equal(await page.evaluate((w) => window.find(w), `zebra${SLIDES}end`), true);
  await shown(page, SLIDES);
  await page.close();
});

test('an opened page is the page without the rule: markup, overflow marks and what a screen reader hears', { skip }, async () => {
  const bare = write('.html', fs.readFileSync(file, 'utf8').replace(OFFSCREEN_LAYOUT_HEAD, () => ''));
  const [page, plain] = [await open(), await open(bare)];
  assert.equal(await laidOut(page, SLIDES), false, 'witness: the far slide was skipped');
  assert.equal(await laidOut(plain, SLIDES), true, 'witness: the bare page skips nothing');
  await finish(page);
  const marked = (p) => p.waitForFunction((s, i) => document.querySelectorAll(s)[i].classList.contains('overflow'), { polling: 50 }, SLIDE, SLIDES - 1);
  await Promise.all([marked(page), marked(plain)]); // the watcher marks the slide that spills, however late it was laid out
  const deck = (p) => p.evaluate(() => document.getElementById('deck').outerHTML);
  assert.equal(await deck(page), await deck(plain));
  const heard = await axTree(page);
  assert.ok(fs.readFileSync(file, 'utf8').includes('quokka'), 'witness: the page carries the note');
  assert.ok(heard.includes(`zebra${SLIDES}end`), 'the last slide is missing from the accessibility tree');
  assert.ok(!heard.includes('quokka'), 'a screen reader is given a speaker note the CSS hides');
  assert.equal(heard, await axTree(plain));
  await page.close();
  await plain.close();
});

test('while it opens, a screen reader is given only what the opened page gives it: no note, no hidden text', { skip }, async () => {
  const page = await open();
  const during = (await axTree(page)).split('\n');
  assert.equal(await laidOut(page, SLIDES), false, 'witness: the last slide is skipped');
  assert.ok(during.some((l) => l.includes('zebra1end')), 'the first slide is missing');
  await finish(page);
  const left = (await axTree(page)).split('\n');
  assert.ok(left.some((l) => l.includes(`zebra${SLIDES}end`)), 'the last slide never arrives');
  // Each line heard early is one the opened page has too, as often.
  const wrong = during.filter((l) => {
    const at = left.indexOf(l);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  assert.deepEqual(wrong, []);
  await page.close();
});

test('a page saved while it opened gives a screen reader every slide when it is opened again', { skip }, async () => {
  const opening = await open();
  const saved = write('.html', await opening.evaluate(() => document.documentElement.outerHTML));
  await opening.close();
  const page = await open(saved);
  await finish(page);
  assert.ok((await axTree(page)).includes(`zebra${SLIDES}end`));
  assert.equal(await page.evaluate((s) => document.querySelectorAll(`${s}[aria-hidden]`).length, SLIDE), 0);
  await page.close();
});

test('a deck script that moves slides, or hides one itself, has the last word', { skip }, async () => {
  const page = await open();
  await page.evaluate((s) => {
    const slides = [...document.querySelectorAll(s)];
    window.away = slides[15];
    window.away.remove(); // out of the page while it finishes opening, and back afterwards
    const box = document.createElement('div');
    slides[10].before(box);
    box.append(slides[10]);
    slides[12].setAttribute('aria-hidden', 'true');
  }, SLIDE);
  await finish(page);
  const hidden = await page.evaluate(() => {
    document.getElementById('deck').append(window.away);
    return [...document.querySelectorAll('section[data-feybon-slide][aria-hidden]')].map((s) => s.querySelector('h2').textContent);
  });
  assert.deepEqual(hidden, ['Slide 13']);
  await page.close();
});

test('print lays every slide out, one page each', { skip }, async () => {
  const page = await open();
  await page.emulateMediaType('print');
  // The medium applies at the next frame; a slide the print rule still skipped would keep this waiting until the test fails.
  await page.waitForFunction((q) => [...document.querySelectorAll(q)].every((s) => s.querySelector('h2').checkVisibility({ contentVisibilityAuto: true })), {}, SLIDE);
  const pdf = await PDFDocument.load(await page.pdf({ preferCSSPageSize: true }));
  assert.equal(pdf.getPageCount(), SLIDES);
  await page.close();
});

test('printing while it opens marks the slides that spill, and ends the opening', { skip }, async () => {
  const page = await open();
  assert.equal(await laidOut(page, SLIDES), false, 'witness: the slide is skipped');
  await page.pdf({ preferCSSPageSize: true });
  assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-fey-opening')), false);
  assert.ok(await page.evaluate((s) => [...document.querySelectorAll(s)].at(-1).classList.contains('overflow'), SLIDE), 'the last slide printed without its mark');
  await page.close();
});

for (const [what, tag] of [['an image', '<img src="/never.png">'], ['a script', '<script src="/never.js"></script>']]) {
  test(`${what} that never arrives does not hold the slides up`, { skip }, async (t) => {
    // Served, not opened from disk: the page's own policy only loads from where the page came from.
    const html = fs.readFileSync(file, 'utf8').replace('</main>', () => `</main>${tag}`);
    const server = require('node:http').createServer((req, res) => {
      if (req.url === '/') res.setHeader('content-type', 'text/html; charset=utf-8').end(html); // the rest gets no answer
    });
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    page.goto(`http://127.0.0.1:${server.address().port}/`).catch(() => {}); // it never finishes loading
    await page.waitForFunction((s, n) => {
      const slides = [...document.querySelectorAll(s)];
      return slides.length === n && slides.every((x) => !x.hasAttribute('aria-hidden') && getComputedStyle(x).contentVisibility === 'visible');
    }, { polling: 50 }, SLIDE, SLIDES);
    assert.notEqual(await page.evaluate(() => document.readyState), 'complete', 'witness: the page never finished loading');
    await page.close();
  });
}

test('a page that is never idle still opens: each step has a time limit', { skip }, async () => {
  const page = await open();
  await page.waitForFunction(() => 'idleTimeout' in window, { polling: 50 });
  assert.equal(await page.evaluate(() => window.idleTimeout), 100);
  await page.close();
});

for (const [what, input, count] of [['its 50 ms are spent, not one slide and not the whole deck', false, 3], ['a tap or a key is waiting', true, 1]]) test(`one step lays out slides until ${what}`, { skip }, async () => {
  const page = await open();
  await page.waitForFunction(() => 'idleTimeout' in window, { polling: 50 }); // the first step is held
  const opened = await page.evaluate((s, waiting) => {
    navigator.scheduling.isInputPending = () => waiting;
    const left = () => document.querySelectorAll(`${s}:not([data-fey-shown])`).length;
    let clock = 0;
    performance.now = () => (clock += 20); // each look at the clock is 20 ms later: a step sees 20, 40, 60, then 80
    const before = left();
    window.releaseIdle(); // runs the held step now; the ones after it wait for a timer
    return before - left();
  }, SLIDE, input);
  assert.equal(opened, count);
  await page.close();
});

/**
 * Chrome made into a browser that opens the page as before. An engine lacks an API: Firefox has an idle callback but no
 * `performance.memory`, WebKit neither. A phone has both, and a finger for a pointer.
 */
const without = async (page, engine) => {
  if (engine === 'a phone') return page.emulate(require('puppeteer').KnownDevices['Pixel 5']);
  return page.evaluateOnNewDocument((e) => {
    delete Performance.prototype.memory;
    if (e === 'WebKit') delete window.requestIdleCallback;
  }, engine);
};
const AS_BEFORE = ['Firefox', 'WebKit', 'a phone'];
for (const engine of AS_BEFORE) test(`${engine} opens the page as if the rule were not there`, { skip }, async () => {
  const page = await browser.newPage();
  await without(page, engine);
  await page.evaluateOnNewDocument((s) => {
    document.addEventListener('DOMContentLoaded', () => { // the rule, if it were on, would be on now
      window.seen = [document.documentElement.hasAttribute('data-fey-opening'), document.querySelectorAll(`${s}[aria-hidden]`).length,
        [...document.querySelectorAll(s)].every((x) => getComputedStyle(x).contentVisibility === 'visible')];
    });
  }, SLIDE);
  await page.goto(pathToFileURL(file).href);
  const [memory, idle, finger] = { Firefox: ['undefined', 'function', false], WebKit: ['undefined', 'undefined', false], 'a phone': ['object', 'function', true] }[engine];
  assert.deepEqual(await page.evaluate(() => [typeof performance.memory, typeof requestIdleCallback, matchMedia('(pointer:coarse)').matches]),
    [memory, idle, finger], 'witness: the page sees what that browser has');
  assert.deepEqual(await page.evaluate(() => window.seen), [false, 0, true]);
  await page.waitForFunction((s) => [...document.querySelectorAll(s)].at(-1).classList.contains('overflow'), { polling: 50 }, SLIDE); // still checked
  await page.close();
});

for (const engine of AS_BEFORE) test(`a page saved while it opened is whole again in ${engine}`, { skip }, async () => {
  const opening = await open();
  const saved = write('.html', await opening.evaluate(() => document.documentElement.outerHTML));
  await opening.close();
  assert.match(fs.readFileSync(saved, 'utf8'), /data-fey-opening=""[\s\S]*data-fey-quiet=""/, 'witness: it was saved mid-opening');
  const page = await browser.newPage();
  await without(page, engine);
  await page.goto(pathToFileURL(saved).href);
  await page.waitForFunction((s) => [...document.querySelectorAll(s)].at(-1).classList.contains('overflow'), { polling: 50 }, SLIDE);
  assert.deepEqual(await page.evaluate((s) => [document.querySelectorAll('[data-fey-opening],[data-fey-quiet],[data-fey-shown]').length,
    document.querySelectorAll(`${s}[aria-hidden]`).length, [...document.querySelectorAll(s)].every((x) => getComputedStyle(x).contentVisibility === 'visible')], SLIDE), [0, 0, true]);
  await page.close();
});

test('a tab opened behind another one finishes opening there', { skip }, async (t) => {
  // Without these three switches, which puppeteer sets, a covered tab is hidden and slowed down as it is for a reader.
  const real = await require('puppeteer').launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'],
    ignoreDefaultArgs: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
  t.after(() => real.close());
  const page = await real.newPage();
  await (await real.newPage()).bringToFront();
  await page.goto(pathToFileURL(file).href);
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-fey-opening'), { polling: 50 });
  assert.equal(await page.evaluate(() => document.visibilityState), 'hidden', 'witness: the tab was never shown');
  assert.equal(await laidOut(page, SLIDES), true);
});

test('only the plain page carries the rule: not the player, --fluid, --read, or an untrimmed export', { skip }, () => {
  assert.ok(fs.readFileSync(file, 'utf8').includes(OFFSCREEN_LAYOUT_HEAD), 'witness: the plain page has it');
  for (const [name, args, env] of [['player', ['--player']], ['fluid', ['--fluid']], ['read', ['--read']], ['untrimmed', [], { FEYBON_CSS_TRIM: 'off' }]]) {
    assert.ok(!fs.readFileSync(render(args, env), 'utf8').includes('feybon-offscreen-layout'), `${name} carries it`);
  }
});
