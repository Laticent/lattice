
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--no-sandbox'] });
async function pf(client, rootId, selector) {
  const { nodeId } = await client.send('DOM.querySelector', { nodeId: rootId, selector });
  if (!nodeId) return 'n/a';
  const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId });
  return fonts.map((f) => f.familyName + (f.isCustomFont ? '(web)' : '(local)') + ':' + f.glyphCount).join(', ') || '(no text)';
}
const T = [['/', ['h1', 'main p', 'header a[href*="studio"]']], ['/studio/', ['body']], ['/getting-started/', ['h1', '.sl-markdown-content p', '.sl-markdown-content strong', '.sidebar-content a[aria-current="page"]']], ['/principles/', ['h1', '.sl-markdown-content p', '.sl-markdown-content h2', '.sl-markdown-content strong']], ['/plugins/', ['h1', '.cat-card-promise', 'main p']], ['/plugins/math/learn/', ['h1', '.cat-prose p', '.cat-prose h2']], ['/comparison/', ['h1', 'main p', 'main h2']], ['/components/', ['h1', 'main p']], ['/libraries/suono/', ['h1', 'main p']]];
for (let run = 1; run <= 2; run++) {
  for (const [p, sels] of T) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.goto('http://localhost:4321' + p, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const client = await ctx.newCDPSession(page);
    await client.send('DOM.enable'); await client.send('CSS.enable');
    const { root } = await client.send('DOM.getDocument', { depth: 0 });
    const parts = [];
    for (const s of sels) parts.push(s + ' → ' + await pf(client, root.nodeId, s));
    const pre = await page.evaluate(() => document.querySelectorAll('link[rel=preload][as=font]').length);
    console.log('run' + run, p.padEnd(24), 'preloads=' + pre, '|', parts.join(' | '));
    await ctx.close();
  }
}
await browser.close();
