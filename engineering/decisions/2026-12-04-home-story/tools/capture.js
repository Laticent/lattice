
// Audit capture for the home page. Run: NODE_PATH=/workspace/lattice/node_modules node capture.js
const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');
const OUT = '/workspace/audit-shots';
fs.mkdirSync(OUT, { recursive: true });
const URL = 'http://localhost:4321/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function settle(page) {
  // scroll through the page so client:visible islands hydrate and live slides render
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  const vh = await page.evaluate(() => innerHeight);
  for (let y = 0; y < h; y += Math.round(vh * 0.6)) {
    await page.evaluate((yy) => scrollTo(0, yy), y);
    await sleep(450);
  }
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await sleep(1500);
  await page.evaluate(() => scrollTo(0, 0));
  await sleep(800);
}

async function run() {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--force-color-profile=srgb'] });
  const report = {};
  const widths = [[1440, 900], [820, 1180], [390, 844]];
  for (const mode of ['light', 'dark']) {
    for (const [w, h] of widths) {
      const page = await browser.newPage();
      await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
      await page.evaluateOnNewDocument((m) => { try { localStorage.setItem('lattice-docs-mode', m); } catch {} }, mode);
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
      page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
      await page.goto(URL, { waitUntil: 'networkidle2', timeout: 120000 });
      await page.evaluate(() => document.fonts.ready);
      await sleep(600);
      const key = mode + '-' + w;
      // first screen: as it looks right after load (sketch on frame 0 or early)
      await page.screenshot({ path: path.join(OUT, 'first-' + key + '-t0.jpg'), type: 'jpeg', quality: 80 });
      // let the hero sketch play to its end (12s x 2 = 24s) only once per mode at 1440 and 390
      await settle(page);
      // finish the hero animation: jump every animation to its end
      await page.evaluate(() => {
        const wt = document.querySelector('.wt');
        if (!wt) return;
        wt.classList.remove('wt-hold');
        for (const a of wt.getAnimations({ subtree: true })) { try { a.finish(); } catch {} }
      });
      await sleep(300);
      await page.screenshot({ path: path.join(OUT, 'first-' + key + '-end.jpg'), type: 'jpeg', quality: 80 });
      const metrics = await page.evaluate(() => {
        const secs = [...document.querySelectorAll('main > section')].map((s, i) => {
          const r = s.getBoundingClientRect();
          const h2 = s.querySelector('h1,h2');
          return { i, top: Math.round(r.top + scrollY), height: Math.round(r.height), head: h2 ? h2.textContent.trim().replace(/\s+/g, ' ').slice(0, 70) : '' };
        });
        const cta = document.querySelector('main a[href*="studio"]');
        const cr = cta ? cta.getBoundingClientRect() : null;
        const wt = document.querySelector('.wt-win');
        const wr = wt ? wt.getBoundingClientRect() : null;
        return {
          pageHeight: document.documentElement.scrollHeight,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth, innerHeight,
          sections: secs,
          ctaBottom: cr ? Math.round(cr.bottom + scrollY) : null,
          sketchTop: wr ? Math.round(wr.top + scrollY) : null,
          sketchBottom: wr ? Math.round(wr.bottom + scrollY) : null,
          h1: (() => { const e = document.querySelector('h1'); const r = e.getBoundingClientRect(); return { top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY), fontSize: getComputedStyle(e).fontSize }; })(),
        };
      });
      report[key] = { metrics, errors };
      // full page, as JPEG
      await page.screenshot({ path: path.join(OUT, 'full-' + key + '.jpg'), type: 'jpeg', quality: 72, fullPage: true });
      // per-section crops
      for (const s of metrics.sections) {
        const clipH = Math.min(s.height, 4000);
        await page.screenshot({ path: path.join(OUT, 'sec' + s.i + '-' + key + '.jpg'), type: 'jpeg', quality: 78, clip: { x: 0, y: s.top, width: w, height: clipH }, captureBeyondViewport: true });
      }
      await page.close();
    }
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log('done', Object.keys(report));
}
run().catch((e) => { console.error(e); process.exit(1); });
