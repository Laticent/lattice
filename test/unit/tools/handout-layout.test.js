// The printed handout's layout kernel (docs/src/components/studio/export/handout-layout.mjs):
// the signed-off grid, line breaking and the flow onto continued pages.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const MOD = pathToFileURL(path.join(__dirname, '../../../docs/src/components/studio/export/handout-layout.mjs')).href;
// A stand-in face: 5 pt a character for notes, 6.5 pt for titles (Outfit and Playfair run close to these).
const fonts = { note: (t) => t.length * 5, title: (t) => t.length * 6.5 };
const LETTER = [612, 792];
const para = (n, seed) => Array.from({ length: n }, (_, i) => `${seed}${i}`).join(' ');

test('the grid: the slide on top, then the header and notes beneath, in both orientations', async () => {
	const { sheetLayout, handoutGrid, MEASURE, LANDSCAPE_SLIDE_SHARE } = await import(MOD);
	const p = sheetLayout(612, 792, 1280, 720, true);
	const g = handoutGrid(612, 792);
	assert.equal(p.slide.w, g.cw);
	assert.equal(p.header.x, g.L);
	assert.equal(p.header.w, g.cw);
	assert.equal(p.notes.x, g.L);
	assert.ok(p.notes.below);
	assert.equal(p.notes.colW, (g.cw - 24) / 2);
	assert.ok(p.notes.w <= MEASURE);
	// Landscape: the slide takes 60% of the content height, centered; the notes block lines up with its edges.
	const l = sheetLayout(792, 612, 1280, 720, true);
	const gl = handoutGrid(792, 612);
	assert.equal(LANDSCAPE_SLIDE_SHARE, 0.6);
	assert.ok(Math.abs(l.slide.h - gl.ch * 0.6) < 0.01, `slide height ${l.slide.h}`);
	assert.ok(Math.abs(l.slide.x - (gl.L + (gl.cw - l.slide.w) / 2)) < 0.01, 'centered');
	assert.equal(l.header.x, l.slide.x);
	assert.equal(l.header.w, l.slide.w);
	assert.equal(l.notes.x, l.slide.x);
	assert.equal(l.notes.y, l.slide.y + l.slide.h + 24);
	assert.equal(l.notes.colW, (l.slide.w - 24) / 2);
});

test('a short note is one column, a long one two balanced columns', async () => {
	const { layoutHandout, LONG_LINES, TYPE } = await import(MOD);
	const short = layoutHandout([{ title: 'Short', notes: ['A short note for the reader.'] }], { W: 612, H: 792, gw: 1280, gh: 720, fonts })[0];
	assert.equal(short.cols, false);
	assert.ok(short.lines.every((l) => !l.x));
	const longText = para(260, 'w');
	const long = layoutHandout([{ title: 'Long', notes: [longText] }], { W: 612, H: 792, gw: 1280, gh: 720, fonts })[0];
	assert.equal(long.cols, true, `over ${LONG_LINES} lines in one column goes to two`);
	const left = long.lines.filter((l) => !l.x);
	const right = long.lines.filter((l) => l.x);
	assert.ok(left.length && right.length, 'both columns hold lines');
	assert.ok(right.every((l) => l.x === long.notes.col2));
	assert.ok(long.lines.every((l) => fonts.note(l.t) <= long.notes.colW), 'every line fits its column');
	const h = (ls) => ls.at(-1).y + TYPE.note.lead;
	assert.ok(Math.abs(h(left) - h(right)) <= TYPE.note.lead, `balanced: ${h(left)} vs ${h(right)}`);
	assert.equal(long.lines.map((l) => l.t).join(' '), longText, 'the left column, then the right, reads the note in order');
	// Landscape follows the same rule under its slide.
	const land = layoutHandout([{ title: 'Long', notes: [longText] }], { W: 792, H: 612, gw: 1280, gh: 720, fonts })[0];
	assert.equal(land.cols, true);
	assert.ok(land.lines.some((l) => l.x === land.notes.col2));
	assert.ok(land.lines.every((l) => fonts.note(l.t) <= land.notes.colW));
});

test('lines never exceed the measure and a paragraph never ends on one word', async () => {
	const { breakLines } = await import(MOD);
	const text = 'Revenue is a trailing number: it reflects deals that entered the pipeline two and three quarters ago. The pipeline number is the leading one, and it fell for the third month in a row.';
	const lines = breakLines(text, 300, fonts.note);
	assert.ok(lines.every((l) => fonts.note(l) <= 300));
	assert.equal(lines.join(' '), text.split(/\s+/).join(' '));
	assert.ok(lines.at(-1).split(' ').length > 1, `last line: "${lines.at(-1)}"`);
});

for (const [W, H] of [LETTER, [LETTER[1], LETTER[0]]]) {
	test(`a long note flows onto continued pages, every word once and in order (${W > H ? 'landscape' : 'portrait'})`, async () => {
		const { layoutHandout, TYPE } = await import(MOD);
		const slides = [
			{ title: 'Opening', notes: ['Short note.'] },
			{ title: 'A long one', notes: [para(160, 'a'), para(90, 'b'), para(220, 'c')] },
			{ title: 'Questions', notes: [] },
			{ title: 'Close', notes: [para(40, 'd')] },
		];
		const pages = layoutHandout(slides, { W, H, gw: 1280, gh: 720, fonts });
		// Sheets come in slide order, each followed by its own continued pages.
		const order = pages.map((p) => `${p.kind}:${p.index}`);
		assert.equal(order[0], 'sheet:0');
		assert.ok(order.indexOf('sheet:2') > order.lastIndexOf('cont:1'), order.join(' '));
		assert.ok(order.includes('cont:1'), 'the long note continues');
		// Every word of every note, once, in order.
		const printed = pages.flatMap((p) => p.lines.map((l) => l.t)).join(' ').split(' ');
		const expected = slides.flatMap((s) => s.notes).join(' ').split(/\s+/).filter(Boolean);
		assert.deepEqual(printed, expected);
		// No line below the bottom margin; the marker fits under the last line when the note continues.
		for (const p of pages) {
			for (const l of p.lines) assert.ok(p.linesTop + l.y + TYPE.note.lead <= p.notes?.bottom + 0.01 || !p.notes, `page ${order[pages.indexOf(p)]} line at ${l.y}`);
		}
		// A break keeps at least 2 lines of the paragraph on each side.
		for (let i = 0; i < pages.length - 1; i++) {
			const a = pages[i];
			const b = pages[i + 1];
			if (!a.more || b.kind !== 'cont') continue;
			const lastPara = a.lines.at(-1).para;
			const kept = a.lines.filter((l) => l.para === lastPara).length;
			const firstPara = b.lines[0].para;
			const carried = b.lines.filter((l) => l.para === firstPara).length;
			assert.ok(kept >= 2 && carried >= 2, `break ${order[i]} -> ${order[i + 1]}: kept ${kept}, carried ${carried}`);
		}
		// A slide with no handout note prints alone: no header, no lines.
		const q = pages.find((p) => p.index === 2);
		assert.equal(q.header, null);
		assert.equal(q.lines.length, 0);
	});
}

test('a break never leaves one line behind or carries one line over', async () => {
	const { fillColumn, TYPE, LAYOUT } = await import(MOD);
	const lead = TYPE.note.lead;
	const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i}`);
	// Room for one line above the marker: the paragraph moves whole rather than leave an orphan.
	const orphan = fillColumn([lines(5)], lead + LAYOUT.MORE + 1);
	assert.equal(orphan.placed.length, 0);
	assert.equal(orphan.rest[0].length, 5);
	// Room for five of six lines above the marker (a second paragraph follows): four stay so two carry over, never one.
	const widow = fillColumn([lines(6), lines(3)], 5 * lead + LAYOUT.MORE + 7);
	assert.equal(widow.placed.length, 4);
	assert.equal(widow.rest[0].length, 2);
	assert.equal(widow.rest[1].length, 3);
	assert.equal(widow.more, true);
});

// Prose, not tokens: words of a real note's length (5 characters on average), so capacity reads as it prints.
const PROSE = 'The cohort grew because activation moved earlier in the trial and the sales team followed up within two days of signup which lifted paid conversion across every region we measured this quarter'.split(' ');
const prose = (n) => Array.from({ length: n }, (_, i) => PROSE[i % PROSE.length]).join(' ');
const SHEETS = { 'letter portrait': [612, 792], 'letter landscape': [792, 612], 'A4 portrait': [595, 842], 'A4 landscape': [842, 595] };

test('a longer note never takes more pages than a shorter one', async () => {
	const { layoutHandout } = await import(MOD);
	for (const [name, [W, H]] of Object.entries(SHEETS)) {
		let last = 0;
		for (let n = 10; n <= 400; n += 10) {
			const pages = layoutHandout([{ title: 'Activation moved paid conversion', notes: [prose(n)] }], { W, H, gw: 1280, gh: 720, fonts }).length;
			assert.ok(pages >= last, `${name}: ${n} words took ${pages} pages, ${n - 10} took ${last}`);
			last = pages;
		}
	}
});

test('a short note one column cannot hold under the slide goes to two columns, not a continued page', async () => {
	const { layoutHandout, LONG_LINES } = await import(MOD);
	const [page, ...rest] = layoutHandout([{ title: 'Activation', notes: [prose(100)] }], { W: 792, H: 612, gw: 1280, gh: 720, fonts });
	assert.equal(rest.length, 0, 'one sheet');
	assert.equal(page.cols, true);
	assert.ok(page.lines.length <= LONG_LINES * 2);
	assert.equal(page.lines.map((l) => l.t).join(' '), prose(100));
});


test('N-up without notes: one centered block on the grid, side by side in landscape, a caption under each slide', async () => {
	const { layoutHandout, handoutGrid } = await import(MOD);
	const slides = Array.from({ length: 4 }, (_, i) => ({ title: `S${i}`, notes: ['words'] }));
	const [land] = layoutHandout(slides, { W: 792, H: 612, gw: 16, gh: 9, fonts, nup: 2, notes: false });
	const [a, b] = land.cells;
	assert.equal(land.cells.length, 2);
	assert.equal(a.slide.y, b.slide.y, '2-up landscape: side by side');
	assert.ok(b.slide.x > a.slide.x + a.slide.w);
	assert.equal(a.header, null, 'notes off: no notes header');
	assert.equal(a.caption.y, a.slide.y + a.slide.h + 6);
	const g = handoutGrid(...LETTER);
	const [four] = layoutHandout(slides, { W: LETTER[0], H: LETTER[1], gw: 16, gh: 9, fonts, nup: 4, notes: false });
	const top = four.cells[0].slide.y;
	const bottom = four.cells[3].caption.y + 18 - 6;
	assert.ok(Math.abs(top - g.top - (g.bot - bottom)) < 1, '4-up portrait: the block is centered on the page');
});

test('N-up with notes: rows with the notes beside each slide, and a note that does not fit continues after its sheet', async () => {
	const { layoutHandout, MEASURE } = await import(MOD);
	const slides = [
		{ title: 'Long', notes: [para(400, 'w')] },
		{ title: 'None', notes: [] },
		{ title: 'Short', notes: ['one line'] },
		{ title: 'Four', notes: ['x'] },
	];
	const pages = layoutHandout(slides, { W: LETTER[0], H: LETTER[1], gw: 16, gh: 9, fonts, nup: 4, notes: true });
	const [sheet, ...rest] = pages;
	assert.equal(sheet.kind, 'sheet');
	assert.equal(sheet.cells.length, 4);
	const [long, none, short] = sheet.cells;
	assert.ok(long.header.x > long.slide.x + long.slide.w, 'the notes sit beside the slide');
	assert.ok(long.notes.w <= MEASURE);
	assert.ok(long.more, 'the long note is marked as continuing');
	assert.equal(none.header, null, 'a slide without notes prints alone');
	assert.equal(short.more, false);
	assert.ok(rest.length >= 1 && rest.every((p) => p.kind === 'cont' && p.index === 0), 'its continued pages follow the sheet');
	const words = [...sheet.cells[0].lines, ...rest.flatMap((p) => p.lines)].flatMap((l) => l.t.split(' '));
	assert.equal(words.length, 400, 'every word prints once');
});
