---
status: proposed
summary: >
  Lente answers every question about a deck, today's and tomorrow's, from one place: a catalog of facts in four tiers (deck,
  slide and pane, derived, render-only), generated from the registries Lattice already keeps, read through the empty `facts`
  hook spine slice 1 built, cached per slide on its fingerprint and folded per lens on request. A contract keeps it readable
  over time: names are never renamed or reused, changes are additive, every answer is a value, absent, or unknown to this
  version, and `lattice facts --json` keeps its released outputs as fixtures. `watch(facts, { lens }, cb)` lives on the host's
  one writer and fires only when a watched fact moves. Facts name the CSS modules a deck or lens needs, as a prediction the
  rendered scan verifies. Measured: all facts of a 1,000-slide deck in about 23 ms cold, one slide recomputed in about
  0.04 ms, a fold and a watch dispatch each under 0.07 ms p95. Six build slices, fitted to the two existing sessions.
companion:
  - ./2026-12-11-lente-deck-state-machine.md
  - ./2026-11-28-slide-spine-on-segno.md
  - ./2026-11-17-use-case-layer.md
  - ./2026-12-01-studio-styles-per-deck.md
  - ./2026-10-18-on-demand-styles.md
  - ./2026-09-24-code-package-contract.md
---

# Lente's deck facts (2026-12-12)

**Asked.** The owner asked whether Lente can answer every question one has about a deck, today and tomorrow, efficiently:
which components it uses, whether component `xyz` is used, its size, color mode, title, slide count, word count, whether it
has a closing slide. The flagship use: build or download the CSS for exactly the components a deck, or one lens of it, uses.
It "needs to withstand the test of time", including an older Lente reading a newer deck. Then: "does lente have the ability
to register listeners for specific facts? we want people to get notified and react to change."

**Docs only.** This note builds nothing. It comes back to the owner for approval before any slice starts. Plan: the revised
`lente-build` plan, approved 2026-12-12 (#4063, comment 7643347200), slice S6f.

**What it builds on.** Spine slice 1 (Lente A's PR 1, S1) gives the `Doc` an empty, lazy, generic hook: `DocAdapter.rules.facts?(u)`,
cached on the unit fingerprint, and `doc.facts(lensId?)`. The core calls it only when asked. This note says what goes behind
that hook, how it stays stable, and how a host listens to it.

## The answer in eight lines

1. **Yes.** Every question in today's code (§1) is a fact of one deck, one slide or one pane, or a fold of those per lens.
   Lente can answer all of them from the `Doc` it already holds, with no second parse.
2. **Four tiers** (§2): deck facts (front matter, declared and effective), slide and pane facts (component, variant,
   modifiers, title, words, media, notes, plugins, fences, tokens), derived answers folded on request, and render-only answers
   that stay labeled estimates until a render exists.
3. **The catalog is generated** from the registries Lattice already keeps (the settings table, the `meta` manifest, the
   component catalog, the plugin registry), so a new key is a new fact with no Lente code (§3.3).
4. **The contract** (§3): names are never renamed or reused; changes are additive; a change of meaning bumps a version, by
   `slide-facts.mjs`'s `FACTS_VERSION` rule; unknown keys pass through raw; every answer is `value`, `absent` or
   `unknown since V`; the cache key carries the catalog version; `lattice facts --json` keeps released outputs as fixtures.
5. **Listeners** (§4): `watch(factNames, { lens? }, cb)` on the host's one writer, never in the immutable core. It computes
   only watched facts, fires only when one moves between revisions, and coalesces per revision. `Change` lists which facts moved.
6. **CSS** (§5): facts name the deck's style tokens, `neededModules` turns them into modules, the manifest order turns those
   into a sheet, per deck and per lens, on the fly or as a download. It is a prediction: the rendered scan stays the check.
7. **Fast** (§6, measured): all facts of a 1,000-slide deck in about 23 ms cold; one slide recomputed in about 0.04 ms p95
   when its records are read once through the door's memo; a fold or a watch dispatch under 0.07 ms p95. `type()`'s gate holds.
8. **Six slices** (§7), fitted to the two existing sessions, each with its proof.

## 1. The census: what code asks of a deck today

**Pending.** A read-only census of `lib/`, `docs/src` and `tools/` is running; this section lists each reader with its file:line, the question it answers, and whether it re-parses. The fact-checker verifies it before the card.

## 2. The catalog

A **fact** is a named answer about a deck, a slide or a pane, with a type, a tier, the version that added it, and the
registry it came from. Facts are plain data: strings, numbers, booleans, arrays and plain objects, so they cross to a worker
by structured clone, as `slide.facts` does today (`lib/core/slide-facts.mjs`).

### 2.1 Tier 1: deck facts

One per front-matter key the settings table knows (`lib/core/deck-settings.js`, `DECK_SETTINGS`, 86 keys today, plus each
plugin's registers through `withPluginRegisters`), and two values for each:

| Field | Meaning | Example (`size:`) |
|---|---|---|
| `declared` | what the author wrote, as written, or `absent` | `"4k"` |
| `effective` | what the renderer will use: the declared value resolved by the key's own resolver, or the key's default | `{ name: "4k", width: 3840, height: 2160, family: "wide" }` |

`effective` comes from the resolver the engine already calls for that key, never a copy (HARD RULE #1). A key with no
resolver has `effective === declared`, or the table's `default` when absent. Deck facts include the ones the owner named:
`title`, `size`, `color-mode`, `theme`, `lang`, `split`, `pagination`, `venue`, `typography`, `lenses`, `pace`.

### 2.2 Tier 2: slide and pane facts

One record per written slide, and one per pane, computed by the adapter's `facts(u)` from the slide's text and its Segno
model, cached on the slide's fingerprint (S1). Fields:

| Fact | Slide | Pane | From |
|---|---|---|---|
| `component` | the effective layout (after `carry` and the deck's `class:`) | the pane's component | the record's `layout`, the component catalog |
| `variant`, `modifiers` | class words split by the catalog: the component's variant words, then base and plugin modifiers | same | the component manifest's `variants`, `lib/base` modifiers, plugin registers |
| `role` | the component's function bucket (anchor, statement, inventory, …) | same | the component manifest |
| `title` | the heading, else the record's `title`, else `absent` (2026-12-11 §3.4) | the `###`, else the pane record's `title` | S6's `title` field |
| `words` | words of the slide's visible text, by the linter's own counter | same | the lint's word counter, one copy |
| `media` | images, video, audio: each `{ kind, src, alt }` | same | the model's image tokens |
| `notes` | which of `@note`, `@say`, `@alt`, `@handout` the slide carries, and each one's word count | n/a | `lib/core/note-grammar.mjs` |
| `fences` | each fenced block's language (`mermaid`, `ts`, `functionplot`, …) | same | the model's fence tokens |
| `plugins` | the plugins the slide's content needs (fence owners, inline kinds, typed triggers) | same | the plugin registry |
| `tokens` | the style tokens the slide will carry: classes, attributes, tags (the shape `scanDocument` returns) | same | `lib/core/style-markdown-scan.mjs` |
| `hidden`, `lens` | the hide mark; the lens tags | n/a | the record; Lattice's lens carrier |
| `section` | the section the slide sits in (2026-12-11 §2.1) | n/a | S7 |

### 2.3 Tier 3: derived answers

Folds over tier 2, computed on request, for the whole deck or one lens (`doc.facts(lensId)`), memoized per revision:

| Derived fact | Fold |
|---|---|
| `components`, `uses(component)` | the set of slide and pane components |
| `slides`, `pages` | written slides; pages by `pages(lens, layout)` (2026-12-11 §6) |
| `words`, `notesWords` | sums |
| `has.closing`, `has.title`, `has.agenda` | any slide whose component is that one |
| `sections` | the section list (S7) |
| `media`, `fences`, `plugins` | unions |
| `styleTokens`, `cssModules` | the token union, then `neededModules` (§5) |
| `talkMinutes` | the narration estimate from words and `pace` (labeled an estimate, as the use-case layer's `estimate_talk_time`) |

A fold over a lens folds only the lens's members, in author order, with hidden slides out, the way every reader lens is cut
(2026-12-11 §3.2).

### 2.4 Tier 4: render-only answers

Some answers exist only after a render: measured pages under a structural split (`lib/engine/structural-split.js`), the
pages a pane split makes at a size, overflow, the exact CSS modules the rendered HTML matches, real talk time. Lente never
pretends to know them. Each has a source-side **estimate** (pages from `pages()`, modules from `style-markdown-scan`), and the
answer carries `estimate: true` until the host hands Lente a render's measurement (`pageOf`, 2026-12-11 §6). Then the answer is
the render's, marked with the render's revision.

### 2.5 Tomorrow's facts

| From | Facts it adds | Tier |
|---|---|---|
| E3, the runtime boundary (#3543) and the use-case layer (2026-11-17 §4) | what `read_outline` returns per slide (word count against the layout's budget, note and say length), `check_deck`'s finding counts, required vs advisory findings | 2, 3 |
| E4, fidelity (#3544) | the venue's scale, narration and Guide presence, motion, adaptive layout per size | 1, 2 |
| Compose (S13) | each slide's and pane's derived address | 2 |
| Narration | say-line words, voice, estimated seconds per slide | 2, 3 |
| Lenses v2 (S10) | select, layout, compose per lens; approval state | 3 |

Each arrives as an additive fact under the contract below. None needs a Lente change beyond its catalog row.

## 3. The contract that holds over time

The owner's bar: an older Lente reading a newer deck, and a newer Lente reading an older one, must both give right answers or
say plainly what they do not know.

1. **Names are permanent.** A fact's name is never renamed and never reused for another meaning. A retired name keeps
   answering, through an alias to its replacement, and the catalog marks it `retired: <version>`.
2. **Additive only.** A new fact, or a new field on a fact's value, needs no version bump. A change of **meaning** (a field
   that means something else, a unit that changes, a fact that goes away) bumps the catalog version. This is
   `slide-facts.mjs`'s rule, reused (#15): "`FACTS_VERSION` moves only when a field changes meaning or goes away; a new field is
   added without a bump."
3. **Generated, not hand-kept.** The catalog is built at `npm run build` from the registries (§3.3). A new front-matter key, a
   new `meta` field, a new component or a new plugin register is a new fact with no Lente code. The core knows only generic
   folds (union, sum, any, count, first); a fact names which fold it takes.
4. **Unknown keys pass through raw.** A front-matter key or record field this Lente's catalog does not know still appears in
   `deck.raw` and `slide.raw`, as written, so a newer deck read by an older Lente loses nothing.
5. **Three states.** Every answer is one of:
   - `{ value }`: known, here is the value;
   - `{ absent: true }`: known, and the deck does not have it;
   - `{ unknown: true, since: V }`: this Lente's catalog predates the fact (catalog version V added it). An older Lente asked
     for a newer fact says so; it never answers `false` or `0` for a question it cannot read.
6. **The cache key carries the catalog version.** A slide's facts are cached on `(fingerprint, catalogVersion)`, so a Lente
   upgrade never serves facts computed under another catalog.
7. **`lattice facts --json` is versioned.** Its output names `factsVersion` and `catalogVersion`. Every released version's
   output on a fixed set of decks is kept as a fixture (`test/fixtures/facts/<version>/`), and a later Lente must produce the
   same answers for every fact both versions know.

### 3.1 What a fact's catalog row holds

```ts
interface FactDef {
  name: string;                      // permanent: 'deck.size', 'slide.component', 'derived.components'
  tier: 'deck' | 'slide' | 'pane' | 'derived' | 'render';
  type: 'string' | 'number' | 'boolean' | 'list' | 'record';
  since: number;                     // the catalog version that added it
  retired?: number; alias?: string;  // a retired name answers through its alias
  source: string;                    // the registry row it was generated from: 'deck-settings:size', 'meta:title', …
  fold?: 'union' | 'sum' | 'any' | 'count' | 'first';   // derived facts only
  estimate?: true;                   // render facts: a source-side estimate until a render is handed in
}
```

### 3.2 Versioning with an older reader, worked

A deck written for catalog 3 sets `motion-style: drift` (a key catalog 3 added). Lente on catalog 2 reads it:

- `deck.raw['motion-style']` is `"drift"` (rule 4);
- `facts.get('deck.motion-style')` is `{ unknown: true, since: 3 }` (rule 5);
- every other fact is answered as catalog 2 defines it.

### 3.3 The registries it is generated from

| Registry | Gives | Where |
|---|---|---|
| The settings table | one deck fact per key, its kind, default and resolver | `lib/core/deck-settings.js` `DECK_SETTINGS`, `withPluginRegisters` |
| The `meta` manifest | one slide fact per record field (`title`, `lens`, `hide`, `focus`, …) | `lib/plugins/meta/meta.manifest.json` → `meta.generated.mjs` |
| The component catalog | component names, variants, roles, the modifiers each takes | `lib/components/**/*.manifest.json` → the stage catalog |
| The plugin registry | fences, inline kinds, typed triggers, registers, the assets each needs | `lib/plugins/*.generated.mjs` |
| The style manifest | module ids and their triggers, for `cssModules` | `dist/styles-min/manifest.json`, `tools/style-needs-lattice.js` |

## 4. Listeners

```ts
// On the host's one writer (2026-12-11 §2.2), never on the immutable Doc.
interface FactWatch {
  watch(facts: string[], o: { lens?: LensId }, cb: (moved: FactMove[], rev: string) => void): () => void;  // returns unwatch
}
type FactMove = { fact: string; lens?: LensId; before: Answer; after: Answer };
```

- **Where it lives.** The host keeps one `Doc` and advances it from one place (in the Studio, the source setter every edit
  passes through). The watch table lives beside that writer. The core stays pure: it computes facts; it never calls anyone.
- **What it computes.** After each `type()` or `apply()`, the host asks the new `Doc` for the watched facts only, for each
  watched lens. Slide facts come from the fingerprint cache, so an edit inside one slide recomputes that slide alone, then the
  folds that read it.
- **When it fires.** Only when a watched fact's answer differs from the last revision's (deep equality on the canonical JSON).
  A keystroke that changes no watched fact calls nothing.
- **Coalescing.** One call per watcher per revision, with every fact that moved. A burst of edits that land in one task (a
  paste, an op batch) is one revision. A host that wants fewer calls debounces in its callback; Lente does not guess a delay.
- **`Change` lists what moved.** The change record gains `facts: string[]`: the watched facts whose answer moved in this
  revision. Unwatched facts stay lazy and are never listed, so watching costs nothing for a fact nobody watches.
- **Hosts.** The Studio (a panel that shows "this deck needs the `chart` styles", a badge on a closing-slide check), the CLI's
  `lattice facts --watch deck.md` (a line per move, for scripts), and an MCP server's resource subscription (use-case layer §6).

## 5. The CSS bundle path

```
slide facts (tokens, per slide, cached)  ──fold per deck or lens──►  style tokens { c, a, t, i }
      ──neededModules(index, tokens)──►  module flags  ──manifest order──►  one sheet (on the fly) or a .css (download)
```

- **Reused, not rebuilt (#15).** `scanMarkdown` (`lib/core/style-markdown-scan.mjs`) already returns the token shape from a
  deck's source, and `neededModules` (`lib/core/style-needs-scan.mjs:57`) accepts it. A slide's `tokens` fact is
  `scanMarkdown` run on that slide; the deck's or lens's tokens are their union; the bundle is the modules in
  `dist/styles-min/manifest.json` order, so the cascade never changes (#26).
- **Per lens.** A lens's bundle folds only its members' tokens, so a "brief" lens without charts drops the chart modules.
- **On the fly and as a download.** The Studio asks `facts('derived.cssModules', { lens })` and loads those modules; the
  CLI writes them: `lattice css deck.md [--lens id] > deck.css`.

**The honest caveats, measured:**

- **It is a prediction.** The source scan cannot see what the engine's transforms add. In October it named a deck's modules
  exactly on 49% of decks (2026-12-01 §2); a module it misses is found by the rendered scan, which stays the correctness check,
  and a module it over-asks for costs bytes only. Slice F5 measures the facts path against the rendered scan on the whole corpus
  before anything relies on it.
- **The floor.** On 2026-12-01 the always-needed floor was 335 KB of a 1,213 KB sheet, two thirds of it three modules the
  scan matched on every deck (2026-12-01 §3.4). Slices 1 and 2 of that note re-keyed them. **Today the floor is 42 modules,
  106 KB of the 1,272 KB sheet** (`buildLatticeIndex()`, `tools/style-needs-lattice.js`, recomputed for this note at `0cf9ce4`).
  A per-deck bundle is that floor plus the deck's modules.
- **First visit is not where it pays.** That note's slice 3 measured a cut sheet on the Studio's first visit: the slide was
  clear 0.12 s sooner against a 0.30 s bar, and the first tap 0.59 s slower, so the runtime loader stays opt-in (2026-12-01 §7).
  The facts path does not change that. It pays where a deck leaves the Studio: a download, a shared HTML player (which already
  prunes per file, `lib/export/player-prune.js`), a published lens.

## 6. The bench

Measured on this container, Node 22, the gallery baseline deck (`test/integration/baseline-decks/gallery.md`) tiled to size,
a third of the slides tagged into a lens, the method of 2026-12-11 Appendix A. A scratch prototype (not committed) computed
these slide facts: component and modifiers, lens, hide, title, words, images, fences, notes. Three runs each.

The adapter reads a slide's records once, through the door's memoized `readRecord` (`lib/core/meta-door.mjs`). The second
block is the same prototype with four separate `readMetaField` calls instead, kept to show why.

| Operation, records read once through the door | 10 slides | 100 slides | 1,000 slides |
|---|---:|---:|---:|
| All facts, cold, p50 | 0.35–0.38 ms | 2.16–2.32 ms | 22.4–23.1 ms |
| One slide recomputed after an edit, p95 | 0.021–0.022 ms | 0.041–0.043 ms | 0.038–0.040 ms |
| Fold over the whole deck, p95 | 0.006–0.010 ms | 0.010–0.012 ms | 0.039–0.044 ms |
| Fold over one lens, p95 | 0.004–0.009 ms | 0.007–0.009 ms | 0.024–0.031 ms |
| Watch dispatch: fold, diff 4 facts, 20 watchers, p95 | 0.012–0.038 ms | 0.017–0.027 ms | 0.047–0.063 ms |

| The same, with four `readMetaField` calls per slide | 10 slides | 100 slides | 1,000 slides |
|---|---:|---:|---:|
| All facts, cold, p50 | 0.37–0.39 ms | 2.59–2.76 ms | 25.5–26.8 ms |
| One slide recomputed after an edit, p95 | 0.28–0.44 ms | 0.28–0.35 ms | 0.21–0.28 ms |

**Read:** the desk's quick numbers reproduce: all facts 2.4 and 22 ms then, 2.2 to 2.3 and 22.4 to 23.1 ms here; one slide
0.04 ms p95 then and now. Reading the record field by field costs ten times as much per slide (0.13 ms p50, 0.31 ms p95 for
four `readMetaField` calls, against 0.02 ms for every text scan together), because each call re-reads the slide's comments;
the door's `readRecord` is memoized on the comment text, which most edits leave alone (0.001 ms p50). Folds and dispatch stay
well under a tenth of a millisecond at 1,000 slides. The prototype's word counter is a plain regex, not the linter's; F2 uses
the linter's one counter and re-measures.

**The gates** (a new `lente-facts` group in `npm run bench`, HARD RULE #19; gate above the observed spread, #32, #34):

| Operation | Gate: 100 / 1,000 slides |
|---|---:|
| All facts, cold | ≤ 5 / ≤ 40 ms |
| One slide recomputed | ≤ 0.2 / ≤ 0.2 ms p95 |
| A fold, deck or lens | ≤ 0.1 / ≤ 0.2 ms p95 |
| A watch dispatch, 20 watchers | ≤ 0.1 / ≤ 0.2 ms p95 |
| `type()` with four watched facts | inside 2026-12-11 §7's gate (≤ 2 / ≤ 4.5 ms p95): a watched edit adds at most recompute + fold + dispatch, about 0.15 ms at 1,000 slides |

With no watcher, facts cost nothing on the typing path: they are computed only when asked.

## 7. The slices

Each slice is one commit, carries its proofs and bench numbers, and deletes what it replaces. They fit the two existing
sessions without a third (#25).

| # | Slice | Session, PR | Replaces | Proof |
|---|---|---|---|---|
| F1 | **The catalog generator and the contract**: `FactDef`, the build step from the registries, the three answer states, `catalogVersion` | B, a new PR after PR 3 | nothing (new) | a new settings key, `meta` field, component and plugin register each appear as a fact with no Lente code; an unknown key passes through raw; an older catalog answers `unknown since V` |
| F2 | **Slide and pane facts in the Lattice adapter** behind S1's hook, records read once through the door | B, same PR | the readers §1 marks as re-parsing | every §1 question answered from `doc.facts`, equal to today's reader on the corpus; one-slide recompute ≤ 0.2 ms p95 |
| F3 | **Derived folds per lens** | B, same PR | the duplicate counters §1 lists | slide count, words, components, `has.closing` equal on the corpus to today's answers; per-lens folds hold only members |
| F4 | **`watch()` on the host writer and `Change.facts`** | B, PR 5 (Fuoco follows Lente touches the same writer) | nothing (new) | fires only on a move; one call per revision; no work for an unwatched fact; `type()` gate held |
| F5 | **The CSS path**: `derived.cssModules`, `lattice css --lens` | A, PR 4 (beside `--lens`) | nothing (new) | exactness against the rendered scan on all 296 audit decks, reported; 0 misses after the rendered check; bytes per deck and per lens |
| F6 | **`lattice facts --json` and its fixtures** | A, PR 4 | nothing (new) | output versioned; released fixtures kept; a later build passes every fixture |

F1 to F3 need a PR the approved plan does not have (a 7th), and agents beyond the 12: one card checker. §8 asks.

## 8. Questions for the owner

| # | Question | Options | Recommendation |
|---|---|---|---|
| 1 | Approve this design? | A. Yes, build it as §7. B. Yes, but not before 1.0. C. Revise | **A**, after the slices already planned: none of it changes exported bytes, and S1's hook is already built |
| 2 | Where do F1 to F3 go? | A. A 7th PR on session B after PR 3, one more card checker (13 agents). B. Fold them into PR 5 (one bigger PR, no new agent) | **A**: PR 5 is already Fuoco's renames and the outliner glue; a facts PR reviews on its own |
| 3 | Does `lattice css` ship? | A. Yes, as a download only (CLI and the Studio's export). B. Also as the Studio's live loader. C. Not yet | **A**: §5's measurement says a live first-visit cut does not pay today; a download does |
| 4 | Keep released `facts --json` outputs as fixtures forever? | A. Yes, per released version. B. Only the last two versions | **A**: the fixture is what makes "an older reader" a test rather than a promise |

## Appendix A. The bench prototype

From the repository root, at `0cf9ce4`: save this as `.scratch/facts/bench.mjs` and run `node .scratch/facts/bench.mjs --door`
(drop `--door` for the field-by-field arm). Three runs per row of §6. It is a prototype of the slide facts, not the design: F2
replaces its regex scans with the model's tokens and the linter's word counter.

```js
// Scratch prototype of slide facts + folds + watch, to measure the note's §6 numbers. Not committed.
import { readFileSync } from 'node:fs';
import { frontMatterBlockOf, splitSlideChunks } from '../../lib/core/slide-boundaries.mjs';
import { readMetaField } from '../../lib/core/meta-edit.mjs';
import { readRecord, isRecordOpener } from '../../lib/core/meta-door.mjs';
const DOOR = process.argv.includes('--door');
const records = (c) => { const d = {}; for (let o = c.indexOf('<!--'); o >= 0; o = c.indexOf('<!--', o + 4)) { const e = c.indexOf('-->', o + 4); if (e < 0) break; const b = c.slice(o + 4, e); if (isRecordOpener(b)) Object.assign(d, readRecord(b)?.d); } return d; };
const headingText = (c) => { const m = c.replace(/<!--[\s\S]*?-->/g, '').match(/^ {0,3}#{1,6}[ \t]+(.+)$/m); return m ? m[1].trim() : null; };

const src = readFileSync((process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null) || 'test/integration/baseline-decks/gallery.md', 'utf8');
const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))];
const fp = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return `${h >>> 0}:${s.length}`; };

function slideFacts(chunk) {
  let cls, lens, hide, title;
  if (DOOR) { const d = records(chunk); cls = String(d.class || '').trim().split(/\s+/).filter(Boolean); lens = String(d.lens || ''); hide = 'hide' in d; title = headingText(chunk) || d.title || null; }
  else { cls = String(readMetaField(chunk, 'class').value || '').trim().split(/\s+/).filter(Boolean);
  lens = String(readMetaField(chunk, 'lens').value || '').trim();
  hide = readMetaField(chunk, 'hide').present;
  title = headingText(chunk) || String(readMetaField(chunk, 'title').value || '') || null; }
  const body = chunk.replace(/<!--[\s\S]*?-->/g, ' ');
  const fences = []; for (const m of body.matchAll(/^ {0,3}(?:```|~~~)\s*([\w-]+)?/gm)) if (m[1]) fences.push(m[1]);
  const images = (body.match(/!\[[^\]\n]*\]\([^)\n]*\)/g) || []).length;
  const words = (body.replace(/`[^`\n]*`/g, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  const notes = (chunk.match(/<!--\s*@(note|say|alt|handout)\{/g) || []).length;
  return { component: cls[0] || 'content', modifiers: cls.slice(1), title, words, images, fences, notes, hidden: hide, lens };
}

function fold(units, member = () => true) {
  const components = new Set(); let words = 0, slides = 0, closing = false, images = 0; const fences = new Set();
  for (const u of units) { if (u.f.hidden || !member(u)) continue; slides++; components.add(u.f.component); words += u.f.words; images += u.f.images; for (const x of u.f.fences) fences.add(x); if (u.f.component === 'closing') closing = true; }
  return { components: [...components].sort(), slides, words, images, closing, fences: [...fences].sort() };
}

for (const n of [10, 100, 1000]) {
  const fm = frontMatterBlockOf(src);
  const chunks = splitSlideChunks(src.slice(fm.length)).chunks.map((c) => c.trim()).filter(Boolean);
  const slides = Array.from({ length: n }, (_, i) => (i % 3 === 0 ? '<!-- @meta{lens=brief} -->\n' : '') + chunks[i % chunks.length]);
  const cold = [];
  let units;
  for (let r = 0; r < 7; r++) { const t = performance.now(); units = slides.map((c) => ({ c, k: fp(c), f: slideFacts(c) })); cold.push(performance.now() - t); }
  // one-slide recompute: edit the middle slide 200 times; reuse every other unit by fingerprint
  const one = []; const cache = new Map(units.map((u) => [u.k, u.f]));
  for (let k = 0; k < 200; k++) {
    const i = n >> 1; const c = `${slides[i]}x`; slides[i] = c;
    const t = performance.now(); const key = fp(c); let f = cache.get(key); if (!f) { f = slideFacts(c); cache.set(key, f); } units[i] = { c, k: key, f }; one.push(performance.now() - t);
  }
  const foldAll = [], foldLens = [];
  for (let k = 0; k < 200; k++) { let t = performance.now(); fold(units); foldAll.push(performance.now() - t); t = performance.now(); fold(units, (u) => u.f.lens.includes('brief')); foldLens.push(performance.now() - t); }
  // watch dispatch: 20 watchers over 4 facts; per revision compare the folded values of only the watched facts
  const watched = ['components', 'slides', 'words', 'closing']; const watchers = Array.from({ length: 20 }, (_, j) => ({ facts: [watched[j % 4]], fired: 0 }));
  let prev = fold(units); const disp = [];
  for (let k = 0; k < 200; k++) {
    const i = (k * 7) % n; const c = `${slides[i]} y`; slides[i] = c; units[i] = { c, k: fp(c), f: slideFacts(c) };
    const t = performance.now(); const next = fold(units); const moved = watched.filter((f) => JSON.stringify(prev[f]) !== JSON.stringify(next[f]));
    for (const w of watchers) if (w.facts.some((f) => moved.includes(f))) w.fired++; prev = next; disp.push(performance.now() - t);
  }
  console.log(JSON.stringify({ n, coldAllFacts_p50: +pct(cold, 0.5).toFixed(2), oneSlide_p95: +pct(one, 0.95).toFixed(3), foldAll_p95: +pct(foldAll, 0.95).toFixed(3), foldLens_p95: +pct(foldLens, 0.95).toFixed(3), watchDispatch_p95: +pct(disp, 0.95).toFixed(3), fired: watchers.reduce((a, w) => a + w.fired, 0) }));
}
```
