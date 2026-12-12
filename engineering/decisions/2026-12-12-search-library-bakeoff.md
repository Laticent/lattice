---
status: proposed
summary: >
  A bake-off of nine search libraries plus Pagefind on Lattice's own content (501 committed decks, 115 docs pages,
  the 80-component catalog) with graded queries. MiniSearch ranks within one point of the best on decks, beats
  Pagefind on the docs, searches 30x faster than the top ranker and is the only strong ranker that saves and
  restores its index fast enough for a vault of thousands of decks. Recommends MiniSearch as the one library,
  with one instance for the docs site and one for the Studio; Fuse goes.
---

# One search library, by bake-off (2026-12-12)

The owner, via the command center (event dcb30b38): "the goal is to replace what we do today with fuse. make sure we
have the features we need today and tomorrow which [includes] being able to search through all decks stored
locally and doing best match ranking that is actually good. we need a real word testing. ideally i would prefer one
library with [two] instances. one for docs and one for studio."

Plan: [#4118](https://github.com/Laticent/lattice/pull/4118), approved at Lean (event fa6a3fe0). This note is its
first slice. The swap itself lands in later PRs.

## Recommendation

**MiniSearch 7.2, two instances.**

- **Studio instance.** It replaces Fuse in the slide picker's spelling pass (`docs/src/lib/component-search.ts`) and in
  the AI helper's lexical fallback (`docs/src/components/studio/mastro.ts`). Then it searches every deck in the
  local vault. The vault keeps a saved index in IndexedDB: `loadJSONAsync` on open, then `replace` or `discard`
  for each deck the author saves or deletes.
- **Docs instance.** It replaces Pagefind behind ⌘K. The index is built at `npm run build` and fetched when ⌘K
  first opens.

Why MiniSearch and not the top scorer:

1. **Ranking.** On decks it scores 85.6 NDCG@10. LumoSearch leads at 86.7 and Lunr follows at 84.8. On the docs it
   scores 79.3, against 82.8 for LumoSearch and 71.7 for Pagefind.
2. **Cost.** It searches 501 decks in 0.5 ms (2.0 ms at 4x throttle). LumoSearch takes 9.8 ms (41.6 ms). It costs
   5.7 KB gzipped, the second smallest of the strong rankers.
3. **Scale.** It is the only strong ranker that saves and restores its index. At 5,010 decks on a 4x-throttled CPU,
   a restore takes 0.6–0.9 s. LumoSearch has no saved form, so it rebuilds every time, and that rebuild takes 32.5 s.
4. **Fit.** It ships with no dependencies, adds, replaces and discards one document at a time, suggests completions,
   and has async index building and loading.

## What was measured

Harness: `tools/search-bakeoff/` (`run.mjs` for ranking, time, heap and index size in Node; `browser.mjs` for
bundle bytes, Chromium at full speed and at 4x CPU throttle, and Pagefind). Candidates are pinned in
`tools/search-bakeoff/libs/package.json`, outside the app's dependencies. Measured on this repo's install and
`npm run build`, on a 4-core cloud container, on a quiet CPU.

**The field.** Fuse.js 7.5 (today), MiniSearch 7.2, Orama 3.1, FlexSearch 0.8, uFuzzy 1.0, fuzzysort 4.0, Lunr 2.3,
LumoSearch 1.0 (BM25F with trigram typo tolerance, new in 2026) and Pagefind 1.6. Left out: js-search and
wink-bm25 (no release since 2023 or 2022; wink pulls an NLP model), SQLite FTS5 in WASM (hundreds of KB) and
embedding models (2026-11-23-search-by-meaning.md holds them for later).

**Corpora.**

- **decks**: 501 decks. 46 are `exemplars/` (realistic decks by sector), 454 are `examples/` (feature demos) and
  one is the baseline gallery. The 5,010-deck scale test is ten copies of the same set.
- **docs**: the 63 docs-site pages plus 52 component reference pages.
- **catalog**: `dist/docs/components.json`.

Every document has the same fields: title (weight 3), headings (2), body (1).

**Graded queries.**

- **Deck set**: 97 queries. They are 55 known-item ("the reinsurance renewal deck"), 15 typo, 11 as-you-type and
  16 topic queries, graded 3, 2 or 1.
- **Docs set**: 44 queries, graded the same way.
- **Catalog**: the committed intent-bakeoff sets (everyday, held-out, intent and adversarial), plus one swapped
  pair of letters in each component name (`name-swap`).

The deck and docs sets were written and frozen before the first library ran. Neither file changed after.
A document a query does not name counts as not relevant. Scores are NDCG@10 (gain 2^grade − 1), MRR and hit@1.

**Settings.** Each library runs on its README's recommended typo and prefix settings, untuned. One extra arm,
`minisearch-t2`, allows two edits from six letters up. Levenshtein distance counts a swapped pair as two edits, and
`fuzzy: 0.2` allows only one below ten letters. That arm was added after the first run, which showed MiniSearch
missing swaps. Its numbers are labeled as that arm.

## Ranking (NDCG@10)

| library | decks | known | typo | prefix | topic | docs | typo | prefix | catalog | name-swap |
|---|---|---|---|---|---|---|---|---|---|---|
| LumoSearch | **86.7** | 98.0 | 69.2 | 86.0 | 64.5 | **82.8** | 74.7 | 66.6 | **81.5** | 92.0 |
| MiniSearch | 85.6 | 96.7 | 76.5 | 79.7 | 60.0 | 79.3 | 60.5 | 74.5 | 71.7 | 52.7 |
| MiniSearch, 2 edits | 85.8 | 96.8 | 82.8 | 75.1 | 57.9 | 77.2 | 55.4 | 74.5 | 78.1 | 77.8 |
| Lunr | 84.8 | 94.7 | 75.4 | 85.2 | 59.4 | 72.4 | 16.7 | 73.3 | 75.1 | 67.6 |
| FlexSearch | 77.3 | 86.6 | 70.3 | 77.1 | 52.0 | 68.2 | 0 | 74.5 | 54.5 | 30.8 |
| Orama | 74.5 | 86.5 | 65.2 | 67.2 | 46.8 | 75.1 | 47.6 | 66.1 | 58.6 | 29.2 |
| Pagefind | 73.0 | 81.8 | 41.7 | 94.8 | 57.3 | 71.7 | 15.1 | 76.9 | – | – |
| Fuse (today) | 68.2 | 76.2 | 64.4 | 73.0 | 40.9 | 70.8 | 69.8 | 66.7 | 66.4 | 94.0 |
| uFuzzy | 66.6 | 65.2 | 76.7 | 91.1 | 44.8 | 65.0 | 66.7 | 83.3 | 60.6 | 90.5 |
| fuzzysort | 40.6 | 46.7 | 20.0 | 54.5 | 29.7 | 53.9 | 13.1 | 30.9 | 15.9 | 27.6 |

The Studio picker as it ships today (substring, intent and Fuse passes together) scores 78.9 on the catalog.
No library alone beats it except LumoSearch, at 81.5. The picker's gain will come from putting MiniSearch inside
the existing passes, not from replacing them.

## Cost

Chromium, 501 decks, then 5,010 decks. "Keystroke" is the slowest single search while typing "reinsurance renewal"
one letter at a time. Heap is the index alone, in Node.

| library | gz KB | build ms 1x / 4x | search ms 1x / 4x | keystroke ms 4x | 5,010 decks, 4x: build / restore / search ms | heap MB 501 / 5,010 | saved index 5,010 |
|---|---|---|---|---|---|---|---|
| MiniSearch | 5.7 | 187 / 784 | 0.5 / 2.0 | 14.5 | 8,531 / 856 / 9.3 | 10.5 / 50 | 9.9 MB |
| LumoSearch | 3.9 | 766 / 2,552 | 9.8 / 41.6 | 53.5 | 32,527 / none / 97.6 | 97.8 / – | none |
| Lunr | 8.7 | 387 / 1,391 | 0.8 / 3.5 | 47.0 | 16,104 / 1,073 / 35.7 | 28.2 / 220 | 38.8 MB |
| FlexSearch | 17.0 | 206 / 1,294 | 0.06 / 0.19 | 1.2 | 10,491 / – / 0.8 | 28.0 / 51 | – |
| Orama | 21.8 | 170 / 792 | 1.1 / 4.3 | 23.0 | 8,687 / 1,333 / 23.6 | 20.1 / 123 | 62.7 MB |
| uFuzzy | 4.2 | 0 / 1 | 1.8 / 11.8 | 23.3 | 6 / – / 92.8 | 0 / – | – |
| Fuse (today) | 9.4 | 6 / 24 | 254 / 1,069 | 921 | not run (too slow) | 0.2 / – | – |

- **Fuse cannot search decks.** A single search of 501 decks takes a quarter of a second at full speed and over a
  second on a throttled CPU.
- **Pagefind** downloads 211 KB (docs) and 257 KB (decks) on the first search, counted as served bytes: its files
  are precompressed, except `pagefind.js`. Over all 44 docs queries it downloads 683 KB. Its first search takes
  122–174 ms. MiniSearch's docs index is 95 KB gzipped, fetched once and cached.

## Per library

- **LumoSearch**: best ranking everywhere. But it searches 10–20x slower, holds 9x the heap and cannot save its
  index, so a large vault rebuilds for 30+ s on a phone-class CPU. It is v1.0.2 and eight months old. Worth
  re-measuring in a year.
- **Lunr**: ranks close on decks but misses typos on the docs (16.7). Its saved index is 4x MiniSearch's and its
  worst keystroke at 5,010 decks is 0.5 s. No release since 2020.
- **FlexSearch**: the fastest search by far. But it ranks 8 points lower on decks, finds none of the docs typos
  and costs 17 KB.
- **Orama**: 22 KB, lower ranking, and a 63 MB saved index at 5,010 decks.
- **uFuzzy**: tiny and best at as-you-type (91.1 on decks), but weak on multi-word and topic queries. With no index,
  it scans every deck on every search.
- **Pagefind**: best as-you-type on decks (94.8), but 15.1 on docs typos. It downloads index pieces on every new
  query. It suits a static site with thousands of pages, which the docs site is not.

## Risks and open points

- **The edit budget differs by instance.** Two edits lift misspelled component names by 25 points and deck typos
  by 6, but cost 2 points on the docs and 5 on deck as-you-type. S2 and S3 each pick their setting against the
  catalog's held-out set and a held-out split of the deck set.
- **A vault of 5,000+ decks needs a worker.** The worst keystroke at 5,010 decks on a 4x CPU is 80 ms, over a
  50 ms frame budget. S3 runs the vault search in a worker above about 2,000 decks.
- **Scale numbers are optimistic.** The 5,010-deck test repeats the same vocabulary ten times, so a real vault of
  that size has a larger index than measured.
- **Docs ⌘K is the owner's pick.** One library everywhere (this note's recommendation), or keep Pagefind for the
  docs site. The numbers above favor MiniSearch at today's 115 pages.

## UNVERIFIED (HARD RULE #23)

- **Phone timings.** Every "4x" number comes from Chromium's CPU throttle on a desktop container, not a phone.
  Owner for a real-device check: the 📱 devices desk, on the S3 PR.
- **Safari and Firefox.** Not run. Every candidate is plain JavaScript, so no engine-specific code is expected,
  but that has not been checked.

## Decision

Pending: the owner picks the library, and picks between MiniSearch and Pagefind for docs ⌘K.
