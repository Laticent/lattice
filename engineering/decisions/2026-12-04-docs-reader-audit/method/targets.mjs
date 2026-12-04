
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
const page = await ctx.newPage();
for (const p of ['/craft/themes/anatomy/', '/guides/authoring/', '/reference/front-matter/', '/libraries/suono/learn/', '/plugins/math/', '/components/comparison/verdict-grid/', '/libraries/suono/', '/faq/']) {
  await page.goto('http://localhost:4321' + p, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(500);
  const res = await page.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.01; };
    const out = {}; let total = 0, lt24 = 0, lt44 = 0;
    for (const el of document.querySelectorAll('a[href], button, [role="button"], [role="tab"], input, select, summary, label[for]')) {
      if (!vis(el)) continue; const cs = getComputedStyle(el); if (cs.display === 'inline' && el.closest('p, li, td, dd, figcaption, blockquote')) continue;
      const r = el.getBoundingClientRect(); total++; const m = Math.min(r.width, r.height); if (m < 44) lt44++;
      if (m < 24) { lt24++; const k = el.tagName.toLowerCase() + '.' + (el.className?.toString().split(/\s+/).slice(0, 2).join('.')) + ' [' + (el.closest('main') ? 'main' : 'chrome') + '] ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' "' + (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 18) + '"'; const kk = k.replace(/"[^"]*"$/, '').replace(/\d+x/, 'Nx'); out[kk] = out[kk] || { n: 0, ex: k }; out[kk].n++; }
    }
    return { total, lt24, lt44, kinds: Object.values(out).sort((a, b) => b.n - a.n).slice(0, 5).map((o) => o.n + '× ' + o.ex) };
  });
  console.log(p, JSON.stringify(res));
}
await browser.close();
