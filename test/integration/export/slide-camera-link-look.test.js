/**
 * Integration: the slide camera keeps a link's color. It draws the slide as an SVG image, where `<a>` is not a link, so a rule
 * that styles `:any-link` matches nothing there. `captureSlideCanvas` copies the live link's computed look onto its clone
 * (`keepLinkLook`); the oracle is the picture: red link text must reach the canvas.
 *
 * Needs Chromium and the camera bundle (`npm run build`).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { skipUnlessCI } = require('../../helpers/chrome');

const ROOT = path.join(__dirname, '..', '..', '..');
const BUNDLE = path.join(ROOT, 'dist', 'lattice-pdf-compose-min.js');

test('a link styled through :any-link keeps its color in the camera picture', { skip: skipUnlessCI(!fs.existsSync(BUNDLE), 'needs npm run build') }, async () => {
  const puppeteer = require('puppeteer');
  const html = `<!doctype html><html><head><style>
    body{margin:0} section{width:320px;height:120px;background:#fff;font:bold 96px sans-serif;color:#000}
    a{color:#000;text-decoration:none} a:any-link{color:rgb(255,0,0)}</style></head>
    <body><section data-lattice-slide><a href="https://example.com/">MM</a></section></body></html>`;
  const launch = { headless: 'new', args: ['--no-sandbox'] };
  if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
  const browser = await puppeteer.launch(launch);
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 320, height: 120 });
    await page.setContent(html);
    await page.addScriptTag({ content: fs.readFileSync(BUNDLE, 'utf8') });
    const red = await page.evaluate(async () => {
      const canvas = await globalThis.LatticePdfCompose.captureSlideCanvas(document.querySelector('section'), {});
      const px = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let n = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i] > 200 && px[i + 1] < 60 && px[i + 2] < 60) n++;
      return n;
    });
    assert.ok(red > 500, `the link drew red in the picture (${red} red pixels)`);
  } finally {
    await browser.close();
  }
});
