// The Studio's exports of a 40-slide deck, upright then sideways: KINDS picks from pdf, pptx, editable and print; plus a dark PDF
// of 30 of the slides, and the size of the words in the preview, Present, the Playground and a downloaded webpage deck. The files are judged afterwards by compare-pages.py: a page count cannot see a wrong word. `call(name, ...args)` runs a page function.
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
	const JSZip = req('jszip'); const z = await JSZip.loadAsync(bytes); if (kind === 'odp') return { pages: ((await z.file('content.xml').async('string')).match(/<draw:page[ >]/g) || []).length }; const pages = Object.keys(z.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length; const seen = new Set(); let least = Infinity;
	for (let i = 1; i <= pages; i++) { const rel = await z.file(`ppt/slides/_rels/slide${i}.xml.rels`).async('string'); const m = [...rel.matchAll(/media\/([^"]+)"/g)].map((x) => x[1]); const sizes = await Promise.all(m.map(async (f) => (await z.file(`ppt/media/${f}`).async('uint8array')).length)); if (m.length) { const k = sizes.indexOf(Math.max(...sizes)); seen.add(m[k]); least = Math.min(least, sizes[k]); } }
	return { pages, pictures: seen.size, smallestPicture: least };
}
// What a person sees on the phone before exporting: the live preview and Present on the slides that showed #4689, the Playground's
// preview, and a downloaded webpage deck (served at /webpage.html). Words with their place and size, for sizes.py.
export async function runSizes({ call, go, reload, root, out, label, step }) {
	const src = fs.readFileSync(path.join(root, 'test/integration/baseline-decks/gallery.md'), 'utf8'); const end = src.indexOf('\n---\n', 4) + 5; const c = src.slice(end).split('\n---\n');
	const three = `${src.slice(0, end)}${[c[4], c[5], c[6], c[13], c[30]].join('\n---\n')}\n`; const found = {};
	const part = async (name, fn) => { try { found[name] = await fn(); step(`sizes: ${name}`, true, `${found[name].flat(2).length / 5} words on ${found[name].length} slides`); } catch (e) { step(`sizes: ${name}`, false, String(e?.message || e)); } fs.writeFileSync(path.join(out, `${label}-sizes.json`), JSON.stringify(found)); };
	const slides = async (where) => { const all = []; for (let i = 1; i <= 3; i++) { if (i > 1) { await call('deckTap', '^Next slide$'); await new Promise((r) => setTimeout(r, 4000)); } const v = await call('deckWordsRead', where); if (all.some((w) => JSON.stringify(w) === JSON.stringify(v[0]))) throw new Error(`slide ${i} is the one before it`); all.push(v[0]); } return all; };
	await reload(); await call('deckExportSetup', three); await call('deckSlideCount', 3);
	const first = async () => { await call('deckTap', '^Slide 1 '); await new Promise((r) => setTimeout(r, 4000)); }; // the preview opens on the slide the cursor is in
	await call('deckTap', '^Preview$'); await first(); await part('preview', () => slides('Live deck preview'));
	await first();
	await part('present', async () => { await call('deckTap', '^Present$'); await new Promise((r) => setTimeout(r, 6000)); return slides('Presented slide'); });
	await part('playground', async () => { await go('/playground/'); return call('deckWordsRead', ''); });
	await part('webpage', async () => { await go('/webpage.html'); const v = await call('deckWordsRead', 'this page'); await call('deckTap', '^Next slide$'); await new Promise((r) => setTimeout(r, 4000)); const b = await call('deckLineBoxes'); found.lineBoxes = b; step('boxes of words after a line break', b.length > 0, `${b.filter((x) => / 0 [\d.]+$/.test(x[1])).length} of ${b.length} start with an empty one, such as ${JSON.stringify(b.slice(0, 3))}`); return v; });
}
// One build's exports with the phone held one way. A sideways phone shows the slide alone, so Share is opened before it turns, and stays open.
export async function runDeckExport({ call, sideways, out, root, label, shot, way = 'upright' }) {
	const steps = []; const step = (name, pass, detail) => { steps.push({ name, pass: !!pass, detail }); console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); };
	let page = {};
	const save = async (name, kind) => {
		const at = await call('deckExportStart', kind); await shot(`${name}-${kind}`);
		let r = await call('deckExportWait', 240000); for (let i = 1; r.pending && i < 3; i++) r = await call('deckExportWait', 240000);
		if (r.pending) { step(`${name} ${kind}: a file`, false, JSON.stringify(r)); return; }
		let b64 = ''; while (b64.length < r.chars) b64 += await call('deckExportPiece', b64.length, 1500000);
		const bytes = Buffer.from(b64, 'base64'); fs.writeFileSync(path.join(out, `${label}-${name}-${kind}.${/^(pdf|print)$/.test(kind) ? 'pdf' : kind === 'odp' ? 'odp' : 'pptx'}`), bytes);
		const c = await check(root, kind, bytes);
		step(`${name} ${kind}: ${page.slides} pages`, bytes.length === r.bytes && c.pages === page.slides && (!/^(pdf|pptx)$/.test(kind) || c.pictures === page.slides), `${JSON.stringify(c)}, ${r.bytes} bytes, ${r.seconds.toFixed(1)} s at ${at.width}x${at.height}`);
		step(`${name} ${kind}: no error on the page`, r.errors.length === 0, r.errors.join(' | '));
	};
	try {
		await call('deckExportSetup', deck(root)); page = await call('deckExportReady', SLIDES); step(`a deck of ${SLIDES} slides or more is open`, page.slides >= SLIDES, `${page.slides} slides, ${page.width}x${page.height}, ${page.tier} mode`);
		if (way === 'sideways') { await call('deckExportOpen', KINDS[0]); const t = await sideways(); step('the phone is turned sideways', !!t.by, [t.by, ...t.notes].join('; ')); if (!t.by) throw new Error('not turned'); }
		for (const kind of KINDS.filter((k) => way === 'upright' || k !== 'odp')) { await save(way, kind); if (way === 'upright') await call('deckExportClose'); }
	} catch (e) { step(`${way}: the run finished`, false, String(e?.message || e)); }
	return { steps, step, page };
}
// The dark files: a PDF of 30 slides, and the editable PowerPoint of the four slides around the code that lost words (#4698).
export async function runDark({ call, out, root, label, step, part }) {
	const save = async (deckText, slides, kind, ext, exact) => {
		try {
			await call('deckExportSetup', deckText); if (exact) await call('deckSlideCount', slides); const page = await call('deckExportReady', slides); await call('deckExportStart', kind);
			const r = await call('deckExportWait', 240000); if (r.pending) throw new Error(JSON.stringify(r));
			let b64 = ''; while (b64.length < r.chars) b64 += await call('deckExportPiece', b64.length, 1500000);
			fs.writeFileSync(path.join(out, `${label}-dark-${kind}.${ext}`), Buffer.from(b64, 'base64')); await call('deckExportClose');
			step(`dark ${kind}`, r.errors.length === 0, `${page.slides} slides, ${r.seconds.toFixed(1)} s`);
		} catch (e) { step(`dark ${kind}`, false, String(e?.message || e)); }
	};
	if (part === 'pdf') return save(deck(root, 30, true), 30, 'pdf', 'pdf');
	const CODE = 4; const all = deck(root, 40, true); const end = all.indexOf('\n---\n', 4) + 5; const c = all.slice(end).split('\n---\n');
	await save(`${all.slice(0, end)}${c.slice(33, 37).join('\n---\n')}\n`, CODE, 'editable', 'pptx', true);
}
// Every build upright first, so a phone that will not turn costs only the sideways files.
export async function runAll({ arms, call, go, turnUp, sideways, out, root, label, shot }) {
	const steps = []; let ua, width;
	const phase = async (arm, base, name, fn) => { console.log(`== ${arm}: ${name}`); const step = (n, pass, detail) => { steps.push({ name: `${arm} ${n}`, pass: !!pass, detail }); console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${n}${detail ? ` (${detail})` : ''}`); }; try { await turnUp(); await go(base, '/studio/'); await fn(step); } catch (e) { step(`${name}: finished`, false, String(e?.message || e)); } };
	const take = (arm) => (r) => { steps.push(...r.steps.map((s) => ({ ...s, name: `${arm} ${s.name}` }))); ua = r.page.ua ?? ua; width = r.page.width ?? width; };
	const id = (arm) => `${label}-${arm}`;
	for (const way of ['upright', 'more', 'sideways', 'last']) for (const [arm, base] of arms) {
		if (way === 'last') await phase(arm, base, 'dark code', (step) => runDark({ call, out, root, label: id(arm), step, part: 'code' }));
		else if (way !== 'more') await phase(arm, base, way, async () => take(arm)(await runDeckExport({ call, sideways, out, root, label: id(arm), shot: (n) => shot(`${arm}-${n}`), way })));
		else { await phase(arm, base, 'sizes', (step) => runSizes({ call, go: (p) => go(base, p), reload: () => go(base, '/studio/'), root, out, label: id(arm), step })); await phase(arm, base, 'dark', (step) => runDark({ call, out, root, label: id(arm), step, part: 'pdf' })); }
	}
	const bad = steps.filter((s) => !s.pass).map((s) => s.name); return { ok: !bad.length, error: bad.join('; ') || undefined, steps, ua, width };
}
