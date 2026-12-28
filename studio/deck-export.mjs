// The Studio's exports of a 40-slide deck, upright then sideways: KINDS picks from pdf, pptx, editable and print, and DARK=1 also
// takes a PDF of 30 of the slides in dark mode. The files are judged afterwards by compare-pages.py: a page count cannot see a wrong word. `call(name, ...args)` runs a page function.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
export const SLIDES = 40;
const KINDS = (process.env.KINDS || 'pdf,pptx').split(',');
export function deck(root, slides = SLIDES, dark = false) {
	const src = fs.readFileSync(path.join(root, 'test/integration/baseline-decks/gallery.md'), 'utf8'); const end = src.indexOf('\n---\n', 4) + 5;
	const head = dark ? src.slice(0, end).replace(/\n---\n$/, '\ncolor-mode: dark\n---\n') : src.slice(0, end);
	return `${head}${src.slice(end).split(/\n---\n/).slice(0, slides + 3).join('\n---\n')}\n`;
}
export async function check(root, kind, bytes) {
	const req = createRequire(path.join(root, 'docs/package.json'));
	if (kind === 'pdf' || kind === 'print') {
		const { PDFDocument, PDFName, PDFDict } = req('pdf-lib'); const d = await PDFDocument.load(bytes); const seen = new Set();
		// A slide's own picture is 1280 or 2560 wide; a photo placed on the page has its own width.
		for (const page of d.getPages()) { const x = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict); let best = null; for (const [k, ref] of x ? x.entries() : []) { const o = d.context.lookup(ref); const n = Number(String(o?.dict?.get(PDFName.of('Width')) ?? 0)); if (n === 1280 || n === 2560) best ??= String(ref); void k; } if (best) seen.add(best); }
		return { pages: d.getPageCount(), pictures: seen.size };
	}
	const JSZip = req('jszip'); const z = await JSZip.loadAsync(bytes); const pages = Object.keys(z.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length; const seen = new Set(); let least = Infinity;
	for (let i = 1; i <= pages; i++) { const rel = await z.file(`ppt/slides/_rels/slide${i}.xml.rels`).async('string'); const m = [...rel.matchAll(/media\/([^"]+)"/g)].map((x) => x[1]); const sizes = await Promise.all(m.map(async (f) => (await z.file(`ppt/media/${f}`).async('uint8array')).length)); if (m.length) { const k = sizes.indexOf(Math.max(...sizes)); seen.add(m[k]); least = Math.min(least, sizes[k]); } }
	return { pages, pictures: seen.size, smallestPicture: least };
}
export async function runDeckExport({ call, sideways, out, root, label, shot }) {
	const steps = []; const step = (name, pass, detail) => { steps.push({ name, pass: !!pass, detail }); console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); };
	let page = {};
	const save = async (way, kind) => {
		const at = await call('deckExportStart', kind); await shot(`${way}-${kind}`);
		let r = await call('deckExportWait', 240000); for (let i = 1; r.pending && i < 3; i++) r = await call('deckExportWait', 240000);
		if (r.pending) { step(`${way} ${kind}: a file`, false, JSON.stringify(r)); return; }
		let b64 = ''; while (b64.length < r.chars) b64 += await call('deckExportPiece', b64.length, 1500000);
		const bytes = Buffer.from(b64, 'base64'); fs.writeFileSync(path.join(out, `${label}-${way}-${kind}.${/^(pdf|print)$/.test(kind) ? 'pdf' : 'pptx'}`), bytes);
		const c = await check(root, kind, bytes);
		step(`${way} ${kind}: ${page.slides} pages`, bytes.length === r.bytes && c.pages === page.slides && (!/^(pdf|pptx)$/.test(kind) || c.pictures === page.slides), `${JSON.stringify(c)}, ${r.bytes} bytes, ${r.seconds.toFixed(1)} s at ${at.width}x${at.height}`);
		step(`${way} ${kind}: no error on the page`, r.errors.length === 0, r.errors.join(' | '));
	};
	try {
		if (process.env.DARK === '1') { await call('deckExportSetup', deck(root, 30, true)); page = await call('deckExportReady', 30); await save('dark', 'pdf'); await call('deckExportClose'); }
		await call('deckExportSetup', deck(root)); page = await call('deckExportReady', SLIDES); step(`a deck of ${SLIDES} slides or more is open`, page.slides >= SLIDES, `${page.slides} slides, ${page.width}x${page.height}, ${page.tier} mode`);
		for (const way of ['upright', 'sideways']) {
			// A sideways phone shows the slide alone, so a person opens Share first and then turns the phone. Share stays open for both files.
			if (way === 'sideways') { await call('deckExportOpen', 'pdf'); const t = await sideways(); step('the phone is turned sideways', !!t.by, [t.by, ...t.notes].join('; ')); if (!t.by) break; }
			for (const kind of KINDS) { await save(way, kind); if (way === 'upright') await call('deckExportClose'); }
		}
	} catch (e) { step('the run finished', false, String(e?.message || e)); }
	const ok = steps.length > 4 * KINDS.length + 1 && steps.every((s) => s.pass); return { ok, error: ok ? undefined : steps.filter((s) => !s.pass).map((s) => s.name).join('; ') || 'too few steps', steps, ua: page.ua, width: page.width };
}
