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
