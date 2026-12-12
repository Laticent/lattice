// One adapter per candidate library, behind one interface, so the bake-off compares
// rankers and not glue code. It lives beside libs/package.json so bare imports resolve
// to the PINNED versions there (`npm --prefix tools/search-bakeoff/libs install`).
//
//   build(docs, fields, weights) -> { search(q, limit) -> string[] ids, serialize?() -> string }
//
// Every library gets the same field weights and its own documented settings for typo
// tolerance and as-you-type prefix matching. Nothing here was tuned on the graded queries:
// each setting is the library's README recommendation, written down before the first run.

import uFuzzy from '@leeoniya/ufuzzy';
import { LumoSearch } from '@lumosearch/search';
import { create, insertMultiple, load, search as oramaSearch, save } from '@orama/orama';
import { Charset, Document } from 'flexsearch';
import Fuse from 'fuse.js';
import fuzzysort from 'fuzzysort';
import lunr from 'lunr';
import MiniSearch from 'minisearch';

const words = (q) => q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Merge per-field ranked lists into one ranking: each field's i-th hit adds weight/(i+1).
 *  Used only for the libraries that rank one field at a time and expose no score. */
function fuseLists(lists, weights) {
	const score = new Map();
	for (const [field, ids] of lists) {
		const w = weights[field] ?? 1;
		ids.forEach((id, i) => {
			score.set(id, (score.get(id) ?? 0) + w / (i + 1));
		});
	}
	return [...score].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

export const ADAPTERS = {
	// Today's lexical library: the settings mastro.ts ships.
	fuse: (docs, fields, weights) => {
		const f = new Fuse(docs, { keys: fields.map((name) => ({ name, weight: weights[name] })), threshold: 0.4, ignoreLocation: true });
		return {
			search: (q, limit) => f.search(q, { limit }).map((r) => r.item.id),
			serialize: () => JSON.stringify({ index: f.getIndex().toJSON(), docs }),
		};
	},

	// BM25+, with prefix on every term and a 20% edit-distance budget (README "fuzzy: 0.2").
	minisearch: (docs, fields, weights) => {
		const ms = new MiniSearch({ fields, idField: 'id', searchOptions: { boost: weights, prefix: true, fuzzy: 0.2 } });
		ms.addAll(docs);
		return { search: (q, limit) => ms.search(q).slice(0, limit).map((r) => r.id), serialize: () => JSON.stringify(ms) };
	},

	// The same, with an edit budget set from arithmetic, not from the graded misses: Levenshtein
	// counts a swapped pair as 2 edits, so `fuzzy: 0.2` can never forgive one below 10 letters.
	// Two edits from 6 letters, one from 4, none below (a 1-edit "cat" matches half the language).
	'minisearch-t2': (docs, fields, weights) => {
		const fuzzy = (term) => (term.length >= 6 ? 2 : term.length >= 4 ? 1 : 0);
		const ms = new MiniSearch({ fields, idField: 'id', searchOptions: { boost: weights, prefix: true, fuzzy } });
		ms.addAll(docs);
		return { search: (q, limit) => ms.search(q).slice(0, limit).map((r) => r.id), serialize: () => JSON.stringify(ms) };
	},

	// BM25, prefix by default, one edit of typo tolerance.
	orama: async (docs, fields, weights) => {
		const db = create({ schema: Object.fromEntries([['id', 'string'], ...fields.map((f) => [f, 'string'])]) });
		await insertMultiple(db, docs);
		return {
			search: async (q, limit) =>
				(await oramaSearch(db, { term: q, properties: fields, boost: weights, tolerance: 1, limit })).hits.map((h) => h.document.id),
			serialize: () => JSON.stringify(save(db)),
		};
	},

	// Contextual index, forward tokenizer (prefix), the balanced Latin encoder (its fuzzy
	// setting), suggest on so a partial match still returns. No scores: fields merged by rank.
	flexsearch: (docs, fields, weights) => {
		const index = new Document({
			document: { id: 'id', index: fields.map((field) => ({ field, tokenize: 'forward', encoder: Charset.LatinBalance })) },
		});
		for (const d of docs) index.add(d);
		return {
			search: (q, limit) => {
				const res = index.search(q, { limit: limit * 3, suggest: true });
				return fuseLists(res.map((r) => [r.field, r.result]), weights).slice(0, limit);
			},
			serialize: () => {
				const parts = [];
				index.export((key, data) => parts.push([key, data]));
				return JSON.stringify(parts);
			},
		};
	},

	// Regex-based fuzzy matcher for short strings; one error per term (intraMode 1),
	// terms in any order. Ranks one field at a time.
	ufuzzy: (docs, fields, weights) => {
		const uf = new uFuzzy({ intraMode: 1, intraIns: 1 });
		const hay = Object.fromEntries(fields.map((f) => [f, docs.map((d) => d[f] ?? '')]));
		return {
			search: (q, limit) => {
				const lists = fields.map((f) => {
					const [idxs, info, order] = uf.search(hay[f], q, 1, 1e3);
					if (!idxs) return [f, []];
					const ranked = order ? order.map((o) => info.idx[o]) : idxs;
					return [f, ranked.slice(0, limit * 3).map((i) => docs[i].id)];
				});
				return fuseLists(lists, weights).slice(0, limit);
			},
		};
	},

	// Subsequence fuzzy matcher for short strings; each document scores its best weighted field.
	fuzzysort: (docs, fields, weights) => {
		const top = Math.max(...fields.map((f) => weights[f]));
		const targets = docs.map((d) => {
			const t = { id: d.id };
			for (const f of fields) t[f] = fuzzysort.prepare(d[f] ?? '');
			return t;
		});
		return {
			search: (q, limit) =>
				fuzzysort
					.go(q, targets, {
						keys: fields,
						limit,
						scoreFn: (r) => Math.max(...fields.map((f, i) => (r[i] ? r[i].score * (weights[f] / top) : 0))),
					})
					.map((r) => r.obj.id),
		};
	},

	// Classic Lucene-style index with stemming: each term as exact, as a prefix and at edit distance 1.
	lunr: (docs, fields, weights) => {
		const idx = lunr(function () {
			this.ref('id');
			for (const f of fields) this.field(f, { boost: weights[f] });
			for (const d of docs) this.add(d);
		});
		return {
			search: (q, limit) =>
				idx
					.query((qb) => {
						for (const t of words(q)) {
							qb.term(t, { boost: 10 });
							qb.term(t, { wildcard: lunr.Query.wildcard.TRAILING, usePipeline: false, boost: 5 });
							qb.term(t, { editDistance: 1, usePipeline: false, boost: 1 });
						}
					})
					.slice(0, limit)
					.map((r) => r.ref),
			serialize: () => JSON.stringify(idx),
		};
	},

	// BM25F with trigram typo tolerance (README quick start).
	lumosearch: (docs, fields, weights) => {
		const s = new LumoSearch(docs, { keys: fields.map((name) => ({ name, weight: weights[name] })), candidateLimit: 250, limit: 10 });
		return { search: (q, limit) => s.search(q).slice(0, limit).map((r) => r.item.id) };
	},
};

export const LIBRARIES = Object.keys(ADAPTERS);

/** Rebuild a searchable index from serialize()'s output, for the libraries that can: what a
 *  vault of thousands of decks would do on load instead of indexing every deck again. */
export const RESTORE = {
	minisearch: (json, fields) => MiniSearch.loadJSON(json, { fields, idField: 'id' }),
	'minisearch-t2': (json, fields) => MiniSearch.loadJSON(json, { fields, idField: 'id' }),
	lunr: (json) => lunr.Index.load(JSON.parse(json)),
	orama: (json, fields) => {
		const db = create({ schema: Object.fromEntries([['id', 'string'], ...fields.map((f) => [f, 'string'])]) });
		load(db, JSON.parse(json));
		return db;
	},
};
