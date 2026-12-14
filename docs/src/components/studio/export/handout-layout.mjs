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
// A portrait note longer than this, set in one column, goes into two columns instead (owner, 2026-12-14: "if the text is
// long two columns, if it is not one column"). Twelve lines is about a paragraph and a half.
export const LONG_LINES = 12;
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
 * Portrait: the slide spans the width; under it the header runs the full width over its hairline, and the notes sit
 * under the header, in one column or, when long, two (`cols`). `withNotes` false: the slide alone, centered with a
 * caption line under it.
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
		const nw = Math.min(g.R - nx, MEASURE);
		return { grid: g, slide: { x: g.L, y: g.top, w, h }, header: { x: nx, y: g.top, w: nw }, ruleW: nw, notes: { x: nx, y: g.top, w: nw, bottom: g.bot, below: true } };
	}
	const { w, h } = fitBox(g.cw, g.ch * 0.55, gw, gh);
	const y = g.top + h + GUTTER;
	return { grid: g, slide: { x: g.L + (g.cw - w) / 2, y: g.top, w, h }, ...portraitBlock(g, y) };
}

/** The portrait notes block from `y` down: a full-width header and rule, notes in one column or two. */
function portraitBlock(g, y) {
	const colW = (g.cw - GUTTER) / 2;
	return { header: { x: g.L, y, w: g.cw }, ruleW: g.cw, notes: { x: g.L, y, w: Math.min(g.cw, MEASURE), colW, col2: colW + GUTTER, bottom: g.bot, below: true } };
}

/** A continued page: the header where the sheet's would be, the notes in the same column(s). */
export function continuedLayout(W, H) {
	const g = handoutGrid(W, H);
	if (W <= H) return { grid: g, ...portraitBlock(g, g.top) };
	const rail = g.span(7);
	const nx = g.L + rail + GUTTER;
	const nw = Math.min(g.R - nx, MEASURE);
	return { grid: g, header: { x: g.L, y: g.top, w: rail }, ruleW: Math.min(rail, nw), notes: { x: nx, y: g.top + BODY_DROP, w: nw, bottom: g.bot, below: false } };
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
 * offset from the column top), the paragraphs left over, and `restStart`, the index of the paragraph `rest` begins with. A break keeps at least 2 lines on each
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
			return { placed, rest: [lines.slice(k), ...restAfter], more: true, restStart: p };
		}
		return { placed, rest: paras.slice(p), more: placed.length > 0, restStart: p };
	}
	return { placed, rest: [], more: false, restStart: paras.length };
}

function fitsAll(paras, room) {
	let y = 0;
	for (const lines of paras) y += (y ? PARA_GAP : 0) + lines.length * TYPE.note.lead;
	return y <= room;
}

const heightOf = (placed) => (placed.length ? placed[placed.length - 1].y + TYPE.note.lead : 0);
const lineCount = (paras) => paras.reduce((n, p) => n + p.length, 0);

/**
 * Fill two columns of height `room`, the second `x` points right of the first. When everything fits, the columns are
 * balanced: the first is as short as it can be while the second still fits beside it. Otherwise the first fills and the
 * second takes the rest, with the same 2-line rule at each break.
 */
export function fillTwo(paras, room, x) {
	const lead = TYPE.note.lead;
	const both = (r) => {
		const a = fillColumn(paras, Math.min(room, r));
		const b = fillColumn(a.rest, room);
		return { a, b };
	};
	const full = both(room);
	if (!full.b.rest.length) {
		for (let r = lead * 2; r <= room; r += lead) {
			const { a, b } = both(r + MORE);
			if (a.placed.length && !b.rest.length && heightOf(b.placed) <= heightOf(a.placed) + lead) return pack(a, b, x, false);
		}
	}
	return pack(full.a, full.b, x, full.b.more || full.b.rest.length > 0);
	function pack(a, b, dx, more) {
		// The second column's paragraphs, numbered from where the first column stopped (one paragraph can span both).
		const placed = [...a.placed, ...b.placed.map((l) => ({ ...l, x: dx, para: l.para + a.restStart }))];
		return { placed, rest: b.rest, more };
	}
}

/** Fill a notes box: one column, or two (`cols`) at the box's column width. */
function fillBox(paras, box, room, cols) {
	return cols ? fillTwo(paras, room, box.col2) : fillColumn(paras, room);
}

/**
 * The whole handout: one sheet per slide, then any continued pages in slide order.
 * `slides`: [{ notes: string[] (paragraphs), title: string }]. `fonts.note`, `fonts.title`:
 * `(text) => width in pt` at the TYPE sizes. Returns pages the writer and the preview draw. Each line is `{ t, y, x?, para }`,
 * `x` its column's offset from `notes.x`.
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
		// Portrait: a long note (over LONG_LINES in one column) is set in two columns, here and on its continued pages.
		const single = notes.map((p) => breakLines(p, L.notes.w, fonts.note));
		const cols = Boolean(L.notes.colW) && lineCount(single) > LONG_LINES;
		const paras = cols ? notes.map((p) => breakLines(p, L.notes.colW, fonts.note)) : single;
		const top = L.notes.below ? L.notes.y + headerHeight(titleLines.length) : L.notes.y;
		let { placed, rest, more } = fillBox(paras, L.notes, L.notes.bottom - top, cols);
		pages.push({ kind: 'sheet', index: i, ...L, cols, titleLines, linesTop: top, lines: placed, more });
		while (rest.length) {
			const C = continuedLayout(W, H);
			const ctitle = breakLines(s.title || `Slide ${i + 1}`, C.header.w, fonts.title);
			const ctop = C.notes.below ? C.notes.y + headerHeight(ctitle.length) : C.notes.y;
			const room = C.notes.bottom - ctop;
			({ placed, rest, more } = fillBox(rest, C.notes, room, cols && Boolean(C.notes.colW)));
			if (!placed.length) {
				// A single paragraph taller than a whole column: place what fits, line by line.
				const fit = Math.floor((room - MORE) / TYPE.note.lead);
				const first = rest[0];
				placed = first.slice(0, fit).map((t, k) => ({ t, y: k * TYPE.note.lead, para: 0 }));
				rest = [first.slice(fit), ...rest.slice(1)].filter((p) => p.length);
				more = rest.length > 0;
			}
			pages.push({ kind: 'cont', index: i, ...C, cols, titleLines: ctitle, linesTop: ctop, lines: placed, more });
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
	const last = page.lines.length ? page.lines[page.lines.length - 1] : null;
	const lastLine = last ? last.y + TYPE.note.lead : 0;
	return {
		labelTop,
		titleTop,
		ruleY,
		ruleW: page.ruleW ?? Math.min(page.header.w, page.notes.w),
		moreTop: page.linesTop + lastLine + 6,
		moreX: page.notes.x + (last?.x || 0),
	};
}

export const LAYOUT = { LABEL_BLOCK, TITLE_PAD, TITLE_GAP, MORE, BODY_DROP };
