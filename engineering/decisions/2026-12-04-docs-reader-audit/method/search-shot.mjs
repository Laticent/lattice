
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
await ctx.route('**/*.css', async (route) => { try { const res = await route.fetch(); let body = await res.text(); body = body.replace(/font-display:\s*optional/g, 'font-display:swap'); await route.fulfill({ response: res, body }); } catch { await route.continue().catch(() => {}); } });
const page = await ctx.newPage();
await page.goto('http://localhost:4321/overview/', { waitUntil: 'load' });
await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {});
await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(600);
for (const q of ['verdict-grid', 'waterfall', 'karaoke captions']) {
  await page.keyboard.press('Control+k');
  const input = page.locator('[cmdk-input]').first();
  await input.waitFor({ state: 'visible', timeout: 5000 });
  await input.fill(q);
  await page.waitForTimeout(1500);
  const box = await page.locator('[role="dialog"]').first().boundingBox();
  await page.screenshot({ path: '/workspace/audit/shots/searchq-' + q.replace(/\s+/g, '-') + '.png', clip: { x: box.x - 24, y: box.y - 24, width: box.width + 48, height: Math.min(box.height + 48, 520) } });
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
}
await browser.close();
