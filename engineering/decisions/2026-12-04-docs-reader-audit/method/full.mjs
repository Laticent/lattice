
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const { chromium } = require('playwright');
const O = 'http://localhost:4321';
const paths = process.argv.slice(3);
const vpName = process.argv[2];
const VP = { d1440: [1440, 900, 1], m390: [390, 844, 2], t820: [820, 1180, 1] }[vpName];
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] }, deviceScaleFactor: VP[2], hasTouch: VP[0] < 900, isMobile: VP[0] < 700, serviceWorkers: 'block' });
await ctx.route('**/*.css', async (route) => { try { const res = await route.fetch(); let body = await res.text(); body = body.replace(/font-display:\s*optional/g, 'font-display:swap'); await route.fulfill({ response: res, body }); } catch { await route.continue().catch(() => {}); } });
const page = await ctx.newPage();
fs.mkdirSync('/workspace/audit/shots/full-' + vpName, { recursive: true });
for (const p of paths) {
  await page.goto(O + p, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  // walk the page so client:visible islands hydrate and slides render
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < h; y += VP[1] * 0.8) { await page.evaluate((yy) => window.scrollTo(0, yy), y); await page.waitForTimeout(350); }
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(900);
  const name = p.replace(/\//g, '_').replace(/^_|_$/g, '');
  await page.screenshot({ path: '/workspace/audit/shots/full-' + vpName + '/' + name + '.jpg', type: 'jpeg', quality: 70, fullPage: true });
  console.log(vpName, p, h);
}
await browser.close();
