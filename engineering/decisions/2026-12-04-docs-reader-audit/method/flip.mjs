
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const { chromium } = require('playwright');
const O = 'http://localhost:4321';
const browser = await chromium.launch({ args: ['--no-sandbox'] });
for (const [name, vp] of [['d1440', [1440, 900]], ['m390', [390, 844]]]) {
  const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, deviceScaleFactor: 2, hasTouch: vp[0] < 900, isMobile: vp[0] < 700, serviceWorkers: 'block' });
  await ctx.route('**/*.css', async (route) => { try { const res = await route.fetch(); let body = await res.text(); body = body.replace(/font-display:\s*optional/g, 'font-display:swap'); await route.fulfill({ response: res, body }); } catch { await route.continue().catch(() => {}); } });
  const page = await ctx.newPage();
  await page.goto(O + '/components/comparison/verdict-grid/', { waitUntil: 'load' });
  await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(2500);
  const rectOf = () => page.evaluate(() => { const r = document.querySelector('.specimen').getBoundingClientRect(); const b = document.querySelector('.specimen-bar').getBoundingClientRect(); const h = document.querySelector('header').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, barTop: b.top, barBottom: b.bottom, headerBottom: h.bottom, scrollY: window.scrollY }; });
  const shot = async (file) => { const r = await rectOf(); const pad = 24; await page.screenshot({ path: file, clip: { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: Math.min(vp[0], r.w + pad * 2), height: Math.min(vp[1] - Math.max(0, r.y - pad), r.h + pad * 2) } }); return r; };
  const before = await shot('/workspace/audit/shots/flipB-' + name + '-0.png');
  // Phase A: 30% (preview face turning away)
  await page.locator('.specimen-face-btn[data-face="source"]').click();
  await page.evaluate(() => { for (const a of document.getAnimations()) if (a.animationName === 'll-flip') { a.pause(); a.currentTime = 105; } });
  await page.waitForTimeout(40);
  await shot('/workspace/audit/shots/flipB-' + name + '-1.png');
  // let the JS timers finish (swap at 175ms, unlock at 350ms), then replay the second half as a still
  await page.evaluate(() => { for (const a of document.getAnimations()) if (a.animationName === 'll-flip') a.finish(); });
  await page.waitForTimeout(700);
  const after = await shot('/workspace/audit/shots/flipB-' + name + '-3.png');
  // back to preview: capture the editor face mid-turn
  await page.locator('.specimen-face-btn[data-face="preview"]').click();
  await page.evaluate(() => { for (const a of document.getAnimations()) if (a.animationName === 'll-flip') { a.pause(); a.currentTime = 110; } });
  await page.waitForTimeout(40);
  await shot('/workspace/audit/shots/flipB-' + name + '-2.png');
  console.log(name, 'before', JSON.stringify(before), 'afterEdit', JSON.stringify(after));
  await ctx.close();
}
await browser.close();
