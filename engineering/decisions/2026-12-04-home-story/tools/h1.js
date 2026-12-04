
const puppeteer = require('puppeteer');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  const out = {};
  for (const w of [1024, 1100, 1180, 1280, 1366, 1440, 1536, 1680, 1920, 2560]) {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: 900, deviceScaleFactor: 1 });
    await page.goto('http://localhost:4321/', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.evaluate(() => document.fonts.ready);
    await sleep(500);
    out[w] = await page.evaluate(() => {
      const h1 = document.querySelector('h1');
      const res = [];
      for (const s of h1.querySelectorAll('span')) {
        const range = document.createRange();
        range.selectNodeContents(s);
        const tops = new Set();
        for (const r of range.getClientRects()) tops.add(Math.round(r.top));
        res.push(s.textContent + ' => ' + tops.size + ' line(s)');
      }
      const lead = document.querySelector('h1 + p');
      const lr = document.createRange(); lr.selectNodeContents(lead);
      const lt = new Set(); for (const r of lr.getClientRects()) lt.add(Math.round(r.top));
      return { font: getComputedStyle(h1).fontSize, col: Math.round(h1.getBoundingClientRect().width), sentences: res, leadLines: lt.size };
    });
    await page.close();
  }
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
