// Draw the printed handout with pdf-lib: the deck's own vector pages placed on the handout grid
// (handout-layout.mjs), the notes set as real text in the deck's subset faces and its light-mode
// theme colors. No DOM: deck-export.js hands in the deck PDF's bytes, the embedded faces and the
// colors it read from the capture frame, so this runs, and is tested, anywhere pdf-lib does.
// The design: engineering/decisions/2026-12-14-printed-handout.md.

import { HEAD_TOP, headerGeometry, layoutHandout, MARGIN, TYPE } from './handout-layout.mjs';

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
 * `text` split into runs, each in the first face of `chain` (`{ has: Set<codePoint> }`, in fallback order) that has its
 * characters. White space no face lists goes to the first face; any other character no face has is left out.
 */
export function fontRuns(text, chain) {
	const runs = [];
	for (const ch of String(text)) {
		const cp = ch.codePointAt(0);
		const face = chain.find((c) => c.has.has(cp)) || (/\s/.test(ch) ? chain[0] : null);
		if (!face) continue;
		const last = runs[runs.length - 1];
		if (last && last.face === face) last.t += ch;
		else runs.push({ face, t: ch });
	}
	return runs;
}

/**
 * @param {object} a
 * @param {typeof import('pdf-lib')} a.pdfLib
 * @param {object} [a.fontkit]  the pdf-lib fontkit build, needed when `faces` carries TTF bytes
 * @param {Uint8Array|null} a.deckPdf  the deck's slide-per-page PDF; its page i is slide i
 * @param {{ title: string, notes: string[] }[]} a.slides  each slide's title and `@handout` paragraphs
 * @param {{ W: number, H: number }} a.sheet  the paper in points
 * @param {{ w: number, h: number }} a.geom  the slide's size (any unit; only its ratio is used)
 * @param {Record<'note'|'title'|'label'|'head', Array<Uint8Array|string>|Uint8Array|string>} a.faces
 *   each role's faces in fallback order, as TTF bytes to embed (with `fontkit`) or a pdf-lib StandardFonts name. Each
 *   character is drawn in the first face that has it (the deck's own font stack: a symbol its text face lacks comes from
 *   Lattice Symbols); the chain always ends in a standard face, and a character no face has is left out rather than fail
 *   the whole PDF.
 * @param {{ ink: string, head: string, muted: string, rule: string, accent: string }} a.colors  CSS colors
 * @param {string} a.deckTitle  the running head's words
 * @param {object} [a.meta]  { title, author } for the document's info
 * @param {1|2|4} [a.nup]  slides a sheet (handout-layout.mjs `nupLayout`)
 * @param {boolean} [a.notes]  false prints the slides alone, each with its caption
 * @returns {Promise<Uint8Array>}
 */
export async function writeHandoutPdf({ pdfLib, fontkit, deckPdf, slides, sheet, geom, faces, colors, deckTitle, meta = {}, share, nup = 1, notes = true }) {
	const { PDFDocument, setCharacterSpacing } = pdfLib;
	const doc = await PDFDocument.create();
	if (fontkit) doc.registerFontkit(fontkit);
	if (meta.title) doc.setTitle(meta.title);
	if (meta.author) doc.setAuthor(meta.author);
	const embed = async (f) => (typeof f === 'string' ? doc.embedFont(f) : doc.embedFont(f, { subset: false }));
	// A role's fallback chain: every face it may draw from, with the code points each one has, ending in a standard face, so
	// a deck whose own faces cannot be read (or only its symbol files can) still prints its words.
	const STANDARD = { note: pdfLib.StandardFonts.Helvetica, head: pdfLib.StandardFonts.Helvetica, title: pdfLib.StandardFonts.TimesRomanBold, label: pdfLib.StandardFonts.Courier };
	const chainOf = async (list, standard) => {
		const out = [];
		for (const f of Array.isArray(list) ? list : [list]) {
			try {
				// Read the face before embedding it: pdf-lib registers a face as soon as it is embedded and fails only at save,
				// and a fallback file that holds none of the text subsets to a face with no character map at all.
				if (typeof f !== 'string' && fontkit && !fontkit.create(f).characterSet.length) continue;
				const font = await embed(f);
				out.push({ font, has: new Set(font.getCharacterSet()) });
			} catch {
				// A face pdf-lib cannot read is left out of the chain.
			}
		}
		if (!(Array.isArray(list) ? list : [list]).includes(standard)) {
			const font = await doc.embedFont(standard);
			out.push({ font, has: new Set(font.getCharacterSet()) });
		}
		return out;
	};
	const F = {
		note: await chainOf(faces.note, STANDARD.note),
		title: await chainOf(faces.title, STANDARD.title),
		label: await chainOf(faces.label, STANDARD.label),
		head: await chainOf(faces.head, STANDARD.head),
	};
	const runsOf = fontRuns;
	const widthOf = (text, chain, size) => runsOf(text, chain).reduce((w, r) => w + r.face.font.widthOfTextAtSize(r.t, size), 0);
	const C = Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, pdfColor(pdfLib, v)]));
	const { W, H } = sheet;
	const pages = layoutHandout(slides, { W, H, gw: geom.w, gh: geom.h, share, nup, notes, fonts: { note: (t) => widthOf(t, F.note, TYPE.note.size), title: (t) => widthOf(t, F.title, TYPE.title.size) } });
	const deckPages = deckPdf ? await doc.embedPdf(deckPdf, slides.map((_, i) => i)) : [];

	// A line box's top `y` (from the page top) to the baseline pdf-lib draws at (from the page bottom), from the role's main face.
	const baseline = (y, lead, size, chain) => H - (y + (lead - size) / 2 + chain[0].font.heightAtSize(size, { descender: false }));
	const draw = (page, text, x, y, chain, size, color) => {
		let at = x;
		for (const r of runsOf(text, chain)) {
			page.drawText(r.t, { x: at, y, size, font: r.face.font, color });
			at += r.face.font.widthOfTextAtSize(r.t, size);
		}
	};
	const track = TYPE.label.track * TYPE.label.size;
	const tracked = (page, text, x, y, color) => {
		page.pushOperators(setCharacterSpacing(track));
		draw(page, text, x, y, F.label, TYPE.label.size, color);
		page.pushOperators(setCharacterSpacing(0));
	};
	const trackedWidth = (text) => widthOf(text, F.label, TYPE.label.size) + track * Math.max(0, [...text].length - 1);
	const rule = (page, x, y, w) => page.drawLine({ start: { x, y: H - y }, end: { x: x + w, y: H - y }, thickness: 0.5, color: C.rule });
	const labelY = (top) => baseline(top, TYPE.label.lead, TYPE.label.size, F.label);

	// One cell: the slide (on a sheet) with its caption, or with its notes header, notes and marker.
	const drawCell = (page, c, kind) => {
		// The slide: its own vector page, outlined so a pale slide keeps its edge on white paper.
		if (kind === 'sheet' && c.slide) {
			const { x, y, w, h } = c.slide;
			if (deckPages[c.index]) page.drawPage(deckPages[c.index], { x, y: H - y - h, width: w, height: h });
			page.drawRectangle({ x, y: H - y - h, width: w, height: h, borderColor: C.rule, borderWidth: 0.5 });
		}
		// A slide printed without notes: "Slide 02" under it, in muted mono caps.
		if (c.caption && !c.header) tracked(page, `SLIDE ${pad2(c.index + 1)}`, c.caption.x, labelY(c.caption.y), C.muted);
		if (!c.header) return;
		// The notes header: "Slide 02" (· continued) in accent mono caps, the title in the heading face, a hairline; every
		// position from `headerGeometry`, the one the drawer preview uses.
		const g = headerGeometry(c);
		const hx = c.header.x;
		const label = `SLIDE ${pad2(c.index + 1)}`;
		tracked(page, label, hx, labelY(g.labelTop), C.accent);
		if (kind === 'cont') tracked(page, '· CONTINUED', hx + trackedWidth(`${label} `), labelY(g.labelTop), C.muted);
		c.titleLines.forEach((t, i) => {
			draw(page, t, hx, baseline(g.titleTop + i * TYPE.title.lead, TYPE.title.lead, TYPE.title.size, F.title), F.title, TYPE.title.size, C.head);
		});
		rule(page, hx, g.ruleY, g.ruleW);
		// The notes, line by line, then the marker when they continue.
		for (const l of c.lines) {
			draw(page, l.t, c.notes.x + (l.x || 0), baseline(c.linesTop + l.y, TYPE.note.lead, TYPE.note.size, F.note), F.note, TYPE.note.size, C.ink);
		}
		if (c.more) tracked(page, 'CONTINUED AFTER THIS PAGE', g.moreX, labelY(g.moreTop), C.accent);
	};

	pages.forEach((p, n) => {
		const page = doc.addPage([W, H]);
		// Running head: the deck title in the body face, the page in mono caps, over a hairline at the margin.
		const headY = baseline(HEAD_TOP, TYPE.head.lead, TYPE.head.size, F.head);
		draw(page, deckTitle, MARGIN, headY, F.head, TYPE.head.size, C.head);
		const pn = `PAGE ${n + 1} OF ${pages.length}`;
		tracked(page, pn, W - MARGIN - trackedWidth(pn), headY, C.muted);
		rule(page, MARGIN, MARGIN, W - 2 * MARGIN);
		for (const c of p.cells) drawCell(page, c, p.kind);
	});
	return doc.save();
}
