// The bake-off's relevance metrics, shared by run.mjs and studio-decks.mjs: NDCG@10 with gain
// 2^grade - 1, MRR@10 and hit@1, overall and by query kind. A document a query does not name
// counts as not relevant.
export const K = 10;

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

export function score(rankings, queries) {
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
