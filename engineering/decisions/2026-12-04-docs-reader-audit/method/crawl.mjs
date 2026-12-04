
// Page census + responsive measurements over the locally built docs site.
// Usage: node crawl.mjs <engine: chromium|webkit> <viewportsCsv> <outJson> [shots: none|fold|full] [familiesCsv]
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { listPages } from './pages.mjs';

const require = createRequire('/workspace/lattice/docs/package.json');
const pw = require('playwright');

const ENGINE = process.argv[2] || 'chromium';
const VPS = (process.argv[3] || 'd1440').split(',');
const OUT = process.argv[4] || '/workspace/audit/data/crawl.json';
const SHOTS = process.argv[5] || 'none';
const FAMS = process.argv[6] ? process.argv[6].split(',') : null;
const ORIGIN = 'http://localhost:4321';
const VIEWPORTS = {
  d1920: { width: 1920, height: 1080, dpr: 1, touch: false },
  d1440: { width: 1440, height: 900, dpr: 1, touch: false },
  d1280: { width: 1280, height: 800, dpr: 1, touch: false },
  t1024: { width: 1024, height: 768, dpr: 1, touch: true },
  t820: { width: 820, height: 1180, dpr: 2, touch: true },
  m390: { width: 390, height: 844, dpr: 3, touch: true },
  m320: { width: 320, height: 568, dpr: 2, touch: true },
};

const pages = listPages().filter((p) => !p.redirect && p.family !== 'internal' && p.family !== 'home' && (!FAMS || FAMS.includes(p.family)));

// Runs in the page. Returns plain data only.
function measure(vpName) {
  const de = document.documentElement;
  const vw = de.clientWidth, vh = window.innerHeight;
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.01; };
  const short = (el) => { let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; const c = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 3).join('.'); if (c) s += '.' + c; return s.slice(0, 90); };
  const pathOf = (el) => { const parts = []; let e = el; for (let i = 0; e && e !== document.body && i < 4; i++, e = e.parentElement) parts.unshift(short(e)); return parts.join(' > '); };
  const main = document.querySelector('main') || document.body;

  // 1. page-level horizontal overflow
  const overflow = de.scrollWidth - vw;
  // 2. offenders: visible elements poking past the right edge, not clipped by a scroller/clipper ancestor
  const clipped = (el) => { for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const ox = getComputedStyle(e).overflowX; if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') return true; } return false; };
  const offenders = [];
  if (overflow > 2) {
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (r.right > vw + 2 && r.left < vw + 400 && !clipped(el) && getComputedStyle(el).position !== 'fixed') {
        offenders.push({ sel: pathOf(el), over: Math.round(r.right - vw), w: Math.round(r.width) });
      }
    }
    offenders.sort((a, b) => b.over - a.over);
  }
  // 3. inner horizontal scrollers (tables, code) — content the reader must scroll sideways to read
  const scrollers = [];
  for (const el of main.querySelectorAll('*')) {
    if (el.scrollWidth - el.clientWidth > 4) {
      const ox = getComputedStyle(el).overflowX;
      if ((ox === 'auto' || ox === 'scroll') && vis(el)) {
        const kind = el.querySelector('table') || el.tagName === 'TABLE' ? 'table' : (el.tagName === 'PRE' || el.querySelector('pre, code, .cm-editor')) ? 'code' : 'other';
        scrollers.push({ kind, sel: short(el), hidden: Math.round(el.scrollWidth - el.clientWidth), focusable: el.tabIndex >= 0 });
      }
    }
  }
  // 4. text sizes in main
  const sizes = {}; let minFs = 99; const tiny = [];
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  let n; let chars = 0;
  while ((n = walker.nextNode())) {
    const t = n.nodeValue.trim(); if (t.length < 2) continue;
    const el = n.parentElement; if (!el || !vis(el)) continue;
    if (el.closest('svg, iframe, .sr-only, [aria-hidden="true"]')) continue;
    const fs = Math.round(parseFloat(getComputedStyle(el).fontSize) * 10) / 10;
    sizes[fs] = (sizes[fs] || 0) + t.length; chars += t.length;
    if (fs < minFs) minFs = fs;
    if (fs < 12 && tiny.length < 6) tiny.push({ fs, text: t.slice(0, 40), sel: short(el) });
  }
  const tinyChars = Object.entries(sizes).filter(([k]) => Number(k) < 12).reduce((a, [, v]) => a + v, 0);
  // 5. tap targets
  const targets = [...document.querySelectorAll('a[href], button, [role="button"], [role="tab"], input, select, summary, label[for]')].filter(vis);
  let small24 = 0, small44 = 0, total = 0; const smallEx = [];
  for (const el of targets) {
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > de.scrollHeight) continue;
    const cs = getComputedStyle(el);
    const inline = cs.display === 'inline' && el.closest('p, li, td, dd, figcaption, blockquote');
    if (inline) continue; // WCAG 2.5.8 exempts targets in a sentence
    total++;
    const m = Math.min(r.width, r.height);
    if (m < 24) { small24++; }
    if (m < 44) { small44++; if (smallEx.length < 8) smallEx.push({ sel: short(el), text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height), inMain: !!el.closest('main') }); }
  }
  // 6. line length of body paragraphs in main
  const cpls = [];
  for (const p of main.querySelectorAll('p')) {
    if (!vis(p) || p.closest('iframe, figure, .cm-editor, table, li')) continue;
    const text = p.innerText.trim(); if (text.length < 120) continue;
    const cs = getComputedStyle(p); let lh = parseFloat(cs.lineHeight); if (!lh) lh = parseFloat(cs.fontSize) * 1.5;
    const lines = Math.max(1, Math.round(p.getBoundingClientRect().height / lh));
    if (lines >= 2) cpls.push(Math.round(text.length / lines));
  }
  cpls.sort((a, b) => a - b);
  const median = cpls.length ? cpls[Math.floor(cpls.length / 2)] : null;
  // 7. live slide frames
  const frames = [];
  for (const f of document.querySelectorAll('iframe')) {
    if (!vis(f)) continue;
    const r = f.getBoundingClientRect();
    const host = f.closest('.specimen, .craft-lab, .live-frame, figure, [data-deck-preview], .cat-demo, section') ;
    const kind = f.closest('.specimen') ? 'specimen' : f.closest('.craft-lab') ? 'craftlab' : f.closest('.live-frame') ? 'liveframe' : 'other';
    // rendered slide width: the scaled width of the 1280px stage
    frames.push({ kind, w: Math.round(r.width), h: Math.round(r.height), host: host ? short(host) : '' });
  }
  // 8. page length
  const height = de.scrollHeight;
  // 9. sticky/fixed chrome at the top
  let topChrome = 0;
  for (const el of document.querySelectorAll('header, nav, [class*="subbar"], .csub')) {
    const cs = getComputedStyle(el); if ((cs.position === 'fixed' || cs.position === 'sticky') && vis(el)) { const r = el.getBoundingClientRect(); if (r.top < 4 && r.width > vw * 0.6) topChrome = Math.max(topChrome, r.bottom); }
  }
  // 10-12. structure and wayfinding
  const txt = (el) => (el ? el.innerText.replace(/\s+/g, ' ').trim() : '');
  const h1s = [...document.querySelectorAll('h1')].filter(vis).map(txt);
  const h2s = [...main.querySelectorAll('h2')].filter(vis).map(txt);
  const firstP = [...main.querySelectorAll('p')].filter(vis).map(txt).find((t) => t.length > 40) || '';
  const h1el = [...document.querySelectorAll('h1')].find(vis);
  const firstH1Bottom = h1el ? Math.round(h1el.getBoundingClientRect().bottom + window.scrollY) : null;
  const sidebar = [...document.querySelectorAll('#starlight__sidebar, .sidebar-pane, .clayout-nav, nav.sidebar')].find(vis) || null;
  const toc = [...document.querySelectorAll('.right-sidebar starlight-toc, .right-sidebar, .cat-toc, mobile-starlight-toc')].find(vis) || null;
  const pager = [...document.querySelectorAll('.pagination-links, .cat-pager, [class*="pager"]')].find(vis) || null;
  const crumbs = [...document.querySelectorAll('[aria-label*="readcrumb" i], .cat-crumbs, .demo-bar-crumbs')].find(vis) || null;
  const nextHeading = h2s.find((h) => /next|where to go|read next|go deeper|see also|related|keep going|what to read/i.test(h)) || '';
  const header = [...document.querySelectorAll('header')].find((h) => vis(h) && h.getBoundingClientRect().top < 10 && h.querySelector('a[href*="studio"], a[href*="components"]')) || null;
  const st = (el) => { if (!el) return null; const cs = getComputedStyle(el); return { fs: Math.round(parseFloat(cs.fontSize) * 10) / 10, ff: cs.fontFamily.split(',')[0].replace(/"/g, '').trim(), fw: cs.fontWeight, lh: Math.round(parseFloat(cs.lineHeight) * 10) / 10 || cs.lineHeight, ls: cs.letterSpacing }; };
  const bodyP = [...main.querySelectorAll('p')].filter(vis).find((p) => p.innerText.trim().length > 120 && !p.closest('figure, aside, li, table'));
  const h2el = [...main.querySelectorAll('h2')].find(vis);
  const typo = { h1: st(h1el), h2: st(h2el), p: st(bodyP), code: st([...main.querySelectorAll('pre code, pre')].find(vis)) };
  const mainRect = (bodyP || main).getBoundingClientRect();
  const colW = Math.round(mainRect.width), colL = Math.round(mainRect.left);
  const footer = [...document.querySelectorAll('footer')].find(vis);
  const footLinks = footer ? [...footer.querySelectorAll('a')].map(txt).filter(Boolean).slice(0, 14) : [];
  const paletteCtl = !!document.querySelector('header select, header [role="combobox"], header button[aria-label*="alette" i], header [aria-label*="heme" i]');
  const searchCtl = !!document.querySelector('header [aria-label*="earch" i], header button[data-open-modal], header site-search');
  const navCurrent = [...document.querySelectorAll('header a[aria-current], header [aria-current="page"]')].map(txt).filter(Boolean);
  const actions = {};
  for (const el of main.querySelectorAll('a, button')) { if (!vis(el)) continue; const t = txt(el) || el.getAttribute('aria-label') || ''; if (!t || t.length > 40) continue; actions[t] = (actions[t] || 0) + 1; }
  const links = [...main.querySelectorAll('a[href]')].filter(vis).map((a) => a.getAttribute('href'));
  const ext = links.filter((h) => /^https?:/.test(h));
  const gh = ext.filter((h) => /github\.com/.test(h));
  const words = (main.innerText.match(/\S+/g) || []).length;
  return {
    vp: vpName, vw, vh, overflow, offenders: offenders.slice(0, 5), scrollers: scrollers.slice(0, 12), nScrollers: scrollers.length,
    minFs, tinyChars, chars, tiny, sizes, targets: { total, small24, small44, ex: smallEx }, cpl: { median, max: cpls[cpls.length - 1] || null, n: cpls.length },
    frames, height, screens: Math.round((height / vh) * 10) / 10, topChrome: Math.round(topChrome),
    h1s, h2s, firstP: firstP.slice(0, 400), firstH1Bottom, hasSidebar: !!sidebar, hasToc: !!toc, hasPager: !!pager, pagerText: pager ? txt(pager).slice(0, 160) : '',
    hasCrumbs: !!crumbs, nextHeading, hasHeader: !!header, headerH: header ? Math.round(header.getBoundingClientRect().height) : 0, typo, colW, colL, hasFooter: !!footer, footLinks, paletteCtl, searchCtl, navCurrent, actions, nLinks: links.length, nExt: ext.length, nGithub: gh.length, words,
    title: document.title, desc: document.querySelector('meta[name="description"]')?.content || '',
    nCode: main.querySelectorAll('pre').length, nTables: main.querySelectorAll('table').length, nImgs: [...main.querySelectorAll('img, picture, svg')].filter(vis).length, nIframes: document.querySelectorAll('iframe').length,
  };
}

const browser = await pw[ENGINE].launch(ENGINE === 'chromium' ? { args: ['--no-sandbox'] } : {});
const results = [];
const CONC = Number(process.env.CONC || 5);

async function forceFonts(ctx) {
  // The site ships font-display: optional; measure and photograph the DESIGNED state (webfonts applied).
  await ctx.route('**/*.css', async (route) => {
    try {
      const res = await route.fetch();
      let body = await res.text();
      body = body.replace(/font-display:\s*optional/g, 'font-display:swap');
      await route.fulfill({ response: res, body });
    } catch (_e) { await route.continue().catch(() => {}); }
  });
}

for (const vpName of VPS) {
  const vp = VIEWPORTS[vpName];
  const queue = pages.slice();
  let done = 0;
  async function worker() {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: SHOTS === 'none' ? 1 : Math.min(vp.dpr, 2), hasTouch: vp.touch, isMobile: ENGINE !== 'firefox' && vp.touch && vp.width < 700, serviceWorkers: 'block', reducedMotion: 'no-preference' });
    await forceFonts(ctx);
    const page = await ctx.newPage();
    const errs = [];
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
    page.on('pageerror', (e) => errs.push('PAGEERROR ' + String(e).slice(0, 200)));
    while (queue.length) {
      const p = queue.shift();
      errs.length = 0;
      const rec = { path: p.path, family: p.family, vp: vpName, engine: ENGINE };
      try {
        await page.goto(ORIGIN + p.path, { waitUntil: 'load', timeout: 45000 });
        await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready).catch(() => {});
        await page.waitForTimeout(350);
        Object.assign(rec, await page.evaluate(measure, vpName));
        rec.errors = errs.slice(0, 5);
        if (SHOTS !== 'none') {
          const name = (p.path.replace(/\//g, '_').replace(/^_|_$/g, '') || 'home').replace(/\.html$/, '');
          const dir = '/workspace/audit/shots/' + vpName; fs.mkdirSync(dir, { recursive: true });
          await page.screenshot({ path: dir + '/' + name + '.jpg', type: 'jpeg', quality: 72, fullPage: SHOTS === 'full' });
        }
      } catch (e) { rec.error = String(e).slice(0, 300); }
      results.push(rec);
      done++;
      if (done % 25 === 0) console.log(vpName, done + '/' + pages.length);
    }
    await ctx.close();
  }
  await Promise.all(Array.from({ length: CONC }, worker));
  fs.writeFileSync(OUT, JSON.stringify(results));
  console.log('viewport done', vpName, results.length);
}
await browser.close();
fs.writeFileSync(OUT, JSON.stringify(results));
console.log('DONE', results.length, 'records →', OUT);
