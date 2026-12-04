
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const { chromium } = require('playwright');
const O = 'http://localhost:4321';
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const pages = ['/components/comparison/verdict-grid/', '/components/evidence/kpi/', '/components/chart/gantt/', '/components/anchor/title/', '/components/statement/quote/', '/components/legal/statute-stack/', '/plugins/math/', '/plugins/mermaid/'];
for (const [name, vp] of [['d1440', [1440, 900]], ['m390', [390, 844]]]) {
  const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: vp[0] < 900, isMobile: vp[0] < 700, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  for (const p of pages) {
    await page.goto(O + p, { waitUntil: 'load' });
    await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {});
    await page.waitForTimeout(1200);
    const h = () => page.evaluate(() => Math.round(document.querySelector('.specimen').getBoundingClientRect().height));
    const a = await h();
    await page.locator('.specimen-face-btn[data-face="source"]').click();
    await page.waitForTimeout(500);
    const b = await h();
    console.log(name, p.padEnd(40), 'preview', a, 'edit', b, 'jump', b - a);
  }
  await ctx.close();
}
await browser.close();
