/**
 * lib/core/pdf-compose/compose.mjs — the ONE export spine for "option 1" PDFs.
 *
 * Both hosts call `composeDeckPdf` inside a page that holds the laid-out deck: the CLI
 * injects it into its Chrome (dist/lattice-pdf-compose-min.js), and the Studio imports
 * it. The host supplies only what differs by environment — the camera, and how to get
 * the HarfBuzz WebAssembly and font bytes. Everything that decides what the PDF looks
 * like lives here, once.
 *
 *   read (words, shapes, links)  ->  fonts (subset + pin weight; refuse what a font cannot draw)
 *   ->  hide what will be drawn  ->  photograph each slide  ->  restore  ->  write
 *
 * See engineering/decisions/2026-09-27-studio-export-one-engine.md.
 */
import { cleanerFor, imageFormat, orientationAgreed, planRecode, readImage } from '@laticent/lastra';
import fontkit from '@pdf-lib/fontkit';
import textFacesCore from '../../fonts/text-faces.js';
import { captureStyleProperties } from '../capture-style-properties.mjs';
import imagePolicyCore from '../image-policy.js';
import { recodeImage } from '../image-recode.mjs';
import { encodeCanvas } from '../slide-camera.mjs';
import { blockedSheetHrefs, DRAWN_MARK, hideDrawn, readFontFaces, readSlide } from './read-slide.mjs';
import { matrixIsDrawable, pathIsDrawable, writeDeckPdf } from './write-pdf.mjs';

export { PT_PER_PX } from './write-pdf.mjs';

const weightRange = (f) => {
	const [a, b] = String(f.wt).trim().split(/\s+/).map(Number);
	return [a, Number.isFinite(b) ? b : a];
};

/** The @font-face the browser would use for (family, weight, italic) — or null. */
export function pickFace(faces, fam, wt, it) {
	const same = faces.filter((f) => f.fam.toLowerCase() === fam.toLowerCase());
	if (!same.length) return null;
	const styled = same.filter((f) => (f.st !== 'normal') === it);
	const pool = styled.length ? styled : same;
	const inRange = pool.find((f) => { const [a, b] = weightRange(f); return wt >= a && wt <= b; });
	if (inRange) return inRange;
	// CSS font matching: nearest weight, ties toward the heavier face for weights > 500.
	return [...pool].sort((x, y) => {
		const dx = Math.abs(weightRange(x)[0] - wt), dy = Math.abs(weightRange(y)[0] - wt);
		return dx - dy || (wt > 500 ? weightRange(y)[0] - weightRange(x)[0] : weightRange(x)[0] - weightRange(y)[0]);
	})[0];
}

/**
 * @param {Element[]} sections the laid-out slides, in page order
 * @param {object} host
 * @param {(section: Element, opts: {scale: number, type: 'png'|'jpeg'}) => Promise<{bytes: Uint8Array, type: 'jpeg'|'png'}>} host.camera
 *   the photo in the encoding asked for: PNG first, and JPEG too when the PNG is not flat (`pngIsFlat`)
 *   `scale` is device pixels per CSS px: 1, or 2 on a slide whose photo keeps a raster image, capped at
 *   2560 px on the long edge, so below 1 on a 4K slide (asked for as JPEG only)
 * @param {() => Promise<(font: Uint8Array, text: string, axes?: Record<string, number>, features?: string[]) => Promise<Uint8Array>>} host.subsetter
 *   the glyph subsetter (font-subset.mjs `createFontSubsetter`'s), asked for once the plan has fonts. The host
 *   supplies it because it decides WHERE it runs: its woff2 decoder makes functions from strings, so the Studio, whose
 *   page policy refuses that, runs it in a worker (docs/src/components/studio/export/font-subset-pool.js), and the
 *   CLI's bundle builds it from `harfbuzzWasm` in its policy-free page (tools/build-pdf-compose.js)
 * @param {(url: string) => Promise<Uint8Array>} [host.fetchBytes] font bytes (data: URLs are decoded here)
 * @param {(url: string) => Promise<Uint8Array>} [host.fetchAsset] image bytes for a non-data URL (the CLI reads
 *   file:// from disk; default: fetch)
 * @param {(section: Element, fn: () => object) => object|Promise<object>} [host.withSlide] prepares a slide
 *   for measuring and restores it after
 * @param {{ text?: string, emoji?: string }} [host.fonts]  the `font-embedding:` policy; `text: 'system'` keeps the engine's faces out of the PDF
 * @param {(href: string) => Promise<string>} [host.readFontFaceRules] the @font-face rules of a stylesheet the
 *   page cannot read, as CSS text
 * @param {string|{mode?: string, quality?: number|string}} [host.images] the deck's `images:` line (lib/core/image-policy.js);
 *   left out, the default policy applies: big photos are shrunk and re-encoded as JPEG
 * @param {(bytes: Uint8Array, mime: string, plan: object) => Promise<Uint8Array|null>} [host.encodeImage] the JPEG encoder (default: this page's canvas)
 * @param {number} [host.photoScale] device px per CSS px for the background photo (default 1; a slide
 *   that keeps text or an image in its photo always gets at least 2)
 * @param {number} [host.photoLookahead] slides photographed ahead of the one being finished (default 0). A host whose PNG writer runs off the
 *   main thread sets 1, so the next capture overlaps this slide's compression.
 * @param {Date} [host.date] the file's creation/modification date (the CLI pins it for reproducibility)
 * @param {() => Promise<void>} [host.betweenSlides] awaited after each slide is read. The Studio passes a macrotask
 *   yield, so reading a 40-slide deck is 40 short tasks instead of one 5 s freeze at 4x CPU; the CLI's page has no
 *   user to answer and passes nothing (engineering/decisions/2026-10-29-studio-activity-audit.md).
 * @param {(input: {slides: object[], fonts: Map, meta: object, assets: Map}) => Promise<{bytes: Uint8Array, drift: number[]}>} [host.writePdf]
 *   writes the PDF from plain data (default: `writeDeckPdf` on this thread). The Studio runs the same function in a
 *   worker; the input holds no DOM by then.
 * @param {(done: number, total: number, phase: string) => void} [host.onProgress]
 * @returns {Promise<{ bytes: Uint8Array, report: object }>}
 */
export async function composeDeckPdf(sections, host) {
	const t0 = Date.now();
	const progress = host.onProgress || (() => {});
	const doc = sections[0].ownerDocument;
	// An ABORT handle in the page: a host that gives up (the CLI's watchdog) calls it before it
	// falls back, so the slides are restored — never printed with their text hidden — and the
	// compose still in flight stops at its next step.
	const win = doc.defaultView;
	let aborted = false, restore = null;
	win.__latticePdfAbort = () => { aborted = true; if (restore) { restore(); restore = null; } };
	const check = () => { if (aborted) throw new Error('PDF compose aborted'); };
	// Stylesheets the page cannot read (the CLI's file:// KaTeX sheet): the host may return
	// their @font-face rules as text.
	const blocked = {};
	if (host.readFontFaceRules) for (const href of blockedSheetHrefs(doc)) { try { blocked[href] = await host.readFontFaceRules(href); } catch {} }
	// `font-embedding: system` (lib/core/font-policy.js): the engine's own faces are not embedded, so words set in them stay in the photo and
	// the reader's viewer draws nothing from our files. The CLI's page has no such faces to find; the Studio's preview does, which is
	// why the rule lives here, in the one writer both hosts run.
	const engineFamilies = new Set(textFacesCore.TEXT_FACES.map((f) => f.family.toLowerCase()));
	const faces = readFontFaces(doc, blocked).filter((f) => !(host.fonts?.text === 'system' && engineFamilies.has(String(f.fam).toLowerCase())));
	// `withSlide` lets a host prepare each slide for measuring (the Studio forces its lazy
	// slides visible and puts them on their export face); the CLI's slides need nothing.
	const withSlide = host.withSlide || ((_s, fn) => fn());
	const slides = [];
	const betweenSlides = host.betweenSlides || null;
	for (const s of sections) {
		slides.push(await withSlide(s, () => readSlide(s)));
		if (betweenSlides) await betweenSlides();
	}
	// A path the PDF writer cannot turn into finite numbers would break the page's content
	// stream, and a viewer then stops drawing the REST of the page (a KaTeX delimiter blanked a
	// whole slide). Such a shape, or one clipped by such a path, stays in the photo instead.
	for (const s of slides) {
		s.shapes = s.shapes.filter((sh) => {
			const ok = pathIsDrawable(sh.d) && matrixIsDrawable(sh.mat) && (sh.clips || []).every((c) => c.every((p) => pathIsDrawable(p.d) && matrixIsDrawable(p.mat)));
			if (!ok) s.stats.refusedShapes['bad-path'] = (s.stats.refusedShapes['bad-path'] || 0) + 1;
			return ok;
		});
		// The same for SVG text: its matrix (and every clip's) is inverted when it is drawn, and a
		// collapsed one (`scale(0)` above it) would write NaN just the same.
		s.words = s.words.filter((w) => {
			const ok = (!w.mat || matrixIsDrawable(w.mat)) && (w.clips || []).every((c) => c.every((p) => pathIsDrawable(p.d) && matrixIsDrawable(p.mat)));
			if (!ok) s.stats.refusedText['bad-matrix'] = (s.stats.refusedText['bad-matrix'] || 0) + 1;
			return ok;
		});
	}
	const report = { slides: slides.length, words: 0, shapes: 0, images: 0, links: 0, refusedText: {}, refusedShapes: {}, refusedImages: {}, clippedWords: 0, fonts: 0 };
	for (const s of slides) {
		report.clippedWords += s.stats.clippedWords;
		for (const bag of ['refusedText', 'refusedShapes', 'refusedImages']) for (const [k, v] of Object.entries(s.stats[bag])) report[bag][k] = (report[bag][k] || 0) + v;
	}
	progress(0, slides.length, 'fonts');

	// ── Fonts: one static subset per (face, weight, features) the words need ───────────
	const plan = new Map();
	const refuseEl = new Set();
	for (const s of slides) {
		for (const w of s.words) {
			const face = pickFace(faces, w.fam, w.wt, w.it);
			if (!face) { if (!w.art) refuseEl.add(w.el); continue; }
			const feat = Object.keys(w.feat).length ? w.feat : undefined;
			w.fontKey = `${faces.indexOf(face)}|${w.wt}|${feat ? JSON.stringify(feat) : ''}`;
			// Italic text in a face with no italic cut gets Chrome's synthetic slant — decided
			// PER WORD: upright and italic words share this one font.
			w.synthItalic = w.it && face.st === 'normal';
			const p = plan.get(w.fontKey) || { face, wt: w.wt, feat, text: new Set(' ') };
			for (const ch of w.t) p.text.add(ch);
			plan.set(w.fontKey, p);
		}
	}
	const subset = await host.subsetter();
	const bytesOf = new Map();
	// data: URLs decode here; anything else goes to the host (the CLI reads file:// fonts from disk).
	const fetchBytes = (url) => (url.startsWith('data:') || !host.fetchBytes ? defaultFetchBytes(url) : host.fetchBytes(url));
	const fonts = new Map();
	const covers = new Map();
	for (const [key, p] of plan) {
		try {
			if (!bytesOf.has(p.face.url)) bytesOf.set(p.face.url, await fetchBytes(p.face.url));
			// Chrome clamps a requested weight to the face's declared range (JetBrains Mono 600
			// is declared 600 but its file runs 400-800): pin the weight Chrome actually drew.
			const [lo, hi] = weightRange(p.face);
			const wght = Math.min(hi, Math.max(lo, p.wt));
			const feats = Object.entries(p.feat || {}).filter(([, on]) => on).map(([k]) => k);
			const ttf = await subset(bytesOf.get(p.face.url), [...p.text].join(''), { wght }, feats);
			const fk = fontkit.create(ttf);
			covers.set(key, (ch) => /\s/.test(ch) || fk.hasGlyphForCodePoint(ch.codePointAt(0)));
			fonts.set(key, { ttf, feat: p.feat });
		} catch {
			covers.set(key, () => false); // unreadable font: its words stay in the photo
		}
	}
	// A word the font cannot draw (a glyph the browser took from a fallback font) sends
	// its whole element to the photo, so a line is never half text, half picture.
	// An emoji the text font lacks is drawn from its picture instead (`w.art`, read-slide.mjs emojiArt): a Type 3
	// glyph that is real, selectable text in the PDF, so its paragraph stays text too.
	for (const s of slides) for (const w of s.words) {
		if (w.fontKey && [...w.t].every(covers.get(w.fontKey))) continue;
		if (w.art) { w.emoji = true; report.emoji = (report.emoji || 0) + 1; continue; }
		refuseEl.add(w.el);
	}
	for (const s of slides) {
		const before = s.words.length;
		s.words = s.words.filter((w) => !refuseEl.has(w.el));
		// A box the reader drew because its words were drawn goes back to the photo with them: a chip's
		// fill (and the border that rides with it) or a check whose host holds them. Drawn over the
		// photo, the chip's fill buried its own words there: `{Launch 🚀}` printed as an empty pill.
		const chipEls = new Set(s.shapes.filter((sh) => sh.chip).map((sh) => sh.el));
		s.shapes = s.shapes.filter((sh) => !refuseEl.has(sh.el) || !(sh.chip || (sh.border && chipEls.has(sh.el)) || sh.check === 'self'));
		const dropped = before - s.words.length;
		if (dropped) { report.refusedText.font = (report.refusedText.font || 0) + dropped; s.fontRefused = dropped; }
		// Text left in the photo (a system font, a text shadow …) is read at 2x, so it stays crisp.
		if (dropped || Object.keys(s.stats.refusedText).length) s.stats.needsSharpPhoto = true;
	}
	const usedKeys = new Set(slides.flatMap((s) => s.words.filter((w) => !w.emoji).map((w) => w.fontKey)));
	for (const k of [...fonts.keys()]) if (!usedKeys.has(k)) fonts.delete(k);
	report.fonts = fonts.size;

	// ── Images: the original bytes when they are PNG or JPEG (the formats a PDF embeds
	// as they are); any other format stays in the photo ─────────────────────────────────
	const assets = new Map();
	const imagePolicy = imagePolicyCore.resolveImagePolicy(host.images || {});
	const fetchAsset = host.fetchAsset || fetchBytes;
	for (const s of slides) {
		const keep = [];
		for (const im of s.images) {
			if (!assets.has(im.url)) {
				let got = null;
				try { const bytes = im.url.startsWith('data:') ? await defaultFetchBytes(im.url) : await fetchAsset(im.url); got = { bytes, type: sniffImage(bytes) }; } catch {}
				// A picture the PDF embeds as its own file first loses its metadata (EXIF, a phone's location, XMP, text
				// chunks, comments) through the image library's cleaner, the one the Studio's intake and the `.lattice`
				// packer use (`@laticent/lastra` `cleanerFor`). The pixels are untouched, so the page is the same; a picture
				// already clean (every Studio Library photo) comes out byte for byte. One the cleaner cannot parse is never
				// embedded as it is: it stays in the slide's photo, which carries pixels only. Once per distinct address.
				if (got?.type) {
					// Whether every engine turns it is read from the bytes the browser painted: the cleaner drops an XMP block
					// that decides it in Firefox (`drawableTurned`).
					const agreed = orientationAgreed(got.bytes);
					const cleaned = cleanerFor(got.type === 'jpeg' ? 'image/jpeg' : 'image/png')?.(got.bytes);
					if (cleaned) got = { bytes: cleaned, type: got.type, agreed };
					else {
						report.refusedImages.uncleanable = (report.refusedImages.uncleanable || 0) + 1;
						got = { uncleanable: true };
					}
				}
				// The shared image policy (lib/core/image-policy.js): a big PNG or JPEG is shrunk and re-encoded
				// unless the author said `images: original`, and the original stays when that does not win.
				if (got?.type && imagePolicy.mode === 'optimized') {
					const r = await recodeImage(got.bytes, imagePolicy, host.encodeImage);
					if (r.changed) { report.recodedImages = (report.recodedImages || 0) + 1; report.recodedSaved = (report.recodedSaved || 0) + got.bytes.length - r.bytes.length; got = { bytes: r.bytes, type: 'jpeg', agreed: got.agreed }; }
				}
				assets.set(im.url, got);
			}
			const a = assets.get(im.url);
			const info = a?.type ? readImage(a.bytes) : null;
			const stored = info?.orientation ?? 1;
			const turnable = a?.type && stored !== 1 && drawableTurned(im, a, info, imagePolicy);
			if (a?.type && (stored === 1 || turnable)) {
				// A picture stored turned (EXIF orientation 2 to 8) is painted upright by the browser, and a PDF draws a
				// file's stored pixels. Where it is provably safe (`drawableTurned`), the writer draws it through the same
				// turn (write-pdf.mjs `turnMatrix`): embedded once at its own bytes, upright on the page, instead of a
				// whole-slide photo. Read from the bytes the PDF embeds.
				if (turnable) {
					im.turn = stored;
					report.turnedImages = (report.turnedImages || 0) + 1;
				}
				keep.push(im);
			} else {
				// An uncleanable picture was counted once, where it was read; every use of it stays in the photo.
				if (!a?.uncleanable) {
					const why = a?.type ? 'rotated' : a ? 'format' : 'unreadable';
					report.refusedImages[why] = (report.refusedImages[why] || 0) + 1;
				}
				s.stats.needsSharpPhoto = true; // it stays in the photo, so the photo is taken sharper
			}
		}
		s.images = keep;
	}

	// ── Photos: everything the PDF does not draw ────────────────────────────────────────
	check();
	restore = hideDrawn(doc, slides);
	// List markers: how many items kept theirs, and why the rest took the fill hide (read-slide.mjs `markerPass`).
	if (restore.markers) report.markers = restore.markers;
	try {
		// Test hook: fail with the drawn content hidden, so a test can prove the host's fallback
		// restores the page (the checker's watchdog repro printed a blank deck).
		if (host.failAfterHide) throw new Error('test: failure after hideDrawn');
		const scaleOf = (i) => {
			const base = host.photoScale || 1;
			const cap = 2560 / Math.max(slides[i].w, slides[i].h);
			return Math.min(cap, slides[i].stats.needsSharpPhoto ? Math.max(2, base) : base);
		};
		// One slide's photo: PNG first, and on a busy slide the JPEG too, the smaller kept.
		const photographOf = async (i) => {
			// A slide that keeps text or a raster image in its photo gets a sharper photo. The
			// photo's long edge is capped at 2560 px: a 4K slide's background at 1x would be
			// 3840 px of mostly flat color, and at 2x 7680 (the checker measured a 116-slide 4K
			// gallery at 2.3x Chrome's size).
			//
			// The cap still downsamples a 4K slide, and that softens a 1 px rule left in it.
			// Photographing 4K at its own 3840 px cost ~21 s on the 116-slide 4K gallery, which CI
			// renders many times; the owner chose the cap (2026-09-29). The slide's own edge (the
			// spectrum bar, a dark slide's hairline) is drawn as a vector instead
			// (read-slide.mjs readSectionEdges), so the cap no longer softens it.
			const scale = scaleOf(i);
			// PNG first. A flat slide (most of them) stops there: one screenshot, exact color. A busy
			// one (a photograph, a finish's grain) is also taken as JPEG, and the smaller is kept.
			// A DOWNSAMPLED photo (a 4K slide under the cap) is JPEG only: the downsample already
			// softens a 1 px rule (rgb(128,69,82) as PNG, rgb(110,79,84) as JPEG, the screen's
			// rgb(181,95,116)), and PNG there cost the 116-slide 4K gallery ~13 s a render, which
			// CI's invariant suites pay many times over.
			const photograph = async () => {
				// Over a drawn finish layer the photo is transparent, which only PNG keeps (the JPEG writer flattens onto white).
				if (slides[i].finishLayer) return smallestPhoto(await host.camera(sections[i], { scale, type: 'png' }));
				const first = await host.camera(sections[i], { scale, type: scale < 1 ? 'jpeg' : 'png' });
				return first.type === 'png' && !pngIsFlat(first.bytes)
					? smallestPhoto([first, await host.camera(sections[i], { scale, type: 'jpeg' })])
					: smallestPhoto(first);
			};
			return photograph();
		};
		// A host with workers (the Studio) sets `photoLookahead`: the next slides are photographed while this one's PNG is still being
		// written, so the main thread captures while a worker compresses. The captures still take turns on the main thread; the
		// compression, which was most of the rest, overlaps them. Without it each slide is photographed after the last.
		const ahead = host.photoLookahead || 0;
		const inFlight = new Map();
		const start = (i) => {
			if (i >= sections.length || inFlight.has(i)) return;
			const p = photographOf(i);
			p.catch(() => {});
			inFlight.set(i, p);
		};
		try {
		for (let i = 0; i < sections.length; i++) {
			check();
			progress(i, slides.length, 'photo');
			for (let k = 0; k <= ahead; k++) start(i + k);
			let shot = await inFlight.get(i);
			inFlight.delete(i);
			// A background edge (a dark slide's hairline) is drawn only if the photo, taken with the
			// edge hidden, shows nothing but the slide's own color in its band: then no ink the
			// vector would bury is there. Otherwise the edge stays in the photo, as it did before
			// the writer drew edges (read-slide.mjs readSectionEdges, `inkCheck`).
			const inked = [];
			for (const sh of slides[i].shapes) if (sh.inkCheck && !(await bandIsClear(shot, scaleOf(i), sh.inkCheck, sections[i].ownerDocument))) inked.push(sh);
			if (inked.length) {
				slides[i].shapes = slides[i].shapes.filter((sh) => !inked.includes(sh));
				slides[i].stats.refusedShapes['edge-ink'] = (slides[i].stats.refusedShapes['edge-ink'] || 0) + inked.length;
				const sec = sections[i];
				const hid = [sec.style.getPropertyValue('background-image'), sec.style.getPropertyPriority('background-image')];
				const [pv, pp] = inked[0].inkCheck.prev;
				if (pv) sec.style.setProperty('background-image', pv, pp); else sec.style.removeProperty('background-image');
				// The edge goes back into the photo, under the finish layer: so the finish layer and the slide's color go back too.
				// The edge goes back into the photo, under the finish layer: so the finish layer and the slide's color go back too.
				const bd = slides[i].finishLayer;
				const unshow = bd ? showFinishLayer(bd) : () => {};
				if (bd) {
					slides[i].finishLayer = null;
					slides[i].stats.refusedShapes['finish-layer-edge-ink'] = (slides[i].stats.refusedShapes['finish-layer-edge-ink'] || 0) + 1;
				}
				try { shot = await photographOf(i); } finally {
					sec.style.setProperty('background-image', hid[0], hid[1]);
					unshow();
				}
			}
			// Over a drawn finish layer the photo is mostly empty (a page number, a logo, a header): only the parts that hold
			// anything are kept. A full-slide transparent picture cost poppler ~0.1 s a page to composite, for nothing.
			// Two cases put the finish layer back into the photo: a camera that did not return a transparent PNG (a JPEG-only
			// camera, a host's opaque fallback screenshot), whose photo would bury the drawing; and a BUSY photo (a filtered
			// picture, a blend left in it), which as a transparent PNG cost ~8x the JPEG it was before. There the old photo
			// is taken too and the smaller kept.
			if (slides[i].finishLayer) {
				const bd = slides[i].finishLayer;
				const pieces = shot.type === 'png' && pngHasAlpha(shot.bytes) ? await cropToInk(shot.bytes, scaleOf(i), sections[i].ownerDocument) : null;
				const bytes = pieces ? pieces.reduce((n, pc) => n + pc.bytes.length, 0) : Infinity;
				if (pieces && bytes <= BUSY_PHOTO_BYTES) { slides[i].photoPieces = pieces; continue; }
				const unshow = showFinishLayer(bd);
				slides[i].finishLayer = null;
				let whole;
				try { whole = await photographOf(i); } finally { unshow(); }
				if (pieces && bytes <= whole.bytes.length) { slides[i].finishLayer = bd; slides[i].photoPieces = pieces; continue; }
				const why = pieces ? 'finish-layer-busy-photo' : 'finish-layer-camera';
				slides[i].stats.refusedShapes[why] = (slides[i].stats.refusedShapes[why] || 0) + 1;
				shot = whole;
			}
			slides[i].photo = shot.bytes;
			slides[i].photoType = shot.type;
		}
		} finally {
			// A slide photographed ahead must finish before the page is restored, or it is photographed with its text showing.
			await Promise.allSettled([...inFlight.values()]);
		}
	} finally {
		// Restore here — except under the test hook, which leaves the slides hidden on purpose
		// so the host's abort path is what must restore them.
		if (restore && !host.failAfterHide) {
			restore();
			restore = null;
		}
	}
	check();
	const tRead = Date.now();
	// Which slides keep something in their photo, and why — so an author can find it.
	report.photoContent = slides.flatMap((sl, i) => {
		const why = {};
		for (const bag of ['refusedText', 'refusedShapes', 'refusedImages']) for (const [k, v] of Object.entries(sl.stats[bag])) why[k] = (why[k] || 0) + v;
		if (sl.fontRefused) why.font = (why.font || 0) + sl.fontRefused;
		return Object.keys(why).length ? [{ slide: i + 1, why }] : [];
	});

	// ── Write ───────────────────────────────────────────────────────────────────────────
	progress(slides.length, slides.length, 'write');
	for (const s of slides) {
		for (const w of s.words) delete w.el;
		for (const sh of s.shapes) delete sh.el;
		for (const im of s.images) delete im.el;
		if (s.finishLayer) {
			delete s.finishLayer.el;
			delete s.finishLayer.prev;
			delete s.finishLayer.hide;
			delete s.finishLayer.stack;
			delete s.finishLayer.sectionEl;
			report.finishLayers = report.finishLayers || { vector: 0, screenFace: 0 };
			report.finishLayers.vector++;
			if (s.finishLayer.face === 'screen') report.finishLayers.screenFace++;
		}
		report.words += s.words.length; report.shapes += s.shapes.length; report.images += s.images.length; report.links += s.links.length;
	}
	const meta = { title: doc.title || '', author: doc.querySelector('head > meta[name="author"]')?.getAttribute('content') || '', lang: doc.documentElement.getAttribute('lang') || '', date: host.date };
	const { bytes, drift } = await (host.writePdf || writeDeckPdf)({ slides, fonts, meta, assets });
	delete win.__latticePdfAbort;
	drift.sort((a, b) => a - b);
	const q = (p) => (drift.length ? Math.round(drift[Math.min(drift.length - 1, Math.floor(drift.length * p))] * 100) / 100 : 0);
	Object.assign(report, { driftPx: { p50: q(0.5), p95: q(0.95), max: q(1) }, readPhotoMs: tRead - t0, writeMs: Date.now() - tRead });
	return { bytes, report };
}

/**
 * Whether a picture stored turned can be drawn from its own bytes through its turn, rather than left in the slide's
 * photo, where the browser already painted it upright. Only where the browser's turn and the PDF's are known to agree,
 * and the PDF does not grow:
 *   - an `<img>`: its box is laid out from `naturalWidth`/`naturalHeight`, which follow the turn. A CSS background's box
 *     comes from a detached image (`naturalSizeOf`), which turns even where the element says `image-orientation: none`;
 *   - `image-orientation` not `none`: Chromium ignores `none` for a cross-origin picture, so a `none` is not trusted;
 *   - a JPEG whose turn every engine applies (lastra `orientationAgreed`): Firefox reads only a JPEG's first APP1, so an
 *     Exif block after an XMP one is not turned there; WebKit does not turn a PNG by its `eXIf`. The Studio exports in
 *     each of them, so a turn one engine skips is not trusted. For a quarter turn the laid-out sides must also show the
 *     swap, so a browser that did not turn it is caught whatever the bytes say;
 *   - a file an upright copy of would be embedded as it is: under `images: optimized` the policy never re-encodes a
 *     turned picture (lastra `planRecode`), so a phone photo larger than the policy's size would otherwise go in at its
 *     full size, where the photo used to cap it. `images: original` asks for the file as it is.
 * @param {{ kind: string, orient?: string, natural?: number[] | null }} im
 * @param {{ type: string, bytes: Uint8Array, agreed?: boolean }} a  `agreed`: lastra `orientationAgreed` of the bytes the browser painted, before cleaning
 * @param {import('@laticent/lastra').ImageInfo | null} info
 * @param {{ mode: string }} policy
 */
export function drawableTurned(im, a, info, policy) {
	if (im.kind !== 'img' || im.orient === 'none' || a.type !== 'jpeg' || !info || !a.agreed) return false;
	if (info.orientation >= 5) {
		const [nw, nh] = im.natural || [];
		// The browser's natural size is the turned one: the stored height across, the stored width down.
		if (!(nw === info.height && nh === info.width)) return false;
	}
	if (policy.mode !== 'optimized') return true;
	return planRecode({ ...info, orientation: 1 }, a.bytes.length, policy) === null;
}

/** 'png' | 'jpeg' by magic number (lastra's `imageFormat`), or '' — the two formats a PDF embeds without re-encoding. */
function sniffImage(b) {
	const format = imageFormat(b);
	return format === 'png' || format === 'jpeg' ? format : '';
}

async function defaultFetchBytes(url) {
	if (url.startsWith('data:')) {
		const comma = url.indexOf(',');
		const meta = url.slice(5, comma);
		const body = url.slice(comma + 1);
		if (/;base64/i.test(meta)) {
			const bin = atob(body);
			const out = new Uint8Array(bin.length);
			for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
			return out;
		}
		return new TextEncoder().encode(decodeURIComponent(body));
	}
	const r = await fetch(url);
	if (!r.ok) throw new Error(`font fetch ${r.status}`);
	return new Uint8Array(await r.arrayBuffer());
}

/**
 * PNG bytes per pixel at or under which a slide photo counts as flat: kept as PNG, with no JPEG
 * taken. A flat PNG is kept even where a JPEG would be smaller, because keeping the rule exact is
 * the point. Calibrated on the CLI's fast-encoder PNG over 54 slides (flat, gradient, finish grain,
 * photograph): 0.04 classifies as flat the same 36 slides that 0.025 did on the slower default
 * encoder (78 slides, where every slide PNG won on sat at or under 0.041), and above it JPEG was the
 * smaller file on 17 of 18. The line was not calibrated on the Studio's canvas PNG: that is RGBA and
 * runs about the fast encoder's size or larger (0.0192 against 0.0145 bytes a pixel on the same flat
 * slide), so the Studio keeps somewhat fewer slides lossless than the CLI does.
 */
/**
 * Does the photo show only `check.bg` in the band `check` names (slide px, scaled by `scale`)?
 * Within a JPEG's few levels of noise. Any failure to decode answers no, which keeps the edge in
 * the photo: the safe side.
 */
export async function bandIsClear(shot, scale, check, doc) {
	try {
		const bmp = await createImageBitmap(new Blob([shot.bytes], { type: `image/${shot.type}` }));
		const x0 = Math.max(0, Math.floor(check.x * scale)), y0 = Math.max(0, Math.floor(check.y * scale));
		const x1 = Math.min(bmp.width, Math.ceil((check.x + check.w) * scale)), y1 = Math.min(bmp.height, Math.ceil((check.y + check.h) * scale));
		if (x1 <= x0 || y1 <= y0) return true;
		const cvs = doc.createElement('canvas');
		cvs.width = x1 - x0;
		cvs.height = y1 - y0;
		const cx = cvs.getContext('2d', { willReadFrequently: true });
		cx.drawImage(bmp, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
		bmp.close?.();
		const d = cx.getImageData(0, 0, x1 - x0, y1 - y0).data;
		const [r, g, b] = check.bg;
		for (let k = 0; k < d.length; k += 4) {
			// Over a drawn finish layer the photo is transparent where nothing paints: that is clear too.
			if (d[k + 3] < 8) continue;
			if (Math.abs(d[k] - r) > BAND_TOLERANCE || Math.abs(d[k + 1] - g) > BAND_TOLERANCE || Math.abs(d[k + 2] - b) > BAND_TOLERANCE) return false;
		}
		return true;
	} catch {
		return false;
	}
}

/**
 * A transparent photo cut down to the boxes that hold ink, as `[{ bytes, x, y, w, h }]` (PNG; slide px), or null when it
 * cannot be read (the photo is then kept whole). An empty photo is `[]`.
 */
export async function cropToInk(bytes, scale, doc) {
	try {
		const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
		const W = bmp.width, H = bmp.height;
		const cvs = doc.createElement('canvas');
		cvs.width = W;
		cvs.height = H;
		const cx = cvs.getContext('2d', { willReadFrequently: true });
		cx.drawImage(bmp, 0, 0);
		bmp.close?.();
		const data = cx.getImageData(0, 0, W, H).data;
		const alpha = new Uint8Array(W * H);
		for (let k = 0; k < alpha.length; k++) alpha[k] = data[k * 4 + 3];
		const out = [];
		for (const [x, y, w, h] of inkBoxes(alpha, W, H, Math.max(8, Math.round(16 * scale)))) {
			const c = doc.createElement('canvas');
			c.width = w;
			c.height = h;
			c.getContext('2d').drawImage(cvs, x, y, w, h, 0, 0, w, h);
			out.push({ bytes: await encodeCanvas(c, { type: 'png' }), x: x / scale, y: y / scale, w: w / scale, h: h / scale });
		}
		return out;
	} catch {
		return null;
	}
}

/**
 * The boxes of an alpha map that hold ink: bands of rows with any ink (gaps of fewer than `gap` empty rows close up),
 * then within each band the runs of columns the same way, each grown by a pixel. More than MAX_INK_BOXES falls back to the
 * one box around all of it. Pure, so a test can pin it.
 * @param {Uint8Array} alpha  W*H alpha values
 * @returns {Array<[number, number, number, number]>}  [x, y, w, h] in pixels
 */
export function inkBoxes(alpha, W, H, gap = 16) {
	const runs = (has, n) => {
		const out = [];
		let start = -1, last = -1;
		for (let i = 0; i < n; i++) {
			if (!has(i)) continue;
			if (start < 0) start = i;
			else if (i - last > gap) { out.push([start, last]); start = i; }
			last = i;
		}
		if (start >= 0) out.push([start, last]);
		return out;
	};
	const rowInk = (y) => { for (let x = 0, o = y * W; x < W; x++) if (alpha[o + x]) return true; return false; };
	const boxes = [];
	for (const [y0, y1] of runs(rowInk, H)) {
		const colInk = (x) => { for (let y = y0; y <= y1; y++) if (alpha[y * W + x]) return true; return false; };
		for (const [x0, x1] of runs(colInk, W)) {
			const x = Math.max(0, x0 - 1), y = Math.max(0, y0 - 1);
			boxes.push([x, y, Math.min(W, x1 + 2) - x, Math.min(H, y1 + 2) - y]);
		}
	}
	if (boxes.length <= MAX_INK_BOXES) return boxes;
	const x0 = Math.min(...boxes.map((b) => b[0])), y0 = Math.min(...boxes.map((b) => b[1]));
	const x1 = Math.max(...boxes.map((b) => b[0] + b[2])), y1 = Math.max(...boxes.map((b) => b[1] + b[3]));
	return [[x0, y0, x1 - x0, y1 - y0]];
}

/** The most pieces one slide's photo is cut into; past it, one box holds them all. */
export const MAX_INK_BOXES = 24;

/**
 * Put a drawn finish layer back into the page for one photograph (its layers, its mark and edge pseudo-elements, the slide's
 * color and own layers, all of which hideDrawn hid); the returned function hides them again.
 */
function showFinishLayer(bd) {
	const keep = bd.prev.map(([el, prop]) => [el, prop, el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]);
	for (const [el, prop, v, pr] of bd.prev) { if (v) el.style.setProperty(prop, v, pr); else el.style.removeProperty(prop); }
	const marks = bd.hide.filter((h) => h.pseudos.length).map((h) => [h.el, h.el.getAttribute(DRAWN_MARK)]);
	for (const [el] of marks) el.removeAttribute(DRAWN_MARK);
	return () => {
		for (const [el, prop, v, pr] of keep) el.style.setProperty(prop, v, pr);
		for (const [el, v] of marks) if (v != null) el.setAttribute(DRAWN_MARK, v);
	};
}

/** Past this many bytes of transparent photo pieces, the old opaque photo is taken too and the smaller kept. */
export const BUSY_PHOTO_BYTES = 64 * 1024;

/** Whether PNG bytes carry an alpha channel (IHDR color type 4 or 6). */
export function pngHasAlpha(bytes) {
	return bytes.length > 25 && (bytes[25] === 6 || bytes[25] === 4);
}

/** Levels of JPEG noise a clear band may show (a quality-92 flat field stays within 2-3). */
export const BAND_TOLERANCE = 10;

export const FLAT_PNG_BYTES_PER_PX = 0.04;

/** Whether PNG bytes are a flat photo: small for their pixel count (width and height from IHDR). */
export function pngIsFlat(bytes) {
	if (bytes.length < 24) return false;
	const u32 = (o) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
	return bytes.length <= u32(16) * u32(20) * FLAT_PNG_BYTES_PER_PX;
}

/**
 * The photo a slide is written with, of the encodings taken: the smaller.
 *
 * JPEG halves the color resolution (4:2:0) at every quality, so a 1 px colored rule on a dark field
 * lost its color and bled into the row under it (rgb(0,146,216) written as rgb(42,132,176)). PNG
 * keeps it exact. The writer takes PNG first and keeps it when it is flat (`pngIsFlat`); only a
 * busy slide is also taken as JPEG, and then the smaller file wins. A single shot (a plain
 * `{ bytes, type }`) is taken as it is.
 * @param {{bytes: Uint8Array, type: 'jpeg'|'png'} | Array<{bytes: Uint8Array, type: 'jpeg'|'png'}>} shot
 * @returns {{bytes: Uint8Array, type: 'jpeg'|'png'}}
 */
export function smallestPhoto(shot) {
	const all = Array.isArray(shot) ? shot : [shot];
	return all.reduce((a, b) => (b.bytes.length < a.bytes.length ? b : a));
}

/**
 * The default camera: html-to-image on the slide as it stands (the host puts the
 * slide in its EXPORT face first — `.lattice-exporting`). The host passes the library
 * in, so this module never bundles it for a page that already has it.
 */
export function makeHtmlToImageCamera({ toCanvas, toJpeg }, { quality = 0.92, fontEmbedCSS } = {}) {
	// The counter properties ride along, or every CSS counter captures as 0.
	if (toCanvas) return canvasCamera((section, scale) => toCanvas(section, { pixelRatio: scale, fontEmbedCSS, cacheBust: false, includeStyleProperties: captureStyleProperties() }), quality);
	// The signature before #2503 passed `{ toJpeg }`: that camera still works, JPEG only.
	return async (section, { scale = 1 } = {}) => {
		const url = await toJpeg(section, { pixelRatio: scale, quality, fontEmbedCSS, cacheBust: false, includeStyleProperties: captureStyleProperties() });
		const bin = atob(url.slice(url.indexOf(',') + 1));
		const bytes = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		return { bytes, type: 'jpeg' };
	};
}

/**
 * A camera over a canvas capture, for a host whose raster is a canvas (html-to-image). The
 * writer asks for PNG and then, on a busy slide, JPEG of the SAME slide: the PNG ask's capture is
 * kept for that one JPEG ask and then dropped, so a slide is captured once and encoded twice, and
 * no later ask (a second export through the same camera) can get a stale canvas.
 * @param {(section: Element, scale: number) => Promise<HTMLCanvasElement>} capture
 * @param {number} [quality]  JPEG quality, 0 to 1
 * @param {(canvas: HTMLCanvasElement, format: { type: 'png'|'jpeg', quality?: number }) => Promise<Uint8Array>} [encode]  the shared
 *   writers (slide-camera.mjs `encodeCanvas`, quality 1 to 100); a host with workers passes one that runs them off the main thread
 */
export function canvasCamera(capture, quality = 0.92, encode = encodeCanvas) {
	// The last two PNG asks' canvases, by slide: with a lookahead the writer has more than one slide in flight, and each keeps its canvas
	// for the one JPEG ask that may follow its PNG. Older ones are dropped, so a flat slide (no JPEG ask) does not hold its canvas.
	const kept = new Map();
	return async (section, { scale = 1, type = 'png' } = {}) => {
		const hit = type === 'jpeg' ? kept.get(section) : null;
		const canvas = hit && hit.scale === scale ? hit.canvas : await capture(section, scale);
		kept.delete(section);
		if (type === 'png') {
			kept.set(section, { scale, canvas });
			if (kept.size > 2) kept.delete(kept.keys().next().value);
		}
		// The SAME encoders the CLI's photo takes (lib/core/slide-camera.mjs `captureSlide`): the shared PNG writer, and the shared JPEG
		// writer with transparency on white. With the browser's own PNG encoder (about 40% larger) a flat slide failed `pngIsFlat` in the
		// Studio and was stored as a JPEG, while the CLI kept the PNG: one slide, two encodings. The browser's own JPEG encoder differs by
		// engine too (Firefox's wrote a third more than ours on one deck's pictures), so neither is used.
		if (type === 'jpeg') return { bytes: await encode(canvas, { type: 'jpeg', quality: Math.round(quality * 100) }), type: 'jpeg' };
		return { bytes: await encode(canvas, { type: 'png' }), type: 'png' };
	};
}
