
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
const page = await ctx.newPage();
await page.goto('http://localhost:4321/overview/', { waitUntil: 'load' });
await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {});
await page.waitForTimeout(800);
const queries = ['verdict-grid', 'waterfall', 'gantt', 'capacity', 'speaker notes', 'export PowerPoint', 'present', 'share a deck', 'Compose', 'Coach', 'Suono', 'karaoke captions', 'math', 'KaTeX', 'undo history', 'pricing', 'install', 'brand colors', 'dark mode', 'iPhone'];
for (const q of queries) {
  await page.keyboard.press('Control+k');
  const input = page.locator('[cmdk-input]').first();
  await input.waitFor({ state: 'visible', timeout: 5000 });
  await input.fill(q);
  await page.waitForTimeout(1300);
  const items = await page.evaluate(() => [...document.querySelectorAll('[cmdk-group]')].map((g) => ({ group: (g.querySelector('[cmdk-group-heading]')?.textContent || '').trim(), items: [...g.querySelectorAll('[cmdk-item]')].map((i) => { const _a = i.querySelector('a') || i.closest('a'); return (i.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 70) + (i.getAttribute('data-value') ? '' : ''); }).slice(0, 6) })));
  const _hrefs = await page.evaluate(() => [...document.querySelectorAll('[cmdk-item]')].map((i) => i.getAttribute('data-href') || i.querySelector('a')?.getAttribute('href') || '').filter(Boolean).slice(0, 8));
  console.log('Q: ' + q);
  for (const g of items) if (g.items.length) console.log('   [' + g.group + '] ' + g.items.join(' | '));
  if (!items.some((g) => g.items.length)) console.log('   (no results)');
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
}
await page.keyboard.press('Control+k'); await page.locator('[cmdk-input]').first().fill('verdict-grid'); await page.waitForTimeout(1300);
await page.screenshot({ path: '/workspace/audit/shots/search-verdict-grid.png' });
await browser.close();
