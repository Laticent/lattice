/**
 * lib/export/logo-tiles-stamp.js — the command line's half of logo tiles (engineering/decisions/2027-01-01-logo-tiles.md §4).
 *
 * The export page carries no runtime, and a page opened from disk may not read its own pictures. So before that page loads,
 * each logo is drawn once in the export's scratch page from its bytes, and the answer goes into the document: the same
 * attribute, properties and steadied SVG that `dressTile` (lib/transformers/logo-marks.js) writes in a live page.
 *
 * The host supplies `readFile(url)` → `{ bytes, mime }` or null, `sizeOf(address)` → `{ w, h }` or null, and
 * `samplePixels(address, rect, w, h)` → RGBA pixels or null.
 */
const { readAttr } = require('@laticent/ordito');
const { factsFromPixels, sizeFor, steadySvg } = require('../core/logo-tile.js');
const { asAddress } = require('../core/logo-look.js');
const { svgFromDataUri } = require('../core/logo-wall-pack.js');
const { dressedTile } = require('../transformers/logo-marks.js');

const TILE = /<span class="logo-tile">(<img [^<>]*>)<\/span>/g;
const srcOf = (img) => (readAttr(img, 'src') || '').replaceAll('&amp;', '&');

async function look(url, host) {
  const file = url.startsWith('data:') ? null : host.readFile(url);
  const isSvg = file && file.mime === 'image/svg+xml';
  const text = isSvg ? file.bytes.toString('utf8') : url.startsWith('data:') ? svgFromDataUri(url) : null;
  const steady = text && steadySvg(text);
  const src = steady && steady !== text ? asAddress(steady) : url;
  // What the scratch page draws: the steadied SVG, the file's bytes, or the address itself (a `data:` logo, or one on the web).
  const drawn = steady ? asAddress(steady) : file ? `data:${file.mime};base64,${file.bytes.toString('base64')}` : url;
  const natural = await host.sizeOf(drawn);
  const size = natural && sizeFor(natural.w, natural.h);
  const px = size && (await host.samplePixels(drawn, { x: 0, y: 0, w: natural.w, h: natural.h }, size.width, size.height));
  const facts = px && factsFromPixels(Uint8ClampedArray.from(px), size.width, size.height);
  return facts ? { facts, aspect: natural.w / natural.h, src } : null;
}

/**
 * @param {string} html  the export document
 * @param {{ readFile: Function, sizeOf: Function, samplePixels: Function }} host
 * @returns {Promise<string>}
 */
async function stampLogoTiles(html, host) {
  const looks = new Map();
  for (const [, img] of html.matchAll(TILE)) looks.set(srcOf(img), null);
  for (const url of looks.keys()) looks.set(url, url ? await look(url, host).catch(() => null) : null);
  return html.replace(TILE, (_whole, img) => dressedTile(img, srcOf(img), looks.get(srcOf(img))));
}

module.exports = { stampLogoTiles };
