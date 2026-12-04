
const puppeteer = require('puppeteer');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function count() {
  const vh = innerHeight;
  const win = document.querySelector('.wt-win').getBoundingClientRect();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let inScreen = 0, aboveSketch = 0, inHeader = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const el = node.parentElement;
    if (!el || el.closest('script,style,noscript,template')) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (el.closest('.sr-only')) continue;
    const text = node.textContent;
    const re = /\S+/g; let m;
    while ((m = re.exec(text))) {
      const r = document.createRange(); r.setStart(node, m.index); r.setEnd(node, m.index + m[0].length);
      const b = r.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) continue;
      if (b.top >= vh || b.bottom <= 0) continue;
      // effective opacity
      let op = 1; for (let e = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity || '1');
      if (op < 0.05) continue;
      inScreen++;
      if (el.closest('header')) inHeader++;
      else if (b.bottom <= win.top) { aboveSketch++; }
    }
  }
  return { vh, sketchTop: Math.round(win.top), wordsInFirstScreen: inScreen, wordsInHeader: inHeader, wordsBetweenHeaderAndSketch: aboveSketch };
}
(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    await page.goto('http://localhost:4321/', { waitUntil: 'networkidle2', timeout: 120000 });
    await page.evaluate(() => document.fonts.ready);
    await sleep(600);
    console.log(w + 'x' + h, JSON.stringify(await page.evaluate(count)));
    await page.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
