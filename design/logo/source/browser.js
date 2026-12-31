/** The one Chromium the kit's scripts share, and the page parts they have in common. */
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');
const { resolveChrome } = require('../../../tools/lib/resolve-chrome');

const KIT = path.join(__dirname, '..');
const FONTS = path.join(KIT, '..', '..', 'assets', 'fonts');
const svg = name => fs.readFileSync(path.join(KIT, 'svg', `${name}.svg`), 'utf8');
/** As an <img>, the way a page carries a logo: its styles cannot leak into the sheet. */
const img = (name, style = '') => `<img alt="" style="${style}" src="data:image/svg+xml;base64,${Buffer.from(svg(name)).toString('base64')}">`;
/** Every vector file's name under svg/, without the extension. */
const names = () => fs.readdirSync(path.join(KIT, 'svg'), { recursive: true })
  .filter(f => f.endsWith('.svg')).map(f => f.replace(/\\/g, '/').slice(0, -4)).sort();

const face = (family, file, weight) =>
  `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${fs.readFileSync(path.join(FONTS, file)).toString('base64')}) format('woff2')}`;
const FACES = [face('Outfit', 'outfit-400.woff2', 400), face('Outfit', 'outfit-600.woff2', 600), face('JetBrains Mono', 'jetbrains-400.woff2', 400)].join('');

async function withBrowser(fn) {
  const browser = await puppeteer.launch({ executablePath: resolveChrome(), headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  try { return await fn(browser); } finally { await browser.close(); }
}

/** Screenshot `body` at its own height to `file` (or return the PNG when `file` is null). */
async function shoot(browser, body, { width, height = 100, scale = 2, scheme = 'light', css = '', file = null, transparent = false }) {
  const page = await browser.newPage();
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
  await page.setViewport({ width, height, deviceScaleFactor: scale });
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>${FACES}*{box-sizing:border-box}body{margin:0}img,svg{display:block}${css}</style>${body}`, { waitUntil: 'load' });
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode())]));
  const png = Buffer.from(await page.screenshot({ fullPage: height === 100, omitBackground: transparent }));
  await page.close();
  if (file) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, png); }
  return png;
}

module.exports = { KIT, svg, img, names, withBrowser, shoot };
