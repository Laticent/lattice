// The search-library bake-off, browser half: what each candidate costs a real page.
//
//   · bundle bytes: each library's own import, minified and gzipped by esbuild;
//   · index build and search time in Chromium, at full speed and at 4x CPU throttle
//     (Lighthouse's phone-class setting), on the deck corpus and on ten copies of it (5,010
//     decks, a large vault);
//   · Pagefind, which only runs in a browser: its ranking on the deck and docs sets, its
//     first-search time and the bytes its first search downloads.
//
//   node tools/search-bakeoff/browser.mjs [--json out.json]
//
// A throttled desktop CPU is EMULATION, not a phone (HARD RULE #23): numbers from it are
// marked UNVERIFIED on a real device in the decision note.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { deckCorpus, docsCorpus, FIELDS, WEIGHTS } from './corpora.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const LIBS = join(HERE, 'libs');
const req = createRequire(join(LIBS, 'package.json'));
const esbuild = req('esbuild');
const { chromium } = createRequire(import.meta.url)('playwright');
const outArg = process.argv.indexOf('--json');
const work = mkdtempSync(join(tmpdir(), 'search-bakeoff-web-'));

// ── 1. bundle bytes: only the symbols each adapter imports ───────────────────
const IMPORTS = {
	'minisearch-t2': "import M from 'minisearch'; globalThis.x = M;",
	fuse: "import Fuse from 'fuse.js'; globalThis.x = Fuse;",
	minisearch: "import M from 'minisearch'; globalThis.x = M;",
	orama: "import { create, insertMultiple, search } from '@orama/orama'; globalThis.x = [create, insertMultiple, search];",
	flexsearch: "import { Document, Charset } from 'flexsearch'; globalThis.x = [Document, Charset];",
	ufuzzy: "import U from '@leeoniya/ufuzzy'; globalThis.x = U;",
	fuzzysort: "import F from 'fuzzysort'; globalThis.x = F;",
	lunr: "import L from 'lunr'; globalThis.x = L;",
	lumosearch: "import { LumoSearch } from '@lumosearch/search'; globalThis.x = LumoSearch;",
};
const bytes = {};
for (const [lib, src] of Object.entries(IMPORTS)) {
	const r = await esbuild.build({ stdin: { contents: src, resolveDir: LIBS, loader: 'js' }, bundle: true, minify: true, format: 'esm', write: false, logLevel: 'silent' });
	const code = r.outputFiles[0].contents;
	bytes[lib] = { minKB: Math.round(code.length / 102.4) / 10, gzKB: Math.round(gzipSync(code).length / 102.4) / 10 };
}
console.log('## bundle bytes (min / gz KB)');
for (const [lib, b] of Object.entries(bytes)) console.log(`| ${lib} | ${b.minKB} | ${b.gzKB} |`);

// ── 2. the page: every adapter, bundled once ─────────────────────────────────
await esbuild.build({
	stdin: { contents: "import { ADAPTERS, RESTORE } from './adapters.mjs'; window.ADAPTERS = ADAPTERS; window.RESTORE = RESTORE;", resolveDir: LIBS, loader: 'js' },
	bundle: true,
	format: 'esm',
	outfile: join(work, 'adapters.js'),
	logLevel: 'silent',
});
const decks = deckCorpus(ROOT);
const docs = docsCorpus(ROOT);
const big = Array.from({ length: 10 }, (_, i) => decks.map((d) => ({ ...d, id: `${d.id}#${i}` }))).flat();
const deckQs = JSON.parse(readFileSync(join(HERE, 'queries-decks.json'), 'utf8'));
const docsQs = JSON.parse(readFileSync(join(HERE, 'queries-docs.json'), 'utf8'));
writeFileSync(join(work, 'data.json'), JSON.stringify({ decks, big, deckQs: deckQs.map((q) => q.q), FIELDS, WEIGHTS }));
writeFileSync(join(work, 'index.html'), '<!doctype html><meta charset="utf-8"><title>bake-off</title><script type="module" src="adapters.js"></script>');

// ── 3. Pagefind indexes for the deck and docs corpora ────────────────────────
const pagefind = await import(pathToFileURL(join(LIBS, 'node_modules/pagefind/lib/index.js')).href);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
for (const [name, corpus] of [['decks', decks], ['docs', docs]]) {
	const { index } = await pagefind.createIndex({});
	for (const d of corpus)
		await index.addHTMLFile({
			url: `/${d.id}/`,
			content: `<html lang="en"><body><main><h1>${esc(d.title)}</h1><h2>${esc(d.headings)}</h2><p>${esc(d.body)}</p></main></body></html>`,
		});
	await index.writeFiles({ outputPath: join(work, `pf-${name}`) });
}
await pagefind.close();

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.css': 'text/css' };
// Bytes are counted where they are SERVED: Pagefind fetches its engine and index chunks from a
// worker the page's network log does not see. Its files are precompressed, so served ≈ transferred.
const served = { bytes: 0, files: new Set() };
const server = createServer((rq, rs) => {
	try {
		// Serve only files inside the scratch folder: a path that resolves outside it is refused.
		const p = resolve(work, `.${decodeURIComponent(new URL(rq.url, 'http://x').pathname)}`);
		if (p !== work && !p.startsWith(work + sep)) throw new Error('outside the served folder');
		const body = readFileSync(p.endsWith('/') ? join(p, 'index.html') : p);
		if (rq.url.startsWith('/pf-')) served.bytes += body.length;
		served.files.add(rq.url.split('?')[0]);
		rs.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream' });
		rs.end(body);
	} catch {
		rs.writeHead(404);
		rs.end();
	}
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

// ── 4. timings in Chromium ───────────────────────────────────────────────────
const browser = await chromium.launch();
async function inPage(rate, fn, arg) {
	const page = await browser.newPage();
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setCPUThrottlingRate', { rate });
	let transferred = 0;
	const urls = new Map();
	cdp.on('Network.responseReceived', (e) => urls.set(e.requestId, e.response.url));
	cdp.on('Network.loadingFinished', (e) => {
		transferred += e.encodedDataLength;
		if (process.env.BAKEOFF_TRACE) console.log('  fetched', urls.get(e.requestId), e.encodedDataLength);
	});
	await page.goto(`${base}/index.html`);
	await page.waitForFunction(() => window.ADAPTERS);
	await cdp.send('Network.enable');
	const out = await page.evaluate(fn, arg);
	await page.close();
	return { ...out, transferredKB: Math.round(transferred / 102.4) / 10 };
}

const timeLib = async ({ lib, corpus }) => {
	const data = await (await fetch('data.json')).json();
	const set = data[corpus];
	const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
	const builds = [];
	let engine;
	for (let i = 0; i < 3; i++) {
		const t = performance.now();
		engine = await window.ADAPTERS[lib](set, data.FIELDS, data.WEIGHTS);
		builds.push(performance.now() - t);
	}
	const passes = [];
	for (let p = 0; p < 3; p++) {
		const t = performance.now();
		for (const q of data.deckQs) await engine.search(q, 10);
		passes.push((performance.now() - t) / data.deckQs.length);
	}
	// The as-you-type case: one keystroke at a time through a real query.
	const typed = 'reinsurance renewal';
	const keys = [];
	for (let i = 1; i <= typed.length; i++) {
		const t = performance.now();
		await engine.search(typed.slice(0, i), 10);
		keys.push(performance.now() - t);
	}
	// Restore from a saved index (what a large vault does on load), and the saved size.
	let restoreMs = null;
	let savedKB = null;
	if (window.RESTORE[lib] && engine.serialize) {
		const json = engine.serialize();
		savedKB = Math.round(json.length / 102.4) / 10;
		const t = performance.now();
		window.RESTORE[lib](json, data.FIELDS);
		restoreMs = Math.round(performance.now() - t);
	}
	return { restoreMs, savedKB, buildMs: Math.round(median(builds)), searchMs: Math.round(median(passes) * 100) / 100, worstKeyMs: Math.round(Math.max(...keys) * 10) / 10 };
};

const timings = {};
const SLOW_SEARCH = new Set(['fuse', 'fuzzysort']); // ~0.3 s a search on 501 decks: skip the 5,010-deck pass
for (const rate of process.env.BAKEOFF_ONLY === 'pagefind' ? [] : [1, 4]) {
	for (const corpus of ['decks', 'big']) {
		for (const lib of Object.keys(IMPORTS)) {
			if (corpus === 'big' && SLOW_SEARCH.has(lib)) continue;
			const key = `${corpus}@${rate}x`;
			try {
				(timings[key] ??= {})[lib] = await inPage(rate, timeLib, { lib, corpus });
			} catch (err) {
				(timings[key] ??= {})[lib] = { error: String(err.message).slice(0, 160) };
			}
		}
		console.log(`\n## ${corpus === 'big' ? '5,010' : '501'} decks, CPU ${rate}x`);
		for (const [lib, t] of Object.entries(timings[`${corpus}@${rate}x`]))
			console.log(`| ${lib} | build ${t.buildMs} ms | search ${t.searchMs} ms | worst keystroke ${t.worstKeyMs} ms | restore ${t.restoreMs ?? '–'} ms | saved ${t.savedKB ?? '–'} KB ${t.error ?? ''}|`);
	}
}

// ── 5. Pagefind: ranking, first search, bytes ────────────────────────────────
const K = 10;
const ndcg = (ranked, rel) => {
	const dcg = ranked.slice(0, K).reduce((s, id, i) => s + (2 ** (rel[id] ?? 0) - 1) / Math.log2(i + 2), 0);
	const ideal = Object.values(rel).sort((a, b) => b - a).slice(0, K).reduce((s, g, i) => s + (2 ** g - 1) / Math.log2(i + 2), 0);
	return ideal ? dcg / ideal : 0;
};
const pfRun = async ({ dir, queries }) => {
	const t0 = performance.now();
	const pf = await import(`/${dir}/pagefind.js`);
	await pf.init();
	const out = [];
	let first = null;
	for (const q of queries) {
		const t = performance.now();
		const r = await pf.search(q);
		const data = await Promise.all(r.results.slice(0, 10).map((x) => x.data()));
		if (first === null) first = performance.now() - t0;
		out.push(data.map((d) => d.url.replace(/^\/|\/$/g, '')));
		void t;
	}
	return { rankings: out, firstMs: Math.round(first) };
};
const pagefindResult = {};
for (const [name, qs] of [['decks', deckQs], ['docs', docsQs]]) {
	for (const rate of [1, 4]) {
		// First search alone, for its download; then every query, for ranking.
		served.bytes = 0;
		served.files.clear();
		await inPage(rate, pfRun, { dir: `pf-${name}`, queries: [qs[0].q] });
		const firstSearchKB = Math.round(served.bytes / 102.4) / 10;
		const firstFiles = [...served.files].filter((f) => f.startsWith(`/pf-${name}`)).length;
		served.bytes = 0;
		const r = await inPage(rate, pfRun, { dir: `pf-${name}`, queries: qs.map((q) => q.q) });
		const allQueriesKB = Math.round(served.bytes / 102.4) / 10;
		const byKind = {};
		qs.forEach((q, i) => {
			const k = (byKind[q.kind] ??= { n: 0, s: 0 });
			k.n++;
			k.s += ndcg(r.rankings[i], q.rel);
		});
		const all = qs.reduce((s, q, i) => s + ndcg(r.rankings[i], q.rel), 0) / qs.length;
		pagefindResult[`${name}@${rate}x`] = {
			ndcg: Math.round(all * 1000) / 10,
			byKind: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, Math.round((v.s / v.n) * 1000) / 10])),
			firstMs: r.firstMs,
			firstSearchKB,
			firstFiles,
			allQueriesKB,
		};
		console.log(`\n## pagefind ${name} @${rate}x: ${JSON.stringify(pagefindResult[`${name}@${rate}x`])}`);
	}
}

await browser.close();
server.close();
if (outArg > 0) writeFileSync(process.argv[outArg + 1], JSON.stringify({ bytes, timings, pagefind: pagefindResult }, null, 1));
