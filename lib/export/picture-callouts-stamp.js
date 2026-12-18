/**
 * lib/export/picture-callouts-stamp.js — the CLI's pixel half of callouts on a picture
 * (engineering/decisions/2026-12-09-image-callouts.md § 4.2).
 *
 * The export page carries no runtime, so the runtime's read of each picture (lib/transformers/picture-callouts.js) never
 * runs there. This pass does the same read before the page loads, the way lib/export/bleed-ink-stamp.js reads a `bleed`
 * photo: for each slide whose list carries a model, it reads the panel's picture through the CLI's confiner, has the host
 * draw it small, and writes the picture's size, each callout's ink and each snapped ring into the model. The page's
 * placer then needs nothing asynchronous. A picture it cannot read keeps the model as it was: the placer still draws,
 * with light ink over a dark halo, once it knows the size, and leaves the list unplaced when it does not.
 *
 * The host supplies `readPhoto(url)` → `{ bytes, mime, width, height }` or null, and `samplePixels(dataUri, rect, w, h)`
 * → RGBA pixels, exactly as for the bleed ink, and may supply `warn(message)`: a `snap` that finds no subject keeps the
 * rectangle the author wrote, and says so there (lint cannot: it has no pixels).
 */
const { mapSections } = require('@laticent/ordito');
const { photoUrlOf } = require('./bleed-ink-stamp');
const { lumaOf } = require('@laticent/cartiglio');
const { readPixels, sanitizeModel, writeTexture } = require('../transformers/picture-callouts-place.js');

/** The long side of the luminance map, as the runtime reads it. */
const SAMPLE_PX = 256;
const LIST = /<ol class="picture-callouts" data-cartiglio="([^"]*)"/;

const unescAttr = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const escAttr = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The model as the page will read it: version 1, sanitized, with what the pixels said. */
function modelText(model) {
  const callouts = model.callouts.map(({ snapMissed, ...c }) => c);
  return JSON.stringify({ v: 1, ...(model.style ? { style: model.style } : {}), ...(model.dim ? { dim: model.dim } : {}), ...(model.natural ? { natural: model.natural } : {}), ...(model.texture ? { texture: writeTexture(model.texture) } : {}), callouts });
}

/**
 * @param {string} html  the export document
 * @param {{ readPhoto: Function, samplePixels: Function }} host
 * @returns {Promise<string>}
 */
async function stampPictureCallouts(html, host) {
  if (html.indexOf('class="picture-callouts"') === -1) return html;
  const urls = new Set();
  mapSections(html, (openTag, _cls, inner) => {
    if (LIST.test(inner)) {
      const url = photoUrlOf(openTag, inner);
      if (url) urls.add(url);
    }
    return null;
  });
  const reads = new Map();
  for (const url of urls) {
    let read = null;
    try {
      const photo = host.readPhoto(url);
      if (photo && photo.width > 0 && photo.height > 0) {
        const s = Math.min(1, SAMPLE_PX / Math.max(photo.width, photo.height));
        const w = Math.max(1, Math.round(photo.width * s));
        const h = Math.max(1, Math.round(photo.height * s));
        const px = await host.samplePixels(`data:${photo.mime};base64,${photo.bytes.toString('base64')}`, { x: 0, y: 0, w: photo.width, h: photo.height }, w, h);
        read = { natural: { w: photo.width, h: photo.height }, luma: px ? lumaOf(Uint8ClampedArray.from(px), w, h) : null };
      }
    } catch {
      read = null;
    }
    reads.set(url, read);
  }
  return mapSections(html, (openTag, _cls, inner) => {
    const m = LIST.exec(inner);
    if (!m) return null;
    const read = reads.get(photoUrlOf(openTag, inner));
    const model = read && sanitizeModel(unescAttr(m[1]));
    if (!model) return null;
    model.natural = read.natural;
    if (read.luma) readPixels(model, read.luma);
    for (const c of model.callouts) {
      if (c.snapMissed && host.warn) host.warn(`callout ${c.n} on a picture: \`snap\` found no subject in its span (${c.snapMissed}), so the ring keeps the span written.`);
    }
    return inner.slice(0, m.index) + `<ol class="picture-callouts" data-cartiglio="${escAttr(modelText(model))}"` + inner.slice(m.index + m[0].length);
  });
}

module.exports = { stampPictureCallouts, modelText };
