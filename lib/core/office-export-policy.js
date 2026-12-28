/**
 * lib/core/office-export-policy.js: what an Office export (.pptx, .odp) does with its fonts and pictures, decided ONCE for the command line and the Studio.
 *
 * Calco, the Office writer, holds none of this: it lists the faces and characters a deck uses, crops, and writes the file, and is handed finished fonts
 * and plain picture instructions. The tier words and the image words are read in `font-policy.js` and `image-policy.js`; this module is what an Office
 * host does with them. It is its own file, and not part of those two, because the deck linter bundles those (route budget `lintCoreGz`) and has no use
 * for these rules.
 *
 * A LEAF but for `image-policy.js`, so the docs dev server can serve it to the browser. Pure.
 */

const { resolveImagePolicy } = require('./image-policy.js');

/**
 * The sizes rule for a picture an Office export writes (a whole slide, or a photograph cropped out of one): a flat picture is a lossless PNG, a
 * photograph is a JPEG when that is much smaller. Measured on a 35-slide deck of mostly photographs (2026-10-21): 76.6 MB as PNG, 15.1 MB choosing
 * per slide, and every one of the 35 was smaller as JPEG. Calco (the Office writer) is told these numbers and the policy; it holds none.
 */
const PICTURE = Object.freeze({
  /** A PNG at or under this many bytes is a flat picture: keep it, lossless, with no JPEG tried. */
  flatBytes: 600 * 1024,
  /** A JPEG must be under this share of its PNG to win; a marginal saving is not worth a lossy picture. */
  share: 0.7,
  /** A continuous-tone picture's JPEG at or over this many bytes is kept without ever taking the PNG (the smallest photo or wash in the deck was 158 KB). */
  toneBytes: 100 * 1024,
});

/**
 * ONE slide picture, chosen the same way by the command line and the Studio. The host supplies how to take each shot and how big one is.
 * `tone` is whether the slide is continuous tone (a host asks Calco's `isContinuousTone`); `opaque` is false for a picture with transparency, which a
 * JPEG would paint black. The ORDER of the shots is the cost: a continuous-tone slide is a JPEG first, and the PNG is never taken when the JPEG is large;
 * any other slide is a PNG first.
 * @template T
 * @param {{ png: () => Promise<T>, jpeg: (quality: number) => Promise<T | null>, size: (picture: T) => number }} shooter  `jpeg` takes a quality from 1 to 100 and may return null when the host cannot encode one
 * @param {{ tone: boolean, opaque?: boolean }} slide
 * @param {unknown} [setting]  the `images:` value, a flag's value, or `{ mode, quality }`
 * @returns {Promise<T>}
 */
async function choosePicture(shooter, { tone, opaque = true }, setting = {}) {
  const policy = resolveImagePolicy(setting);
  if (!opaque || policy.mode === 'original') return shooter.png();
  const size = shooter.size;
  if (tone) {
    const jpeg = await shooter.jpeg(policy.quality);
    if (jpeg && size(jpeg) >= PICTURE.toneBytes) return jpeg;
    // A small JPEG: not much continuous tone after all, so let the sizes decide.
    const png = await shooter.png();
    return jpeg && size(png) > PICTURE.flatBytes && size(jpeg) < size(png) * PICTURE.share ? jpeg : png;
  }
  const png = await shooter.png();
  if (size(png) <= PICTURE.flatBytes) return png;
  const jpeg = await shooter.jpeg(policy.quality);
  return jpeg && size(jpeg) < size(png) * PICTURE.share ? jpeg : png;
}

/**
 * The page global a host installs for Calco to write cropped pictures with: lib/core/canvas-encode.mjs `encodeCanvas`, or
 * the Studio's worker pool around it. Named in `cropRules`, so Calco uses the shared PNG and JPEG writers, not the
 * browser's own encoders, whose bytes differ by engine.
 */
const PICTURE_WRITER = 'feybonEncodePicture';

/**
 * The page global a host installs for Calco's in-page readers (`readSlide`, `isContinuousTone`) to read computed CSS
 * values with: the one CSS reader, lib/core/css-tokens.js (@laticent/segno-languages/css). Calco ships into the page
 * as `fn.toString()` source and imports nothing, so the host hands the reader in by this name (owner, #3596 D1 B: one
 * careful reader everywhere). The Studio installs the copy it already loads; the CLI injects
 * lib/export/css-reader-page.generated.js.
 */
const CSS_READER = 'feybonCssReader';

/**
 * The page global the Studio installs for Calco to place an SVG element with: `screenMatrix`, lib/core/svg-screen-matrix.mjs.
 * The CLI installs none: its Chrome's own matrix is right.
 */
const SVG_MATRIX = 'feybonSvgMatrix';

/**
 * What Calco is told for the pictures it crops out of a slide (a photo, an icon): lossless under `images: original`, else a JPEG when it wins, by this
 * policy's quality (0 to 1, a canvas's scale) and the sizes rule above.
 * @param {unknown} [setting]  see `choosePicture`
 * @param {{ writer?: boolean }} [host]  `writer`: the host installed `PICTURE_WRITER` on the page, so Calco writes with it
 * @returns {{ lossless: boolean, quality: number, toneBytes: number, flatBytes: number, share: number, encoder?: string }}
 */
function cropRules(setting = {}, { writer = false } = {}) {
  const policy = resolveImagePolicy(setting);
  const rules = { lossless: policy.mode === 'original', quality: policy.quality / 100, toneBytes: PICTURE.toneBytes, flatBytes: PICTURE.flatBytes, share: PICTURE.share };
  return writer ? { ...rules, encoder: PICTURE_WRITER } : rules;
}

/**
 * What an Office export does with one face of a class, from that class's tier: `undefined` embeds nothing (`system`), a string is the characters
 * to keep (`exact`: the ones the deck draws in the face), `null` keeps the whole face (`used`, `full`: we ship no script beyond Latin, so they are
 * the same file). Calco (the Office writer) lists the faces and their characters and is handed the finished font; this is the one place that decides.
 * @param {'exact'|'used'|'full'|'system'} tier
 * @param {string} chars  the characters the deck draws in the face
 * @returns {string|null|undefined}
 */
function faceCut(tier, chars) {
  if (tier === 'system') return undefined;
  return tier === 'exact' ? chars : null;
}

/**
 * The theme an Office export carries (the color picker, a new slide's colors), from the deck's own tokens: Calco resolves each on every slide, under
 * the slide's color scheme, and keeps what most slides give (`captureOfficeSlides` `palette`). The slots name ROLES here (text,
 * ground, heading, second ground) whatever their lightness; Calco's writer orders them the Office way (dark pair first, a dark color map); the accents are the brand accent and the first five categorical marks, the colors
 * a chart draws its series in. A token a theme does not set is left out, and Calco reads that slot off what the slides draw.
 * The two hyperlink slots carry the curated link tokens, so a link typed in PowerPoint matches the exported ones.
 */
const OFFICE_PALETTE = Object.freeze({
  dk1: 'var(--text-body)',
  lt1: 'var(--bg)',
  dk2: 'var(--text-heading)',
  lt2: 'var(--bg-alt)',
  accent1: 'var(--accent)',
  accent2: 'var(--cat-1-edge)',
  accent3: 'var(--cat-2-edge)',
  accent4: 'var(--cat-3-edge)',
  accent5: 'var(--cat-4-edge)',
  accent6: 'var(--cat-5-edge)',
  hlink: 'var(--link)',
  folHlink: 'var(--link-visited)',
});

module.exports = { OFFICE_PALETTE, PICTURE, PICTURE_WRITER, CSS_READER, SVG_MATRIX, choosePicture, cropRules, faceCut };
