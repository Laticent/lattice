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
// Landscape: the slide's share of the content height, centered on top, the notes block beneath it at the slide's width.
export const LANDSCAPE_SLIDE_SHARE = 0.6;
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
 * Both orientations read the same way: the slide on top, then the header (label, title, hairline) and the notes beneath,
 * in one column or, when long, two (`cols`). Portrait: the slide spans the width. Landscape: the slide takes `share` of
 * the height, centered, and the notes block lines up with its edges. `withNotes` false: the slide alone, centered with a
 * caption line under it.
 */
export function sheetLayout(W, H, gw, gh, withNotes, share = LANDSCAPE_SLIDE_SHARE) {
	const g = handoutGrid(W, H);
	const land = W > H;
	if (!withNotes) {
		const capH = 18;
		const { w, h } = fitBox(g.cw, g.ch - capH, gw, gh);
		const x = g.L + (g.cw - w) / 2;
		const y = g.top + (g.ch - h - capH) / 2;
		return { grid: g, slide: { x, y, w, h }, caption: { x, y: y + h + 6, w } };
	}
	const { w, h } = slideBox(g, land, gw, gh, share);
	const x = g.L + (g.cw - w) / 2;
	return { grid: g, slide: { x, y: g.top, w, h }, ...notesBlock(g, g.top + h + GUTTER, land ? x : g.L, land ? w : g.cw) };
}

/** The slide's box on a notes sheet: portrait spans the width (at most 55% of the height); landscape takes `share` of the
 *  height, centered. */
function slideBox(g, land, gw, gh, share) {
	return fitBox(g.cw, g.ch * (land ? share : 0.55), gw, gh);
}

/** The notes block from `y` down, `w` wide at `x`: a header and rule across it, the notes in one column or two. */
function notesBlock(g, y, x, w) {
	const colW = (w - GUTTER) / 2;
	return { header: { x, y, w }, ruleW: w, notes: { x, y, w: Math.min(w, MEASURE), colW, col2: colW + GUTTER, bottom: g.bot, below: true } };
}

/** A continued page: the notes block at the top, as wide and as far in as the sheet's. */
export function continuedLayout(W, H, gw = 16, gh = 9, share = LANDSCAPE_SLIDE_SHARE) {
	const g = handoutGrid(W, H);
	if (W <= H) return { grid: g, ...notesBlock(g, g.top, g.L, g.cw) };
	const { w } = slideBox(g, true, gw, gh, share);
	return { grid: g, ...notesBlock(g, g.top, g.L + (g.cw - w) / 2, w) };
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
 * The cells of a sheet holding `nup` slides (1, 2 or 4), on the same grid. Without notes: the slides as one block, centered,
 * each with a caption line under it (2-up landscape side by side, portrait stacked; 4-up a 2 by 2 block). With notes:
 * 2-up landscape is two columns, each a slide over its notes; 2-up and 4-up portrait are rows, each a slide with its notes
 * beside it (5 columns of slide and 7 of notes at 4-up, which keeps the notes near the reading measure).
 */
export function nupLayout(W, H, gw, gh, nup, withNotes) {
	const g = handoutGrid(W, H);
	const land = W > H;
	if (!withNotes) {
		const [cols, rows] = nup === 4 ? [2, 2] : nup === 2 ? (land ? [2, 1] : [1, 2]) : [1, 1];
		const capH = 18;
		const { w, h } = fitBox((g.cw - (cols - 1) * GUTTER) / cols, (g.ch - (rows - 1) * GUTTER) / rows - capH, gw, gh);
		const x0 = g.L + (g.cw - (cols * w + (cols - 1) * GUTTER)) / 2;
		const y0 = g.top + (g.ch - (rows * (h + capH) + (rows - 1) * GUTTER)) / 2;
		return Array.from({ length: cols * rows }, (_, k) => {
			const x = x0 + (k % cols) * (w + GUTTER);
			const y = y0 + Math.floor(k / cols) * (h + capH + GUTTER);
			return { grid: g, slide: { x, y, w, h }, caption: { x, y: y + h + 6, w } };
		});
	}
	if (nup === 2 && land) {
		const colW = g.span(6);
		const { w, h } = fitBox(colW, g.ch * 0.45, gw, gh);
		return [0, 1].map((c) => {
			const x = g.L + c * (colW + GUTTER);
			return { grid: g, slide: { x, y: g.top, w, h }, ...cellNotes(x, g.top + h + GUTTER, colW, g.bot) };
		});
	}
	const slideCols = nup === 2 ? 6 : 5;
	const rowH = (g.ch - (nup - 1) * GUTTER) / nup;
	const { w, h } = fitBox(g.span(slideCols), rowH, gw, gh);
	const nx = g.L + g.span(slideCols) + GUTTER;
	return Array.from({ length: nup }, (_, r) => {
		const y = g.top + r * (rowH + GUTTER);
		return { grid: g, slide: { x: g.L, y, w, h }, ...cellNotes(nx, y, g.R - nx, y + rowH) };
	});
}

/** A cell's notes: the header and its rule across `w`, the notes in one column at the reading measure, down to `bottom`. */
function cellNotes(x, y, w, bottom) {
	return { header: { x, y, w }, ruleW: w, notes: { x, y, w: Math.min(w, MEASURE), bottom, below: true } };
}

/** The continued pages for the paragraphs `rest` of slide `i`, each set like the orientation's 1-up notes column. */
function continuedPages(rest, i, title, { W, H, gw, gh, fonts, share, cols }) {
	const out = [];
	let placed;
	let more;
	while (rest.length) {
		const C = continuedLayout(W, H, gw, gh, share);
		const ctitle = breakLines(title, C.header.w, fonts.title);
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
		const page = { kind: 'cont', index: i, ...C, cols, titleLines: ctitle, linesTop: ctop, lines: placed, more };
		out.push({ ...page, cells: [page] });
	}
	return out;
}

/**
 * The whole handout. `nup` 1 (the default), 2 or 4 slides a sheet; `notes` false prints the slides alone, each with its
 * caption. Each sheet is followed by the continued pages of its slides' notes, in slide order.
 * `slides`: [{ notes: string[] (paragraphs), title: string }]. `fonts.note`, `fonts.title`:
 * `(text) => width in pt` at the TYPE sizes. Every page has `cells`, one per slide it holds; a cell carries the slide box, its
 * caption or notes header, and its lines (`{ t, y, x?, para }`, `x` the line's column offset from `notes.x`). A 1-up page also
 * carries its one cell's fields at the top level.
 */
export function layoutHandout(slides, { W, H, gw, gh, fonts, share = LANDSCAPE_SLIDE_SHARE, nup = 1, notes: withNotes = true }) {
	const ctx = { W, H, gw, gh, fonts, share };
	const pages = [];
	if (nup === 1 && withNotes) {
		slides.forEach((s, i) => {
			const notes = (s.notes || []).filter((p) => p.trim());
			if (!notes.length) {
				const page = { kind: 'sheet', index: i, ...sheetLayout(W, H, gw, gh, true, share), header: null, lines: [], more: false };
				pages.push({ ...page, cells: [page] });
				return;
			}
			const L = sheetLayout(W, H, gw, gh, true, share);
			const title = s.title || `Slide ${i + 1}`;
			const titleLines = breakLines(title, L.header.w, fonts.title);
			// A long note (over LONG_LINES in one column) is set in two columns, here and on its continued pages. So is a
			// shorter one that one column cannot hold on its sheet: a landscape sheet has about 8 lines under the slide, and
			// a 100-word note set in one column spilled onto a continued page that two columns did not need.
			const top = L.notes.below ? L.notes.y + headerHeight(titleLines.length) : L.notes.y;
			const room = L.notes.bottom - top;
			const single = notes.map((p) => breakLines(p, L.notes.w, fonts.note));
			const cols = Boolean(L.notes.colW) && (lineCount(single) > LONG_LINES || !fitsAll(single, room));
			const paras = cols ? notes.map((p) => breakLines(p, L.notes.colW, fonts.note)) : single;
			const { placed, rest, more } = fillBox(paras, L.notes, room, cols);
			const page = { kind: 'sheet', index: i, ...L, cols, titleLines, linesTop: top, lines: placed, more };
			pages.push({ ...page, cells: [page] }, ...continuedPages(rest, i, title, { ...ctx, cols }));
		});
		return pages;
	}
	for (let s = 0; s < slides.length; s += nup) {
		const boxes = nupLayout(W, H, gw, gh, nup, withNotes);
		const cells = [];
		const conts = [];
		slides.slice(s, s + nup).forEach((sl, k) => {
			const i = s + k;
			const box = { ...boxes[k], index: i, header: withNotes ? boxes[k].header : null, lines: [], more: false };
			const notes = withNotes ? (sl.notes || []).filter((p) => p.trim()) : [];
			if (!notes.length) {
				cells.push({ ...box, header: null });
				return;
			}
			const title = sl.title || `Slide ${i + 1}`;
			const titleLines = breakLines(title, box.header.w, fonts.title);
			const top = box.notes.y + headerHeight(titleLines.length);
			const paras = notes.map((p) => breakLines(p, box.notes.w, fonts.note));
			const { placed, rest } = fillColumn(paras, box.notes.bottom - top);
			cells.push({ ...box, cols: false, titleLines, linesTop: top, lines: placed, more: rest.length > 0 });
			conts.push(...continuedPages(rest, i, title, { ...ctx, cols: false }));
		});
		pages.push({ kind: 'sheet', index: s, cells }, ...conts);
	}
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
