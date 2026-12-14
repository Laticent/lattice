// The printed handout's pdf-lib writer (docs/src/components/studio/export/handout-pdf.mjs): it draws the
// pages the layout kernel plans, with the notes as real text. Standard fonts stand in for the deck's faces.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const zlib = require('node:zlib');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '../../..');
const pdfLib = createRequire(path.join(ROOT, 'docs/package.json'))('pdf-lib');
// harfbuzz's subset build: harfbuzzjs 1.6 ships it in dist/ (main, #4142); 0.10 at the package root.
const HB_WASM = (() => {
	for (const p of ['harfbuzzjs/dist/harfbuzz-subset.wasm', 'harfbuzzjs/hb-subset.wasm']) {
		try {
			return require.resolve(p);
		} catch {
			// the other version's layout
		}
	}
	throw new Error('harfbuzzjs subset wasm not found');
})();
const WRITER = pathToFileURL(path.join(ROOT, 'docs/src/components/studio/export/handout-pdf.mjs')).href;

// Every string a content stream shows: pdf-lib writes standard-font text as hex (<48656C6C6F> Tj).
async function shownText(bytes) {
	const doc = await pdfLib.PDFDocument.load(bytes);
	const out = [];
	for (const page of doc.getPages()) {
		const contents = page.node.Contents();
		const streams = contents instanceof pdfLib.PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
		let text = '';
		for (const s of streams) {
			const raw = s.getContents();
			let body;
			try { body = zlib.inflateSync(Buffer.from(raw)).toString('latin1'); } catch { body = Buffer.from(raw).toString('latin1'); }
			for (const m of body.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) text += `${Buffer.from(m[1], 'hex').toString('latin1')}\n`;
		}
		out.push(text);
	}
	return out;
}

test('the handout writer draws one page per planned page, with the notes as real text and no speaker note', async () => {
	const { writeHandoutPdf } = await import(WRITER);
	const S = pdfLib.StandardFonts;
	const long = Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ');
	const slides = [
		{ title: 'Revenue held', notes: ['READER text for the room.', long] },
		{ title: 'Questions', notes: [] },
	];
	const bytes = await writeHandoutPdf({
		pdfLib, deckPdf: null, slides, sheet: { W: 612, H: 792 }, geom: { w: 1280, h: 720 },
		faces: { note: S.Helvetica, title: S.TimesRomanBold, label: S.Courier, head: S.Helvetica },
		colors: { ink: '#544639', head: '#1E1A15', muted: '#766854', rule: '#8F887D', accent: '#7A5A10' },
		deckTitle: 'Q3 review',
	});
	const doc = await pdfLib.PDFDocument.load(bytes);
	const sizes = doc.getPages().map((p) => p.getSize());
	assert.ok(sizes.every((s) => s.width === 612 && s.height === 792));
	const pages = await shownText(bytes);
	assert.ok(pages.length >= 3, `a long note continues: ${pages.length} pages`);
	const all = pages.join('');
	assert.match(all, /READER text for the room\./);
	for (let i = 0; i < 300; i++) assert.ok(all.includes(`word${i}`), `word${i} printed`);
	assert.match(pages[0], /SLIDE 01/);
	assert.match(pages[0], /CONTINUED AFTER THIS PAGE/);
	assert.match(pages[1], /CONTINUED/);
	assert.match(pages[0], new RegExp(`PAGE 1 OF ${pages.length}`));
	assert.doesNotMatch(all, /SLIDE 02/, 'a slide with no handout note prints without a header');
});

test('each character is drawn in the first face that has it, and one no face has is left out', async () => {
	const { fontRuns } = await import(WRITER);
	const text = (s) => new Set([...s].map((c) => c.codePointAt(0)));
	const body = { name: 'body', has: text('Growth Q3 Q4 12% done.') };
	const symbols = { name: 'symbols', has: text('→≥✓') };
	const runs = fontRuns('Growth Q3 → Q4 ≥ 12% ✓ done. 🦄', [body, symbols]);
	assert.deepEqual(runs.map((r) => [r.face.name, r.t]), [
		['body', 'Growth Q3 '], ['symbols', '→'], ['body', ' Q4 '], ['symbols', '≥'], ['body', ' 12% '], ['symbols', '✓'], ['body', ' done. '],
	]);
});

test('a note with symbols a standard face cannot encode still writes the handout', async () => {
	const { writeHandoutPdf } = await import(WRITER);
	const S = pdfLib.StandardFonts;
	const bytes = await writeHandoutPdf({
		pdfLib, deckPdf: null, sheet: { W: 612, H: 792 }, geom: { w: 1280, h: 720 }, deckTitle: 'Q3 → Q4',
		slides: [{ title: 'Growth ✓', notes: ['Growth Q3 → Q4 ≥ 12% ✓ done.'] }],
		faces: { note: S.Helvetica, title: S.TimesRomanBold, label: S.Courier, head: S.Helvetica },
		colors: { ink: '#333', head: '#111', muted: '#666', rule: '#999', accent: '#555' },
	});
	const all = (await shownText(bytes)).join('');
	assert.match(all, /Growth Q3 /);
	assert.match(all, / done\./);
});

test('the header geometry the writer and the drawer preview share', async () => {
	const { layoutHandout, headerGeometry, TYPE, LAYOUT } = await import(pathToFileURL(path.join(ROOT, 'docs/src/components/studio/export/handout-layout.mjs')).href);
	const fonts = { note: (t) => t.length * 5, title: (t) => t.length * 6.5 };
	for (const [W, H] of [[612, 792], [792, 612]]) {
		const [p] = layoutHandout([{ title: 'Revenue held while the pipeline thinned', notes: ['One short note.'] }], { W, H, gw: 1280, gh: 720, fonts });
		const g = headerGeometry(p);
		assert.equal(g.titleTop, p.header.y + LAYOUT.LABEL_BLOCK + LAYOUT.TITLE_PAD);
		assert.equal(g.ruleY, g.titleTop + p.titleLines.length * TYPE.title.lead + LAYOUT.TITLE_PAD);
		// On a sheet the notes start under the header's hairline, in both orientations.
		assert.equal(p.linesTop, g.ruleY + LAYOUT.TITLE_GAP);
		assert.equal(g.moreX, p.notes.x + (p.lines.at(-1).x || 0));
	}
});

test('a fallback face that holds none of the text is skipped, not fatal', async () => {
	// The real subsetter on the deck's real faces: Lattice Symbols ships in several files, and a file that holds none of a
	// note's characters subsets to a face with no character map. Embedded as is, pdf-lib failed only at save.
	const fs = require('node:fs');
	const fontkit = createRequire(path.join(ROOT, 'docs/package.json'))('@pdf-lib/fontkit');
	const { createFontSubsetter } = await import(pathToFileURL(path.join(ROOT, 'lib/core/pdf-compose/font-subset.mjs')).href);
	const subset = await createFontSubsetter(fs.readFileSync(HB_WASM));
	const text = 'Growth Q3 → Q4 ≥ 12% ✓ done. SLIDE 01 PAGE 1 OF';
	const face = (f) => subset(fs.readFileSync(path.join(ROOT, 'assets/fonts', `${f}.woff2`)), text, { wght: 400 });
	const chain = [await face('outfit-400'), await face('lattice-symbols-enclosed'), await face('lattice-symbols-inter')];
	assert.throws(() => fontkit.create(chain[1]).characterSet, /cmap/, 'the enclosed-symbols file holds none of this text: no character map');
	const { writeHandoutPdf } = await import(WRITER);
	const bytes = await writeHandoutPdf({
		pdfLib, fontkit, deckPdf: null, sheet: { W: 612, H: 792 }, geom: { w: 1280, h: 720 }, deckTitle: 'T',
		slides: [{ title: 'Growth', notes: ['Growth Q3 → Q4 ≥ 12% ✓ done.'] }],
		faces: { note: chain, title: chain, label: chain, head: chain },
		colors: { ink: '#333', head: '#111', muted: '#666', rule: '#999', accent: '#555' },
	});
	assert.equal((await pdfLib.PDFDocument.load(bytes)).getPageCount(), 1);
});

test('a deck whose only readable face is a symbols file still prints its words, each run after the last', async () => {
	const fs = require('node:fs');
	const fontkit = createRequire(path.join(ROOT, 'docs/package.json'))('@pdf-lib/fontkit');
	const { createFontSubsetter } = await import(pathToFileURL(path.join(ROOT, 'lib/core/pdf-compose/font-subset.mjs')).href);
	const subset = await createFontSubsetter(fs.readFileSync(HB_WASM));
	const symbols = await subset(fs.readFileSync(path.join(ROOT, 'assets/fonts/lattice-symbols-inter.woff2')), 'Growth → done.', { wght: 400 });
	const { writeHandoutPdf } = await import(WRITER);
	const bytes = await writeHandoutPdf({
		pdfLib, fontkit, deckPdf: null, sheet: { W: 612, H: 792 }, geom: { w: 1280, h: 720 }, deckTitle: 'T',
		slides: [{ title: 'G', notes: ['Growth → done.'] }],
		faces: { note: [symbols], title: [symbols], label: [symbols], head: [symbols] },
		colors: { ink: '#333', head: '#111', muted: '#666', rule: '#999', accent: '#555' },
	});
	// Every text run with the x pdf-lib places it at (`1 0 0 1 x y Tm` then the run).
	const doc = await pdfLib.PDFDocument.load(bytes);
	const c = doc.getPages()[0].node.Contents();
	const streams = c instanceof pdfLib.PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
	const runs = [];
	for (const s of streams) {
		const raw = Buffer.from(s.getContents());
		let body;
		try { body = zlib.inflateSync(raw).toString('latin1'); } catch { body = raw.toString('latin1'); }
		for (const m of body.matchAll(/1 0 0 1 ([\d.-]+) ([\d.-]+) Tm\s*<([0-9A-Fa-f]+)> Tj/g)) runs.push({ x: +m[1], y: +m[2], hex: m[3] });
	}
	const text = (r) => Buffer.from(r.hex, 'hex').toString('latin1');
	const growth = runs.find((r) => text(r) === 'Growth ');
	const done = runs.find((r) => text(r) === ' done.');
	assert.ok(growth && done, `the words print in the standard face: ${runs.map(text).join('|')}`);
	const arrow = runs.find((r) => r.y === growth.y && r.x > growth.x && r.x < done.x);
	assert.ok(arrow, 'the symbol run sits between the words on their line');
	assert.equal(done.y, growth.y);
});

test('a long portrait note is drawn in two columns on the page', async () => {
	const { writeHandoutPdf } = await import(WRITER);
	const { handoutGrid } = await import(pathToFileURL(path.join(ROOT, 'docs/src/components/studio/export/handout-layout.mjs')).href);
	const S = pdfLib.StandardFonts;
	const long = Array.from({ length: 260 }, (_, i) => `word${i}`).join(' ');
	const bytes = await writeHandoutPdf({
		pdfLib, deckPdf: null, sheet: { W: 612, H: 792 }, geom: { w: 1280, h: 720 }, deckTitle: 'T',
		slides: [{ title: 'Long', notes: [long] }],
		faces: { note: S.Helvetica, title: S.TimesRomanBold, label: S.Courier, head: S.Helvetica },
		colors: { ink: '#333', head: '#111', muted: '#666', rule: '#999', accent: '#555' },
	});
	// The left edge of every 10 pt run (the notes' size): the page's left column and the second column.
	const doc = await pdfLib.PDFDocument.load(bytes);
	const c = doc.getPages()[0].node.Contents();
	const streams = c instanceof pdfLib.PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
	const edges = new Set();
	for (const s of streams) {
		const raw = Buffer.from(s.getContents());
		let body;
		try { body = zlib.inflateSync(raw).toString('latin1'); } catch { body = raw.toString('latin1'); }
		for (const m of body.matchAll(/ 10 Tf[\s\S]*?1 0 0 1 ([\d.-]+) [\d.-]+ Tm/g)) edges.add(Math.round(+m[1]));
	}
	const g = handoutGrid(612, 792);
	assert.deepEqual([...edges].sort((a, b) => a - b), [g.L, Math.round(g.L + (g.cw - 24) / 2 + 24)]);
});
