// The search-library bake-off, Node half: ranking quality, build and search time, heap and
// index size for every candidate on three real corpora. The browser half (bundle bytes,
// Chromium at full speed and at 4x CPU throttle, Pagefind) is browser.mjs.
// Decision note: engineering/decisions/2026-12-12-search-library-bakeoff.md.
//
//   npm --prefix tools/search-bakeoff/libs install     (once: the pinned candidates)
//   npm run build                                       (dist/docs/components.json)
//   node --expose-gc tools/search-bakeoff/run.mjs [--json out.json]
//
// Relevance: NDCG@10 with gain 2^grade - 1, MRR@10 and hit@1. A document the graded set
// does not name counts as not relevant. The catalog sets are the committed intent-bakeoff
// sets (each lists the accepted components, all at grade 1) plus one misspelling per name.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { CATALOG_FIELDS, CATALOG_WEIGHTS, catalogCorpus, deckCorpus, docsCorpus, FIELDS, WEIGHTS } from './corpora.mjs';
import { ADAPTERS, LIBRARIES } from './libs/adapters.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const K = 10;
const outArg = process.argv.indexOf('--json');

// ── metrics ──────────────────────────────────────────────────────────────────
function ndcg(ranked, rel) {
	const dcg = ranked.slice(0, K).reduce((s, id, i) => s + (2 ** (rel[id] ?? 0) - 1) / Math.log2(i + 2), 0);
	const ideal = Object.values(rel)
		.sort((a, b) => b - a)
		.slice(0, K)
		.reduce((s, g, i) => s + (2 ** g - 1) / Math.log2(i + 2), 0);
	return ideal ? dcg / ideal : 0;
}
const rr = (ranked, rel) => {
	const i = ranked.slice(0, K).findIndex((id) => rel[id]);
	return i < 0 ? 0 : 1 / (i + 1);
};
const pct = (x) => Math.round(x * 1000) / 10;

function score(rankings, queries) {
	const byKind = {};
	for (const [i, q] of queries.entries()) {
		const k = (byKind[q.kind] ??= { n: 0, ndcg: 0, mrr: 0, hit1: 0 });
		const r = rankings[i];
		k.n++;
		k.ndcg += ndcg(r, q.rel);
		k.mrr += rr(r, q.rel);
		k.hit1 += q.rel[r[0]] ? 1 : 0;
	}
	const all = { n: 0, ndcg: 0, mrr: 0, hit1: 0 };
	for (const k of Object.values(byKind)) for (const m of Object.keys(all)) all[m] += k[m];
	const norm = (k) => ({ n: k.n, ndcg: pct(k.ndcg / k.n), mrr: pct(k.mrr / k.n), hit1: pct(k.hit1 / k.n) });
	return { all: norm(all), ...Object.fromEntries(Object.entries(byKind).map(([n, k]) => [n, norm(k)])) };
}

// ── corpora and graded sets ──────────────────────────────────────────────────
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const graded = (file) => readJson(join(HERE, file));
const fromAccepted = (file, kind) =>
	readJson(join(ROOT, 'tools/intent-bakeoff', file)).map(([q, ok]) => ({ q, kind, rel: Object.fromEntries(ok.map((n) => [n, 1])) }));

const catalog = catalogCorpus(ROOT);
// One deterministic slip per component name: swap the two middle letters (a transposition,
// the typo the screening run said BM25 libraries miss), for names of 5+ letters.
const misspelled = catalog
	.filter((c) => c.name.length >= 5)
	.map((c) => {
		const m = Math.floor(c.name.length / 2);
		const s = c.name.slice(0, m - 1) + c.name[m] + c.name[m - 1] + c.name.slice(m + 1);
		return s === c.name ? null : { q: s.replace(/-/g, ' '), kind: 'name-swap', rel: { [c.name]: 1 } };
	})
	.filter(Boolean);

const SUITES = {
	catalog: {
		docs: catalog,
		fields: CATALOG_FIELDS,
		weights: CATALOG_WEIGHTS,
		queries: [
			...fromAccepted('queries-everyday.json', 'everyday'),
			...fromAccepted('queries-everyday-heldout.json', 'heldout'),
			...fromAccepted('queries-intent.json', 'intent'),
			...fromAccepted('queries-adversarial.json', 'adversarial'),
			...misspelled,
		],
	},
	decks: { docs: deckCorpus(ROOT), fields: FIELDS, weights: WEIGHTS, queries: graded('queries-decks.json') },
	docs: { docs: docsCorpus(ROOT), fields: FIELDS, weights: WEIGHTS, queries: graded('queries-docs.json') },
};

// ── the shipped Studio ladder, bundled from source (catalog only) ────────────
async function shippedLadder() {
	const out = join(mkdtempSync(join(tmpdir(), 'search-bakeoff-')), 'cs.mjs');
	execFileSync('npx', ['esbuild', join(ROOT, 'docs/src/lib/component-search.ts'), '--bundle', '--format=esm', `--outfile=${out}`, '--log-level=error'], {
		cwd: join(ROOT, 'docs'),
	});
	const cs = await import(pathToFileURL(out).href);
	const items = readJson(join(ROOT, 'dist/docs/components.json')).components.map((c) => ({
		name: c.name,
		bucket: c.bucket,
		function: c.function || '',
		form: c.form || '',
		substance: c.substance || '',
		family: '',
		familyLabel: '',
		description: c.description || '',
		purpose: c.purpose || '',
		tags: c.tags ?? [],
		searchTerms: c.searchTerms ?? [],
	}));
	const t0 = performance.now();
	const index = cs.makeSearchIndex(items);
	const buildMs = performance.now() - t0;
	return { buildMs, search: (q) => (cs.rankedHitsFor(items, index, q) ?? []).map((h) => h.item.name) };
}

// ── timing helpers ───────────────────────────────────────────────────────────
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const heap = () => {
	globalThis.gc?.();
	globalThis.gc?.();
	return process.memoryUsage().heapUsed;
};

async function measure(lib, suite) {
	const { docs, fields, weights, queries } = suite;
	const builds = [];
	let engine;
	const h0 = heap();
	for (let i = 0; i < 3; i++) {
		engine = null;
		const t = performance.now();
		engine = await ADAPTERS[lib](docs, fields, weights);
		builds.push(performance.now() - t);
	}
	const heapMB = (heap() - h0) / 1048576;
	const rankings = [];
	for (const q of queries) rankings.push(await engine.search(q.q, K));
	// Search time: every query, 5 passes, median per-query mean.
	const passes = [];
	for (let p = 0; p < 5; p++) {
		const t = performance.now();
		for (const q of queries) await engine.search(q.q, K);
		passes.push((performance.now() - t) / queries.length);
	}
	let indexKB = null;
	if (engine.serialize) indexKB = Math.round(gzipSync(engine.serialize()).length / 102.4) / 10;
	return { buildMs: Math.round(median(builds) * 10) / 10, searchMs: Math.round(median(passes) * 1000) / 1000, heapMB: Math.round(heapMB * 10) / 10, indexKB, quality: score(rankings, queries) };
}

// ── child mode: one library's index heap at ten copies of the deck corpus ────
const heapOne = process.argv.indexOf('--heap-one');
if (heapOne > 0) {
	const lib = process.argv[heapOne + 1];
	const big = Array.from({ length: 10 }, (_, i) => SUITES.decks.docs.map((d) => ({ ...d, id: `${d.id}#${i}` }))).flat();
	const h0 = heap();
	const engine = await ADAPTERS[lib](big, FIELDS, WEIGHTS);
	console.log(Math.round((heap() - h0) / 1048576));
	void engine;
	process.exit(0);
}

// ── run ──────────────────────────────────────────────────────────────────────
const results = {};
for (const [name, suite] of Object.entries(SUITES)) {
	results[name] = {};
	console.log(`\n## ${name}: ${suite.docs.length} documents, ${suite.queries.length} queries`);
	if (name === 'catalog') {
		const s = await shippedLadder();
		const rankings = suite.queries.map((q) => s.search(q.q));
		results[name].shipped = { buildMs: Math.round(s.buildMs * 10) / 10, quality: score(rankings, suite.queries) };
	}
	for (const lib of LIBRARIES) {
		try {
			results[name][lib] = await measure(lib, suite);
		} catch (err) {
			results[name][lib] = { error: String(err.message ?? err).slice(0, 200) };
		}
	}
	const kinds = [...new Set(suite.queries.map((q) => q.kind))];
	console.log(`| library | NDCG@10 | MRR | hit@1 | ${kinds.map((k) => `${k} NDCG`).join(' | ')} | build ms | search ms | heap MB | index KB gz |`);
	console.log(`|---|${'---|'.repeat(7 + kinds.length)}`);
	for (const [lib, r] of Object.entries(results[name])) {
		if (r.error) {
			console.log(`| ${lib} | error: ${r.error} |`);
			continue;
		}
		const q = r.quality;
		console.log(
			`| ${lib} | ${q.all.ndcg} | ${q.all.mrr} | ${q.all.hit1} | ${kinds.map((k) => q[k]?.ndcg ?? '–').join(' | ')} | ${r.buildMs} | ${r.searchMs ?? '–'} | ${r.heapMB ?? '–'} | ${r.indexKB ?? '–'} |`,
		);
	}
}
// ── heap at vault scale: ten copies of the deck corpus, index heap only ─────
// Each library in its own process, so memory freed from an earlier suite cannot skew the reading.
// The copies repeat one vocabulary, so a real vault of this size holds a larger index.
results.scale = {};
console.log(`\n## index heap at ${SUITES.decks.docs.length * 10} decks (MB, one process each)`);
for (const lib of ['minisearch', 'flexsearch', 'orama', 'lunr', 'lumosearch']) {
	const out = execFileSync(process.execPath, ['--expose-gc', '--max-old-space-size=4096', fileURLToPath(import.meta.url), '--heap-one', lib], { encoding: 'utf8' });
	results.scale[lib] = Number(out.trim());
	console.log(`| ${lib} | ${results.scale[lib]} |`);
}
if (outArg > 0) writeFileSync(process.argv[outArg + 1], JSON.stringify(results, null, 1));
