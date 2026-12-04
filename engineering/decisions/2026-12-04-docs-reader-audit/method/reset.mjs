
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
const page = await ctx.newPage();
for (const p of ['/components/comparison/verdict-grid/', '/plugins/math/']) {
  await page.goto('http://localhost:4321' + p, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {});
  await page.waitForTimeout(1500);
  console.log(p, JSON.stringify(await page.evaluate(() => { const b = document.querySelector('.specimen-reset'); const r = b.getBoundingClientRect(); const tl = document.querySelector('.specimen-faces'); const tabs = [...document.querySelectorAll('.specimen-face-btn')]; return { hiddenAttr: b.hidden, display: getComputedStyle(b).display, width: Math.round(r.width), disabled: b.disabled, tablistRole: tl.getAttribute('role'), tabsHaveControls: tabs.map((t) => t.getAttribute('aria-controls')), panels: document.querySelectorAll('.specimen [role="tabpanel"]').length, status: document.querySelector('.specimen-status').textContent }; })));
}
await browser.close();
