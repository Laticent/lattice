// One full-page screenshot of a local look page. usage: node page-shot.mjs <index.html> <out.png> <width> [dark]
import { createRequire } from 'node:module';
const require = createRequire('/home/user/feybon/docs/');
const { chromium } = require('playwright');
const [file, out, width, scheme] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium' });
const ctx = await browser.newContext({ viewport: { width: Number(width), height: 900 }, deviceScaleFactor: 1, colorScheme: scheme === 'dark' ? 'dark' : 'light' });
const page = await ctx.newPage();
await page.goto('file://' + file, { waitUntil: 'load' });
await page.waitForTimeout(400);
const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, h: document.documentElement.scrollHeight, imgs: [...document.images].filter((i) => !i.complete || !i.naturalWidth).length }));
console.log(JSON.stringify(m));
await page.screenshot({ path: out, fullPage: true });
await browser.close();
