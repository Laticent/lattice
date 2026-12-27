/**
 * Integration: the Studio startup probe (docs/scripts/startup-probe.mjs) cannot report a slide as ready when it is the
 * wrong slide, a stale render, still loading, transparent, hidden or covered (#3644 E1, HARD RULE #34's failing arm).
 *
 * Each case builds the preview host the way single-slide-render.ts leaves it (the `iframe.live` srcdoc, the host's
 * `__feybonShownSlide` / `__feybonShownGen` / `__feybonRenderGen` / `data-feybon-gate`), breaks ONE thing, and asks the
 * probe. The first case is the control: the unbroken state passes, so a probe that rejects everything fails this file too.
 * The last two run the probe's own animation-frame loop and check it stamps `clear` only after a cover lifts.
 *
 * Slow tier: one Chromium launch, no server.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const puppeteer = require('puppeteer');
const { launchOrExplain } = require('../../helpers/chrome.js');

const TITLE = 'Section 10: Expected slide';
const FRAME_DOC = `<!doctype html><html><head><style>html,body{margin:0}.feybon section{width:1280px;height:720px;background:#fff}</style></head>
<body><div class="feybon"><section><h2>${TITLE}</h2><p>Body</p></section></div></body></html>`;
const PAGE = `<!doctype html><html><head><style>
  body { margin: 0; }
  figure { position: relative; margin: 0; width: 640px; height: 360px; overflow: hidden; }
  iframe.live { border: 0; width: 1280px; height: 720px; transform: scale(.5); transform-origin: 0 0; }
  #cover { position: absolute; left: 0; top: 0; width: 640px; height: 360px; background: #eee; }
</style></head><body>
  <div id="pane"><figure aria-label="Live deck preview"><iframe class="live" title="slide"></iframe></figure></div>
  <button aria-label="Next slide" style="position:absolute;left:700px;top:20px">Next</button>
</body></html>`;

describe('startup probe: ready means the correct slide, on screen, uncovered', () => {
  let browser;
  let page;
  let installer;
  before(async () => {
    const mod = await import(pathToFileURL(path.join(__dirname, '../../../docs/scripts/startup-probe.mjs')).href);
    installer = mod.installStartupProbe.toString();
    browser = await launchOrExplain(puppeteer, { headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    page = await browser.newPage();
    await page.setViewport({ width: 1000, height: 600 });
  });
  after(async () => {
    await browser?.close();
  });

  /** A fresh, valid preview state; `breakIt` (run in the page) then breaks one thing. */
  async function probe(breakIt = '', cfg = {}) {
    await page.setContent(PAGE, { waitUntil: 'load' });
    await page.evaluate(async (doc) => {
      const fr = document.querySelector('iframe.live');
      const loaded = new Promise((r) => fr.addEventListener('load', r, { once: true }));
      fr.srcdoc = doc;
      await loaded;
      const host = fr.parentElement;
      host.__feybonShownSlide = { index: 9, key: 'k' };
      host.__feybonRenderGen = 3;
      host.__feybonShownGen = 3;
      host.setAttribute('data-feybon-gate', '6');
      fr.contentWindow.__feybonFontsSettled = true;
    }, FRAME_DOC);
    await page.evaluate(`(${installer})(${JSON.stringify({ title: TITLE, slideIndex: 9, autostart: false, ...cfg })})`);
    if (breakIt) await page.evaluate(breakIt);
    return page.evaluate((c) => window.__feybonPreviewReady(c), { title: TITLE, slideIndex: 9, ...cfg });
  }

  test('control: the unbroken state is clear', async () => {
    const r = await probe();
    assert.equal(r.clear, true, r.why);
  });

  const notCorrect = [
    ['another slide in the frame', `document.querySelector('iframe.live').contentDocument.querySelector('h2').textContent = 'Section 1: Opening'`, /wrong slide/],
    ['the host says another slide index', `document.querySelector('figure').__feybonShownSlide = { index: 0, key: 'k' }`, /slide index 0/],
    ['an older render still on screen', `document.querySelector('figure').__feybonRenderGen = 4`, /stale: frame holds render 3 of 4/],
    ['a document still loading', `document.querySelector('figure').__feybonPendingLoad = true`, /still loading/],
    ['the newest render waiting on its frame', `document.querySelector('figure').setAttribute('data-feybon-gate', '4')`, /gate step 4/],
    ['no slide document yet', `document.querySelector('iframe.live').contentDocument.querySelector('.feybon').className = 'x'`, /no \.feybon/],
  ];
  for (const [name, breakIt, why] of notCorrect) {
    test(`not correct: ${name}`, async () => {
      const r = await probe(breakIt);
      assert.equal(r.correct, false);
      assert.equal(r.clear, false);
      assert.match(r.why, why);
    });
  }

  test('control, as the Studio has it: frame, slot and host all pointer-events:none, still clear', async () => {
    const r = await probe(`document.querySelector('iframe.live').style.pointerEvents = 'none'; document.querySelector('figure').style.pointerEvents = 'none'`);
    assert.equal(r.clear, true, r.why);
  });

  test('a transparent wrapper over the frame does not cover it', async () => {
    const r = await probe(`document.querySelector('figure').insertAdjacentHTML('beforeend', '<div id="glass" style="position:absolute;inset:0"></div>')`);
    assert.equal(r.clear, true, r.why);
  });

  test('font gate closed: correct, but neither gate nor clear', async () => {
    const r = await probe(`document.querySelector('iframe.live').contentWindow.__feybonFontsSettled = false`);
    assert.equal(r.correct, true);
    assert.equal(r.gate, false);
    assert.equal(r.clear, false);
  });

  const notClear = [
    ['the frame at opacity 0 (before the reveal)', `document.querySelector('iframe.live').style.opacity = '0'`, /opacity 0\.00 at iframe/],
    ['a half-transparent ancestor (mid fade)', `document.querySelector('#pane').style.opacity = '0.5'`, /opacity 0\.50 at div#pane/],
    ['a hidden ancestor', `document.querySelector('#pane').style.display = 'none'`, /display:none/],
    ['the slide hidden inside the frame (the font gate CSS)', `document.querySelector('iframe.live').contentDocument.querySelector('.feybon').style.visibility = 'hidden'`, /in frame: visibility hidden/],
    ['a loader over the frame', `document.querySelector('figure').insertAdjacentHTML('beforeend', '<div id="cover"></div>')`, /covered by div#cover/],
    ['a pointer-events:none loader over a pointer-events:none frame', `document.querySelector('iframe.live').style.pointerEvents = 'none'; document.querySelector('figure').insertAdjacentHTML('beforeend', '<div id="cover" style="pointer-events:none"></div>')`, /covered by div#cover/],
    ['a panel over one corner', `document.body.insertAdjacentHTML('beforeend', '<div id="corner" style="position:absolute;left:480px;top:260px;width:200px;height:200px;background:red"></div>')`, /covered by div#corner/],
    ['the frame scrolled off screen', `document.querySelector('figure').style.marginTop = '2000px'`, /off screen/],
  ];
  for (const [name, breakIt, why] of notClear) {
    test(`not clear: ${name}`, async () => {
      const r = await probe(breakIt);
      assert.equal(r.correct, true, r.why);
      assert.equal(r.clear, false);
      assert.match(r.why, why);
    });
  }

  test('the shell\'s copy of the slide counts as seen once it is fully faded in, before the live frame does', async () => {
    await probe(`document.querySelector('iframe.live').style.opacity = '0';
      document.body.insertAdjacentHTML('beforeend', '<div id="ssr-slidebox" style="position:absolute;left:0;top:0;width:200px;height:100px"><iframe class="ssr-saved-slide" style="width:200px;height:100px;border:0;opacity:0.5"></iframe></div>');
      document.querySelector('.ssr-saved-slide').contentDocument.body.innerHTML = '<div class="feybon"><section>' + ${JSON.stringify(TITLE)} + '</section></div>'`);
    await page.evaluate(`(${installer})(${JSON.stringify({ title: TITLE, slideIndex: 9, afterMs: 0 })})`);
    await page.waitForFunction(() => window.__feybonStartup.marks.fonts != null);
    assert.equal(await page.evaluate(() => window.__feybonStartup.marks.seen), undefined, 'a half-faded copy counted as seen');
    await page.evaluate(() => { document.querySelector('.ssr-saved-slide').style.opacity = '1'; });
    await page.waitForFunction(() => window.__feybonStartup.marks.seen != null);
    assert.equal(await page.evaluate(() => window.__feybonStartup.marks.clear), undefined, 'the live frame is still hidden');
  });

  // The painted shell draws the same controls before hydration and stays in the DOM, transparent and inert, until the live
  // slide has faded in. The first match by name was that copy, so a phone reload read a working bar as dead for about 1 s.
  test('a control is the app\'s own, never the painted shell\'s copy of it', async () => {
    await probe(`document.body.insertAdjacentHTML('afterbegin', '<div id="studio-ssr-shell" inert style="position:fixed;inset:0;opacity:0;pointer-events:none"><button aria-label="Next slide" style="position:absolute;left:700px;top:20px">Next</button></div>')`);
    const ready = () => page.evaluate(() => window.__feybonWorkspaceReady({ controls: ['Next slide'] }));
    assert.equal(await ready(), '', 'the app control works, but the probe judged the shell copy');
    await page.evaluate(() => { document.querySelector('body > button').remove(); });
    assert.match(await ready(), /Next slide not usable/, 'the shell copy alone must not count as a usable control');
  });

  test('the loop stamps clear only after the cover lifts, and workspace only once the control is usable', async () => {
    await probe(`document.querySelector('figure').insertAdjacentHTML('beforeend', '<div id="cover"></div>'); document.querySelector('[aria-label="Next slide"]').disabled = true`);
    // Start the loop on the covered state, let it see several frames of it, then lift the cover.
    await page.evaluate(`(${installer})(${JSON.stringify({ title: TITLE, slideIndex: 9, controls: ['Next slide'], afterMs: 0 })})`);
    await page.waitForFunction(() => window.__feybonStartup.marks.fonts != null);
    const covered = await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r({ ...window.__feybonStartup.marks, why: window.__feybonStartup.why })))));
    assert.equal(covered.clear, undefined);
    assert.match(covered.why, /covered by div#cover/);
    const lifted = await page.evaluate(() => {
      document.querySelector('#cover').remove();
      return performance.now();
    });
    await page.waitForFunction(() => window.__feybonStartup.marks.clear != null);
    const atClear = await page.evaluate(() => ({ ...window.__feybonStartup.marks }));
    assert.ok(atClear.clear >= lifted - 1, `clear ${atClear.clear} stamped before the cover lifted at ${lifted}`);
    assert.equal(atClear.workspace, undefined, 'workspace stamped while Next slide was disabled');
    const enabled = await page.evaluate(() => {
      document.querySelector('[aria-label="Next slide"]').disabled = false;
      return performance.now();
    });
    await page.waitForFunction(() => window.__feybonStartup.done);
    const done = await page.evaluate(() => ({ ...window.__feybonStartup.marks }));
    assert.ok(done.workspace >= enabled - 1, `workspace ${done.workspace} stamped before the control was enabled at ${enabled}`);
  });
});
