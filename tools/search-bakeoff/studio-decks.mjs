// The Studio's deck search, measured as it ships (S3 of the search-engine plan, #4118).
// Bundles docs/src/lib/deck-search.ts from source and runs it over the raw deck corpus and the
// graded deck set, so the numbers describe the shipped extraction, settings and code, not an adapter.
//
//   node tools/search-bakeoff/studio-decks.mjs [--scale N] [--json out.json]
//
// The edit budget is picked on a TUNING split (two of every three queries) and reported on the
// HELD-OUT third. Arms share one index and differ only in the per-search `fuzzy` option.
// `--scale N` also builds, saves, restores and searches N copies of the corpus (default 10, so
// 4,990 decks). Decision note: engineering/decisions/2026-12-12-search-library-bakeoff.md.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deckSources } from './corpora.mjs';
import { K, score } from './metrics.mjs';
import queries from './queries-decks.json' with { type: 'json' };

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const arg = (name, dflt) => {
	const i = process.argv.indexOf(name);
	return i > 0 ? process.argv[i + 1] : dflt;
};

const out = join(mkdtempSync(join(tmpdir(), 'studio-decks-')), 'deck-search.mjs');
execFileSync('npx', ['esbuild', join(ROOT, 'docs/src/lib/deck-search.ts'), '--bundle', '--format=esm', `--outfile=${out}`, '--log-level=error'], { cwd: join(ROOT, 'docs') });
const ds = await import(pathToFileURL(out).href);

const decks = deckSources(ROOT);
const index = ds.emptyDeckIndex();
let t = performance.now();
await ds.reconcileDeckIndex(index, decks);
const buildMs = performance.now() - t;

const ARMS = {
	shipped: undefined,
	'fuzzy 0.2': 0.2,
	'2 edits from 6': (term) => (term.length >= 6 ? 2 : term.length >= 4 ? 1 : 0),
	'no typos': false,
};
const tuning = queries.filter((_, i) => i % 3 !== 2);
const heldOut = queries.filter((_, i) => i % 3 === 2);
const rank = (fuzzy, q) => (fuzzy === undefined ? ds.searchDecks(index, q, K) : index.ms.search(q, { fuzzy }).slice(0, K)).map((r) => String(r.id));

const results = { decks: decks.length, queries: queries.length, buildMs: Math.round(buildMs), arms: {} };
console.log(`## Studio deck search: ${decks.length} decks, ${queries.length} graded queries (${tuning.length} tuning, ${heldOut.length} held-out)\n`);
console.log('| arm | NDCG@10 all | tuning | held-out | known | typo | prefix | topic | hit@1 |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const [name, fuzzy] of Object.entries(ARMS)) {
	const s = (qs) => score(qs.map((q) => rank(fuzzy, q.q)), qs);
	const all = s(queries);
	const r = { all: all.all.ndcg, tuning: s(tuning).all.ndcg, heldOut: s(heldOut).all.ndcg, kinds: Object.fromEntries(['known', 'typo', 'prefix', 'topic'].map((k) => [k, all[k]?.ndcg])), hit1: all.all.hit1 };
	results.arms[name] = r;
	console.log(`| ${name} | ${r.all} | ${r.tuning} | ${r.heldOut} | ${r.kinds.known} | ${r.kinds.typo} | ${r.kinds.prefix} | ${r.kinds.topic} | ${r.hit1} |`);
}

// ── vault scale: N copies, first build, save, restore, reconcile, search ──────
const n = Number(arg('--scale', '10'));
if (n > 0) {
	const big = Array.from({ length: n }, (_, i) => decks.map((d) => ({ ...d, id: `${d.id}#${i}` }))).flat();
	const idx = ds.emptyDeckIndex();
	t = performance.now();
	await ds.reconcileDeckIndex(idx, big);
	const build = performance.now() - t;
	t = performance.now();
	const saved = ds.saveableDeckIndex(idx);
	const save = performance.now() - t;
	t = performance.now();
	const back = await ds.restoreDeckIndex(saved);
	const restore = performance.now() - t;
	t = performance.now();
	const moved = await ds.reconcileDeckIndex(back, big);
	const steady = performance.now() - t;
	const edited = big.map((d, i) => (i % 500 === 0 ? { ...d, text: `${d.text}\n\nOne more line.` } : d));
	t = performance.now();
	const changed = await ds.reconcileDeckIndex(back, edited);
	const edit = performance.now() - t;
	const times = queries.map((q) => {
		const s = performance.now();
		ds.searchDecks(back, q.q);
		return performance.now() - s;
	});
	const keys = [];
	for (let i = 1; i <= 'reinsurance renewal'.length; i++) {
		const s = performance.now();
		ds.searchDecks(back, 'reinsurance renewal'.slice(0, i));
		keys.push(performance.now() - s);
	}
	const med = [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)];
	results.scale = {
		decks: big.length,
		buildMs: Math.round(build),
		saveMs: Math.round(save),
		savedMB: Math.round(saved.json.length / 104857.6) / 10,
		restoreMs: Math.round(restore),
		steadyReconcileMs: Math.round(steady),
		steadyMoved: moved,
		editReconcileMs: Math.round(edit),
		editMoved: changed,
		searchMedianMs: Math.round(med * 100) / 100,
		searchMaxMs: Math.round(Math.max(...times) * 100) / 100,
		keystrokeMaxMs: Math.round(Math.max(...keys) * 100) / 100,
	};
	console.log(`\n## ${big.length} decks (Node, one 4-core container, no throttle)\n`);
	for (const [k, v] of Object.entries(results.scale)) console.log(`- ${k}: ${v}`);
}
const json = arg('--json');
if (json) writeFileSync(json, JSON.stringify(results, null, 1));
