/**
 * lib/export/cli-pdf.js — how the CLI turns a rendered page into a vector PDF.
 *
 * Three decisions live here and nowhere else (#4279):
 *   1. THE SHARED WRITER (lib/core/pdf-compose) composes the PDF inside the CLI's Chrome page, with the same code as the
 *      Studio's Export to PDF (`composePdfInPage`).
 *   2. `--chrome-pdf` skips the writer and prints with Chrome's own printer.
 *   3. THE FALLBACK: when the writer cannot run (its bundle is missing, it throws, its watchdog fires), the page is put
 *      back and Chrome prints it instead. Said even under `--quiet`, on stderr: a silent switch of writer is a different PDF.
 *
 * What stays in lattice.js: the browser's lifecycle. `renderExport` launches Chrome and owns `closeBrowser`; this module
 * is handed both and never launches or kills a browser itself. `printVectorPdf` calls `closeBrowser` once it has the
 * bytes, and on every failure, so Chrome is gone before the notes, author, present-mode and embed passes run in
 * lattice.js (they need only the bytes) and never outlives an error. The raster (`--raster`, `--paper`) PDFs do not
 * come through here: they screenshot slides and assemble the pages with pdf-lib in lattice.js.
 *
 * The test switch `LATTICE_PDF_TEST_FAIL=after-hide` makes the writer throw with every drawn word and shape hidden,
 * the state a watchdog timeout leaves behind, so the fallback can be exercised (test/integration/export/export-formats.test.js).
 */
const fs = require('node:fs');
const path = require('node:path');
const { guard } = require('../engine/render-guard');
const { resolveEpoch } = require('../core/pdf-timestamps');

/**
 * The CLI's PDF printer for one run.
 *
 * @param {object} o
 * @param {string} o.pkgRoot       Lattice's install root: the writer bundle is `dist/lattice-pdf-compose-min.js` under it.
 * @param {boolean} o.quiet        `--quiet`: drop the writer's report (a fallback is still said, on stderr).
 * @param {number} o.slideW        Slide width in CSS px.
 * @param {number} o.slideH        Slide height in CSS px.
 * @param {number} o.photoQuality  JPEG quality (50–100) of the background photo.
 * @param {boolean} o.photoFast    Chrome's fast PNG encoder for that photo.
 * @param {object} o.imageSetting  The merged `images:` setting (lib/core/image-policy.js).
 * @param {object} o.fontPolicy    The resolved font policy (lib/core/font-policy.js).
 * @param {number} o.watchdogMs    The per-call watchdog (RENDER_WATCHDOG_MS); the compose watchdog is never shorter.
 * @param {number} o.composeMaxMs  The compose watchdog's ceiling, under puppeteer's protocolTimeout.
 * @param {(page: object) => Promise<object|null>} o.slideCameraFor  The run's shared slide camera, or null.
 * @param {{ asset: Function, fontFaceRules: Function }} o.pdfAssets  The confined reader for image and font bytes
 *   (lib/export/pdf-asset-reader.js): the deck's own scripts can call it too, so it is the boundary.
 * @param {object} [o.env]         The environment the test and debug switches are read from, at call time.
 */
function createCliPdf({ pkgRoot, quiet, slideW, slideH, photoQuality, photoFast, imageSetting, fontPolicy, watchdogMs, composeMaxMs, slideCameraFor, pdfAssets, env = process.env }) {
  // A page gets its Node bindings once; the slide handles are re-read on every compose.
  const pages = new WeakSet();
  let handlesNow = [];

  /** Compose the PDF in `page` with the shared writer. Returns its bytes, or null when Chrome must print instead. */
  async function composePdfInPage(g, page) {
    const bundle = path.join(pkgRoot, 'dist', 'lattice-pdf-compose-min.js');
    if (!fs.existsSync(bundle)) {
      if (!quiet) console.log('  PDF writer: dist/lattice-pdf-compose-min.js is missing (run `npm run build`); printing with Chrome instead.');
      return null;
    }
    try {
      const wasm = fs.readFileSync(require.resolve('harfbuzzjs/dist/harfbuzz-subset.wasm')).toString('base64');
      await g(() => page.addScriptTag({ content: fs.readFileSync(bundle, 'utf8') }), 'load the PDF writer');
      // THE CAMERA is the one piece each host supplies. Here it is Chrome itself: the page
      // calls back into Node, which screenshots the slide as it stands (the drawn text and
      // shapes already hidden). Chrome sees exactly what is on the slide — local images,
      // CSS backgrounds, filters. Both hosts now take the picture with the SAME camera (lib/core/slide-camera.mjs):
      // this binding is only where the CLI answers its request for a picture's bytes, and the fallback when the camera cannot run.
      const handles = await g(() => page.$$('section[data-lattice-slide]'), 'collect slide handles');
      const PHOTO_FN = '__latticePdfPhoto', ASSET_FN = '__latticePdfAsset', FACES_FN = '__latticePdfFontFaces';
      handlesNow = handles;
      if (!pages.has(page)) {
        pages.add(page);
        await page.exposeFunction(PHOTO_FN, async (i, scale, type) => {
          // THE SHARED CAMERA (lib/core/slide-camera.mjs), the one the Studio's PDF takes: the same pixels from either
          // host. Chrome's own screenshot is the fallback when the bundle cannot be read.
          const cam = await slideCameraFor(page);
          if (cam) {
            const buf = await cam.shoot(i, { scale, type: type === 'jpeg' ? 'jpeg' : 'png', quality: photoQuality, face: 'screen', fastPng: photoFast });
            return buf.toString('base64');
          }
          const h = handlesNow[i];
          // deviceScaleFactor changes pixel density only, never layout.
          if (scale !== 1) await page.setViewport({ width: slideW, height: slideH, deviceScaleFactor: scale });
          try {
            // Align the slide's top edge with the viewport's exactly: scrollIntoView can leave
            // it a few px off (measured -4 px on slide 1), and the screenshot then clips it.
            await h.evaluate((el) => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top));
            const buf = await h.screenshot(type === 'jpeg'
              ? { type: 'jpeg', quality: photoQuality, captureBeyondViewport: false }
              : { type: 'png', optimizeForSpeed: photoFast, captureBeyondViewport: false });
            return Buffer.from(buf).toString('base64');
          } finally {
            if (scale !== 1) await page.setViewport({ width: slideW, height: slideH, deviceScaleFactor: 1 });
          }
        });
        // Image and font bytes, and a local stylesheet's @font-face rules, for the writer. The
        // deck's own scripts can call these too: lib/export/pdf-asset-reader.js is the boundary.
        await page.exposeFunction(ASSET_FN, async (url) => pdfAssets.asset(url));
        await page.exposeFunction(FACES_FN, async (href) => pdfAssets.fontFaceRules(href));
      }
      // Its own watchdog, scaled to the deck: the 116-slide 4K gallery composes in ~31 s (a 4K
      // slide's photo is JPEG at 2560 px; PNG-first is for 16:9 and HD), and a
      // bigger deck on slower hardware must not hit the per-call 90 s one mid-write.
      const composeMs = Math.min(composeMaxMs, Math.max(watchdogMs, handles.length * 4000));
      const out = await guard(page.browser(), () => page.evaluate(async (wasmB64, fnName, assetFn, epochMs, facesFn, photoScale, failAfterHide, jpegQuality, imageSetting, fontPolicy) => {
        const L = globalThis.LatticePdfCompose;
        const secs = [...document.querySelectorAll('section[data-lattice-slide]')];
        // THE FACE: the export face (`.lattice-exporting`), the one the Studio photographs too.
        // NOT print media: the print face still draws a spotlight's hard 70% ellipse (#2400
        // softened it in the export face only), and a hard arc across the slide is the very
        // defect this work began from — measured on the owner's `full spot-tr` deck (the old key, now the `finish:` line's strength and mask).
        for (const s of secs) s.classList.add('lattice-exporting');
        const unb64 = (b64) => {
          const b = atob(b64);
          const bytes = new Uint8Array(b.length);
          for (let i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i);
          return bytes;
        };
        // A busy slide's JPEG is the PNG just taken, re-encoded here by Chrome's own encoder: no second
        // screenshot (scroll, viewport, capture), so a busy slide costs ~50 ms more, not ~100.
        let lastPng = null;
        const camera = async (section, { scale = 1, type = 'png' } = {}) => {
          if (type === 'jpeg' && lastPng && lastPng.section === section && lastPng.scale === scale) {
            const bmp = await createImageBitmap(new Blob([lastPng.bytes], { type: 'image/png' }));
            const canvas = new OffscreenCanvas(bmp.width, bmp.height);
            canvas.getContext('2d').drawImage(bmp, 0, 0);
            lastPng = null;
            return { bytes: new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: jpegQuality })).arrayBuffer()), type: 'jpeg' };
          }
          const bytes = unb64(await window[fnName](secs.indexOf(section), scale, type));
          lastPng = type === 'jpeg' ? null : { section, scale, bytes };
          return { bytes, type: type === 'jpeg' ? 'jpeg' : 'png' };
        };
        const fetchAsset = async (url) => unb64(await window[assetFn](url));
        const bin = atob(wasmB64);
        const wasmBytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) wasmBytes[i] = bin.charCodeAt(i);
        let composed;
        try {
          const readFontFaceRules = (href) => window[facesFn](href);
          composed = await L.composeDeckPdf(secs, { camera, fetchAsset, fetchBytes: fetchAsset, readFontFaceRules, harfbuzzWasm: wasmBytes, date: new Date(epochMs), photoScale: Number(photoScale) || 1, failAfterHide, images: imageSetting, fonts: fontPolicy });
        } catch (e) {
          // Carry the page-side stack across CDP: puppeteer keeps only the message.
          return { error: String(e?.stack || e) };
        }
        const { bytes, report } = composed;
        let s = '';
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return { b64: btoa(s), report };
      }, wasm, PHOTO_FN, ASSET_FN, resolveEpoch() * 1000, FACES_FN, env.LATTICE_PDF_PHOTO_SCALE, env.LATTICE_PDF_TEST_FAIL === 'after-hide', photoQuality / 100, imageSetting, fontPolicy), 'compose pdf', composeMs);
      if (out.error) throw Object.assign(new Error(out.error.split('\n')[0]), { stack: out.error });
      await g(() => page.evaluate(() => { for (const s of document.querySelectorAll('section.lattice-exporting')) s.classList.remove('lattice-exporting'); }), 'restore the page after compose');
      if (!quiet) {
        const r = out.report;
        const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
        const refused = sum(r.refusedText) + sum(r.refusedShapes) + sum(r.refusedImages);
        console.log(`  PDF writer: ${r.words} words, ${r.shapes} shapes and ${r.images} images drawn as vectors or originals${refused ? `, ${refused} left in the photo` : ''} (--chrome-pdf prints with Chrome instead)`);
        // Name the slides, so an author can go and look (a system font, an emoji, a filter …).
        for (const { slide, why } of (r.photoContent || []).slice(0, 12)) console.log(`    slide ${slide}: ${Object.entries(why).map(([k, v]) => `${v} ${k}`).join(', ')} kept in the photo`);
        if ((r.photoContent || []).length > 12) console.log(`    … and ${r.photoContent.length - 12} more slides (LATTICE_PDF_REPORT=file.json lists them all)`);
      }
      if (env.LATTICE_PDF_REPORT) fs.writeFileSync(env.LATTICE_PDF_REPORT, JSON.stringify(out.report, null, 2));
      return Buffer.from(out.b64, 'base64');
    } catch (e) {
      // Put the page back BEFORE Chrome prints it: the compose may have hidden every drawn word
      // and shape (and may still be running); the export face is the Studio's, not the printer's.
      try {
        // Guarded: on a wedged renderer an unguarded evaluate would wait out protocolTimeout.
        await g(() => page.evaluate(() => {
          window.__latticePdfAbort?.();
          for (const s of document.querySelectorAll('section.lattice-exporting')) s.classList.remove('lattice-exporting');
        }), 'abort the PDF writer');
      } catch {}
      // Said even under --quiet (on stderr): a silent switch of writer is a different PDF.
      console.error(`  PDF writer failed (${String(e?.message || e).split('\n')[0]}); printing with Chrome instead.`);
      if (env.LATTICE_PDF_DEBUG) console.error(e?.stack || e);
      return null;
    }
  }

  /**
   * The vector PDF's bytes: the shared writer's, or Chrome's printer under `--chrome-pdf` or when the writer could not
   * run. Closes the browser (`closeBrowser`, owned by the caller) before it returns and on every failure.
   */
  async function printVectorPdf({ g, page, chromePdf, closeBrowser }) {
    try {
      const composed = chromePdf ? null : await composePdfInPage(g, page);
      return composed || await g(() => page.pdf({
        width: `${slideW}px`, height: `${slideH}px`,
        printBackground: true,
        preferCSSPageSize: true
      }), 'print pdf');
    } finally {
      await closeBrowser();
    }
  }

  return { composePdfInPage, printVectorPdf };
}

module.exports = { createCliPdf };
