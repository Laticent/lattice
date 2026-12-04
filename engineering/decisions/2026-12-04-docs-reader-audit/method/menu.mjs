
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--no-sandbox'] });
for (const [name, vp, path] of [['m390-docs', [390, 844], '/getting-started/'], ['m390-comp', [390, 844], '/components/comparison/verdict-grid/'], ['m390-cat', [390, 844], '/libraries/suono/learn/'], ['t820-docs', [820, 1180], '/getting-started/']]) {
  const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, deviceScaleFactor: 2, hasTouch: true, isMobile: vp[0] < 700, serviceWorkers: 'block' });
  await ctx.route('**/*.css', async (route) => { try { const res = await route.fetch(); let body = await res.text(); body = body.replace(/font-display:\s*optional/g, 'font-display:swap'); await route.fulfill({ response: res, body }); } catch { await route.continue().catch(() => {}); } });
  const page = await ctx.newPage();
  await page.goto('http://localhost:4321' + path, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {});
  await page.waitForTimeout(800);
  const btns = await page.evaluate(() => [...document.querySelectorAll('header button, header a, starlight-menu-button button')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 30) + ' ' + Math.round(b.getBoundingClientRect().width) + 'x' + Math.round(b.getBoundingClientRect().height)));
  console.log(name, 'header controls:', btns.join(' | '));
  const menu = page.locator('starlight-menu-button button, header button[aria-label*="enu" i]').first();
  if (await menu.count()) {
    await menu.click(); await page.waitForTimeout(700);
    const info = await page.evaluate(() => { const sb = document.querySelector('#starlight__sidebar, [role="dialog"]'); if (!sb) return null; const links = [...sb.querySelectorAll('a')].filter((a) => a.getBoundingClientRect().height > 0); return { links: links.length, scrollH: sb.scrollHeight, clientH: sb.clientHeight, first: links.slice(0, 12).map((a) => a.innerText.trim().split('\n')[0]) }; });
    console.log(name, 'menu:', JSON.stringify(info));
    await page.screenshot({ path: '/workspace/audit/shots/menu-' + name + '.jpg', type: 'jpeg', quality: 72 });
  } else console.log(name, 'no menu button');
  await ctx.close();
}
await browser.close();
