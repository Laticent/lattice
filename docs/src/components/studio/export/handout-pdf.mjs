// Draw the printed handout with pdf-lib: the deck's own vector pages placed on the handout grid
// (handout-layout.mjs), the notes set as real text in the deck's subset faces and its light-mode
// theme colors. No DOM: deck-export.js hands in the deck PDF's bytes, the embedded faces and the
// colors it read from the capture frame, so this runs, and is tested, anywhere pdf-lib does.
// The design: engineering/decisions/2026-12-14-printed-handout.md.

import { HEAD_TOP, layoutHandout, MARGIN, TYPE } from './handout-layout.mjs';

const pad2 = (n) => String(n).padStart(2, '0');

/** "rgb(84, 70, 57)" / "rgba(...)" / "#544639" → pdf-lib rgb(), black when unreadable. */
export function pdfColor(pdfLib, css) {
	const s = String(css || '').trim();
	let m = s.match(/^#([0-9a-f]{6})$/i);
	if (m) {
		const n = Number.parseInt(m[1], 16);
		return pdfLib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
	}
	m = s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
	if (m) return pdfLib.rgb(+m[1] / 255, +m[2] / 255, +m[3] / 255);
	return pdfLib.rgb(0, 0, 0);
}

/**
 * @param {object} a
 * @param {typeof import('pdf-lib')} a.pdfLib
 * @param {object} [a.fontkit]  the pdf-lib fontkit build, needed when `faces` carries TTF bytes
 * @param {Uint8Array|null} a.deckPdf  the deck's slide-per-page PDF; its page i is slide i
 * @param {{ title: string, notes: string[] }[]} a.slides  each slide's title and `@handout` paragraphs
 * @param {{ W: number, H: number }} a.sheet  the paper in points
 * @param {{ w: number, h: number }} a.geom  the slide's size (any unit; only its ratio is used)
 * @param {{ note: Uint8Array|string, title: Uint8Array|string, label: Uint8Array|string, head: Uint8Array|string }} a.faces
 *   TTF bytes to embed (with `fontkit`), or a pdf-lib StandardFonts name
 * @param {{ ink: string, head: string, muted: string, rule: string, accent: string }} a.colors  CSS colors
 * @param {string} a.deckTitle  the running head's words
 * @param {object} [a.meta]  { title, author } for the document's info
 * @returns {Promise<Uint8Array>}
 */
export async function writeHandoutPdf({ pdfLib, fontkit, deckPdf, slides, sheet, geom, faces, colors, deckTitle, meta = {} }) {
	const { PDFDocument, setCharacterSpacing } = pdfLib;
	const doc = await PDFDocument.create();
	if (fontkit) doc.registerFontkit(fontkit);
	if (meta.title) doc.setTitle(meta.title);
	if (meta.author) doc.setAuthor(meta.author);
	const embed = async (f) => (typeof f === 'string' ? doc.embedFont(f) : doc.embedFont(f, { subset: false }));
	const F = { note: await embed(faces.note), title: await embed(faces.title), label: await embed(faces.label), head: await embed(faces.head) };
	const C = Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, pdfColor(pdfLib, v)]));
	const width = (font, size) => (t) => font.widthOfTextAtSize(t, size);
	const { W, H } = sheet;
	const pages = layoutHandout(slides, { W, H, gw: geom.w, gh: geom.h, fonts: { note: width(F.note, TYPE.note.size), title: width(F.title, TYPE.title.size) } });
	const deckPages = deckPdf ? await doc.embedPdf(deckPdf, slides.map((_, i) => i)) : [];

	// A line box's top `y` (from the page top) to the baseline pdf-lib draws at (from the page bottom).
	const baseline = (y, lead, size, font) => H - (y + (lead - size) / 2 + font.heightAtSize(size, { descender: false }));
	const tracked = (page, text, x, y, font, size, color) => {
		page.pushOperators(setCharacterSpacing(TYPE.label.track * size));
		page.drawText(text, { x, y, size, font, color });
		page.pushOperators(setCharacterSpacing(0));
	};
	const trackedWidth = (text, font, size) => font.widthOfTextAtSize(text, size) + TYPE.label.track * size * Math.max(0, text.length - 1);
	const rule = (page, x, y, w) => page.drawLine({ start: { x, y: H - y }, end: { x: x + w, y: H - y }, thickness: 0.5, color: C.rule });

	pages.forEach((p, n) => {
		const page = doc.addPage([W, H]);
		// Running head: the deck title in the body face, the page in mono caps, over a hairline at the margin.
		const headY = baseline(HEAD_TOP, TYPE.head.lead, TYPE.head.size, F.head);
		page.drawText(deckTitle, { x: MARGIN, y: headY, size: TYPE.head.size, font: F.head, color: C.head });
		const pn = `PAGE ${n + 1} OF ${pages.length}`;
		tracked(page, pn, W - MARGIN - trackedWidth(pn, F.label, TYPE.label.size), headY, F.label, TYPE.label.size, C.muted);
		rule(page, MARGIN, MARGIN, W - 2 * MARGIN);
		// The slide, on a sheet: its own vector page, outlined so a pale slide keeps its edge on white paper.
		if (p.kind === 'sheet' && p.slide) {
			const { x, y, w, h } = p.slide;
			if (deckPages[p.index]) page.drawPage(deckPages[p.index], { x, y: H - y - h, width: w, height: h });
			page.drawRectangle({ x, y: H - y - h, width: w, height: h, borderColor: C.rule, borderWidth: 0.5 });
		}
		if (!p.header) return;
		// The notes header: "Slide 02" (· continued) in accent mono caps, the title in the heading face, a hairline.
		const hx = p.header.x;
		let hy = p.header.y;
		const label = `SLIDE ${pad2(p.index + 1)}`;
		tracked(page, label, hx, baseline(hy, TYPE.label.lead, TYPE.label.size, F.label), F.label, TYPE.label.size, C.accent);
		if (p.kind === 'cont') {
			const lw = trackedWidth(`${label} `, F.label, TYPE.label.size);
			tracked(page, '· CONTINUED', hx + lw, baseline(hy, TYPE.label.lead, TYPE.label.size, F.label), F.label, TYPE.label.size, C.muted);
		}
		hy += TYPE.label.lead + 6;
		for (const t of p.titleLines) {
			page.drawText(t, { x: hx, y: baseline(hy, TYPE.title.lead, TYPE.title.size, F.title), size: TYPE.title.size, font: F.title, color: C.head });
			hy += TYPE.title.lead;
		}
		hy += 6;
		rule(page, hx, hy, Math.min(p.header.w, p.notes.w));
		// The notes, line by line, then the marker when they continue.
		let last = p.linesTop;
		for (const l of p.lines) {
			const y = p.linesTop + l.y;
			page.drawText(l.t, { x: p.notes.x, y: baseline(y, TYPE.note.lead, TYPE.note.size, F.note), size: TYPE.note.size, font: F.note, color: C.ink });
			last = y + TYPE.note.lead;
		}
		if (p.more) tracked(page, 'CONTINUED AFTER THIS PAGE', p.notes.x, baseline(last + 6, TYPE.label.lead, TYPE.label.size, F.label), F.label, TYPE.label.size, C.accent);
	});
	return doc.save();
}
