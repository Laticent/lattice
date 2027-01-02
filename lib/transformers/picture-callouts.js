/**
 * picture-callouts transformer: the RUNTIME (browser) half of callouts on a picture
 * (engineering/decisions/2026-12-09-image-callouts.md).
 *
 * The engine wrote each slide's labels as `<ol class="picture-callouts">` beside the picture's panel
 * (lib/core/picture-callouts.js). This pass reads the picture once per address, for its size and a small luminance
 * map (a canvas, as lib/transformers/bleed-ink.js reads a `bleed` photo), then places the labels and draws the marks
 * (lib/transformers/picture-callouts-place.js). It serves the hosts that run the runtime: the Studio, the Playground and the
 * fluid viewer. The CLI export does the pixel half from the file before its page loads (feybon.js).
 *
 * A picture whose pixels the page may not read (another site without CORS) still gets its callouts: the size comes
 * from the decoded image, and the ink falls back to light over a dark halo, which reads on either.
 * applyToDom only: the engine's string path has no layout.
 */
const { lumaOf } = require('@laticent/cartiglio');
const { placeList, drawGrids, clearGrids, LIST } = require('./picture-callouts-place.js');
const { firstCssUrl } = require('../core/css-url');
const { settleLaidOutFonts } = require('../core/font-settle');

/** The long side of the luminance map: enough for a ring's neighborhood, cheap to sum. */
const SAMPLE_PX = 256;
const PENDING = 'data-picture-callouts-pending';
/** What each picture gave, by address, for the life of the page: a live edit re-places for free. */
const readByUrl = new Map();

function readPicture(doc, url) {
  if (readByUrl.has(url)) return readByUrl.get(url);
  const read = new Promise((resolve) => {
    const img = new (doc.defaultView.Image)();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const natural = { w: img.naturalWidth, h: img.naturalHeight };
      if (!natural.w || !natural.h) return resolve(null);
      let luma = null;
      try {
        const s = Math.min(1, SAMPLE_PX / Math.max(natural.w, natural.h));
        const w = Math.max(1, Math.round(natural.w * s));
        const h = Math.max(1, Math.round(natural.h * s));
        const canvas = doc.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        luma = lumaOf(ctx.getImageData(0, 0, w, h).data, w, h);
      } catch {
        luma = null; // a tainted canvas: place without pixels
      }
      resolve({ natural, luma });
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
  readByUrl.set(url, read);
  return read;
}

function panelUrl(list) {
  const panel = list.closest('section')?.querySelector(':scope > .feybon-bg');
  return panel ? firstCssUrl(panel.getAttribute('style') || '') : null;
}

/**
 * Place every list under `root`. Resolves once each is placed (or given up), so a caller can wait for it.
 * @param {Document|Element} root
 */
async function applyToDom(root) {
  const doc = root.ownerDocument || root;
  const placed = await placeLists(doc, root);
  // The author grid (§ 4.6): a host that wants it marks its document's root; it covers every picture, callouts or not.
  // Its sizes come from the read above, so a picture is fetched once. The switch can go off while the grid reads its
  // pictures: it is checked again after.
  const gridOn = () => !!doc.documentElement?.hasAttribute(GRID_ATTR);
  if (gridOn()) await drawGrids(root, async (url) => (await readPicture(doc, url))?.natural ?? null);
  if (!gridOn()) clearGrids(root);
  return placed;
}

/** The attribute a host sets on its document's root to show the A1–H8 grid over every picture (the Studio's toggle). */
const GRID_ATTR = 'data-callout-grid';

async function placeLists(doc, root) {
  const lists = [...root.querySelectorAll(LIST)].filter((l) => !l.hasAttribute(PENDING));
  if (!lists.length) return 0;
  if (doc.fonts) await settleLaidOutFonts(doc, doc.fonts, 2000);
  // The wait is bounded, so a font that never comes leaves no label hidden. One that is only late changes the labels'
  // widths, so they are placed again once it is in, after this pass has let go of its lists.
  const late = doc.fonts?.status === 'loading';
  let placed = 0;
  await Promise.all(
    lists.map(async (list) => {
      const url = panelUrl(list);
      if (!url) return;
      list.setAttribute(PENDING, '');
      try {
        const read = await readPicture(doc, url);
        if (read && list.isConnected && placeList(list, { natural: read.natural, luma: read.luma || undefined })) placed++;
      } finally {
        list.removeAttribute(PENDING);
      }
    }),
  );
  if (late) doc.fonts.ready.then(() => placeLists(doc, root)).catch(() => {});
  return placed;
}

module.exports = { applyToDom, GRID_ATTR, name: 'picture-callouts' };
