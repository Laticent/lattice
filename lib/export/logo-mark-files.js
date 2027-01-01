/**
 * Carry each local `logo-wall` mark inside the exported page.
 *
 * The logo-marks transform emits `<span class="logo-mark" … style="--logo-mask: url('<src>')">`: a CSS mask filled with a palette color. The live
 * preview draws it from the file. An export cannot (Chromium blocks a `file://` mask), so each local mark goes into the page, by what its BYTES are:
 *
 *   an SVG of plain shapes in one color   the real `<svg>`, its colors changed to the wall's ink (`logo-ink.js`): what the preview shows, and sharp in every PDF
 *             viewer. A mask is not: a PDF holds it as pixels, and Chrome's own printer draws a hairline around it.
 *   an SVG of more colors (a flag, a mark on a white background)  the same, in its own colors (`logo-colors.js`).
 *   any other SVG (one gradient, a see-through color)  the same mask as the preview, with the file as a `data:` address. One with errors is put right first.
 *   a picture (PNG, WebP, JPEG, AVIF, GIF)  the same. It was once written in as SVG text,
 *             so a PNG showed as a page of garbage.
 *
 * A remote or `data:` mark, one outside the deck folder and a file that is neither are left as they are.
 */

const fs = require('node:fs');
const { fileURLToPath } = require('node:url');
const { IMAGE_MIME, imageFormat } = require('@laticent/lastra');
const { logoMaskUrl } = require('../transformers/logo-marks.js');
const { fileSvg, inkedSvg, ownColorSvg } = require('./logo-ink.js');

const EMPTY_SPAN_RE = /<span ([^<>]*)><\/span>/g;
/** `imageFormat` looks for `<svg` near the start, to be quick on any file. A logo can open with a long license comment. */
const isSvg = (text) => text.trimStart().startsWith('<') && /<svg[\s/>]/i.test(text);
const attrOf = (attrs, name) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1];

/**
 * @param {string} html  the rendered deck
 * @param {string} baseFileUrl  the deck folder, as a `file:` URL
 * @param {{ allows: (path: string) => boolean } | null} [confine]  a path it refuses is not read
 * @returns {string}
 */
function inlineLogoMarks(html, baseFileUrl, confine) {
  if (typeof html !== 'string' || !html.includes('logo-mark')) return html;
  let marks = 0;
  return html.replace(EMPTY_SPAN_RE, (whole, attrs) => {
    // By its class, wherever in the tag that is: a change to the attributes' order cannot drop the swap.
    if (!(attrOf(attrs, 'class') || '').split(' ').includes('logo-mark')) return whole;
    // `A&B.png` is written `A&amp;B.png` in the tag.
    const address = logoMaskUrl(attrOf(attrs, 'style')?.replaceAll('&amp;', '&'));
    if (!address || /^(?:data:|https?:)/i.test(address)) return whole;
    try {
      const markPath = fileURLToPath(new URL(address, baseFileUrl));
      if (confine && !confine.allows(markPath)) return whole;
      const bytes = fs.readFileSync(markPath);
      const format = imageFormat(bytes);
      const text = !format || format === 'svg' ? bytes.toString('utf8') : '';
      if (!format && !isSvg(text)) return whole;
      const prefix = `logo-${marks++}-`;
      const svg = text && (ownColorSvg(text, prefix) ?? inkedSvg(text, prefix));
      if (!svg) {
        const file = text ? fileSvg(text) : bytes;
        return whole.replace(`'${address.replaceAll('&', '&amp;')}'`, () => `'data:${text ? 'image/svg+xml' : IMAGE_MIME[format]};base64,${Buffer.from(file).toString('base64')}'`);
      }
      const label = attrOf(attrs, 'aria-label');
      return `<span class="logo-mark logo-mark-svg" role="img"${label == null ? '' : ` aria-label="${label}"`}>${svg}</span>`;
    } catch {
      return whole;
    }
  });
}

module.exports = { inlineLogoMarks };
