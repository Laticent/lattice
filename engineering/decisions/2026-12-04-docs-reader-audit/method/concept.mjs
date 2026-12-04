
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--no-sandbox'] });
for (const [name, vp] of [['d1440', { width: 1440, height: 900 }], ['m390', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: name === 'm390', isMobile: name === 'm390', serviceWorkers: 'block' });
  await ctx.route('**/*.css', async (route) => { const res = await route.fetch(); let body = await res.text(); body = body.replace(/font-display:\s*optional/g, 'font-display:swap'); await route.fulfill({ response: res, body }); });
  const page = await ctx.newPage();
  await page.goto('http://localhost:4321/model/concepts/', { waitUntil: 'load' });
  await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  const info = await page.evaluate(() => { const cw = document.querySelector('[data-cw]'); const r = cw.getBoundingClientRect(); return { cwHeight: Math.round(r.height), cwTop: Math.round(r.top + scrollY), docH: document.documentElement.scrollHeight, nodes: document.querySelectorAll('[data-graph] *').length }; });
  console.log(name, JSON.stringify(info));
  const steps = name === 'd1440' ? [0, 400, 800, 1200, 1600, 2000] : [0, 500, 1000, 1500, 2000, 2500];
  for (const y of steps) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(500);
    await page.screenshot({ path: '/workspace/audit/shots/concept-' + name + '-' + y + '.jpg', type: 'jpeg', quality: 70 });
  }
  await ctx.close();
}
await browser.close();
