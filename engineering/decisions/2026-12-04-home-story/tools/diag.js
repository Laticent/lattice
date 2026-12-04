
const puppeteer = require('puppeteer');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.goto('http://localhost:4321/', { waitUntil: 'networkidle2', timeout: 120000 });
  await page.evaluate(() => document.fonts.ready);
  await sleep(800);
  const out = await page.evaluate(() => {
    const wt = document.querySelector('.wt');
    const win = wt.querySelector('.wt-win');
    const ptr = wt.querySelector('.wt-ptr');
    const n2 = wt.querySelector('.wt-s2 .wt-n');
    const n1 = wt.querySelector('.wt-s1 .wt-n');
    const n3 = wt.querySelector('.wt-s3 .wt-n');
    wt.classList.remove('wt-hold');
    const anims = wt.getAnimations({ subtree: true });
    const res = { count: anims.length, winWidth: win.getBoundingClientRect().width, rows: [] };
    const ptrAnims = anims.filter((a) => a.effect && a.effect.target === ptr).map((a) => a.animationName);
    res.ptrAnims = ptrAnims;
    res.ptrDisplay = getComputedStyle(ptr).display;
    for (const t of [0, 300, 1300, 2100, 2400, 2600, 3300, 4700, 7900, 8300, 8600, 9200, 10400, 10600, 11700, 11999]) {
      for (const a of anims) { a.pause(); a.currentTime = t; }
      const wr = win.getBoundingClientRect();
      const pr = ptr.getBoundingClientRect();
      const cs2 = getComputedStyle(n2), cs1 = getComputedStyle(n1), cs3 = getComputedStyle(n3);
      res.rows.push({
        t, pct: +(t / 120).toFixed(1),
        ptr: { x: Math.round(pr.left - wr.left), y: Math.round(pr.top - wr.top), xcqw: +(((pr.left - wr.left) / wr.width) * 100).toFixed(1), ycqw: +(((pr.top - wr.top) / wr.width) * 100).toFixed(1), opacity: getComputedStyle(ptr).opacity },
        n1: { color: cs1.color, bg: cs1.backgroundColor }, n2: { color: cs2.color, bg: cs2.backgroundColor }, n3: { color: cs3.color, bg: cs3.backgroundColor },
      });
    }
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
