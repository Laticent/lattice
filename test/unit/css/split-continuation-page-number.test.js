/**
 * Unit: a split run's CONTINUATION pages carry no page number, on every page shape.
 *
 * The owner's carousel ruling (2026-10-30, engineering/decisions/2026-10-28-fit-everywhere-model.md
 * §14) takes the page number off every content page of a run. The hide rule
 * (base.modifiers.css, "The CAROUSEL") reached the number only inside a footer Cell. A coverless
 * native page (`premise`, a `split-panel` that splits in place) has no Cell, so the pagination
 * Tile mints its number straight under the section, and it printed: `2.2`, `2.3` and `4.2` on the
 * `premise` and `split-panel` galleries at `square`.
 *
 * A coverless run has no cover, so its OPENING page (stamped `data-lattice-slide="4"`, not
 * `"4.2"`) stands in for one and keeps its number, as it keeps the run's footer line.
 */
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveChrome } = require('../../../tools/lib/resolve-chrome');
const { skipWithoutChrome } = require('../../helpers/chrome');

const ROOT = path.resolve(__dirname, '../../..');
const CSS = path.join(ROOT, 'dist/lattice-default.css');

// Each shape as the engine emits it: the number straight under the section (no Cell), or inside
// the Cell. `slide` is the page's own stamp; `shown` is what the ruling says the reader sees.
const PAGES = [
  { id: 'premise-opener', cls: 'premise lat-split-native', role: 'body', slide: '4', cell: false, shown: true },
  { id: 'premise-cont', cls: 'premise lat-split-native', role: 'body', slide: '4.2', cell: false, shown: false },
  { id: 'panel-opener', cls: 'split-panel pullquote lat-split-native', role: 'body', slide: '7', cell: false, shown: true },
  { id: 'panel-cont', cls: 'split-panel pullquote lat-split-native', role: 'body', slide: '7.2', cell: false, shown: false },
  { id: 'panel-closing', cls: 'split-panel pullquote lat-split-native', role: 'closing', slide: '7.3', cell: false, shown: false },
  { id: 'form-cover', cls: 'content lat-split-cover form', role: 'cover', slide: '2', cell: true, shown: true },
  { id: 'form-cont', cls: 'content form lat-split-native', role: 'body', slide: '2.2', cell: true, shown: false },
];

describe('a split run counts once: continuation pages carry no page number', () => {
  const exe = resolveChrome();
  let browser;
  let page;

  before(async () => {
    if (!exe) return;
    const puppeteer = require('puppeteer-core');
    browser = await puppeteer.launch({ executablePath: exe, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    page = await browser.newPage();
    const css = fs.readFileSync(CSS, 'utf8');
    const html = PAGES.map((p) => {
      const pag = `<span class="lat-pagination" id="${p.id}">${p.slide}</span>`;
      return `<section class="${p.cls}" data-split-role="${p.role}" data-split-run="1" data-lattice-slide="${p.slide}"`
        + ` data-lattice-pagination="${p.slide}" style="width:960px;height:540px">`
        + '<ul><li>member</li></ul>'
        + (p.cell ? `<div class="cell-footer">${pag}</div>` : pag)
        + '</section>';
    }).join('');
    await page.setContent(`<style>${css}</style><main>${html}</main>`, { waitUntil: 'load' });
  });

  after(async () => { if (browser) await browser.close(); });

  for (const p of PAGES) {
    test(`${p.id} (${p.role}, slide ${p.slide}) ${p.shown ? 'shows' : 'hides'} its page number`, async (t) => {
      { const why = skipWithoutChrome(exe); if (why) return t.skip(why); }
      const shown = await page.evaluate((id) => {
        const el = document.getElementById(id);
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      }, p.id);
      assert.equal(shown, p.shown, `slide ${p.slide}: the page number is ${shown ? 'drawn' : 'gone'}`);
    });
  }
});
