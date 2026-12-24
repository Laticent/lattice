/**
 * lib/core/pdf-compose/write-pdf.mjs — the WRITER of the shared PDF writer.
 *
 * Turns the reader's drawing lists plus one photo per slide into PDF bytes with
 * pdf-lib. Each page is the photo underneath, then chart shapes as vector paths, then
 * every word as real text in the deck's own (subset, weight-pinned) font. Environment-
 * neutral: it runs in the CLI's page and in the Studio's page alike, and it touches no
 * DOM — everything it needs is in its arguments.
 */
import { rgbPngIdat } from '@laticent/lastra';
import fontkit from '@pdf-lib/fontkit';
import {
	concatTransformationMatrix, degrees, drawObject, LineJoinStyle, 
	PDFDocument, PDFHexString, PDFName, PDFNumber, PDFOperator, PDFString, popGraphicsState, pushGraphicsState, rgb, setCharacterSpacing, setFillingColor, setGraphicsState, setLineJoin, drawSvgPath as svgPathOperators,
} from 'pdf-lib';
import { PDF_CREATOR, PDF_PRODUCER } from '../brand.mjs';
import { ellipse } from './finish-layer.mjs';

/**
 * The matrix that draws a picture stored turned the way a browser paints it, upright in its box. A PDF image fills the
 * unit square from its stored pixels (row 0 at the top); EXIF orientation `turn` (1..8) says how to turn those pixels
 * to show them. For each, the map from stored unit coordinates (u right, v up) to the shown ones, as `[a, b, c, d, e, f]`
 * with X = a·u + c·v + e and Y = b·u + d·v + f:
 *   1 as stored · 2 mirrored left to right · 3 turned half round · 4 mirrored top to bottom
 *   5 mirrored along the main diagonal · 6 turned a quarter clockwise · 7 the other diagonal · 8 a quarter counterclockwise
 * Then scaled to the box and moved to its corner.
 * @param {number} turn  EXIF orientation, 1..8
 * @param {{ x: number, y: number, width: number, height: number }} box  the upright box, in points, from the bottom left
 * @returns {number[]}  the six numbers of a `cm` operator
 */
export function turnMatrix(turn, box) {
	const MAPS = {
		1: [1, 0, 0, 1, 0, 0],
		2: [-1, 0, 0, 1, 1, 0],
		3: [-1, 0, 0, -1, 1, 1],
		4: [1, 0, 0, -1, 0, 1],
		5: [0, -1, -1, 0, 1, 1],
		6: [0, -1, 1, 0, 0, 1],
		7: [0, 1, 1, 0, 0, 0],
		8: [0, 1, -1, 0, 1, 0],
	};
	const [a, b, c, d, e, f] = MAPS[turn] ?? MAPS[1];
	const { x, y, width: W, height: H } = box;
	return [W * a, H * b, W * c, H * d, W * e + x, H * f + y];
}

/** A picture stored turned, drawn upright in `box` through `turnMatrix`; the image object is the stored file. */
function drawTurnedImage(page, xobj, box, turn, opacity) {
	const name = page.node.newXObject('Image', xobj.ref);
	const ops = [pushGraphicsState()];
	if (opacity !== undefined) {
		const gs = page.doc.context.obj({ Type: 'ExtGState', ca: opacity, CA: opacity });
		ops.push(setGraphicsState(page.node.newExtGState('GS', gs)));
	}
	ops.push(concatTransformationMatrix(...turnMatrix(turn, box)), drawObject(name), popGraphicsState());
	page.pushOperators(...ops);
}

/** The `/DecodeParms` a PDF needs to read an RGB PNG's own IDAT stream (lastra's `rgbPngIdat`). */
const RGB_PNG_DECODE_PARMS = (width) => ({ Predictor: 15, Colors: 3, BitsPerComponent: 8, Columns: width });

/**
 * A PNG's own compressed data as a PDF image, with no decode: an 8-bit RGB, non-interlaced PNG
 * (what Chrome's screenshot writes) is a zlib stream of scanlines each led by its filter byte, and
 * a PDF reads exactly that under FlateDecode with /Predictor 15. pdf-lib's `embedPng` decodes and
 * deflates it again in JavaScript, which cost ~0.45 s a 4K slide (a 116-slide 4K deck: 0.7 s of
 * writing became 55 s). Any other PNG (alpha, a palette, 16-bit, interlaced) returns null and
 * takes `embedPng`.
 * @returns {import('pdf-lib').PDFRef | null}
 */
export function rgbPngXObject(doc, bytes) {
	const png = rgbPngIdat(bytes);
	if (!png) return null;
	const stream = doc.context.stream(png.data, {
		Type: 'XObject', Subtype: 'Image', Width: png.width, Height: png.height, ColorSpace: 'DeviceRGB', BitsPerComponent: 8,
		Filter: 'FlateDecode', DecodeParms: RGB_PNG_DECODE_PARMS(png.width),
	});
	return doc.context.register(stream);
}

/** CSS px -> PDF pt. Chrome's `page.pdf({ width: 'Npx' })` uses the same 96 dpi. */
export const PT_PER_PX = 0.75;
/** Chrome's synthetic oblique for a face with no italic cut: a 1/4 skew (14.04 deg). */
const SYNTHETIC_OBLIQUE = degrees((Math.atan(0.25) * 180) / Math.PI);
/** Horizontal scale band for fitting a word to the width the browser measured. */
const TZ_MIN = 90, TZ_MAX = 110;

const mul = (A, B) => [
	A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
	A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
	A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
];
const FLIP_Y = [1, 0, 0, -1, 0, 0];
const col = (c) => rgb(c[0] / 255, c[1] / 255, c[2] / 255);
const Tz = (v) => PDFOperator.of('Tz', [PDFNumber.of(v)]);
const op = (name, ...args) => PDFOperator.of(name, args);
const inv = (m) => {
	const det = m[0] * m[3] - m[1] * m[2];
	return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
};
const PAINT = new Set(['f', 'F', 'f*', 'S', 's', 'B', 'B*', 'b', 'b*', 'n', 'q', 'Q', 'rg', 'RG', 'd', 'w', 'J', 'j', 'gs']);

/**
 * Path-construction operators for SVG path data, drawn under `T = P·mat·FLIP_Y` (pdf-lib
 * flips y itself and the flip cancels). Arcs, relative commands and smooth curves come
 * from pdf-lib's own SVG path parser, so no path grammar is duplicated here.
 */
/**
 * SVG path data re-spelled as one command or number per token, space-separated. pdf-lib's
 * parser mis-reads spellings the SVG grammar allows: KaTeX's tall delimiters break a line
 * after a comma before a negative number (`349,\n-36`), and the parser turned the rest of
 * the path into NaN — which a viewer treats as a broken operator and drops the whole shape
 * (found by the thin-line sweep, 2026-09-27). Tokenizing also splits `1.5.5` and `2-3`.
 */
export function normalizePath(d) {
	const src = String(d);
	const NUM = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/;
	const out = [];
	let i = 0, cmd = '', arg = 0;
	while (i < src.length) {
		const ch = src[i];
		if (/[\s,]/.test(ch)) { i++; continue; }
		if (/[a-df-zA-DF-Z]/.test(ch)) { out.push(ch); cmd = ch; arg = 0; i++; continue; }
		// An arc's 4th and 5th arguments are one-character flags that may run together (`011`).
		if ((cmd === 'a' || cmd === 'A') && (arg % 7 === 3 || arg % 7 === 4) && (ch === '0' || ch === '1')) { out.push(ch); arg++; i++; continue; }
		const m = src.slice(i).match(NUM);
		if (!m) { i++; continue; }
		out.push(m[0].toLowerCase()); arg++; i += m[0].length; // pdf-lib reads `1E-5` as 1, then -5
	}
	return out.join(' ');
}
/**
 * Whether a matrix can be drawn under: finite, and invertible — the writer inverts every
 * shape's and clip's matrix to restore the graphics state, and a collapsed one (`scale(0)`
 * above a nested <svg>) inverts to NaN, which blanks the rest of the page (the fourth checker
 * pass, 2026-09-27).
 */
export function matrixIsDrawable(m) {
	if (!m || m.length !== 6 || !m.every(Number.isFinite)) return false;
	return Math.abs(m[0] * m[3] - m[1] * m[2]) > 1e-9;
}

/** Whether a path turns into PDF operators with finite numbers only. */
export function pathIsDrawable(d) {
	try {
		return pathOperators(d).every((o) => o.args.every((a) => !(typeof a?.asNumber === 'function') || Number.isFinite(a.asNumber())));
	} catch {
		return false;
	}
}
const pathOperators = (d) => svgPathOperators(normalizePath(d), { x: 0, y: 0, color: rgb(0, 0, 0) }).filter((o) => !PAINT.has(o.name));

/**
 * Intersect the current clip with every clip the reader found. Each clip is the union of
 * its parts; the reader guarantees one matrix per clip. Leaves the CTM where it found it.
 */
function applyClips(page, P, clips) {
	for (const parts of clips || []) {
		const T = mul(mul(P, parts[0].mat), FLIP_Y);
		const ops = [concatTransformationMatrix(...T)];
		for (const part of parts) ops.push(...pathOperators(part.d).filter((o) => o.name !== 'cm'));
		// pdf-lib's own translate/flip preamble, re-applied once for the whole union.
		ops.splice(1, 0, concatTransformationMatrix(1, 0, 0, -1, 0, 0));
		ops.push(op('W'), op('n'), concatTransformationMatrix(...inv(mul(P, parts[0].mat))));
		page.pushOperators(...ops);
	}
}

/**
 * Give pdf-lib every glyph the text actually draws, not only the ones the font's cmap names.
 * pdf-lib writes a font's /W widths and its ToUnicode map from the cmap's glyphs alone
 * (`CustomFontEmbedder.allGlyphsInFontSortedById`). A feature the slide asks for draws
 * OTHER glyphs: `tnum` swaps each digit for a tabular alternate the cmap never reaches. Those
 * got the default 1000-unit width, so "24" drew as "2 4", and no Unicode, so pdftotext and
 * copy-paste dropped them (followups.d/2515, gallery.pdf p27). This records each glyph as
 * it is encoded, with the code points fontkit's layout carried through the substitution,
 * and lists them beside the cmap's glyphs when the font is written at save.
 * @param {import('pdf-lib').PDFFont} pdfFont
 */
export function coverShapedGlyphs(pdfFont) {
	const e = pdfFont.embedder;
	// The full-font embedder only (`subset: false`): pdf-lib's subsetting embedder keeps its own
	// glyph map and would bypass the recording below.
	if (typeof e?.allGlyphsInFontSortedById !== 'function' || e.glyphIdMap) throw new Error('coverShapedGlyphs: needs a font embedded with subset: false');
	const shaped = new Map();
	e.encodeText = (text) => {
		const { glyphs } = e.font.layout(text, e.fontFeatures);
		let hex = '';
		for (const g of glyphs) {
			if (!shaped.has(g.id)) shaped.set(g.id, g);
			hex += g.id.toString(16).padStart(4, '0');
		}
		return PDFHexString.of(hex);
	};
	// /W takes EVERY glyph, as stock pdf-lib does for the cmap's. ToUnicode takes only those with
	// code points: fontkit caches a glyph with the code points it was first made with, and a glyph
	// a decomposition reached first has none, which would write an empty `<>` entry. Dropping it
	// from /W too would draw it 1000 units wide (the checker's probe, 2026-10-05).
	let all, mapped, forMap = false;
	e.glyphCache = {
		access() {
			if (!all) {
				const byId = new Map(shaped);
				// The cmap's own glyph wins on a shared id: its code point is the canonical one.
				for (const g of e.allGlyphsInFontSortedById()) byId.set(g.id, g);
				all = [...byId.values()].sort((a, b) => a.id - b.id);
				mapped = all.filter((g) => g.codePoints?.length);
			}
			return forMap ? mapped : all;
		},
	};
	const embedCmap = e.embedUnicodeCmap.bind(e);
	e.embedUnicodeCmap = (context) => {
		forMap = true;
		try { return embedCmap(context); } finally { forMap = false; }
	};
}

/** Ascent/descent (as fractions of the em) the way browsers pick them. */
export function fontMetrics(fk) {
	const os2 = fk['OS/2'];
	const useTypo = os2 && (os2.fsSelection & 0x80) !== 0; // USE_TYPO_METRICS
	const asc = useTypo ? os2.typoAscender : fk.ascent;
	const desc = useTypo ? -os2.typoDescender : -fk.descent;
	return { asc: asc / fk.unitsPerEm, desc: desc / fk.unitsPerEm };
}

/**
 * @param {object} args
 * @param {Array<{w:number,h:number,words:object[],shapes:object[],links:object[],photo?:Uint8Array,photoType?:'jpeg'|'png'}>} args.slides
 * @param {Map<string,{ttf:Uint8Array,feat:object}>} args.fonts keyed by `word.fontKey`
 * @returns {Promise<{ bytes: Uint8Array, drift: number[] }>}
 */
export async function writeDeckPdf({ slides, fonts, meta = {}, assets = new Map() }) {
	const doc = await PDFDocument.create();
	doc.registerFontkit(fontkit);
	// pdf-lib names fonts and resources with a Math.random() suffix, so two renders of one
	// deck differed in 3,617 bytes. A counter is just as unique and keeps the CLI's PDF
	// byte-reproducible (engineering/pipeline.md §4a).
	let serial = 0;
	doc.context.addRandomSuffix = (prefix) => `${prefix}-${++serial}`;
	// Each image's embedded object, per call: kept here rather than on the caller's `assets` entries, so the input is
	// not mutated. A second write of the same input (the Studio's worker fallback) must not reuse a reference that
	// belongs to the first document, and a mutated input no longer copies to a worker (pdf-lib objects hold functions).
	const imageObjects = new Map();
	// What Chrome's printer records, so switching writers loses no accessibility:
	// the title (shown in the viewer's title bar) and the document language. Then the
	// deck's `author:`, which the page carries as its author meta (Chrome's printer drops it).
	if (meta.title) doc.setTitle(meta.title, { showInWindowTitleBar: true });
	if (meta.author) doc.setAuthor(meta.author);
	if (meta.lang) doc.setLanguage(meta.lang);
	// The dates come from the host: the CLI passes its pinned epoch (SOURCE_DATE_EPOCH, or
	// 1970) so the file is byte-reproducible; the dates sit inside a compressed object
	// stream, where lib/core/pdf-timestamps.js cannot pin them after the fact.
	if (meta.date) { doc.setCreationDate(meta.date); doc.setModificationDate(meta.date); }
	doc.setCreator(PDF_CREATOR);
	doc.setProducer(PDF_PRODUCER);
	const tags = new Tagger(doc);
	const embedded = new Map();
	for (const [key, f] of fonts) {
		const font = await doc.embedFont(f.ttf, { subset: false, features: f.feat });
		coverShapedGlyphs(font);
		embedded.set(key, { font, hasSpace: font.getCharacterSet().includes(32), ...fontMetrics(fontkit.create(f.ttf)) });
	}
	const emoji = await embedEmoji(doc, slides);
	const drift = [];
	const pages = [];
	for (const s of slides) {
		const W = s.w * PT_PER_PX, H = s.h * PT_PER_PX;
		const page = doc.addPage([W, H]);
		tags.beginPage(page);
		const P = [PT_PER_PX, 0, 0, -PT_PER_PX, 0, H]; // slide px (y down) -> page pt (y up)
		// The photo and the chart geometry are presentation, not content: artifacts, so a
		// screen reader skips them (the chart's words are tagged below, under a Figure).
		page.pushOperators(op('BMC', PDFName.of('Artifact')));
		// A finish layer drawn as vectors (finish-layer.mjs) lies under everything else; the photo over it is transparent
		// where nothing else paints. The slide's own edge goes over the finish layer: in the browser a faint wash covers a
		// background hairline, and the bottom glow is drawn blended onto the slide's color, which would bury it. Without a
		// drawn finish layer the photo is the bottom layer, as before.
		if (s.finishLayer) {
			drawFinishLayer(doc, page, P, s.finishLayer, s.w, s.h);
			for (const sh of s.shapes) if (sh.edge && sh.edge !== 'overlay') drawShape(doc, page, P, sh);
		}
		if (s.photo) {
			const direct = s.photoType === 'png' && rgbPngXObject(doc, s.photo);
			if (direct) {
				const name = page.node.newXObject('Photo', direct);
				page.pushOperators(pushGraphicsState(), concatTransformationMatrix(W, 0, 0, H, 0, 0), op('Do', name), popGraphicsState());
			} else {
				const img = s.photoType === 'png' ? await doc.embedPng(s.photo) : await doc.embedJpg(s.photo);
				page.drawImage(img, { x: 0, y: 0, width: W, height: H });
			}
		}

		// The photo cut to its inked parts (compose.mjs `cropToInk`), each placed where it was taken.
		for (const pc of s.photoPieces || []) {
			const img = await doc.embedPng(pc.bytes);
			page.drawImage(img, { x: pc.x * PT_PER_PX, y: H - (pc.y + pc.h) * PT_PER_PX, width: pc.w * PT_PER_PX, height: pc.h * PT_PER_PX });
		}
		// The slide's OWN edge (its spectrum bar, a dark slide's hairline; read-slide.mjs
		// readSectionEdges) is the section's background and border, which paint under everything on
		// the slide. So it is drawn straight over the photo, before the images and shapes the
		// writer draws for the slide's content: drawn with those, it buried a chart line that ran
		// across a divider's rail (the round-3 checker, 2026-10-06). Over a drawn finish layer it was drawn above.
		if (!s.finishLayer) for (const sh of s.shapes) if (sh.edge && sh.edge !== 'overlay') drawShape(doc, page, P, sh);
		page.pushOperators(op('EMC'));
		// Images at their own resolution, original bytes, embedded once per URL. An <img>
		// with alt text is a Figure; a background image is decoration.
		for (const im of s.images || []) {
			const a = assets.get(im.url);
			if (!a) continue;
			if (!imageObjects.has(a)) imageObjects.set(a, a.type === 'png' ? await doc.embedPng(a.bytes) : await doc.embedJpg(a.bytes));
			const xobj = imageObjects.get(a);
			const tagged = im.kind === 'img' && im.alt;
			page.pushOperators(tagged ? op('BDC', PDFName.of('Figure'), doc.context.obj({ MCID: tags.mark(`img${im.sid}`, 'Figure', im.alt) })) : op('BMC', PDFName.of('Artifact')), pushGraphicsState());
			applyClips(page, P, im.clips);
			const box = { x: im.x * PT_PER_PX, y: H - (im.y + im.h) * PT_PER_PX, width: im.w * PT_PER_PX, height: im.h * PT_PER_PX };
			if (im.turn && im.turn !== 1) drawTurnedImage(page, xobj, box, im.turn, im.op < 0.999 ? im.op : undefined);
			else page.drawImage(xobj, { ...box, opacity: im.op < 0.999 ? im.op : undefined });
			page.pushOperators(popGraphicsState(), op('EMC'));
		}
		page.pushOperators(op('BMC', PDFName.of('Artifact')));
		for (const sh of s.shapes) if (!sh.edge) drawShape(doc, page, P, sh);
		page.pushOperators(op('EMC'));
		s.words.forEach((w, i) => {
			const f = w.emoji ? emoji.get(w.art?.key) : embedded.get(w.fontKey);
			if (!f) return;
			// A real space after each word that has a neighbor in its block: words are placed
			// one by one, and without it copy-paste and screen readers run them together. The
			// space draws nothing, and the next word is placed absolutely either way.
			const next = s.words[i + 1];
			const space = !!next && next.sid === w.sid && !w.joinNext && (w.emoji || f.hasSpace);
			if (w.emoji) {
				page.pushOperators(op('BDC', PDFName.of(w.role || 'P'), doc.context.obj({ MCID: tags.mark(w.sid ?? -1, w.role || 'P') })));
				drawEmoji(page, H, w, f, space);
				page.pushOperators(op('EMC'));
				return;
			}
			page.pushOperators(op('BDC', PDFName.of(w.role || 'P'), doc.context.obj({ MCID: tags.mark(w.sid ?? -1, w.role || 'P') })));
			// `actual`: an icon glyph copies as its label (or as nothing, beside a pill's own words), not as its private-use
			// codepoint. A /Span inside the tagged content carries it, the form text extractors read (poppler reads no other).
			const actual = w.actual !== undefined;
			if (actual) page.pushOperators(op('BDC', PDFName.of('Span'), doc.context.obj({ ActualText: PDFHexString.fromText(w.actual ? `${w.actual}${space ? ' ' : ''}` : '') })));
			drawWord(page, P, H, w, f, drift, space);
			if (actual) page.pushOperators(op('EMC'));
			page.pushOperators(op('EMC'));
		});
		// The spectrum bar's overlay strips are the top layer of the slide: drawn after everything else, as the
		// browser paints them (`--z-spectrum`), so no rule, border, picture or word the writer placed crosses them.
		page.pushOperators(op('BMC', PDFName.of('Artifact')));
		for (const sh of s.shapes) if (sh.edge === 'overlay') drawShape(doc, page, P, sh);
		page.pushOperators(op('EMC'));
		for (const l of s.links) if (l.href) addLink(doc, page, H, l);
		pages.push({ page, H, links: s.links.filter((l) => l.dest != null) });
	}
	// Jumps inside the deck point at pages, so they are written once every page exists.
	for (const { page, H, links } of pages) for (const l of links) if (pages[l.dest]) addLink(doc, page, H, l, pages[l.dest].page);
	tags.finish();
	// pdf-lib gives every page it draws on an empty /Annots array (PDFPageLeaf.normalizedEntries).
	// A page with no link carries none: a consumer reads the entry's presence as "has an
	// annotation" (the CLI's speaker-note check did, and every note-less page failed it).
	for (const { page } of pages) {
		const annots = page.node.lookup(PDFName.of('Annots'));
		if (annots && annots.size() === 0) page.node.delete(PDFName.of('Annots'));
	}
	// Object streams: 13% smaller on the 9-slide Northwind deck (253 vs 291 KB).
	return { bytes: await doc.save({ useObjectStreams: true }), drift };
}

function drawShape(doc, page, P, sh) {
	page.pushOperators(pushGraphicsState());
	applyClips(page, P, sh.clips);
	if (sh.grad) drawGradient(doc, page, P, sh);
	// pdf-lib's drawSvgPath flips y itself; pre-flip so the two cancel and `mat` rules.
	const T = mul(mul(P, sh.mat), FLIP_Y);
	page.pushOperators(concatTransformationMatrix(...T));
	// A dash array that is all zeros, sums to zero or has a negative entry is a SOLID line in
	// SVG (Mermaid's edges compute `stroke-dasharray: 0`) — and an error in PDF, where poppler
	// then draws nothing: every Mermaid edge vanished (the checker's pass, 2026-09-27).
	let dash = sh.dash && sh.dash !== 'none' ? sh.dash.split(/[\s,]+/).map(parseFloat).filter((n) => !Number.isNaN(n)) : undefined;
	if (dash && (!dash.length || dash.some((n) => n < 0) || dash.reduce((a, b) => a + b, 0) <= 0)) dash = undefined;
	// SVG repeats an odd-length dash list to make it even; PDF does not.
	if (dash && dash.length % 2) dash = [...dash, ...dash];
	let fill = sh.grad ? null : sh.fill;
	if (fill && sh.rule === 'evenodd') {
		// pdf-lib's drawSvgPath fills nonzero only; an even-odd fill (a ring) is written by hand.
		page.pushOperators(pushGraphicsState());
		const a = sh.fop * fill[3];
		if (a < 0.999) page.pushOperators(setGraphicsState(page.node.newExtGState('GS', doc.context.obj({ Type: 'ExtGState', ca: a }))));
		page.pushOperators(setFillingColor(col(fill)), concatTransformationMatrix(1, 0, 0, -1, 0, 0), ...pathOperators(sh.d).filter((o) => o.name !== 'cm'), op('f*'), popGraphicsState());
		fill = null;
	}
	if (fill || sh.stroke) {
		// pdf-lib sets the cap but not the join, and PDF's default is a mitre: a check's round
		// corner (a Tabler mark) and a chart line's printed sharp. The join is set first; the
		// path inherits it.
		if (sh.stroke && (sh.join === 'round' || sh.join === 'bevel')) page.pushOperators(setLineJoin(sh.join === 'round' ? LineJoinStyle.Round : LineJoinStyle.Bevel));
		page.drawSvgPath(normalizePath(sh.d), {
			x: 0, y: 0,
			color: fill ? col(fill) : undefined,
			opacity: fill ? sh.fop * fill[3] : undefined,
			borderColor: sh.stroke ? col(sh.stroke) : undefined,
			borderWidth: sh.stroke ? sh.sw : undefined,
			borderOpacity: sh.stroke ? sh.sop * sh.stroke[3] : undefined,
			borderLineCap: sh.cap === 'round' ? 1 : sh.cap === 'square' ? 2 : 0,
			borderDashArray: dash?.length ? dash : undefined,
		});
	}
	page.pushOperators(popGraphicsState());
}

/** A gradient fill: clip to the shape, then paint an axial or radial shading over it. */
function drawGradient(doc, page, P, sh) {
	const g = sh.grad;
	const T = mul(mul(P, sh.mat), FLIP_Y);
	page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...T), concatTransformationMatrix(1, 0, 0, -1, 0, 0),
		...pathOperators(sh.d).filter((o) => o.name !== 'cm'), op(sh.rule === 'evenodd' ? 'W*' : 'W'), op('n'),
		concatTransformationMatrix(...inv(mul(P, sh.mat))), concatTransformationMatrix(...mul(mul(P, sh.mat), g.space)));
	const a = g.alpha * sh.fop;
	if (a < 0.999) page.pushOperators(setGraphicsState(page.node.newExtGState('GS', doc.context.obj({ Type: 'ExtGState', ca: a, CA: a }))));
	page.pushOperators(op('sh', addShading(doc, page, g)), popGraphicsState());
}

/**
 * A finish layer (read-slide.mjs `readFinishLayer`, finish-layer.mjs): the slide's color, then each layer bottom first. A glow is
 * one axial or radial shading; a fade in it that is not already blended onto the slide's color is a soft mask (a gray
 * shading of its alpha). A texture is filled paths at one opacity. Nothing here is a per-pixel function or an image.
 */
function drawFinishLayer(doc, page, P, b, w, h) {
	const n = (v) => PDFNumber.of(Math.round(v * 1000) / 1000);
	page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...P), setFillingColor(col(b.bg)), op('re', n(0), n(0), n(w), n(h)), op('f'), concatTransformationMatrix(...b.mat));
	for (const p of b.prims) {
		page.pushOperators(pushGraphicsState(), op('re', ...p.clip.map(n)), op('W'), op('n'));
		// A vignette's empty middle is cut out of its clip, so the viewer does not compute a shading there (finish-layer.mjs
		// `trimRadial`). A second clip, inside the first: an even-odd hole reaching past the rectangle would count as inside.
		if (p.hole) {
			page.pushOperators(op('re', ...p.clip.map(n)));
			for (const [cmd, ...v] of ellipse(...p.hole)) page.pushOperators(op({ M: 'm', L: 'l', C: 'c', Z: 'h' }[cmd], ...v.map(n)));
			page.pushOperators(op('W*'), op('n'));
		}
		if (p.kind === 'rgbmap') {
			// The glows blended onto the slide's color (finish-layer.mjs `flattenBase`): an opaque picture, scaled smoothly.
			const img = doc.context.register(doc.context.flateStream(pngUp(p.data, p.w * 3), {
				Type: 'XObject', Subtype: 'Image', Width: p.w, Height: p.h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Interpolate: true,
				DecodeParms: doc.context.obj({ Predictor: 12, Colors: 3, BitsPerComponent: 8, Columns: p.w }),
			}));
			const name = page.node.newXObject('Glow', img);
			if (b.opacity < 0.999) page.pushOperators(setGraphicsState(page.node.newExtGState('GS', doc.context.obj({ Type: 'ExtGState', ca: Math.round(b.opacity * 1e4) / 1e4 }))));
			const [x, y, cw, ch] = p.clip;
			page.pushOperators(concatTransformationMatrix(cw, 0, 0, -ch, x, y + ch), op('Do', name));
		} else if (p.kind === 'alphamap') {
			// One color over an opacity map (finish-layer.mjs `toAlphaMaps`): a flat image whose soft mask is the map, scaled smoothly.
			const sm = doc.context.register(doc.context.flateStream(pngUp(p.data, p.w), {
				Type: 'XObject', Subtype: 'Image', Width: p.w, Height: p.h, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Interpolate: true,
				DecodeParms: doc.context.obj({ Predictor: 12, Colors: 1, BitsPerComponent: 8, Columns: p.w }),
			}));
			// The color image is the mask's own size: a flat field deflates to almost nothing, and no viewer has to map a mask of
			// another size onto its image (allowed by the spec; Apple PDFKit is the strict one, and unverified here).
			const rgb = new Uint8Array(p.w * p.h * 3);
			const [cr, cg, cb] = p.c.map((v) => Math.round(v));
			for (let k = 0; k < rgb.length; k += 3) { rgb[k] = cr; rgb[k + 1] = cg; rgb[k + 2] = cb; }
			const img = doc.context.register(doc.context.flateStream(rgb, { Type: 'XObject', Subtype: 'Image', Width: p.w, Height: p.h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, SMask: sm, Interpolate: true }));
			const name = page.node.newXObject('Fade', img);
			if (b.opacity < 0.999) page.pushOperators(setGraphicsState(page.node.newExtGState('GS', doc.context.obj({ Type: 'ExtGState', ca: Math.round(b.opacity * 1e4) / 1e4 }))));
			const [x, y, cw, ch] = p.clip;
			page.pushOperators(concatTransformationMatrix(cw, 0, 0, -ch, x, y + ch), op('Do', name));
		} else if (p.kind === 'fill') {
			// The section's own rings (a frame keyline, a tone rail) are outside the finish layer: its strength does not dim them.
			const a = p.a * (p.ring ? 1 : b.opacity);
			if (a < 0.999) page.pushOperators(setGraphicsState(page.node.newExtGState('GS', doc.context.obj({ Type: 'ExtGState', ca: Math.round(a * 1e4) / 1e4 }))));
			page.pushOperators(setFillingColor(col(p.c.map((v) => Math.round(v)))));
			for (const [cmd, ...v] of p.path) page.pushOperators(op({ M: 'm', L: 'l', C: 'c', Z: 'h' }[cmd], ...v.map(n)));
			page.pushOperators(op(p.rule === 'evenodd' ? 'f*' : 'f'));
		} else {
			const alphas = p.stops.map((st) => st.a);
			const varying = alphas.some((a) => Math.abs(a - alphas[0]) > 1 / 1024);
			const g = { type: p.type, coords: p.coords, stops: varying ? unpremultipliedStops(p.stops) : p.stops.map((st) => ({ o: st.u, c: st.c })) };
			if (varying) {
				// The soft mask is read in the space current when it is set: the clip's. Its form paints the alpha ramp there.
				const sh = doc.context.register(doc.context.obj({
					ShadingType: p.type === 'linear' ? 2 : 3, ColorSpace: 'DeviceGray', Coords: p.coords,
					Function: shadingFunction(doc, p.stops.map((st) => ({ o: st.u, c: [st.a * 255] }))), Extend: [true, true],
				}));
				const [x, y, cw, ch] = p.clip;
				const hole = p.hole ? ellipse(...p.hole).map(([cmd, ...v]) => `${v.join(' ')} ${{ M: 'm', L: 'l', C: 'c', Z: 'h' }[cmd]}`).join(' ') : '';
				const r4 = [x, y, cw, ch].map((v) => Math.round(v * 1000) / 1000).join(' ');
				const body = `${r4} re W n ${p.hole ? `${r4} re ${hole} W* n ` : ''}${p.space.map((v) => Math.round(v * 1e6) / 1e6).join(' ')} cm /A sh`;
				const form = doc.context.register(doc.context.flateStream(body, {
					Type: 'XObject', Subtype: 'Form', BBox: [x, y, x + cw, y + ch],
					Group: doc.context.obj({ Type: 'Group', S: 'Transparency', CS: 'DeviceGray' }),
					Resources: doc.context.obj({ Shading: doc.context.obj({ A: sh }) }),
				}));
				const gs = { Type: 'ExtGState', SMask: doc.context.obj({ Type: 'Mask', S: 'Luminosity', G: form, BC: [0] }) };
				if (b.opacity < 0.999) gs.ca = Math.round(b.opacity * 1e4) / 1e4;
				page.pushOperators(setGraphicsState(page.node.newExtGState('GS', doc.context.obj(gs))));
			} else {
				const a = alphas[0] * b.opacity;
				if (a < 0.999) page.pushOperators(setGraphicsState(page.node.newExtGState('GS', doc.context.obj({ Type: 'ExtGState', ca: Math.round(a * 1e4) / 1e4 }))));
			}
			page.pushOperators(concatTransformationMatrix(...p.space), op('sh', addShading(doc, page, g)));
		}
		page.pushOperators(popGraphicsState());
	}
	page.pushOperators(popGraphicsState());
}

/** Rows of samples with PNG's Up filter ahead of each (a PDF reads them under FlateDecode with /Predictor 12): a smooth glow
 * differs little from the row above, so the stream deflates to a few KB. */
function pngUp(data, rowBytes) {
	const rows = data.length / rowBytes;
	const out = new Uint8Array(rows * (rowBytes + 1));
	for (let r = 0; r < rows; r++) {
		const o = r * (rowBytes + 1), d = r * rowBytes;
		out[o] = 2;
		for (let k = 0; k < rowBytes; k++) out[o + 1 + k] = (data[d + k] - (r ? data[d - rowBytes + k] : 0)) & 255;
	}
	return out;
}

/** Color stops for a fade drawn through a soft mask: a stop at zero alpha has no color of its own, so it takes its neighbor's. */
function unpremultipliedStops(stops) {
	const out = stops.map((st) => ({ o: st.u, c: st.a > 1e-4 ? st.c : null }));
	for (let i = 1; i < out.length; i++) if (!out[i].c) out[i].c = out[i - 1].c;
	for (let i = out.length - 2; i >= 0; i--) if (!out[i].c) out[i].c = out[i + 1].c;
	return out.map((st) => ({ o: st.o, c: st.c || [0, 0, 0] }));
}

function shadingFunction(doc, stops) {
	let s = [...stops];
	if (s[0].o > 0) s.unshift({ ...s[0], o: 0 });
	if (s[s.length - 1].o < 1) s.push({ ...s[s.length - 1], o: 1 });
	// Several stops piled on an END (0 or 1) paint nothing past it: keep the outermost one at 0
	// and the last one at 1, so the stitching Bounds stay strictly inside (0, 1).
	while (s.length > 2 && s[1].o <= 0) s = s.slice(1);
	while (s.length > 2 && s[s.length - 2].o >= 1) s = [...s.slice(0, -2), s[s.length - 1]];
	const c01 = (c) => c.map((v) => Math.round((v / 255) * 1e4) / 1e4);
	const seg = (a, b) => doc.context.obj({ FunctionType: 2, Domain: [0, 1], C0: c01(a.c), C1: c01(b.c), N: 1 });
	if (s.length === 2) return seg(s[0], s[1]);
	const fns = [], bounds = [], encode = [];
	for (let i = 0; i < s.length - 1; i++) {
		fns.push(seg(s[i], s[i + 1]));
		encode.push(0, 1);
		// Bounds must increase; a hard stop (two stops at one offset) nudges by a hair.
		if (i < s.length - 2) bounds.push(Math.min(1 - 1e-5 * (s.length - 2 - i), Math.max(s[i + 1].o, (bounds.at(-1) ?? 0) + 1e-5)));
	}
	return doc.context.obj({ FunctionType: 3, Domain: [0, 1], Functions: fns, Bounds: bounds, Encode: encode });
}

function addShading(doc, page, g) {
	const shading = doc.context.register(doc.context.obj({
		ShadingType: g.type === 'linear' ? 2 : 3, ColorSpace: 'DeviceRGB', Coords: g.coords,
		Function: shadingFunction(doc, g.stops), Extend: [true, true],
	}));
	const res = page.node.Resources();
	let dict = res.lookup(PDFName.of('Shading'));
	if (!dict) { dict = doc.context.obj({}); res.set(PDFName.of('Shading'), dict); }
	const name = PDFName.of(`Sh${dict.keys().length}`);
	dict.set(name, shading);
	return name;
}

/** The emoji font's code for a space: a word placed after an emoji is separated by one in the text layer. */
const EMOJI_SPACE = 0x20;

/**
 * Every emoji the slides draw from a picture (`w.art`, read-slide.mjs emojiArt), as a glyph of a Type 3 font:
 * the glyph paints its picture, and the font's ToUnicode map gives it back as the emoji, so it is real text
 * a reader selects, searches and hears, as in Chrome's own print. The deck's emoji font is COLR v1, which a
 * PDF cannot embed. 254 glyphs a font (single-byte codes, 0x20 kept for the space); more open another.
 * @returns {Map<number, {ref: object, code: number}>} keyed by the art's key
 */
async function embedEmoji(doc, slides) {
	const arts = new Map();
	for (const s of slides) for (const w of s.words) if (w.emoji && w.art && !arts.has(w.art.key)) arts.set(w.art.key, w.art);
	const out = new Map();
	const list = [...arts.values()];
	const U = 1000; // glyph units per em (FontMatrix 0.001)
	const hex16 = (str) => [...str].map((ch) => { const c = ch.codePointAt(0); return c > 0xffff ? String.fromCharCode(0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 0x3ff)) : ch; }).join('')
		.split('').map((ch) => ch.charCodeAt(0).toString(16).padStart(4, '0')).join('').toUpperCase();
	for (let at = 0; at < list.length; at += 254) {
		const chunk = list.slice(at, at + 254);
		const ref = doc.context.nextRef();
		const procs = { space: doc.context.register(doc.context.flateStream(`${U / 4} 0 d0`)) };
		const xobjs = {};
		const widths = Array(255).fill(0);
		widths[EMOJI_SPACE - 1] = U / 4;
		const diffs = [EMOJI_SPACE, 'space'];
		const cmap = [`<${EMOJI_SPACE.toString(16).padStart(2, '0')}> <0020>`];
		let bbox = [0, 0, 0, 0];
		let asc = 0, desc = 0;
		let code = 0;
		for (const art of chunk) {
			code++;
			if (code === EMOJI_SPACE) code++;
			const img = await doc.embedPng(art.png);
			const name = `I${code}`;
			xobjs[name] = img.ref;
			const wx = art.wEm * U;
			const ix = -art.pad * U, iy = -(art.hEm - art.ascEm + art.pad) * U;
			const iw = (art.wEm + 2 * art.pad) * U, ih = (art.hEm + 2 * art.pad) * U;
			const r = (v) => Math.round(v * 100) / 100;
			procs[`e${code}`] = doc.context.register(doc.context.flateStream(`${r(wx)} 0 d0 q ${r(iw)} 0 0 ${r(ih)} ${r(ix)} ${r(iy)} cm /${name} Do Q`));
			widths[code - 1] = r(wx);
			diffs.push(code, `e${code}`);
			cmap.push(`<${code.toString(16).padStart(2, '0')}> <${hex16(art.cluster)}>`);
			bbox = [Math.min(bbox[0], r(ix)), Math.min(bbox[1], r(iy)), Math.max(bbox[2], r(ix + iw)), Math.max(bbox[3], r(iy + ih))];
			asc = Math.max(asc, art.ascEm);
			desc = Math.max(desc, art.hEm - art.ascEm);
			out.set(art.key, { ref, code });
		}
		const toUnicode = doc.context.register(doc.context.flateStream([
			'/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
			'/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def', '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def',
			'1 begincodespacerange', '<00> <FF>', 'endcodespacerange',
			`${cmap.length} beginbfchar`, ...cmap, 'endbfchar',
			'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end',
		].join('\n')));
		const charProcs = doc.context.obj({});
		for (const [k, v] of Object.entries(procs)) charProcs.set(PDFName.of(k), v);
		const xo = doc.context.obj({});
		for (const [k, v] of Object.entries(xobjs)) xo.set(PDFName.of(k), v);
		doc.context.assign(ref, doc.context.obj({
			Type: 'Font', Subtype: 'Type3', FontBBox: bbox, FontMatrix: [1 / U, 0, 0, 1 / U, 0, 0],
			CharProcs: charProcs, Encoding: doc.context.obj({ Type: 'Encoding', Differences: diffs }),
			FirstChar: 1, LastChar: 255, Widths: widths, Resources: doc.context.obj({ XObject: xo }), ToUnicode: toUnicode,
			// The em box a text extractor sizes each glyph by: without it poppler read the glyph pictures' padded
			// bounds as the line's height, and a heading's emoji sorted below the paragraph after it.
			FontDescriptor: doc.context.obj({ Type: 'FontDescriptor', FontName: `LatticeEmoji${at / 254 + 1}`, Flags: 4, FontBBox: bbox,
				ItalicAngle: 0, Ascent: Math.round(asc * U), Descent: -Math.round(desc * U), CapHeight: Math.round(asc * U), StemV: 0 }),
		}));
	}
	return out;
}

/** One emoji run in its Type 3 font, stretched to the width the browser measured. */
function drawEmoji(page, H, w, f, space) {
	page.__emojiFonts = page.__emojiFonts || new Map();
	let name = page.__emojiFonts.get(f.ref);
	if (!name) { name = page.node.newFontDictionary('Emoji', f.ref); page.__emojiFonts.set(f.ref, name); }
	const size = w.size * PT_PER_PX;
	const k = Math.min(2, Math.max(0.5, w.w / Math.max(1e-6, w.art.wEm * w.size)));
	const hex = f.code.toString(16).padStart(2, '0') + (space ? EMOJI_SPACE.toString(16) : '');
	page.pushOperators(pushGraphicsState());
	if (w.op < 0.999) page.pushOperators(setGraphicsState(page.node.newExtGState('GS', page.doc.context.obj({ Type: 'ExtGState', ca: w.op }))));
	page.pushOperators(op('BT'), op('Tf', name, PDFNumber.of(size)), op('Tm', ...[k, 0, 0, 1, w.x * PT_PER_PX, H - w.base * PT_PER_PX].map((v) => PDFNumber.of(v))),
		op('Tj', PDFHexString.of(hex)), op('ET'), popGraphicsState());
}

function drawWord(page, P, H, w, f, drift, space = false) {
	const text = space ? `${w.t} ` : w.t;
	const n = [...w.t].length;
	const natural = f.font.widthOfTextAtSize(w.t, w.size);
	// Fit the word to the width the browser measured: pdf-lib applies no kerning, so a
	// word can run a few px long. Words are placed one by one, so nothing accumulates.
	const target = w.w - w.ls * n;
	const tz = natural > 0 && target > 0 ? Math.min(TZ_MAX, Math.max(TZ_MIN, (100 * target) / natural)) : 100;
	const opts = { size: w.size * PT_PER_PX, font: f.font, color: col(w.color), opacity: w.op * w.color[3] };
	if (w.synthItalic) opts.ySkew = SYNTHETIC_OBLIQUE;
	// The line metrics the browser used: the face's ascent-override / descent-override when it has them (the reader's
	// `lineMetrics`), else the file's own. A face with overrides sits elsewhere in its glyph box than its file says.
	const [asc, desc] = w.lineMetrics || [f.asc, f.desc];
	const content = (asc + desc) * w.size;
	if (w.svg) {
		// Place in the SVG's own user space so rotation and scale come along exactly.
		const by = w.etop + (w.eh - content) / 2 + asc * w.size;
		const T = mul(mul(P, w.mat), FLIP_Y);
		page.pushOperators(pushGraphicsState());
		applyClips(page, P, w.clips);
		page.pushOperators(concatTransformationMatrix(...T), setCharacterSpacing(0), Tz(tz));
		page.drawText(text, { ...opts, size: w.size, x: w.px, y: -by });
		page.pushOperators(Tz(100), popGraphicsState());
		return;
	}
	drift.push(Math.abs(natural + w.ls * n - w.w));
	// The baseline the reader measured in the browser; the font-metric estimate is the fallback.
	const base = w.base ?? w.top + (w.h - content) / 2 + asc * w.size;
	// Tz scales Tc too (PDF 9.4.4: tx = (w0·Tfs + Tc) · Th), so undo it to keep the spacing true.
	page.pushOperators(setCharacterSpacing((w.ls * PT_PER_PX * 100) / tz), Tz(tz));
	page.drawText(text, { ...opts, x: w.x * PT_PER_PX, y: H - base * PT_PER_PX });
	page.pushOperators(setCharacterSpacing(0), Tz(100));
}

/**
 * The tag tree: Document > one element per text block (H1…H6, P, LI, TH, TD …, Figure for
 * a chart's labels), each holding the marked-content ids of its words, plus the parent
 * tree that maps every id back to its element. That is the structure Chrome's tagged PDF
 * carries, and what a screen reader reads.
 */
class Tagger {
	constructor(doc) {
		this.doc = doc;
		this.pages = [];
		this.root = doc.context.nextRef();
		this.docElem = doc.context.nextRef();
		this.kids = [];
	}
	beginPage(page) {
		const index = this.pages.length;
		page.node.set(PDFName.of('StructParents'), PDFNumber.of(index));
		page.node.set(PDFName.of('Tabs'), PDFName.of('S'));
		this.pages.push({ ref: page.ref, mcids: [], elems: new Map() });
	}
	/** A new marked-content id on the current page, filed under block `sid`. */
	mark(sid, role, alt) {
		const pg = this.pages[this.pages.length - 1];
		const mcid = pg.mcids.length;
		let el = pg.elems.get(sid);
		if (!el) { el = { ref: this.doc.context.nextRef(), role, alt, mcids: [] }; pg.elems.set(sid, el); this.kids.push({ el, page: pg }); }
		el.mcids.push(mcid);
		pg.mcids.push(el.ref);
		return mcid;
	}
	finish() {
		const ctx = this.doc.context;
		for (const { el, page } of this.kids) {
			const d = { Type: 'StructElem', S: el.role, P: this.docElem, Pg: page.ref, K: el.mcids };
			if (el.alt) d.Alt = PDFString.of(el.alt);
			ctx.assign(el.ref, ctx.obj(d));
		}
		ctx.assign(this.docElem, ctx.obj({ Type: 'StructElem', S: 'Document', P: this.root, K: this.kids.map((k) => k.el.ref) }));
		const nums = [];
		for (const [i, p] of this.pages.entries()) nums.push(i, p.mcids);
		ctx.assign(this.root, ctx.obj({ Type: 'StructTreeRoot', K: this.docElem, ParentTree: ctx.obj({ Nums: nums }), ParentTreeNextKey: this.pages.length }));
		const cat = this.doc.catalog;
		cat.set(PDFName.of('StructTreeRoot'), this.root);
		cat.set(PDFName.of('MarkInfo'), ctx.obj({ Marked: true }));
	}
}

function addLink(doc, page, H, l, destPage) {
	const x1 = l.x * PT_PER_PX, y2 = H - l.y * PT_PER_PX;
	const annot = doc.context.obj({
		Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0],
		Rect: [x1, y2 - l.h * PT_PER_PX, x1 + l.w * PT_PER_PX, y2],
		...(destPage ? { Dest: [destPage.ref, 'Fit'] } : { A: { Type: 'Action', S: 'URI', URI: PDFString.of(l.href) } }),
	});
	const ref = doc.context.register(annot);
	const annots = page.node.lookup(PDFName.of('Annots'));
	if (annots) annots.push(ref);
	else page.node.set(PDFName.of('Annots'), doc.context.obj([ref]));
}
