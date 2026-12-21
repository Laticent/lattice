/**
 * lattice-engine — QR code rendering, as a synchronous SVG encoder.
 *
 * Mirrors the math.js (KaTeX) contract: a pure, synchronous string → SVG
 * renderer that the transform layer calls at build time. Synchronous by
 * design — the headless-Chromium PDF path has raced on async reflow before
 * (see math.js), so every substance renderer resolves to a string before the
 * page is handed to Puppeteer.
 *
 * The output is PALETTE-BLIND: dark modules are stroked with `currentColor`
 * and the light background is `transparent`, so the surrounding theme token
 * drives contrast (HARD RULE #3). A host that needs guaranteed contrast on a
 * dark canvas wraps the returned SVG in a light "quiet card" itself.
 *
 * Render failures degrade to an empty string rather than throwing, so a
 * malformed payload never aborts a whole deck render.
 */

// Required on first use, not at import: the engine loads this file through the wifi and contact
// transforms, so every page that loads the engine compiled and ran the encoder at boot, QR slide or not
// (engineering/decisions/2026-12-19-studio-engine-eval.md). `undefined` = not tried yet, `null` = unavailable.
let QRCode;
function encoder() {
  if (QRCode === undefined) {
    try {
      QRCode = require('qrcode');
    } catch (_e) {
      QRCode = null; /* qrcode unavailable — QR degrades to nothing rather than crashing the deck */
    }
  }
  return QRCode;
}

// `qrcode`'s SVG renderer is pure computation: with a callback it resolves
// synchronously (no I/O), so we can expose a synchronous API like KaTeX's
// renderToString instead of leaking a Promise into the render pipeline.
function encodeSync(data, opts) {
  let out = '';
  let err = null;
  encoder().toString(String(data), opts, (e, s) => {
    err = e;
    out = s;
  });
  if (err) throw err;
  return out;
}

/**
 * Render `data` to a palette-blind, single-line SVG string sized to fill its
 * container (width:100%). Returns '' if the encoder is unavailable or the
 * payload can't be encoded.
 *
 * @param {string} data                 the exact payload to encode (verbatim)
 * @param {object} [opts]
 * @param {string} [opts.ecLevel='M']   error-correction level: L | M | Q | H
 * @param {number} [opts.margin=QUIET_ZONE] quiet-zone width, in modules
 * @param {string} [opts.label]         accessible name (screen readers / PDF a11y)
 */
/** The quiet zone every Lattice code carries, in modules: the 4 that ISO/IEC 18004 requires around a QR
 * symbol, so a code scans on any ground without counting on the tile's own padding (followups 2727-p2 item 1). */
const QUIET_ZONE = 4;

function qrSvg(data, opts = {}) {
  if (data == null || data === '' || !encoder()) return '';
  const { ecLevel = 'M', margin = QUIET_ZONE, label } = opts;
  let raw;
  try {
    raw = encodeSync(data, { type: 'svg', errorCorrectionLevel: ecLevel, margin });
  } catch (_e) {
    return '';
  }
  let out = raw
    .replace(/fill="#[0-9a-fA-F]{3,6}"/g, 'fill="transparent"')
    .replace(/stroke="#[0-9a-fA-F]{3,6}"/g, 'stroke="currentColor"')
    .replace('<svg ', '<svg role="img" style="width:100%;height:auto;display:block" ')
    .replace(/\n/g, ''); // single line — a blank line would break HTML-block embedding
  if (label) {
    const l = String(label)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    out = out
      // Function replacers: the label is author text, and `$&` in a string replacement expands.
      .replace('<svg ', () => `<svg aria-label="${l}" `)
      .replace(/(<svg[^>]*>)/, (_m, open) => `${open}<title>${l}</title>`);
  }
  return out;
}

module.exports = { qrSvg, QUIET_ZONE };
