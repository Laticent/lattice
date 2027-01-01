/**
 * One look at a logo in a live page, by its address. The wall and the corner logo ask here, so a logo used on both is read
 * once, and a slide seen before gets its tile before its first paint. The rule itself is lib/core/logo-tile.js.
 *
 * A look answers `{ facts, aspect, src }`: what the tile needs, the file's width over its height, and the address to show,
 * which differs from the file's own only for an SVG that had to be steadied. Null when the logo cannot be read: another
 * site's file that it does not share, a broken one, or a browser that scrambles what a page reads back.
 */
const { factsOf, steadySvg } = require('./logo-tile.js');
const { svgFromDataUri } = require('./logo-wall-pack.js');

/** One look per address for the life of the page. A failed look is forgotten, so a later visit tries again. */
const LOOKS = new Map();

const asAddress = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** The text of an SVG this page may read, or null: an SVG in a `data:` address, or a file of the page's own site. */
async function svgText(url, doc) {
  if (url.startsWith('data:')) return svgFromDataUri(url);
  const view = doc.defaultView || globalThis;
  // The document's base, not `location`: a preview is a frame whose location is `about:srcdoc`.
  const from = new URL(url, doc.baseURI);
  const own = from.protocol === 'blob:' || from.origin === new URL(doc.baseURI).origin;
  if (!own || (from.protocol !== 'blob:' && !/\.svg$/i.test(from.pathname))) return null;
  const answer = await view.fetch(from.href);
  const isSvg = from.protocol !== 'blob:' || /svg/i.test(answer.headers.get('content-type') || '');
  return answer.ok && isSvg ? answer.text() : null;
}

async function look(url, doc) {
  const text = await svgText(url, doc).catch(() => null);
  const steady = text && steadySvg(text);
  const src = steady && steady !== text ? asAddress(steady) : url;
  const image = doc.createElement('img');
  // A logo on another site can be looked at when that site allows it.
  if (/^https?:/i.test(src)) image.crossOrigin = 'anonymous';
  image.src = src;
  await image.decode();
  const facts = factsOf(image);
  return facts && { facts, aspect: image.naturalWidth / image.naturalHeight, src };
}

/** The look at `url`: at once when this page has had it, or a Promise of it. */
function lookAt(url, doc) {
  if (!url) return null;
  if (!LOOKS.has(url)) {
    const pending = look(url, doc).catch(() => null).then((found) => {
      if (found) LOOKS.set(url, found);
      else LOOKS.delete(url);
      return found;
    });
    LOOKS.set(url, pending);
  }
  return LOOKS.get(url);
}

/** Looks made elsewhere: the Studio hands an export page what its preview already saw. */
const remember = (looks) => {
  for (const [url, found] of Object.entries(looks || {})) LOOKS.set(url, found);
};

module.exports = { asAddress, lookAt, remember };
