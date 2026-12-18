// same-style — do two HTML exports of one deck render with identical computed styles?
//
// The check behind every A/B variant in tools/css-ab: a speed gain only counts if the slides look the same. For each
// file it loads the page in Chrome, lets the runtime settle (network idle, then 3 s; a read the runtime interrupts by
// navigating is retried), and records every computed property of every `section` and descendant, sorted (Chrome
// enumerates custom properties in an unstable order), with the file's own name normalized out (a `url(#id)` resolves
// to the page's address). It prints, per file after the first, how many elements differ from the first, and the first
// differing property. Pass the baseline twice to prove the check reads 0 on identical files.
//
// Not covered: ::before/::after, states (:hover, :focus), print, other palettes. This is a probe, not the S1.5 gate
// (engineering/decisions/2026-12-05-css-architecture.md §5); content-visibility and contain-intrinsic-* are skipped.
//
// Usage: node tools/css-ab/same-style.mjs <baseline.html> <variant.html> ...
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(pathToFileURL(path.resolve(import.meta.dirname, '../../docs/node_modules/@playwright/test/index.mjs')).href);
const [a, ...bs] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
async function snap(f) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('framenavigated', (fr) => fr === page.mainFrame() && console.error('navigated:', fr.url().slice(-60)));
  await page.goto(`file://${path.resolve(f)}`, { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForTimeout(3000);
  for (let t = 0; t < 5; t++) {
    try {
      const out = await page.evaluate(() => [...document.querySelectorAll('section, section *')].map((el) => { const cs = getComputedStyle(el); const a = []; for (let i = 0; i < cs.length; i++) { const p = cs[i]; if (p === 'content-visibility' || p.startsWith('contain-intrinsic')) continue; a.push(`${p}:${cs.getPropertyValue(p)}`); } return a.sort().join(';'); }));
      await page.close(); const name = path.basename(f); return out.map((x) => x.split(name).join('FILE'));
    } catch (e) { console.error('retry', t, String(e.message).split('\n')[0]); await page.waitForTimeout(2000); }
  }
  throw new Error('page never settled');
}
const A = await snap(a);
for (const b of bs) { const B = await snap(b); let d = 0; for (let i = 0; i < Math.max(A.length, B.length); i++) if (A[i] !== B[i]) { if (!d) { const x = A[i].split(';'), y = B[i].split(';'); const k = x.findIndex((v, j) => v !== y[j]); console.log('  first:', x[k]?.slice(0, 160), '|', y[k]?.slice(0, 160)); } d++; } console.log(path.basename(b), `${A.length} vs ${B.length} elements, ${d} differ`); }
await browser.close();
