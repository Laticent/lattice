
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire('/workspace/lattice/docs/package.json');
const { chromium } = require('playwright');
const files = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--no-sandbox', '--allow-file-access-from-files'] });
const ctx = await browser.newContext({ viewport: { width: 1700, height: 1200 }, deviceScaleFactor: 1.5 });
const page = await ctx.newPage();
for (const f of files) {
  await page.goto('file://' + f, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  const el = page.locator('.frame').first();
  const out = f.replace(/\.html$/, '.png');
  await el.screenshot({ path: out });
  const box = await el.boundingBox();
  console.log(out, Math.round(box.width) + 'x' + Math.round(box.height), Math.round(fs.statSync(out).size / 1024) + 'KB');
}
await browser.close();
