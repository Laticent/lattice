// One slide as a picture: PNG, or JPEG when that is much smaller. A flat slide stays a lossless
// PNG; a photograph, which is 2 to 6 MB per slide as PNG, becomes a JPEG (quality 90 by default) of a fifth the
// size. The rule, its thresholds and the measurements behind them: lib/core/office-export-policy.js (`choosePicture`).
//
// The ORDER of the two shots is the cost. A PNG of a photograph takes about 1.2 s to encode, its
// JPEG 0.36 s; a flat slide's PNG takes 0.2 s. So a continuous-tone slide (the page says: raster
// images or smooth gradients cover a quarter of it) is shot as a JPEG first and the PNG is never
// taken when the JPEG is large, and any other slide is shot as a PNG first, as before.
//
// Only for an opaque picture. `omitBackground` keeps a rounded corner as transparency, which a
// JPEG would paint black, so that capture stays PNG.

/**
 * Install the one CSS reader in the page that holds `handle`, under the name Calco's in-page readers look it up by
 * (lib/core/office-export-policy.js `CSS_READER`), and return that name. The script is
 * lib/export/css-reader-page.generated.js, the reader's own code. It is evaluated as a string through the browser's
 * debugging protocol, which a page's Content-Security-Policy does not govern, and only once per page.
 * @param {import('puppeteer').ElementHandle} handle
 * @returns {Promise<string>}
 */
async function installCssReader(handle) {
  const { CSS_READER } = require('../core/office-export-policy.js');
  const has = () => handle.frame.evaluate((name) => typeof globalThis[name]?.cssUrls === 'function', CSS_READER);
  if (!(await has())) {
    await handle.frame.evaluate(require('./css-reader-page.generated.js').CSS_READER_PAGE);
    if (!(await has())) throw new Error(`could not install the CSS reader (${CSS_READER}) in the page`);
  }
  return CSS_READER;
}

/**
 * @param {import('puppeteer').ElementHandle} handle  the slide's `section` handle.
 * @param {object} shot  the PNG screenshot options the raster path uses.
 * @param {{ png: () => Promise<Uint8Array>, jpeg: (quality: number) => Promise<Uint8Array> } | null} [camera]
 * @returns {Promise<Uint8Array>}  PNG or JPEG bytes (`imageMime` tells them apart).
 */
async function shootPicture(handle, shot, camera = null) {
  const calco = require('@laticent/calco');
  const { resolveImagePolicy } = require('../core/image-policy.js');
  const { choosePicture } = require('../core/office-export-policy.js');
  // `camera` is the shared slide camera for this slide (lib/export/cli-camera.js); without one, Chrome's own screenshot.
  const png = async () => Buffer.from(camera ? await camera.png() : await handle.screenshot(shot));
  const jpeg = async (quality) => Buffer.from(camera ? await camera.jpeg(quality) : await handle.screenshot({ ...shot, type: 'jpeg', quality }));
  const opaque = !shot.omitBackground;
  // The rule is the shared kernel's (`choosePicture`), so the Studio chooses the same way. The page is asked about tone only when the rule will use it.
  const tone = opaque && resolveImagePolicy(pictureSetting || {}).mode !== 'original' ? await handle.evaluate(calco.isContinuousTone, await installCssReader(handle)) : false;
  return new Uint8Array(await choosePicture({ png, jpeg, size: (bytes) => bytes.length }, { tone, opaque }, pictureSetting || {}));
}

let pictureSetting = null;
/** The deck's `images:` line (lib/core/image-policy.js) for this run's slide pictures. */
function setPictureSetting(setting) {
  pictureSetting = setting || null;
}

/**
 * What Calco is told for the pictures it crops out of a slide, from this run's `images:` line (lib/core/office-export-policy.js `cropRules`).
 * @param {{ writer?: boolean }} [host]  `writer`: the slide camera is on the page, with the shared picture writers Calco should use
 */
function cropEncoding(host) {
  return require('../core/office-export-policy.js').cropRules(pictureSetting || {}, host);
}

module.exports = { shootPicture, setPictureSetting, cropEncoding, installCssReader };
