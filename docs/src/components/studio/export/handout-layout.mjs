// The printed handout's layout: one 12-column grid, the slide and its `@handout` notes, set like a
// book. Pure ESM, no DOM: it places boxes and breaks lines, in points, given a `measure` for each
// face, so the PDF writer (deck-export.js) and the Print drawer's preview draw the same pages.
// The design the owner signed off (2026-12-14): https://claude.ai/artifact/684Hu7jHtELvgHZKkqC2ST,
// recorded in engineering/decisions/2026-12-14-printed-handout.md.
//
// Units are PostScript points. The grid's steps are the 8 px scale in points (6 / 12 / 18 / 24 pt).
// Type follows the --fs-* ratios at a 10 pt reading size: notes 10/15 (--fs-body), labels 7 pt
// (--fs-meta, 0.70), note titles 13/18 (--fs-h4, 1.31), the running head 8.5 pt (--fs-body-compact).

export const MARGIN = 36; // 48 px
export const GUTTER = 24; // 32 px
export const HEAD_TOP = 18; // the running head sits in the top margin; its hairline is at MARGIN
export const CONTENT_TOP = 60; // 80 px
export const TYPE = {
	note: { size: 10, lead: 15 },
	label: { size: 7, lead: 12, track: 0.12 },
	title: { size: 13, lead: 18 },
	head: { size: 8.5, lead: 12 },
};
export const PARA_GAP = 6;
export const MEASURE = 300; // 30 em at 10 pt: about 60 characters, inside the 45-75 reading range
const LABEL_BLOCK = TYPE.label.lead; // "Slide 02"
const TITLE_PAD = 6; // above and below the title, then its hairline
const TITLE_GAP = 12; // hairline to the first line of notes
const MORE = 18; // "Continued after this page": 6 pt above, a 12 pt line
const BODY_DROP = LABEL_BLOCK + TITLE_PAD; // a side column's body starts level with the title

/** The 12-column grid on a page of `W` x `H` points. `span(k)` is the width of k columns. */
export function handoutGrid(W, H) {
	const L = MARGIN;
	const R = W - MARGIN;
	const cw = R - L;
	const col = (cw - 11 * GUTTER) / 12;
	return { W, H, L, R, top: CONTENT_TOP, bot: H - MARGIN, cw, ch: H - MARGIN - CONTENT_TOP, span: (k) => k * col + (k - 1) * GUTTER };
}

/** The largest box of aspect `gw:gh` inside `w` x `h`, at its top-left. */
function fitBox(w, h, gw, gh) {
	const s = Math.min(w / gw, h / gh);
	return { w: gw * s, h: gh * s };
}

/**
 * Where one slide-per-page sheet puts the slide, the notes header (label and title) and the notes.
 * Landscape: the slide takes 7 columns, the notes the 5 beside it, under their header.
 * Portrait: the slide spans the width; under it a 5-column rail holds the header and the notes take
 * the rest. `withNotes` false: the slide alone, centered with a caption line under it.
 */
export function sheetLayout(W, H, gw, gh, withNotes) {
	const g = handoutGrid(W, H);
	const land = W > H;
	if (!withNotes) {
		const capH = 18;
		const { w, h } = fitBox(g.cw, g.ch - capH, gw, gh);
		const x = g.L + (g.cw - w) / 2;
		const y = g.top + (g.ch - h - capH) / 2;
		return { grid: g, slide: { x, y, w, h }, caption: { x, y: y + h + 6, w } };
	}
	if (land) {
		const area = g.span(7);
		const { w, h } = fitBox(area, g.ch, gw, gh);
		const nx = g.L + area + GUTTER;
		const nw = g.R - nx;
		return { grid: g, slide: { x: g.L, y: g.top, w, h }, header: { x: nx, y: g.top, w: Math.min(nw, MEASURE) }, notes: { x: nx, y: g.top, w: Math.min(nw, MEASURE), bottom: g.bot, below: true } };
	}
	const { w, h } = fitBox(g.cw, g.ch * 0.55, gw, gh);
	const y = g.top + h + GUTTER;
	const rail = g.span(5);
	const nx = g.L + rail + GUTTER;
	return { grid: g, slide: { x: g.L + (g.cw - w) / 2, y: g.top, w, h }, header: { x: g.L, y, w: rail }, notes: { x: nx, y: y + BODY_DROP, w: Math.min(g.R - nx, MEASURE), bottom: g.bot, below: false } };
}

/** A continued page: the header where the sheet's would be, the notes in the same column. */
export function continuedLayout(W, H) {
	const g = handoutGrid(W, H);
	const land = W > H;
	const rail = land ? g.span(7) : g.span(5);
	const nx = g.L + rail + GUTTER;
	return { grid: g, header: { x: g.L, y: g.top, w: rail }, notes: { x: nx, y: g.top + BODY_DROP, w: Math.min(g.R - nx, MEASURE), bottom: g.bot, below: false } };
}

/**
 * Break `text` into lines no wider than `width`, by words. A last line of one word takes a word
 * from the line above when both still fit, so a paragraph never ends on a lone word.
 */
export function breakLines(text, width, measure) {
	const words = String(text).split(/\s+/).filter(Boolean);
	const lines = [];
	let cur = [];
	for (const w of words) {
		const next = cur.length ? `${cur.join(' ')} ${w}` : w;
		if (cur.length && measure(next) > width) {
			lines.push(cur);
			cur = [w];
		} else cur.push(w);
	}
	if (cur.length) lines.push(cur);
	const n = lines.length;
	if (n > 1 && lines[n - 1].length === 1 && lines[n - 2].length > 2) {
		const moved = lines[n - 2][lines[n - 2].length - 1];
		const last = [moved, ...lines[n - 1]];
		if (measure(last.join(' ')) <= width) {
			lines[n - 2] = lines[n - 2].slice(0, -1);
			lines[n - 1] = last;
		}
	}
	return lines.map((l) => l.join(' '));
}

/** Height of a header: the label line, the title's lines with their padding, the gap to the notes. */
export function headerHeight(titleLines) {
	return LABEL_BLOCK + TITLE_PAD + titleLines * TYPE.title.lead + TITLE_PAD + TITLE_GAP;
}

/**
 * Fill a column of height `room` with paragraphs of lines. Returns the lines that fit (each with its
 * offset from the column top) and the paragraphs left over. A break keeps at least 2 lines on each
 * side; the column then ends on the full line before the break, with `MORE` reserved for the marker.
 */
export function fillColumn(paras, room) {
	const lead = TYPE.note.lead;
	const placed = [];
	let y = 0;
	for (let p = 0; p < paras.length; p++) {
		const lines = paras[p];
		const gap = placed.length ? PARA_GAP : 0;
		const need = gap + lines.length * lead;
		const restAfter = paras.slice(p + 1);
		if (y + need <= room && (restAfter.length === 0 || y + need + MORE <= room || fitsAll(restAfter, room - y - need))) {
			lines.forEach((t, i) => {
				placed.push({ t, y: y + gap + i * lead, para: p });
			});
			y += need;
			continue;
		}
		// Break inside this paragraph: as many lines as fit above the marker, at least 2, leaving at least 2.
		let k = Math.floor((room - MORE - y - gap) / lead);
		if (k > lines.length - 2) k = lines.length - 2;
		if (k >= 2) {
			lines.slice(0, k).forEach((t, i) => {
				placed.push({ t, y: y + gap + i * lead, para: p });
			});
			return { placed, rest: [lines.slice(k), ...restAfter], more: true };
		}
		return { placed, rest: paras.slice(p), more: placed.length > 0 };
	}
	return { placed, rest: [], more: false };
}

function fitsAll(paras, room) {
	let y = 0;
	for (const lines of paras) y += (y ? PARA_GAP : 0) + lines.length * TYPE.note.lead;
	return y <= room;
}

/**
 * The whole handout: one sheet per slide, then any continued pages in slide order.
 * `slides`: [{ notes: string[] (paragraphs), title: string }]. `fonts.note`, `fonts.title`:
 * `(text) => width in pt` at the TYPE sizes. Returns pages the writer and the preview draw.
 */
export function layoutHandout(slides, { W, H, gw, gh, fonts }) {
	const pages = [];
	slides.forEach((s, i) => {
		const notes = (s.notes || []).filter((p) => p.trim());
		if (!notes.length) {
			pages.push({ kind: 'sheet', index: i, ...sheetLayout(W, H, gw, gh, true), header: null, lines: [], more: false });
			return;
		}
		const L = sheetLayout(W, H, gw, gh, true);
		const titleLines = breakLines(s.title || `Slide ${i + 1}`, L.header.w, fonts.title);
		const paras = notes.map((p) => breakLines(p, L.notes.w, fonts.note));
		const top = L.notes.below ? L.notes.y + headerHeight(titleLines.length) : L.notes.y;
		let { placed, rest, more } = fillColumn(paras, L.notes.bottom - top);
		pages.push({ kind: 'sheet', index: i, ...L, titleLines, linesTop: top, lines: placed, more });
		while (rest.length) {
			const C = continuedLayout(W, H);
			const ctitle = breakLines(s.title || `Slide ${i + 1}`, C.header.w, fonts.title);
			({ placed, rest, more } = fillColumn(rest, C.notes.bottom - C.notes.y));
			if (!placed.length) {
				// A single paragraph taller than a whole column: place what fits, line by line.
				const room = Math.floor((C.notes.bottom - C.notes.y - MORE) / TYPE.note.lead);
				const first = rest[0];
				placed = first.slice(0, room).map((t, k) => ({ t, y: k * TYPE.note.lead, para: 0 }));
				rest = [first.slice(room), ...rest.slice(1)].filter((p) => p.length);
				more = rest.length > 0;
			}
			pages.push({ kind: 'cont', index: i, ...C, titleLines: ctitle, linesTop: C.notes.y, lines: placed, more });
		}
	});
	return pages;
}

/**
 * Where a page's notes header and marker sit, from the top of the page, in points: the label line, the title's first line,
 * the hairline under it, and the "Continued after this page" line. The PDF writer and the drawer preview both draw from
 * this, so they cannot drift apart.
 */
export function headerGeometry(page) {
	if (!page.header) return null;
	const labelTop = page.header.y;
	const titleTop = labelTop + LABEL_BLOCK + TITLE_PAD;
	const ruleY = titleTop + page.titleLines.length * TYPE.title.lead + TITLE_PAD;
	const lastLine = page.lines.length ? page.lines[page.lines.length - 1].y + TYPE.note.lead : 0;
	return { labelTop, titleTop, ruleY, ruleW: Math.min(page.header.w, page.notes.w), moreTop: page.linesTop + lastLine + 6 };
}

export const LAYOUT = { LABEL_BLOCK, TITLE_PAD, TITLE_GAP, MORE, BODY_DROP };
