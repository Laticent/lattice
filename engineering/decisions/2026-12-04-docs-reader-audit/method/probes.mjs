
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const { chromium } = require('playwright');
const O = 'http://localhost:4321';
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const out = {};
async function mk(vp, force = true, dpr = 1) {
  const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, deviceScaleFactor: dpr, hasTouch: vp[0] < 900, isMobile: vp[0] < 700, serviceWorkers: 'block' });
  if (force) await ctx.route('**/*.css', async (route) => { try { const res = await route.fetch(); let body = await res.text(); body = body.replace(/font-display:\s*optional/g, 'font-display:swap'); await route.fulfill({ response: res, body }); } catch { await route.continue().catch(() => {}); } });
  return ctx;
}
async function settle(page) { await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {}); await page.evaluate(() => document.fonts.ready).catch(() => {}); await page.waitForTimeout(900); }

// 1. slide legibility
out.legibility = [];
for (const vp of [[390, 844], [820, 1180], [1440, 900]]) {
  const ctx = await mk(vp);
  const page = await ctx.newPage();
  for (const p of ['/components/comparison/verdict-grid/', '/components/evidence/kpi/', '/components/chart/bar/', '/plugins/math/', '/craft/themes/anatomy/', '/guides/status/', '/typography/']) {
    await page.goto(O + p, { waitUntil: 'load' }); await settle(page);
    // scroll the first frame into view so lazy islands hydrate
    await page.evaluate(() => { const f = document.querySelector('.specimen, .craft-lab'); if (f) f.scrollIntoView({ block: 'center' }); });
    await page.waitForTimeout(2500);
    const frames = page.frames().filter((f) => f !== page.mainFrame());
    let rec = null;
    for (const f of frames) {
      try {
        const el = await f.frameElement();
        const box = await el.boundingBox();
        if (!box || box.width < 50) continue;
        const natural = await el.evaluate((e) => e.offsetWidth);
        const inner = await f.evaluate(() => {
          const sizes = [];
          const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          let n;
          while ((n = w.nextNode())) { const t = n.nodeValue.trim(); if (t.length < 2) continue; const el = n.parentElement; if (!el) continue; const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') continue; const r = el.getBoundingClientRect(); if (r.width < 1) continue; sizes.push([parseFloat(cs.fontSize), t.length, el.tagName]); }
          return sizes;
        });
        if (!inner.length) continue;
        const scale = box.width / natural;
        const total = inner.reduce((a, s) => a + s[1], 0);
        const sorted = inner.slice().sort((a, b) => a[0] - b[0]);
        let acc = 0, median = sorted[0][0];
        for (const s of sorted) { acc += s[1]; if (acc >= total / 2) { median = s[0]; break; } }
        rec = { path: p, vw: vp[0], frameW: Math.round(box.width), natural, scale: Math.round(scale * 1000) / 1000, minPx: Math.round(sorted[0][0] * scale * 10) / 10, medianPx: Math.round(median * scale * 10) / 10, maxPx: Math.round(sorted[sorted.length - 1][0] * scale * 10) / 10, chars: total };
        break;
      } catch (_e) { /* cross-origin or detached */ }
    }
    out.legibility.push(rec || { path: p, vw: vp[0], none: true, nframes: frames.length });
  }
  await ctx.close();
}

// 2. sidebar
out.sidebar = [];
for (const vp of [[1440, 900], [1280, 800], [1920, 1080]]) {
  const ctx = await mk(vp); const page = await ctx.newPage();
  await page.goto(O + '/overview/', { waitUntil: 'load' }); await settle(page);
  out.sidebar.push(await page.evaluate(() => {
    const sb = document.querySelector('#starlight__sidebar'); const links = [...sb.querySelectorAll('a')];
    const vh = innerHeight; const visible = links.filter((a) => { const r = a.getBoundingClientRect(); return r.top >= 0 && r.bottom <= vh && r.height > 0; });
    const groups = [...sb.querySelectorAll('details')];
    return { vw: innerWidth, vh, links: links.length, visibleWithoutScroll: visible.length, lastVisible: visible[visible.length - 1]?.innerText.trim(), scrollH: sb.scrollHeight, clientH: sb.clientHeight, groups: groups.length, openGroups: groups.filter((g) => g.open).length, topLevel: [...sb.querySelectorAll(':scope > .sidebar-content > ul > li, :scope ul.top-level > li')].map((li) => (li.querySelector('summary, a')?.innerText || '').trim().split('\n')[0]) };
  }));
  await ctx.close();
}

// 3. mid-flip screenshots
{
  const ctx = await mk([1440, 900], true, 2); const page = await ctx.newPage();
  await page.goto(O + '/components/comparison/verdict-grid/', { waitUntil: 'load' }); await settle(page); await page.waitForTimeout(2000);
  const spec = page.locator('.specimen').first();
  await spec.scrollIntoViewIfNeeded();
  await spec.screenshot({ path: '/workspace/audit/shots/flip-0-before.png' });
  // slow the animation 6x through the Web Animations API so a still frame can be taken at a known phase
  await page.locator('.specimen-face-btn[data-face="source"]').click();
  await page.evaluate(() => { for (const a of document.getAnimations()) { if (a.animationName === 'll-flip') { a.pause(); a.currentTime = 105; } } });
  await page.waitForTimeout(60);
  await spec.screenshot({ path: '/workspace/audit/shots/flip-1-30pct.png' });
  const names = await page.evaluate(() => document.getAnimations().map((a) => a.animationName + '@' + Math.round(a.currentTime)));
  await page.evaluate(() => { for (const a of document.getAnimations()) { if (a.animationName === 'll-flip') { a.currentTime = 160; } } });
  await page.waitForTimeout(60);
  await spec.screenshot({ path: '/workspace/audit/shots/flip-2-46pct.png' });
  await page.evaluate(() => { for (const a of document.getAnimations()) { if (a.animationName === 'll-flip') { a.currentTime = 250; } } });
  await page.waitForTimeout(260);
  await spec.screenshot({ path: '/workspace/audit/shots/flip-3-71pct.png' });
  await page.evaluate(() => { for (const a of document.getAnimations()) { if (a.animationName === 'll-flip') { a.finish(); } } });
  await page.waitForTimeout(500);
  await spec.screenshot({ path: '/workspace/audit/shots/flip-4-after.png' });
  out.flip = { animations: names };
  await ctx.close();
}

// 4. cold first-visit vs designed fonts
for (const [label, force] of [['cold', false], ['designed', true]]) {
  for (const p of ['/overview/', '/libraries/', '/libraries/suono/learn/', '/features/']) {
    const ctx = await mk([1440, 900], force, 1); const page = await ctx.newPage();
    await page.goto(O + p, { waitUntil: 'load' }); await settle(page);
    await page.screenshot({ path: '/workspace/audit/shots/font-' + label + '-' + p.replace(/\//g, '_').replace(/^_|_$/g, '') + '.png', clip: { x: 0, y: 0, width: 1440, height: 620 } });
    await ctx.close();
  }
}
fs.writeFileSync('/workspace/audit/data/probes.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
await browser.close();
