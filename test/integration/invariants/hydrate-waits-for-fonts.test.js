/**
 * The plugin host draws no placeholder while a web font is still loading.
 *
 * A hydrate sizes its drawing from the placeholder's box (function-plot: `rect.height`), and that
 * box moves when the text around it swaps from the fallback face to the web font. The CLI page ran
 * the host at DOMContentLoaded, mid-load, so a function-plot was drawn at whatever height the box
 * had at that moment: 398.875px in the sandbox, ≥399.5px on the CI runner, 398.4375px once the
 * fonts had loaded. Every function-plot golden drifted by a pixel off CI (lib/plugins/host-browser.mjs
 * `fontsSettled`).
 *
 * This arm forces the race instead of hoping for it: the page's heading uses a web font whose
 * response the test HOLDS. The host runs at DOMContentLoaded, as the CLI page runs it (the script
 * lib/plugins/hydrate-script.js serializes), with a probe hydrator that records the box it was
 * handed. Only after the font request is seen does the test release the font, then it waits for
 * the probe to settle and compares what the probe measured with the box the page ends on. A host
 * that hydrates mid-load records the fallback layout, which is the bug.
 *
 * It runs twice, once per branch of the host's `run`: in-page (the plain `--html` and `--fluid`
 * page) and through a draw host (the CLI capture page, which hands function-plot to its locked
 * page, and the Studio and Playground previews). A third arm never releases the font and waits for
 * the host's backstop: a face that never loads must not hold a figure forever.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('../../helpers/render');
const { resolveChrome, skipWithoutChrome } = require('../../helpers/chrome');
const { hydrateScript } = require('../../../lib/plugins/hydrate-script.js');

const chrome = resolveChrome();
// Caveat's tall ascent against the fallback serif moves the box by several pixels, not a fraction.
const FONT = fs.readFileSync(path.join(ROOT, 'assets', 'fonts', 'caveat-700.woff2'));
const ORIGIN = 'https://fonts-probe.test';

/**
 * The probe: writes the box it was handed onto the placeholder. Through a draw host it then sends
 * an empty job, as function-plot sends its config and size.
 */
function probeHydrate(el, ctx) {
  el.setAttribute('data-measured', String(el.getBoundingClientRect().height));
  if (typeof ctx.drawInto === 'function') return ctx.drawInto(el, { kind: 'probe' });
}

/** The page; `drawHost` installs a stand-in for the CLI's export draw host before the host runs. */
function pageHtml({ drawHost }) {
  const probe = { name: 'probe', budgetMs: 15000, payload: drawHost ? { file: 'probe.js', global: 'probeLib' } : null, hydrate: probeHydrate };
  const host = drawHost ? `<script>window.__latticeExportDrawHost = { kinds: ['probe'], draw: function () { return Promise.resolve(''); } };</script>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Held; src: url("${ORIGIN}/held.woff2") format("woff2"); }
body { margin: 0; }
section { display: flex; flex-direction: column; width: 640px; height: 400px; }
h1 { font: 700 72px/normal Held, serif; margin: 0; }
.stage { flex: 1; min-height: 0; }
</style></head><body><section>
<h1>Held heading</h1>
<div class="stage" data-lattice-hydrate="probe" data-lattice-config="" data-lattice-settle="pending"></div>
</section>${host}<script>${hydrateScript([probe], drawHost ? { hostDrawn: ['probe'] } : {})}</script></body></html>`;
}

let browser;
before(async () => {
  if (!chrome) return;
  browser = await require('puppeteer').launch({ executablePath: chrome, args: ['--no-sandbox'] });
});
after(async () => {
  await browser?.close();
});

/** Opens the page with the font held; resolves once the font has been asked for. */
async function openHeld(page, html) {
  await page.setRequestInterception(true);
  let releaseFont;
  const fontRequested = new Promise((resolve) => {
    page.on('request', (req) => {
      const url = req.url();
      if (url === `${ORIGIN}/`) return req.respond({ status: 200, contentType: 'text/html', body: html });
      if (url === `${ORIGIN}/held.woff2`) {
        releaseFont = () => req.respond({ status: 200, contentType: 'font/woff2', headers: { 'access-control-allow-origin': '*' }, body: FONT });
        return resolve();
      }
      return req.abort();
    });
  });
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' });
  await fontRequested;
  return () => releaseFont();
}

for (const [branch, drawHost] of [['in-page', false], ['draw host', true]]) {
  test(`${branch}: the host hydrates after the page fonts load, so the box it measures is the final one`, { skip: skipWithoutChrome(chrome) }, async () => {
    const page = await browser.newPage();
    try {
      const release = await openHeld(page, pageHtml({ drawHost }));
      const fallback = await page.$eval('.stage', (el) => el.getBoundingClientRect().height);
      await release();
      await page.waitForFunction(() => document.fonts.status === 'loaded' && document.querySelector('.stage').dataset.latticeSettle === 'rendered', { timeout: 15000 });
      const { measured, final } = await page.$eval('.stage', (el) => ({ measured: Number(el.dataset.measured), final: el.getBoundingClientRect().height }));
      // The arm only means something if the font moves the box; otherwise both hosts would pass.
      assert.ok(Math.abs(final - fallback) >= 1, `the held font must move the box (fallback ${fallback}px, loaded ${final}px)`);
      assert.equal(measured, final, `the probe measured ${measured}px mid-load; the box ends at ${final}px`);
    } finally {
      await page.close();
    }
  });
}

test('a font that never loads holds no figure forever: the host draws after its backstop', { skip: skipWithoutChrome(chrome) }, async () => {
  const page = await browser.newPage();
  try {
    await openHeld(page, pageHtml({ drawHost: false }));
    // The font is never released: the only way the probe settles is the host's backstop.
    await page.waitForFunction(() => document.querySelector('.stage').dataset.latticeSettle === 'rendered', { timeout: 15000 });
    assert.equal(await page.evaluate(() => document.fonts.status), 'loading', 'the font must still be loading when the probe draws');
  } finally {
    await page.close();
  }
});
