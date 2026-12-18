---
status: shipped
summary: >
  A bake-off of nine search libraries plus Pagefind on Lattice's own content (499 committed decks, 115 docs pages,
  the 80-component catalog) with graded queries. MiniSearch ranks within about a point of the best on decks, beats
  Pagefind on the docs, searches 12–25x faster than the top ranker, and of the libraries that can save and restore
  an index it restores fastest from the smallest file. Recommends MiniSearch as the one library, with one instance
  for the docs site and one for the Studio; Fuse goes. Shipped: the Studio picker and helper (#4133), every deck in
  ⌘K and the docs ⌘K with Pagefind out (#4154).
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
2. **Cost.** It searches 499 decks in 0.7 ms (2.4 ms at 4x throttle). LumoSearch takes 8.6 ms (42.6 ms). It costs
   5.7 KB gzipped, the second smallest of the strong rankers.
3. **Scale.** Three candidates can save and restore an index. On 4,990 decks at 4x throttle, MiniSearch restores in
   0.6 s from a 9.9 MB file, Orama in 1.1 s from 62.7 MB and Lunr in 1.3 s from 38.8 MB. LumoSearch has no saved
   form, so it rebuilds every time, and that rebuild takes 31.6 s.
4. **Fit.** It ships with no dependencies, adds, replaces and discards one document at a time, suggests completions,
   and has async index building and loading.

## What was measured

Harness: `tools/search-bakeoff/`.

- `run.mjs` measures ranking, time, heap and index size in Node. Heap at vault scale is taken one library per process.
- `browser.mjs` measures bundle bytes, Chromium at full speed and at 4x CPU throttle, and Pagefind.

Candidates are pinned in `tools/search-bakeoff/libs/package.json`, outside the app's dependencies. Measured on this
repo's install and `npm run build`, on a quiet 4-core cloud container.

**The field.** Fuse.js 7.5 (today), MiniSearch 7.2, Orama 3.1, FlexSearch 0.8, uFuzzy 1.0, fuzzysort 4.0, Lunr 2.3,
LumoSearch 1.0 (BM25F with trigram typo tolerance, first published April 2026) and Pagefind 1.6. Left out:

- js-search and wink-bm25: no release since 2023 and 2022, and wink pulls in an NLP model;
- SQLite FTS5 in WASM: hundreds of KB;
- embedding models: 2026-11-23-search-by-meaning.md holds them for later.

**Corpora.**

- **decks**: 499 decks. 46 are from `exemplars/` (realistic decks by sector), 452 from `examples/` (feature demos,
  READMEs excluded) and one is the baseline gallery. The vault-scale test is ten copies of the same set: 4,990 decks.
- **docs**: the 63 docs-site pages plus 52 component reference pages.
- **catalog**: `dist/docs/components.json`.

Every document has the same fields: title (weight 3), headings (2), body (1).

**Graded queries.**

- **Deck set**: 97 queries. They are 55 known-item ("the reinsurance renewal deck"), 15 typo, 11 as-you-type and
  16 topic queries, graded 3, 2 or 1.
- **Docs set**: 44 queries, graded the same way.
- **Catalog**: the committed intent-bakeoff sets (everyday, held-out, intent and adversarial), plus one swapped
  pair of letters in each component name (`name-swap`).

The deck and docs sets were written before the first library ran, and have not been edited since. They landed in the
same commit as the harness, so git cannot show the order. A document a query does not name counts as not
relevant. Scores are NDCG@10 (gain 2^grade − 1), MRR and hit@1.

**Settings.** Each library runs on its README's recommended typo and prefix settings, untuned. One extra arm,
`minisearch-t2`, allows two edits from six letters up. Levenshtein distance counts a swapped pair as two edits, and
`fuzzy: 0.2` allows only one below ten letters. That arm was added after the first run, which showed MiniSearch
missing swaps. Its numbers are labeled as that arm.

## Ranking (NDCG@10)

| library | decks | known | typo | prefix | topic | docs | typo | prefix | catalog | name-swap |
|---|---|---|---|---|---|---|---|---|---|---|
| LumoSearch | **86.7** | 98.0 | 69.2 | 86.0 | 64.5 | **82.8** | 74.7 | 66.6 | **81.5** | 92.0 |
| MiniSearch | 85.6 | 96.7 | 76.5 | 79.7 | 60.1 | 79.3 | 60.5 | 74.5 | 71.7 | 52.7 |
| MiniSearch, 2 edits | 85.8 | 96.8 | 82.8 | 75.1 | 58.0 | 77.2 | 55.4 | 74.5 | 78.1 | 77.8 |
| Lunr | 84.8 | 94.7 | 75.4 | 85.2 | 59.4 | 72.4 | 16.7 | 73.3 | 75.1 | 67.6 |
| FlexSearch | 77.7 | 87.2 | 70.3 | 77.1 | 52.0 | 68.2 | 0 | 74.5 | 54.5 | 30.8 |
| Orama | 75.4 | 87.4 | 65.2 | 67.2 | 49.3 | 75.1 | 47.6 | 66.1 | 58.6 | 29.2 |
| Pagefind | 73.0 | 81.8 | 41.7 | 94.8 | 57.3 | 71.7 | 15.1 | 76.9 | – | – |
| Fuse (today) | 68.2 | 76.2 | 64.4 | 73.0 | 41.0 | 70.8 | 69.8 | 66.7 | 66.4 | 94.0 |
| uFuzzy | 66.6 | 65.2 | 76.8 | 91.1 | 44.8 | 65.0 | 66.7 | 83.3 | 60.6 | 90.5 |
| fuzzysort | 40.9 | 46.7 | 20.0 | 54.5 | 31.2 | 53.9 | 13.1 | 30.9 | 15.9 | 27.6 |

The Studio picker as it ships today (substring, intent and Fuse passes together) scores 78.9 on the catalog.
No library alone beats it except LumoSearch, at 81.5. The picker's gain will come from putting MiniSearch inside
the existing passes, not from replacing them.

## Cost

Chromium, 499 decks, then 4,990 decks. "Keystroke" is the slowest single search while typing "reinsurance renewal"
one letter at a time. Heap is the index alone, in Node, one process per library at 4,990 decks.

| library | gz KB | build ms 1x / 4x | search ms 1x / 4x | keystroke ms 4x | 4,990 decks, 4x: build / restore / search ms | heap MB 499 / 4,990 | saved index 4,990 |
|---|---|---|---|---|---|---|---|
| MiniSearch | 5.7 | 162 / 711 | 0.7 / 2.4 | 17.7 | 8,549 / 632 / 8.3 | 10.5 / 51 | 9.9 MB |
| LumoSearch | 3.9 | 543 / 2,771 | 8.6 / 42.6 | 54.4 | 31,566 / none / 89.0 | 97.7 / 912 | none |
| Lunr | 8.7 | 296 / 1,465 | 0.8 / 3.7 | 38.1 | 16,218 / 1,302 / 39.3 | 29.1 / 219 | 38.8 MB |
| FlexSearch | 17.0 | 212 / 1,161 | 0.05 / 0.20 | 0.9 | 12,203 / – / 1.3 | 27.0 / 51 | – |
| Orama | 21.8 | 167 / 741 | 0.9 / 4.2 | 21.0 | 8,444 / 1,071 / 24.7 | 20.0 / 123 | 62.7 MB |
| uFuzzy | 4.2 | 0 / 1 | 1.9 / 9.1 | 21.5 | 6 / – / 101 | 0 / – | – |
| Fuse (today) | 9.4 | 6 / 24 | 256 / 1,058 | 880 | not run (too slow) | 0.2 / – | – |

- **Fuse cannot search decks.** A single search of 499 decks takes a quarter of a second at full speed and over a
  second at 4x throttle.
- **Pagefind** downloads 211 KB (docs) and 258 KB (decks) on the first search, counted as served bytes: its files
  are precompressed, except `pagefind.js`. Over all 44 docs queries it downloads 684 KB. Its first search takes
  117–141 ms. MiniSearch's docs index is 95 KB gzipped, fetched once and cached.

## Per library

- **LumoSearch**: best ranking everywhere. But it searches 12–25x slower, holds 9x the heap and cannot save its
  index. At 4,990 decks it rebuilds for 31.6 s on a 4x-throttled CPU and holds 912 MB. It is v1.0.2, first
  published April 2026. Worth re-measuring in a year.
- **Lunr**: ranks close on decks but misses typos on the docs (16.7). It restores in 1.3 s from a file 4x
  MiniSearch's, and its worst keystroke at 4,990 decks is 0.5 s. No release since August 2020.
- **FlexSearch**: the fastest search by far. But it ranks 8 points lower on decks, finds none of the docs typos
  and costs 17 KB.
- **Orama**: 22 KB, lower ranking, and a 62.7 MB saved index at 4,990 decks.
- **uFuzzy**: tiny and best at as-you-type (91.1 on decks), but weak on multi-word and topic queries. With no index,
  it scans every deck on every search.
- **Pagefind**: best as-you-type on decks (94.8), but 15.1 on docs typos. It downloads index pieces on every new
  query. It suits a static site with thousands of pages, which the docs site is not.

## Risks and open points

- **The edit budget differs by instance.** Two edits lift misspelled component names by 25 points and deck typos
  by 6, but cost 2 points on the docs and 5 on deck as-you-type. S2 and S3 each pick their setting against the
  catalog's held-out set and a held-out split of the deck set.
- **A large vault needs a worker.** The worst keystroke at 4,990 decks on a 4x CPU is 74 ms, over a 50 ms frame
  budget. S3 runs the vault search in a worker above about 2,000 decks.
- **Scale numbers are optimistic.** The vault-scale test repeats the same vocabulary ten times, so a real vault of
  that size has a larger index than measured.
- **Docs ⌘K is the owner's pick.** One library everywhere (this note's recommendation), or keep Pagefind for the
  docs site. The numbers above favor MiniSearch at today's 115 pages.

## UNVERIFIED (HARD RULE #23)

- **Phone timings.** Every "4x" number comes from Chromium's CPU throttle on a desktop container, not a phone.
  Owner for a real-device check: the 📱 devices desk, on the S3 PR.
- **Safari and Firefox.** Not run. Every candidate is plain JavaScript, so no engine-specific code is expected,
  but that has not been checked.

## Decision

The owner, 2026-12-12, in the 🔍 Search Desk session: "minisearch for both makes sense". MiniSearch is the one
library, and the docs ⌘K moves to it too (no Pagefind).

**S2, the Studio swap.** Fuse is gone. MiniSearch is the spelling pass in `component-search.ts` and the lexical
fallback in `mastro.ts`. The spelling pass needs every term to match; a term may be a prefix, one edit away (two from
eight letters) or have one adjacent pair swapped. A 2-edit budget from six letters let "budget" find `bullet` and
"decline" find `redline`, so the swap is matched as its own slip instead. Measured with `npm run intent:bakeoff`,
before and after:

| set | top-1 before / after | ms per query before / after |
|---|---|---|
| misspelled names (643) | 99.4% / 99.4% | 0.05 / 0.05 |
| everyday (75) | 92.0% / 92.0% | 0.58 / 0.17 |
| everyday, held-out (32) | 68.8% / 68.8% | 0.91 / 0.24 |
| authored intent (50) | 92.0% / 92.0% | 4.17 / 0.56 |
| adversarial (25) | 84.0% / 84.0% | 3.09 / 0.69 |
| slide headings (414) | 20.8% / 20.8% | 3.09 / 0.61 |

**S3, every deck in ⌘K.** The Studio's ⌘K finds a deck by its content (`docs/src/lib/deck-search.ts`). The index
lives in a worker (`deck-search-host.ts`, `deck-search.worker.ts`) and is saved in IndexedDB `lattice-deck-search`;
each ⌘K open sends the worker only the decks whose text moved (`deck-search-client.ts`). Two settings came out of
measuring at 5,030 decks (`node tools/search-bakeoff/studio-decks.mjs`, the shipped module over the raw deck files):

- **A word is a prefix only from three letters, and one-letter words are dropped.** "reinsurance r" had expanded its
  last letter to every word in the vault starting with r: 46–89 ms a keystroke unthrottled, now 1–2 ms. The deck set
  rose from 85.6 to 86.7 NDCG@10 (prefix queries 79.7 to 83.6), level with LumoSearch.
- **One edit, two from eight letters**, the picker's budget. On the held-out third of the deck set it ties
  `fuzzy: 0.2` and a 2-edit budget from six letters (94.6 each); the 2-edit budget costs 5 points on as-you-type.

Chromium on this container, 5,030 decks (ten copies of the corpus), the shipped module:

| step | 1x | 4x throttle | where |
|---|---|---|---|
| first build, once | 5.6 s | not run | worker |
| restore: IndexedDB read + `loadJSON` of the 9.9 MB index | 0.6–0.8 s | 2.0–2.7 s | worker |
| first sync after a load: stamp every deck, nothing changed | 50–90 ms | 250–340 ms | page, in 250-deck slices |
| search, four queries | 3–55 ms | 3–122 ms | worker |

A later sync finds each unchanged deck's text by identity and hashes nothing. The worker is not a threshold: every
vault uses it, so the page never parses 10 MB or runs a 122 ms search on the thread that draws the Studio. The
plan's "restore under 1 s at 5,000 decks" holds at full speed and not at 4x; meanwhile ⌘K matches deck titles, and a
search asked before the index is up answers once it is. Both throttled figures are emulation (§UNVERIFIED).

**S4, the docs ⌘K.** Pagefind is off (`pagefind: false` in astro.config.mjs). `scripts/build-search-index.mjs`
writes `dist/search/docs-index.json` after `astro build`: every page that marks an element `data-pagefind-body`
(Starlight still sets it on each docs page, so the name outlived Pagefind), its text less md-twins.mjs's DROP list.
The settings both sides share live in `src/lib/docs-search.mjs`; ⌘K loads `docs-search-client.ts` and the index on
its first query. `check:search-index` reads the new file, with the same built-page count and floor of 186.

Measured on the built site, both engines over the same 190 pages and the 44 graded docs queries
(`node tools/search-bakeoff/docs-index.mjs`; Pagefind from the last build that still made its index):

| | NDCG@10 | known | typo | prefix |
|---|---|---|---|---|
| MiniSearch, as shipped | **80.1** | 82.7 | 70.2 | 76.5 |
| MiniSearch, before hyphen-joining | 78.8 | 83.7 | 54.7 | 76.5 |
| Pagefind | 70.7 | 80.4 | 16.7 | 73.1 |

- **Hyphenated words are also indexed joined**, so "frontmatter" finds a page that says `front-matter`. It lifted
  the held-out third from 70.1 to 74.1. Field weights 3/2/1 were already best in a sweep of title 3–6 and headings
  1.5–3.
- **One download.** The index is 951 KB, fetched once and cached; Pagefind fetched 211 KB on the first search and
  more on each new query (684 KB over the 44 queries, §Cost).
- **The word being typed is a prefix from two letters**, every other word from three: "wa" shows the waterfall
  page. A two-letter prefix anywhere in the query cost half a point ("of", "in" expand to noise).
- The index starts loading when ⌘K opens, not on the first keystroke: its parse is about 120 ms in Node.
- A result row shows the first heading holding a matched word, else the page's description.

The 75 pages built beyond the bake-off's 115 (plugin Learn pages, specs) compete for the same queries, and the
graded set counts them as not relevant, so these numbers sit a little under the bake-off's.
