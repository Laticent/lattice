// The docs site's search, measured as it ships (S4 of the search-engine plan, #4118): the BUILT index
// (docs/dist/search/docs-index.json, from scripts/build-search-index.mjs) with the menu's own settings
// (docs/src/lib/docs-search.mjs), ranked against the graded docs set. Run `npm run build` in docs/ first.
//
//   node tools/search-bakeoff/docs-index.mjs
//
// A hit's URL maps back to a graded id: `/guides/cli/` is `guides/cli`, a component page
// `/components/<bucket>/<name>/` is `component/<name>`. A graded id the built site has no page for is
// listed, so a query cannot score low for a page that was never built.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { score } from './metrics.mjs';
import queries from './queries-docs.json' with { type: 'json' };

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MiniSearch = createRequire(join(ROOT, 'docs/package.json'))('minisearch');
const { DOCS_SEARCH_OPTIONS } = await import(pathToFileURL(join(ROOT, 'docs/src/lib/docs-search.mjs')).href);

const raw = readFileSync(join(ROOT, 'docs/dist/search/docs-index.json'), 'utf8');
const saved = JSON.parse(raw);
const ms = MiniSearch.loadJS(saved.index, DOCS_SEARCH_OPTIONS);
const idOf = (url) => {
	const c = url.match(/^\/components\/[^/]+\/([^/]+)\/$/);
	return c ? `component/${c[1]}` : url.replace(/^\/|\/$/g, '') || 'index';
};
const built = new Set(saved.index.documentIds ? Object.values(saved.index.documentIds).map(idOf) : []);
// The corpus names a folder's own page `<folder>/index`; the built site serves it at `/<folder>/`.
const norm = (id) => id.replace(/\/index$/, '');
const graded = queries.map((q) => ({ ...q, rel: Object.fromEntries(Object.entries(q.rel).map(([id, g]) => [norm(id), g])) }));
const rankings = queries.map((q) => ms.search(q.q).slice(0, 10).map((r) => idOf(r.url)));
const s = score(rankings, graded);
const missing = [...new Set(graded.flatMap((q) => Object.keys(q.rel)))].filter((id) => !built.has(id));
console.log(`## Docs ⌘K, built index: ${saved.pages} pages, ${Math.round(raw.length / 1024)} KB, ${Math.round(gzipSync(raw).length / 1024)} KB gzipped; ${queries.length} graded queries\n`);
console.log('| set | n | NDCG@10 | MRR | hit@1 |');
console.log('|---|---|---|---|---|');
for (const [k, v] of Object.entries(s)) console.log(`| ${k} | ${v.n} | ${v.ndcg} | ${v.mrr} | ${v.hit1} |`);
const detail = process.argv.includes('--detail');
if (detail) for (const [i, q] of graded.entries()) console.log(`${q.kind}\t${q.q}\t${Object.keys(q.rel).join(',')}\t=> ${rankings[i].slice(0, 3).join(', ')}`);
if (missing.length) console.log(`\nGraded ids with no built page: ${missing.join(', ')}`);
