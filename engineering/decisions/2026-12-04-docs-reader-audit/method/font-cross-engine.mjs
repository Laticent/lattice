
// Cross-engine: is body text painted in the webfont or the fallback on a cold first visit?
// Method: after load, compare the width of a Range over the first 60 characters of a body paragraph with the width of
// the same string set in a probe span using ONLY the webfont family (after explicitly loading it) and ONLY the fallback family.
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const pw = require('playwright');
const O = 'http://localhost:4321';
const targets = [['/overview/', '.sl-markdown-content p', 'h1'], ['/guides/authoring/', '.sl-markdown-content p', 'h1'], ['/components/comparison/verdict-grid/', '.cpage p', 'h1'], ['/libraries/suono/learn/', '.cat-prose p', 'h1'], ['/libraries/', '.cat-lede, .cat-hero p, main p', 'h1'], ['/features/', 'main h1 + p, main p', 'h1']];
for (const eng of ['chromium', 'webkit', 'firefox']) {
  const browser = await pw[eng].launch(eng === 'chromium' ? { args: ['--no-sandbox'] } : {});
  for (const [p, sel, hsel] of targets) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.goto(O + p, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const res = await page.evaluate(async ([sel, hsel]) => {
      const pick = (s) => [...document.querySelectorAll(s)].find((e) => e.innerText && e.innerText.trim().length > 30 && e.getBoundingClientRect().width > 0);
      const measure = async (el) => {
        if (!el) return null;
        const cs = getComputedStyle(el);
        const fam = cs.fontFamily.split(',').map((s) => s.trim().replace(/"/g, ''));
        // first text node with enough characters
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; let node = null;
        while ((n = w.nextNode())) { if (n.nodeValue.trim().length >= 12 && n.parentElement === el) { node = n; break; } }
        if (!node) { const w2 = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); while ((n = w2.nextNode())) { if (n.nodeValue.trim().length >= 6) { node = n; break; } } }
        if (!node) return null;
        const start = node.nodeValue.search(/\S/); const len = Math.min(24, node.nodeValue.length - start);
        const text = node.nodeValue.substr(start, len);
        const r = document.createRange(); r.setStart(node, start); r.setEnd(node, start + len);
        const rects = [...r.getClientRects()]; const actual = rects.length ? rects[0].width : 0; const oneLine = rects.length === 1;
        const pcs = getComputedStyle(node.parentElement);
        const probe = (family) => { const s = document.createElement('span'); s.textContent = text; s.style.cssText = 'position:absolute;left:-9999px;top:0;white-space:pre;font-size:' + pcs.fontSize + ';font-weight:' + pcs.fontWeight + ';font-style:' + pcs.fontStyle + ';letter-spacing:' + pcs.letterSpacing + ';font-feature-settings:' + pcs.fontFeatureSettings + ';font-family:' + family; document.body.appendChild(s); const w = s.getBoundingClientRect().width; s.remove(); return w; };
        try { await document.fonts.load(pcs.fontWeight + ' ' + pcs.fontSize + ' "' + fam[0] + '"', text); } catch (_e) {}
        const web = probe('"' + fam[0] + '", monospace');
        const fb = probe('"' + fam[1] + '", monospace');
        const d = (a, b) => Math.abs(a - b);
        return { fam: fam[0], weight: pcs.fontWeight, actual: Math.round(actual * 10) / 10, web: Math.round(web * 10) / 10, fallback: Math.round(fb * 10) / 10, oneLine, verdict: !oneLine ? 'wrapped' : d(actual, web) < 0.6 && d(actual, fb) >= 0.6 ? 'WEBFONT' : d(actual, fb) < 0.6 && d(actual, web) >= 0.6 ? 'FALLBACK' : 'ambiguous' };
      };
      return { body: await measure(pick(sel)), h1: await measure(pick(hsel)) };
    }, [sel, hsel]);
    console.log(eng.padEnd(9), p.padEnd(38), 'body:', JSON.stringify(res.body), '| h1:', JSON.stringify(res.h1));
    await ctx.close();
  }
  await browser.close();
}
