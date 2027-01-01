/**
 * Node-only half of the `collage` build step: read each photo's size from its file header and
 * stamp the packed grid on a structured `section.collage`.
 *
 * The structure step (lib/layouts/imagery/collage/collage.transform.js) runs inside the
 * engine render and needs no image sizes. This runs afterward, in the CLI's per-section fixup
 * beside `stampImageBucket`, because only the CLI can read files. The browser preview asks the browser for a photo's size,
 * and reads an SVG's out of its text with the same parser (lib/core/measure-kit.js), then calls the same `planStamp`, so
 * both paths pick one layout.
 *
 * A photo from the web has a size only under `--allow-remote` (lib/export/web-photo-sizes.js).
 * A photo that cannot be read (an exotic format, a file that is not there) reports `null`; the kernel then
 * uses that photo's `3:2`-style ratio hint, or falls back to the even grid.
 */

const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { dimensionsOfDataUri, readDimensions, urlToLocalPath } = require('../core/image-dimensions');
const { readAttr, readClassAttr } = require('@laticent/ordito');
const collage = require('../layouts/imagery/collage/collage.transform');

const ENTITY = { '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>', '&#39;': "'" };
const unescapeUrl = (s) => s.replace(/&(amp|quot|lt|gt|#39);/g, (m) => ENTITY[m]);

/** A deck-relative `src` is read from the deck's folder, never from wherever the CLI was started. */
function resolveLocal(local, baseDir) {
  if (!local || path.isAbsolute(local) || !baseDir) return local;
  let rel = local;
  try { rel = decodeURIComponent(local); } catch { /* keep the raw path */ }
  return path.resolve(baseDir, rel);
}

const TILE_PHOTO = /<li class="collage-tile(?: [^"]*)?"[^>]*>\s*<img\b[^>]*?\ssrc="([^"]*)"/g;
const photosOf = (sectionHtml) => Array.from(sectionHtml.matchAll(TILE_PHOTO), (m) => unescapeUrl(m[1]));

/** The addresses of the web photos on a deck's collage slides. */
const webPhotosOf = (sections) => sections.flatMap((s) => (s.includes('data-collage="pending"') ? photosOf(s).filter((u) => /^https?:/i.test(u)) : []));

/**
 * @param {string} sectionHtml  one `<section …>…</section>`
 * @param {string} [baseUrl]    the deck's folder as a `file://` URL (feybon.js `deckBaseUrl`)
 * @param {number} [slideAspect] the deck canvas's width / height, which a `bleed` collage packs for
 * @param {(url: string) => ({w: number, h: number}|null)} [sizeOnWeb]  the size of a web photo, where the author allowed it
 * @returns {string} the section with the packed grid stamped, or unchanged
 */
function stampCollage(sectionHtml, baseUrl, slideAspect, sizeOnWeb = () => null) {
  if (typeof sectionHtml !== 'string' || sectionHtml.indexOf('data-collage="pending"') === -1) return sectionHtml;
  const open = sectionHtml.match(/^<section\b[^>]*>/i);
  if (!open) return sectionHtml;
  const cls = readClassAttr(open[0]);
  if (!/(?:^|\s)collage(?:\s|$)/.test(cls || '')) return sectionHtml;
  let baseDir = null;
  try { baseDir = baseUrl ? fileURLToPath(baseUrl) : null; } catch { baseDir = null; }
  const aspects = photosOf(sectionHtml).map((url) => {
    const local = resolveLocal(urlToLocalPath(url), baseDir);
    const dims = local ? readDimensions(local) : (dimensionsOfDataUri(url) ?? sizeOnWeb(url));
    return dims && dims.w > 0 && dims.h > 0 ? dims.w / dims.h : null;
  });
  return collage.stampSection(sectionHtml, aspects, collage.optionsFromClass(cls), readAttr(open[0], 'data-orientation') || 'landscape', slideAspect);
}

module.exports = { stampCollage, webPhotosOf };
