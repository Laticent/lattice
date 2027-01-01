/**
 * The command line's half of logo tiles (lib/export/logo-tiles-stamp.js). The browser is a stub that answers with pixels.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { stampLogoTiles } = require('../../../lib/export/logo-tiles-stamp.js');

const tile = (src) => `<li><span class="logo-tile"><img src="${src}" alt="A &amp; B"></span></li>`;
/** Every picture is 60 × 40 with a dark middle and clear rims. */
const host = (over = {}) => {
  const asked = [];
  return {
    asked,
    readFile: () => ({ bytes: Buffer.from('png'), mime: 'image/png' }),
    sizeOf: async (address) => { asked.push(address); return { w: 60, h: 40 }; },
    samplePixels: async (_a, _r, w, h) => Array.from({ length: w * h * 4 }, (_, i) => {
      const x = (i >> 2) % w;
      const y = Math.floor((i >> 2) / w);
      const on = x > w / 4 && x < (3 * w) / 4 && y > h / 4 && y < (3 * h) / 4;
      return i % 4 === 3 ? (on ? 255 : 0) : 20;
    }),
    ...over,
  };
};

describe('logo tiles on the command line', () => {
  test('a logo gets its ground and place, and is looked at once however often it stands in the deck', async () => {
    const h = host();
    const out = await stampLogoTiles(tile('file:///d/a.png') + tile('file:///d/a.png'), h);
    assert.equal((out.match(/<span class="logo-tile" data-tile="light" style="--logo-left:[^"]+"><img src="file:\/\/\/d\/a\.png" alt="A &amp; B">/g) || []).length, 2, out);
    assert.deepEqual(h.asked, [`data:image/png;base64,${Buffer.from('png').toString('base64')}`]);
  });
  test('an SVG is shown as it was looked at: sized, and with its dark mode off', async () => {
    const svg = '<svg viewBox="0 0 60 40"><style>@media (prefers-color-scheme: dark){path{fill:#fff}}</style></svg>';
    const out = await stampLogoTiles(tile('file:///d/a.svg'), host({ readFile: () => ({ bytes: Buffer.from(svg), mime: 'image/svg+xml' }) }));
    const shown = decodeURIComponent(/src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/.exec(out)[1]);
    assert.match(shown, /^<svg width="60" height="40" viewBox/);
    assert.doesNotMatch(shown, /prefers-color-scheme/);
  });
  test('a logo that cannot be read has no ground: a mask, or the image when another site owns it', async () => {
    const h = host({ readFile: () => null, sizeOf: async () => null });
    assert.match(await stampLogoTiles(tile('file:///d/gone.svg'), h), /data-tile="none"><span class="logo-mark" role="img" aria-label="A &amp; B" style="--logo-mask:url\('file:\/\/\/d\/gone\.svg'\)"><\/span>/);
    assert.match(await stampLogoTiles(tile('https://x.test/a.png'), h), /data-tile="none"><img src="https:\/\/x\.test\/a\.png"/);
  });

  test('on a `bare` wall a file with no clear part keeps its colors, and a clear one stays a mask', async () => {
    const mark = '<span class="logo-mark" role="img" aria-label="A" style="--logo-mask:url(\'data:image/jpeg;base64,AA==\')"></span>';
    const filled = host({ samplePixels: async (_a, _r, w, h) => Array.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 || i < w * 4 * 9 || i > w * 4 * (h - 9) ? 255 : 20)) });
    assert.equal(await stampLogoTiles(mark, filled), mark.replace('></span>', ' data-own-colors=""></span>'));
    assert.equal(await stampLogoTiles(mark, host()), mark);
  });

  const slide = (cls, src = 'file:///d/a.png') => `<section id="1" class="${cls}" style="--theme:&quot;indaco&quot;"><img class="deck-logo" src="${src}" alt="" aria-hidden="true"><h2>A</h2></section>`;
  test('the deck logo gets its tile, and its slide learns how wide it is', async () => {
    const h = host();
    const out = await stampLogoTiles(slide('logo-lg') + slide('logo-accent logo-tile'), h);
    assert.equal((out.match(/<section id="1" class="[^"]+" style="--deck-logo-w:calc\(4cqi \* var\(--logo-scale, 1\) \* [\d.]+\);--theme:&quot;indaco&quot;"><img class="deck-logo" src="file:\/\/\/d\/a\.png" alt="" aria-hidden="true" data-tile="light" style="--logo-pt:[^"]+"><h2>/g) || []).length, 2, out);
    assert.equal(h.asked.length, 1);
  });
  test('no tile for `bare`, for a color word, or for a logo that is not the slide’s own', async () => {
    const h = host();
    const html = slide('logo-bare') + slide('logo-accent') + slide('logo-brand') + '<section class="x"><p>x</p><img class="deck-logo" src="file:///d/a.png"></section>';
    assert.equal(await stampLogoTiles(html, h), html);
    assert.deepEqual(h.asked, []);
  });
  test('a deck logo that cannot be read keeps the plain drawing', async () => {
    const out = await stampLogoTiles(slide(''), host({ readFile: () => null, sizeOf: async () => null }));
    assert.match(out, /^<section id="1" class="" style="--theme:&quot;indaco&quot;"><img class="deck-logo" [^>]*data-tile="none"><h2>/);
  });
});
