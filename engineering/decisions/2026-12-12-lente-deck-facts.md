---
status: in-progress
summary: >
  Lente answers every question about a deck, today's and tomorrow's, from one place. Facts come in four tiers (deck, slide
  and pane, derived, render-only). A slide's facts split into its own (cached on its text) and its resolved ones (cached on
  its text plus what other slides and the front matter pass in), so a carried class never goes stale. About 15 facts are
  hand-named with a lockfile, `deck.setting(key)` answers any registry key, and effective values come only through the
  engine's resolvers. A contract keeps it readable over time: names are never renamed or reused, every answer is a value,
  absent, unrecognized, or unknown to this catalog, records keep their raw text, and a reader can pin a version. One host
  API in `lib/core/deck-facts.mjs` gets facts and watches them, with stated listener semantics. The exact CSS for a deck or a
  lens is the existing per-file prune of its render; a source prediction stays a labeled estimate that fails closed.
  Measured: all facts of a 1,000-slide deck in about 23 ms cold, one slide recomputed in about 0.04 ms, a fold or a watch
  dispatch under 0.07 ms p95; `cssModules` costs 68 ms at 1,000 slides and so is never computed on the typing path. Six build
  slices in one PR on session B, each naming what it deletes; five reader disagreements go to the owner first. Revised
  after the adversarial trio (#4073 comment 7644501519).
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
which layouts it uses, whether layout `xyz` is used, its size, color mode, title, slide count, word count, whether it
has a closing slide. The flagship use: build or download the CSS for exactly the layouts a deck, or one lens of it, uses.
It "needs to withstand the test of time", including an older Lente reading a newer deck. Then: "does lente have the ability
to register listeners for specific facts? we want people to get notified and react to change."

**Docs only.** This note builds nothing. **Approved by the owner on 2026-12-12** (§8): it is built as PR 7 on session B,
after S8, once this note merges. Plan: the revised
`lente-build` plan, approved 2026-12-12 (#4063, comment 7643347200), slice S6f.

**Revised after the adversarial trio** the owner asked for (#4073, comment 7644501519, graded MEDIUM at `c83bba1`). Every one
of its eleven items is answered here; §9 maps each to the section that answers it.

**What it builds on.** Spine slice 1 (Lente A's PR #4077) gives the `Doc` a lazy, generic facts hook. After the trio it was
fixed to see what other units and the front matter pass in. Quoted exactly from `docs/src/lib/lente/doc.ts` at `b9a91b7`:

```ts
export interface DocRules {
	tags: LensTagCarrier;
	inputs?(i: number, unitText: (j: number) => string): string;
	facts?(unitText: string, from: { context: string; inputs: string }): Readonly<Record<string, unknown>>;
	deckFacts?(context: string): Readonly<Record<string, unknown>>;
}
export interface Change {
	readonly revision: string;
	readonly base: string;
	readonly slides: { readonly added: SlideId[]; readonly removed: SlideId[]; readonly moved: SlideId[]; readonly edited: SlideId[] };
	readonly sections: { readonly changed: boolean };
	readonly context: { readonly changed: boolean };
	// … lenses, land
}
// Doc
facts(lensId?: LensId): { deck: Readonly<Record<string, unknown>>; units: { id: SlideId; facts: Readonly<Record<string, unknown>> }[] };
```

How the design's names map onto it, and what the Doc does with each (`doc.ts:432-464` at `b9a91b7`):

| This note says | The hook | The Doc |
|---|---|---|
| `inputs(u)`: what other units pass into slide `u` (a carried class) | `rules.inputs?(i, unitText)` | hashed into the unit's memo key |
| `context(text)`: the deck-wide inputs | `from.context`, the front matter's text | hashed (first 16 hex of SHA-256) into every key |
| own and resolved slide facts (§2.2) | `rules.facts?(unitText, { context, inputs })` | memo key `fingerprint|ctxHash[|inputsHash]` |
| deck facts (§2.1) | `rules.deckFacts?(context)` | cached as `deck|ctxHash` |
| the front-matter signal (§4.1) | `Change.context.changed` | true when the front matter's text differs |

The memo is cleared when it grows past `2 × units + 64` entries. Two consequences for the build: the hook's single `facts`
callback returns both parts, so F2 splits own from resolved inside the adapter (own read once per fingerprint, resolved per
key); and `context` is the whole front matter, `lenses:` included, so an edit to the lens registry recomputes every slide's
facts once. That costs about 23 ms cold at 1,000 slides (§6), off the typing path; F2 measures it.

## The answer in eight lines

1. **Yes.** Every question in today's code (§1: 159 census rows) is a fact of the deck, of one slide or pane, or a fold of
   those per lens, and Lente can answer all of them from the `Doc` it already holds, with no second parse.
2. **Four tiers** (§2): deck facts from `context()`; slide and pane facts, split into **own** (the unit's text) and
   **resolved** (its text plus `inputs(u)` and the context); derived folds, with `shown` and `written` counts; render-only
   answers, labeled estimates until a render exists.
3. **A small named catalog** (§2.1, §3.3): about 15 hand-named facts with fixed meanings and a lockfile, plus
   `deck.setting(key)` for any key the registries know. Effective values only through the engine's resolvers.
4. **The contract** (§3): names are never renamed or reused; a change of meaning is a new name; every answer is `value`,
   `absent`, `unrecognized` or `unknown`; records keep their raw text; a reader can pin a catalog version.
5. **One host API** (§4) in `lib/core/deck-facts.mjs`: `facts.get`, `facts.setting`, `facts.watch`. The immutable core gains
   only `inputs` and `context`; `Change` gains only `context.changed`.
6. **CSS** (§5): exact where a deck leaves the Studio (render, then the existing `player-prune`); a source prediction only as
   a labeled estimate for a live loader, which fails closed.
7. **Fast** (§6, measured): all facts of a 1,000-slide deck in about 23 ms cold; one slide in about 0.04 ms; a fold or a
   dispatch under 0.07 ms p95. `cssModules` is 68 ms at 1,000 slides, so it is computed on request, never while typing.
8. **Six slices in one PR** (§7), each naming the functions it deletes, with #34 proofs; five reader disagreements go to the
   owner before the slice that would settle them (§8).

## 1. The census: what code asks of a deck today

A read-only census of `main` at `0cf9ce4` (2026-12-12), walked the way the spine census was (2026-11-28 §0): every place in
`lib/`, `docs/src` (tests and generated bundles left out) and the deck-reading `tools/` that works out a fact about a deck
from its text: 159 table rows naming about 270 functions, grouped by the question they answer. Line numbers are from the files as opened; "approx"
marks the few that are not exact. The per-slide rules inside `lib/authoring/lint-core.js` (12,800 lines) are left out except
where they read the front matter or the whole deck.

**How** codes: **FMF** the shared front-matter fence (`lib/core/front-matter-fence.mjs`); **FMK** the shared key reader
(`front-matter-key.js`, `front-matter-keys.mjs`); **SDM** the Segno deck model behind an LRU memo (`deck-model.mjs`,
`slideBoundaryModel`); **MS** `meta-scan.mjs` `scanMetaSource`; **MD-IT** a fresh markdown-it parse; **RX** the reader's own
regex or line scan; **DOM** rendered HTML or the DOM.

### 1.1 What the census found

- **Every question the owner named is asked today, most of them several times.** Where the front matter ends: one canonical
  fence, about 40 regex copies outside `lint-core.js` and about 50 more inside it (one per front-matter rule). Splitting into
  slides: 8 readers (9 with a copy), with 3 different rules for an empty slide. Slide count:
  10. Layout per slide: about 10. `size:`: 7, two of them both named `deckSizeOf`. Theme: at least 9. Color mode: at least 8 (the tables list the main ones). Title: 4
  deck-title readers, and the two in `lattice.js` disagree about hidden slides, plus 6 "first heading" heuristics. Word count:
  4 source tokenizers and 1 DOM reader. Sections: 4 source readers and 3 DOM readers, which disagree on `divider light`.
  Hidden: 3 source spellings and 1 DOM reader. Asset references: 5. CSS modules: 4.
- **Some re-read the whole deck on every call.** `scanMetaSource` has no memo of its own, and everything built on it without
  one (`slideClassDirectives` in `class-directive-scan.mjs`, `classEntries`, `slideClassValue`, `slidesStep`) re-walks every
  comment; the Studio reaches it from `reviewText`, the scorecard, `usedLayouts` and `unknownLayouts` (twice, at
  `StudioShell.tsx:2469` and `:2470`). `slideSourceHidden` runs a markdown-it parse per call on any slide whose text contains `hide`. `agenda-autofill`
  `readDeck` and `pluginFences` each parse the whole body per call. `deckWebImages` and `galleryRemoteRefs` render the whole
  deck to answer one question. `deck-ops` `read`, `slideCount`, `renderedCount` and `isHiddenAt` rebuild the deck index per call (`isHiddenAt` unless
  handed one); the boundary model under it is memoized.
- **A shared base exists and is memoized**: `slideBoundaries` (LRU), `splitSlideChunks`, lint-core's `metaScan`, `readMetaField`
  (LRU), `studio-store.slideCount` (64 entries). The facts catalog sits on that base, so the readers above can become reads of
  one cached answer (F2, F3).
- **Declared vs effective is already a distinction in code**, spelled several ways: `ownFrontMatterValue` / `frontMatterValue`
  (`lib/core/front-matter-key.js:267`, `:279`), `ownValue` / `registerValue` (`docs/src/components/studio/theme-register.ts:143`,
  `:159`), `ownThemeName` / `deckThemeName` (`docs/src/lib/deck-theme.ts:57`, `:52`). Tier 1 names it once.

### 1.2 The readers

#### The shared parse layer
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/core/deck-model.mjs:70 | deckModel | block structure of the whole deck | whole deck | SDM | meta-record.mjs:107/313, meta-migrate.mjs:119, squadra/lattice-deck.js:75 | docs/src/lib/segno-languages/deck.ts:517 |
| lib/core/deck-model.mjs:79 | bodyModel | the same, front matter removed | body | SDM | slide-boundaries, meta-scan hasMarker | — |
| lib/core/deck-model.mjs:107 | deriveFromNearest | the model from the nearest memo entry, one slide re-read | deck + memo | SDM, incremental | deck-outline | — |
| lib/core/slide-boundaries.mjs:226 | slideBoundaries | separator lines, leading empty chunk | body | SDM, LRU | chunkBoundaryLines:451, mastro-edits.js:125, golden-bless:88 | parseSlideBoundaries:307 (no memo) |
| lib/core/meta-scan.mjs:144 | scanMetaSource | every record per slide and the winning value per key | whole deck | MS, **no memo** | class-directive-scan, class-entries, meta-edit, export-options, lint-core:177 | lint-core metaScan (memoized wrapper) |
| lib/core/meta-scan.mjs:27 | hasMarker | does this slide carry marker X | one slide | substring, then bodyModel | lint-core:6076/6398/6443/6736 | lib/forms/tile/pagination/pagination.transform.js:108 (DOM) |
| lib/authoring/lint-core.js:175 | metaScan | the same scan, cached per source | whole deck | MS, one-entry memo | ~20 lint rules | — |
| lib/authoring/squadra/lattice-deck.js:75 | (memo) | the deck model for Squadra | whole deck | SDM, one-entry memo | Squadra rules | — |
| lib/core/meta-edit.mjs:47 | readMetaField | one slide's record field | one slide | record reader, LRU | lens-carrier, present-sections | readSettingEntries, readDirectiveComment |

#### Where the front matter ends
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/core/front-matter-fence.mjs:117 | frontMatterFence | where the front matter starts and ends (LF, CRLF, CR) | whole deck | the canonical char scan | deck-plugins:57, frontMatterBlockOf, engine parseFrontMatter, fit-grace:61 | about 40 regex copies outside lint-core (e.g. marp-bundle.js:421, squadra/bridge.js:31, remote-ref.js:117, lattice.js:1662), about 50 inside it |
| lib/core/slide-boundaries.mjs:107 | frontMatterBlockOf | the front-matter text | whole deck | FMF | chunkBoundaryLines, meta-scan, rehearsal, golden-bless | — |
| docs/src/lib/front-matter.ts:52/61/67 | frontMatterBlock / innerFrontMatter / stripFrontMatter | block, body of the block, deck body | whole deck | RX (fmExec:38) | StudioShell:2257, deck-ops, coach, deck-empty, motion-sheet | FMF |
| lib/authoring/review-core.js:72 | firstSlideIndex | are the first two chunks front matter | whole deck | RX | reviewText | lint-core fmChunks:3427; scorecard:252 (looser) |
| lib/authoring/lint-core.js:3427 | fmChunks | the same | whole deck | RX | most lint rules | review-core:72, mastro-edits |
| lib/core/resolve-motion.mjs:34 | frontMatterBody | the block's body | whole deck | RX | deckMotionScalars | resolve-narration:37, deck-theme.ts:42, resolve-color-mode:222, glossary-auto:40, resolve-pace:107, lint-core:10126 and :12573 |
| docs/src/lib/deck-empty.ts:13 | isBlankDeck | nothing after the front matter | whole deck | stripFrontMatter | Compose, Preview, Present | coach hasContent:50 |

#### The authored slides
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/core/slide-boundaries.mjs:364 | splitSlideChunks | each slide's text | body | SDM + chunk memo | splitTopLevel, rehearsal, share-export:223, lattice.js:3537 | — |
| lib/core/slide-boundaries.mjs:440 | chunkBoundaryLines | chunk boundary lines | whole deck | FMF + slideBoundaries | meta-scan, slide-split separatorLines | — |
| lib/authoring/slide-split.js:64 | splitTopLevel | `['', yaml, ...slides]` | whole deck | RX + splitSlideChunks | review-core, scorecard, lint-core, fit-grace:49 | **a copy** (same logic and regex) docs/src/components/studio/ai/mastro-edits.js:78 |
| docs/src/lib/deck-lint.ts:46 | splitSlides | trimmed slides, blank first chunk dropped | body | kernel separators | coach:143, motion-sheet, library-deck-ref:234 | splitSlideChunks (another leading-empty rule) |
| docs/src/lib/deck-outline/deck-outline.ts:287 | buildDeckIndex | written slides and heading-split parts | whole deck | slideBoundaryModel; MD-IT per chunk only under `split: headings` | deck-ops, studio-store, the focus hub | updateDeckIndex:349 (incremental) |
| docs/src/components/studio/deck-ops.ts:38 | read | slots and separators | whole deck | buildDeckIndex | every deck op | — |
| docs/src/components/studio/present/rehearsal.js:68 | parseSlides | non-empty slides | whole deck | splitSlideChunks, empties dropped | rehearsal | splitSlides keeps them |
| docs/src/components/studio/mastro-agent.ts:136 | deckSlides | slides 1..n | whole deck | splitTopLevel | deckBrief:352 | — |

#### Slide count: written slides and rendered pages
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| docs/src/components/studio/deck-ops.ts:340 | slideCount | written slides | whole deck | a full buildDeckIndex | Studio ops | mastro-edits:339, coach:145 |
| docs/src/components/studio/deck-ops.ts:258 | renderedCount | pages, heading splits included | whole deck | buildDeckIndex | Studio | studio-store:267 |
| docs/src/components/studio/studio-store.ts:267 | slideCount | the PDF's count | whole deck | buildDeckIndex, 64-entry memo | deck chips | deck-ops renderedCount |
| docs/src/components/studio/ai/mastro-edits.js:339 | slideCount | written slides | whole deck | splitTopLevel − fmChunks | mastro-agent | deck-ops:340 |
| docs/src/components/studio/coach/coach-core.ts:145 | countSlides | slides, for pacing | whole deck | splitSlides | pacing:179 | the three above |
| lib/authoring/scorecard.js:245 | parseDeckShape | non-empty slides | whole deck | splitTopLevel + a looser fence regex | scoreDeck:490 | review-core:212 |
| lib/authoring/review-core.js:212 | reviewText | the same | whole deck | splitTopLevel | lint-deck, Coach | scorecard:245 |
| tools/golden-bless.mjs:86 | slideCount | separators + 1 | whole deck | slideBoundaries | pageAndSlideCounts | — |
| docs/src/components/studio/PresentOverlay.tsx:212 | presentedStart | slides shown, hidden left out | slide list | slideSourceHidden twice per slide | Present | — |
| lib/core/glossary-auto.mjs:213 | autoGlossarySections | pages `glossary: auto` adds | whole deck | appendAutoGlossary | lattice.js:7570 | — |
| lattice.js:2683 | engineSlides | rendered sections | rendered HTML | DOM | export | — |

#### Layouts, per slide and per deck
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/core/class-directive-scan.mjs:109 | slideClassDirectives | the class in force on each slide | whole deck | MS, **no memo** | review-core:236, scorecard:247, deck-lint, fit-grace:75 | lint-core:188 (memoized copy) |
| lib/authoring/lint-core.js:188 | slideClassDirectives | the same, plus `spot` | whole deck | MS via metaScan | lint rules, deckViewFor, classSlides | class-directive-scan:109 |
| lib/core/class-directive-scan.mjs:87/128 | metaAt / classDirectiveAt | the class above the caret | lines 1..n | MS | editor | — |
| lib/core/class-entries.mjs:27 | classEntries | every class and its slide | whole deck | MS | coach setsClass:43, style-needs-audit:93 | — |
| lib/core/class-entries.mjs:48 | slideClassValue | one slide's class | one slide | MS | rehearsal:74, mastro-agent:157, chart-authoring-census:128 | lente commentClassReader |
| docs/src/lib/deck-lint.ts:121 | usedLayouts | layout names written | whole deck | slideClassDirectives | StudioShell:2014, :2466 | deckClassTokens |
| docs/src/lib/deck-lint.ts:134 | unknownLayouts | names not known | whole deck | usedLayouts | StudioShell:2469 **and** :2470 | — |
| docs/src/lib/deck-lint.ts:157 | slideClass | one slide's chip label | one slide | slideClassDirectives + paneMarkerLines | rail, map | slideClasses:217 |
| docs/src/lib/deck-lint.ts:217 | slideClasses | per-slide labels | slide texts | per-text cache | SlideRail, Map | — |
| lib/core/deck-plugins.mjs:165 | deckClassTokens | every class token anywhere | whole deck | RX + readRecord | host-grammar:96, package-render | motion-sheet.ts:202 (**same name**, front matter only) |
| lib/cli/package-render.js:20 | embedInstalledLayouts | installed layouts the deck uses | whole deck | referencedLayouts | `.lattice` writer | StudioShell:2011 |
| lib/cli/package-render.js:37 | usedFinishNames | saved finishes used | whole deck | readFrontMatterFinish + deckClassTokens | `.lattice` writer | — |
| docs/src/components/studio/StudioShell.tsx:2011 | usedLocalLayouts | local layouts used, panes included | whole deck | usedLayouts + paneMarkerLayouts | usedLocalCss, deckPackages:4920 | package-render:20 |
| docs/src/lib/lente/suggest.ts:21 | commentClassReader | a slide's class from an old `_class:` comment | one slide | RX (a removed syntax) | suggestMembership default | slideClassValue |
| docs/src/components/studio/coach/coach-core.ts:43 | setsClass | does a class start with X | whole deck | classEntries | theAsk, structureCheck, hasContent | — |
| lib/authoring/lint-core.js:7930 | classSlides | slides of one chart class | whole deck | slideClassDirectives | chart rules | — |
| lib/authoring/lint-core.js:5482 | deckViewFor | the deck view a plugin's lint reads | whole deck | splitTopLevel + slideClassDirectives | findPluginLint:5511 | — |
| lib/cli/fit-grace.js:75/81/88 | classInForce / slideClasses / hasSpotClass | a slide's class; spot or carried | one slide | slideClassDirectives + readRecord | fit-grace | — |
| lib/core/slide-facts.mjs:456 | slideFacts | classes, directives, title, blocks, text for a code package | rendered section | DOM (own tag scanner) | code-door-core.mjs:101 | — |

#### The deck-wide `class:`
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/core/deck-class-register.js:161 | deckClassTokensFromFrontMatter | front-matter class tokens | front matter | FMK | engine plugins.js:1132, panes.js:494, picture-placement.js:47 | the five below |
| docs/src/components/studio/motion-sheet.ts:202 | deckClassTokens | the same | whole deck | getFrontMatter | readTargets:218 | above |
| docs/src/components/studio/slide-provenance.ts:40 | deckDefaults | class, finish, drawing | whole deck | getFrontMatter + registerValue | SlideContext | — |
| lib/core/legend.js:274 | (inline) | deck class | front matter | FMK | legend | — |
| tools/chart-authoring-census.mjs:125 | deckClass | front-matter class | whole deck | RX, **first** match | census | last match everywhere else |
| tools/style-needs-audit.mjs:95 | markdownTokens (part) | the same | whole deck | RX, first match | audit | — |

#### Plugins needed and admitted
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/core/deck-plugins.mjs:141 | deckPluginList | the `plugins:` list | whole deck | FMF + span scan | host-grammar:90, lint-core:5007/5015/9847/9882, lattice.js:2117, a dozen Studio panels | — |
| lib/plugins/host-grammar.mjs:70 | admitPlugins | which plugins load; unknown and external ones | whole deck | deckPluginList + deckClassTokens + usesPlugin | engine admit:440, playground, host-bake:236, lattice.js:1303, export-marp:448 | — |
| lib/plugins/host-grammar.mjs:210 | usesPlugin | does the deck write this plugin's syntax | whole deck | each plugin's `detect` + RX | admitPlugins:114, host-bake:244 | docs/src/lib/code-packages/door.ts:276 |
| lib/plugins/*/*.syntax.mjs (checks, code, image, pills, icons, avatars, sparks, video) | detect | per-plugin usage probe | whole deck | RX / indexOf | usesPlugin | — |
| docs/src/lib/plugin-admission.ts:33 | deckPluginsOff | plugins off for this deck | whole deck | the playground's admitPlugins | followDeckAdmission | editor-diagnostics:24 |
| lib/authoring/lint-core.js:9878 / 9844 / 5005 | findUnknownPlugins / findPluginFenceAttributes / findUnknownInlineKinds | unknown plugins, bad attributes | whole deck | deckPluginList | lint | — |

#### CSS modules a deck needs
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/core/style-needs-scan.mjs:57 | neededModules | which modules could change this document | token sets (+ DOM) | index match + querySelector | style-loader:118, :300; style-needs-audit:192, style-predict-eval:63, style-needs-lattice:198 | — |
| lib/core/style-needs-scan.mjs:23 | scanDocument | the tokens a rendered document carries | DOM | DOM walk | style-loader ensureFor:288 | — |
| lib/core/style-markdown-scan.mjs:35 | scanMarkdown | a guess at those tokens from the source | whole deck | RX + readRecord | style-loader guessFromSource | warm, markdownTokens |
| docs/src/lib/style-loader.ts:114 / 281 / 319 | guessFromSource / ensureFor / warm | modules before render; after render; to prefetch | deck / HTML | scanMarkdown / DOM / RX | playground, Studio | three readers of one question |
| tools/style-needs-audit.mjs:90 | markdownTokens | class tokens the deck sets | whole deck | classEntries + RX | audit | scanMarkdown |
| lattice.js:3309 | usesMath | is the KaTeX sheet needed | rendered slides | DOM | export CSS | math.syntax sourceHasMath |
| lattice.js:2851/2855 | DECK_PANE_CLASSES / DECK_HAS_PANES | which pane CSS to inline | rendered HTML | DOM | widenDeckCss | — |
| lib/export/player-core.mjs:3758–3861 | hasScene / hasChart / hasCollage / … | which player features and CSS to ship | rendered HTML + deck | DOM regex | HTML player | — |

#### Size, format and family
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/authoring/lint-core.js:717 / 743 | deckSizeName / deckFamily | `size:`; wide, square, tall or strip | whole deck | RX + sizeFor | capacity rules | the five below, and a hand mirror in docs/src/pages/studio.astro |
| lib/core/screen-canvas.mjs:46 | deckSizeOf | `size:` | whole deck | RX | slide-size.ts:44, the live renderer | images-override.js:47 (**same name**) |
| docs/src/components/studio/slide-size.ts:49 | deckRatio | aspect ratio | whole deck | deckSizeOf | status strip | — |
| docs/src/components/studio/export/images-override.js:47 | deckSizeOf | `size:` | whole deck | RX + FMK | export canvas | screen-canvas:46 |
| lattice.js:1255/1268, :1759/1778 | exportCanvas; explicitSize | the export canvas; an unknown `size:` | whole deck | RX, twice in one file | export | — |
| lib/core/glossary-auto.mjs:158 | isWideDeck | is the slide wide | whole deck | RX + its own list | glossaryPages | deckFamily |

#### Color mode, palette, palette and theme
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/core/resolve-color-mode.js:84 / 149 / 227 | deckColorModeValue / colorModeClassFromSource / deckPrintBand | effective mode; its class; the print band | front matter | FMK | player-core:3748, print | deck-theme:100, deck-config:180 |
| docs/src/lib/deck-theme.ts:100 | deckColorMode | effective mode, a mirror | whole deck | RX | ShareSheet:311 | resolve-color-mode:84 |
| docs/src/playground/deck-config.js:180 | readFrontMatter | the form view's values | whole deck | its own split | DeckSetupSheet | deck-theme, deck-preset |
| lib/authoring/lint-core.js:10288 | findUnknownColorMode | the **declared** mode | whole deck | RX (a parity test pins it to the resolver) | lint | — |
| lib/core/resolve-palette.js:32 | readFrontMatterTheme | effective palette | whole deck | RX + FMK | resolvePalette:85 | six readers |
| lib/engine/directives.js:61; lib/engine/index.js:80 | parseFrontMatter; deckDirectives | every directive; palette from the theme | whole deck | FMF + frontMatterKeys | engine, lattice.js:2327/3530 | docs getFrontMatter |
| docs/src/lib/deck-theme.ts:52 / 57 | deckThemeName / ownThemeName | effective / **declared** palette | whole deck | RX | Studio | resolve-palette |
| tools/export-marp.js:148 | readTheme | palette | whole deck | RX + FMK | export-marp | — |
| docs/src/components/studio/theme-register.ts:143 / 159 / 119 / 69 | ownValue / registerValue / deckScalar / presetOf | declared vs effective of any register; the theme | whole deck | span + scalar rule + theme table | deck panel, typography | front-matter-key |
| lib/core/resolve-theme.js:73 | readFrontMatterPreset | `preset:` | whole deck | RX | themes | presetOf |

#### Front-matter keys in general, and the other registers
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/core/front-matter-key.js:267 / 279 / 326 / 360 / 390 | ownFrontMatterValue / frontMatterValue / topLevelRegisterValue / topLevelFrontMatterValue / frontMatterName | declared, effective, top-level, bare name | front matter | FMK | lib, lattice.js | docs getFrontMatter |
| lib/core/front-matter-keys.mjs:490 | frontMatterKeys | the key lines | front matter | PEG grammar | parseFrontMatter | — |
| lib/core/front-matter-line.mjs:11; glossary-auto.mjs:49 | frontMatterLine; readFrontMatterScalar | one key's line; a flat scalar (mirrors) | front matter | RX | resolve-pace, glossary, venue | front-matter-key |
| docs/src/lib/front-matter.ts:166 / 196 / 229 | getFrontMatter / getFrontMatterName / frontMatterKeySpan | raw value, name, span | whole deck | its own parser | most Studio panels | front-matter-key (CJS, not importable there) |
| lib/authoring/front-matter-scans.js:68; lint-core.js:9196 / 11425 | lastFrontMatterMatch; engineFrontMatterKey / findUnknownSettingKeys | a key, last wins; keys written, repeated, unknown | front matter | RX | lint | — |
| lib/core/resolve-venue.js:191; lint-core.js:1874; docs/src/components/studio/venue.ts:69 | readFrontMatterVenue; venueClassFromFrontMatter; deckVenue | `venue:` | deck | RX / FMK | three hosts | each other |
| docs/src/components/studio/typography.ts:29 | deckTypography | the type set | deck | registerValue | panel | — |
| lib/core/resolve-split.mjs:52 / 74; lint-core.js:7498 | readFrontMatterSplit / resolveSplitMode; splitsOnHeadings | split mode | deck | RX (lint: any `split: rule` line wins, not the last) | buildDeckIndex, engine; lint | each other |
| lib/core/resolve-motion.mjs:46 / 94 / 109; motion-sheet.ts:189 | deckMotionScalars / deckPlaysMotion / sourceHasSlideOptIn; deckMotionOf | motion keys; plays; a slide opts in | deck | RX | export, Studio | each other |
| docs/src/components/studio/export/images-override.js:38; deck-export.js:2331/2337; lattice.js:2402/2406 | deckPolicyOf; deckFontSetting / deckImageSetting; IMAGE_SETTING / FONT_SETTING | image and font policy | deck | RX + FMK | Studio export; CLI export | four readers, plus lint:11508/11528 |
| lattice.js:1261 | (lfm block) | an LFM version the CLI reads | deck | FMK + readLfmVersion | CLI refusal | lfm-version.js:59, lint findLfmVersion |
| docs/src/components/studio/export-options.ts:48 / 54 | slidesStep / deckSteps | does any slide step | deck | MS | ImageSetOptionsPanel:101 | — |
| docs/src/playground/debug-overlay.js:68 | deckDebugOn | debug on | deck | RX | overlay | — |
| docs/src/lib/front-matter.ts:519 | parseFinishOverride | the finish-override map | deck | its own parser | StudioShell:3231 | — |
| lib/core/resolve-agenda.js:46 | agendaSettings | `agenda:` | front matter | FMK | agenda-autofill | — |
| tools/census-pagination-marks.mjs:97 (approx) | population | pagination on | file | RX over the whole file | census | lib/runtime/index.js:2542 |
| lib/core/resolve-narration.mjs:279; lattice.js:3531; docs/src/components/studio/studio-language.ts:89 | frontMatterLang; deckLang; deckOutputLang | `lang:` (`ai-lang` first in the Studio) | deck | RX / FMK | share-export, Present, mastro-agent; export | each other |
| lib/core/resolve-pace.mjs:106 / 83; lint-core.js:10085 | paceLine / frontMatterPace; findUnknownPace | `pace:` | deck | RX (a parity test pins the two) | narration, Present; lint | each other |

#### Title
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| docs/src/components/studio/studio-store.ts:166 / 185 | resolveTitle / titleFromSource | `title:`, else the first heading | deck | span + scanFirstHeading:94 | StudioShell:2563 | the rows below |
| lattice.js:3540 | deckTitle | `title:`, else the first h1–h3 of the first **shown** slide | deck | parseFrontMatter + RX | `<title>`, PDF, manifest | lattice.js:2328 |
| lattice.js:2328 | (`.lattice` title) | `title:`, else the first h1–h3 of the whole deck, hidden slides counted | deck | parseFrontMatter + RX | `.lattice` writer | **disagrees with :3540** |
| docs/src/playground/galleries.mjs:178 | deckTitle | `title:`, else the first `# ` | deck | RX | gallery index | — |
| docs/src/lib/deck-lint.ts:239 | slideTitle | a slide's first heading | one slide | RX | Read stop, mastro-agent | present-sections:33, rehearsal:84, motion-sheet:122, review-core:78 (`##` only), review-core:178 |

#### Words, pacing and timing
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/authoring/review-core.js:135 / 163 | proseWordCount / wordCount | words on a slide | one slide | RX | reviewText | mastro-agent.ts:147 (Unicode), rehearsal.js:77 (a third rule), prose-budgets.js:91/122, drill-down.js:164 (DOM) |
| lib/authoring/review-core.js:189 | pacingVerdict | seconds per slide | count + minutes | arithmetic | coach:179, scorecard | — |
| docs/src/components/studio/coach/coach-core.ts:179 | pacing | is the pace right | deck | countSlides + pacingVerdict | Coach | scorecard:448 |
| docs/src/components/studio/mastro-agent.ts:352 | deckBrief | slides, words, over-budget slides, outline | deck | deckSlides + slideWords + slideClass + slideTitle | chat prompt | — |

#### Structure: title, closing, agenda, ask, dividers, sections
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| docs/src/components/studio/coach/coach-core.ts:187 / 171 / 50 | structureCheck / theAsk / hasContent | a cover (the `title` layout), an ask, a closing slide; any classed slide | deck | classEntries + RX | Coach | review-core |
| lib/authoring/review-core.js:212 | reviewText (hasAsk, hasAgenda) | an ask, an agenda | deck | splitTopLevel + slideClassDirectives | lint-deck, Coach | scorecard |
| lib/authoring/scorecard.js:245 | parseDeckShape `has()` | has a layout, a data slide | deck | the same | scoreDeck | review-core |
| lib/authoring/lint-core.js:9660 | agendaLintPlan | agenda slides without a list; divider count | deck | MS + RX | findAgendaIssues | agenda-autofill |
| lib/core/agenda-autofill.js:74 / 171 / 163 | readDeck / autoAgendaPlan / sectionsOf | per slide: divider, agenda, hidden, heading; sections | deck | **MD-IT `md.parse(body)` per call** | fillAutoAgenda | lint agendaLintPlan |
| docs/src/playground/single-slide-render.ts:818 | deckDerivedFactsFor | expander, carried records, divider count, auto agenda, auto glossary | deck | RX probes | needsDeckContext | — |
| lib/core/resolve-bookends.mjs:139 / 223 | resolveBookends / withoutRedundantBookends | greeting and closing lines; a slide that already thanks | deck | RX | lattice.js:7587, ltt-deck:156 | coach closing regex |
| docs/src/components/studio/present-sections.ts:22 / 61 | isSectionBoundary / sectionsFromSlides | section starts (dark divider only, before 2026-12-18; every divider since, §8 q2 correction) and names | slides | readMetaField | Present rail | agenda-autofill and lint count `divider light` too |
| lib/diagnostics/slice-equivalence-core.mjs:448 / 582 | dividerDerivation / deckSectionFor | divider flags; a slide's section | deck | RX, one-entry memo | single-slide-render | progress.transform (DOM) |
| lib/transformers/topic-track.js:320; lib/core/section-index.js:106; lib/forms/tile/progress/progress.transform.js:84/132 | withSectionEyebrowHtml; applyToHtml; railWanted / dotPlan | sections and names | rendered HTML | DOM | engine | the source readers above |

#### Hidden slides
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/diagnostics/slice-equivalence-core.mjs:405 | slideSourceHidden | is this slide hidden | one slide | MD-IT parse per call when the text contains `hide` | share-export, PresentOverlay (twice per slide), SlideRail (cached), PrintOptionsPanel, hide-ops, lattice.js:3537, fit-grace:264 | agenda-autofill tokensHide, lint hideOfComment |
| lib/diagnostics/slice-equivalence-core.mjs:413 | everySlideHidden | are all slides hidden | deck | callerChunks | CLI and Marp export refusal | — |
| docs/src/components/studio/share-export.ts:222 | hiddenAuthoredSlides | indexes of hidden slides | deck | splitSlideChunks + slideSourceHidden | Share | — |
| docs/src/components/studio/deck-ops.ts:352 | isHiddenAt | is page s hidden | deck + index | buildDeckIndex per call unless handed one (the model under it is memoized) | strip, map | — |
| lib/core/hidden-slides.mjs:36 / 52 | isHiddenSection / withoutHiddenSlides | the hidden mark | rendered HTML | DOM | section-index, topic-track, lattice.js | — |

#### Lens tags and the registry
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/core/lens-carrier.mjs:19 | recordLensCarrier.read | a slide's lens tokens | one slide | readMetaField | lente-host.ts:16 | lente commentLensCarrier |
| docs/src/lib/lente/tags.ts:114 / 59 / 82 | commentLensCarrier / findDirectiveComment / allDirectiveBodies | old `_lens:` / `_class:` comment bodies | one slide | RX + fenceRanges:28 | Lente's default (Lattice replaces it) | recordLensCarrier |
| docs/src/lib/lente/tags.ts:128 / 148 | parseSlideTags / taggedLensIds | include and exclude tokens; lenses tagged | slides | the carrier | memberOf, StudioShell | — |
| docs/src/lib/lente/project.ts:12 / 30 / 42 / 74 | memberOf / lensPairs / lensIndices / lensEligibility | which slides a lens holds; approved and eligible | slides + registry | parseSlideTags | StudioShell:2303, LensesPanel, PresentOverlay | — |
| docs/src/lib/lente/registry.ts:148 | parseLensRegistry | the `lenses:` registry | front matter | RX line parser | StudioShell:2292/2343/2359 | — |
| docs/src/lib/lente/validate.ts:15 / 30 | unknownLensTokens / validateRegistry | unknown tokens; registry errors | slides + registry | parseSlideTags | LensesPanel | — |

#### Notes, media, fences, panes, terms
| Where | Function | Question | Input | How | Callers | Also answered by |
|---|---|---|---|---|---|---|
| lib/authoring/notes-core.js:1046 / 1035 / 1015 / 995 | extractSlideNotes / SayLines / Descriptions / Handouts | each slide's note, say line, alt, handout | rendered sections | DOM comment scan | lattice.js:3076, share-export:1606, PrintOptionsPanel:368 | slide-notes.ts:24 (source) |
| docs/src/components/studio/slide-notes.ts:24 | getSlideNote | a slide's named note | one slide | comment scan + readNote | SlideContext | notes-core |
| lib/authoring/lint-core.js:984 / 1011 | findPlainCommentNotes / findMalformedNotes | plain or malformed notes | deck | comment walk | lint, lattice.js:3056 | — |
| lib/export/deck-assets.js:73 / 141 | assetRefs / assetNamesIn | `asset:` references | deck | RX (its own fence and `---` rules) / indexOf | lint-deck:254; lattice.js:2324 | media-urls.ts:268 (**same name**), asset-refs.ts:155, StudioShell:3278 |
| lib/authoring/lint-core.js:9105 / 4809 | findWebImages / slideHasPicture | web images; a picture on a slide | deck / slide | MD-IT / RX | lint | web-images.ts:45 |
| docs/src/components/studio/web-images.ts:45; lib/cli/gallery-gate.js:37 | deckWebImages; galleryRemoteRefs | web image origins; remote references | deck | **a full engine render per call** | WebImagesNotice; gallery gate | lint findWebImages |
| lib/export/marp-bundle.js:51; lib/core/reference-targets.js:17 | hasPictures; referenceTargets | any picture; link targets | deck | indexOf; RX | withImageMarkdown; gallery-gate | — |
| lib/core/fence-languages.js:99 / 139 / 161 | scanFences / fenceLanguages / missingLanguages | fences, their languages, languages missing | deck | RX | engine:237, fence-catalog:201 | plugin-fences, lint codeFences |
| lib/core/plugin-fences.mjs:56 / 104 / 125 | pluginFences / fencesOfPlugin / foldedFenceLines | a plugin's fences | deck | **MD-IT parse per call** | host-bake:249, gallery-gate.ts:64 | — |
| lib/plugins/drawn-probe.mjs:71; math/math.syntax.mjs:164–217 | sourceHasDrawnFence; hasDisplayMath / … / sourceHasMath | a drawn fence; math | slide / deck | RX | slide-thumb, PrintOptionsPanel; math detect | lattice.js:3309 (DOM) |
| lib/authoring/lint-core.js:2581 / 9428 / 9480 | codeFences / findLatticeplotFences / findShellFenceTags | code fences per slide | slide / deck | RX | lint | scanFences |
| docs/src/lib/lente/tags.ts:28 | fenceRanges | fenced line ranges | slide | RX | findDirectiveComment | lib/core/fence-ranges.mjs:30 |
| lib/core/pane-spec.js:183; docs/src/components/studio/pane-probe.ts:20 | mayHavePanes; mayHavePaneSlides | might any slide have panes | text | RX over-match | review-core, engine; StudioShell:1999 | each other |
| lib/core/meta-door.mjs:409 / 385; docs/src/components/studio/pane-pages.ts:113; docs/src/lib/deck-lint.ts:141 | hasPaneMarker / parsePaneMarker; paneMarkerLayouts; paneMarkerLines | a pane marker; pane layouts; marker lines | comment / deck / slide | record reader / line scan | deck-plugins, StudioShell:2014, slideClass | lattice.js paneLayouts (DOM) |
| lib/diagnostics/slice-equivalence-core.mjs:285; lib/core/pane-css.js:235/242/211 | needsPaneMap; paneClasses / paneLayouts / hasPanes | does the map need pane counts; panes that rendered | deck; HTML | RX; DOM | positionIsTrustworthy; lattice.js:2851 | — |
| lib/core/resolve-narration.mjs:252 / 260 / 243 | termEntries / termsSpokenMap / termsIssues | the `terms:` registry | deck | RX block parser | glossary, lint, StudioShell:3367, PresentOverlay:1168, share-export:1611, mastro-agent:693 | — |
| lib/core/glossary-auto.mjs:73 / 84 / 170 / 196 | resolveGlossaryMode / glossaryEntries / glossaryPages / appendAutoGlossary | `glossary: auto`; terms; pages | deck | readFrontMatterScalar + termEntries | lattice.js:2379/2384, share-export:1111 | single-slide-render probe (whole deck, unscoped) |
| tools/lint-deck.js:80 | narrationText | spoken text, for acronyms | deck | RX strip | lib/cli/lint-deck.js:287/319 | — |

#### Facts read back from a rendered document
| Where | Function | Question | Input | How | Callers |
|---|---|---|---|---|---|
| lib/runtime/index.js:791 | deckFrontMatterSource | the front matter, from the settings block or baked YAML | DOM | DOM | runtime classes and pagination (:2542) |
| lib/core/deck-front-matter.js:146 | readBakedFrontMatter | baked front matter | DOM | BLOCK.read | runtime |
| lib/core/deck-slides.js:33 | deckSlideSections | the slide sections | DOM | DOM | export |

### 1.3 What the catalog replaces

Every source-side question above maps to a tier-1 or tier-2 fact, or to a tier-3 fold of them. The DOM readers are tier 4:
they stay, as the render's own answers, and their source-side estimates come from the same facts. F2 and F3 (§7) retire the
re-parsing readers first, then the duplicates, each against today's answers on the corpus.

## 2. The catalog

A **fact** is a named answer about the deck, a slide or a pane. Facts are canonical plain data: strings, numbers, booleans,
null, **sorted** arrays and plain objects with sorted keys, never a `Set` or a `Map` (a `Set` serializes as `{}`, so a watcher
comparing JSON would never fire). They cross to a worker by structured clone, as `slide.facts` does today
(`lib/core/slide-facts.mjs`). **Every string that came from the deck is author text** (HARD RULE #22): a host that puts one
into a rendered document passes it through `sanitizeSlideHtml` like any other author markup.

### 2.1 Tier 1: deck facts, from `context()`

The front matter is no unit, so deck facts come from the adapter's `context(text)`, cached on a hash of that context string.
An edit that leaves the front matter alone reuses every deck fact.

**Named deck facts** (each with a fixed meaning, in the lockfile, §3.3):

| Fact | `declared` | `effective` (only these six have one) | Resolved by |
|---|---|---|---|
| `deck.size` | as written | `{ name, width, height, family }` | `lib/core/sizes.js` `sizeFor`, as the engine resolves `size:` |
| `deck.colorMode` | as written | the mode the engine applies, theme fallback and `-dark` palette included | `lib/core/resolve-color-mode.js` `deckColorModeValue` |
| `deck.theme` | `theme:` as written | the theme the deck names, else `classic`; an unknown name is unrecognized (until 2026-12-21 this fact answered the palette: the note under §3 rule 1) | `lib/core/resolve-theme.js` `readFrontMatterDeckTheme` |
| `deck.palette` | `palette:` as written | the palette after the theme's recommendation, null when neither names one (added 2026-12-21, vocabulary rename §6.3) | `lib/core/resolve-palette.js` `readFrontMatterTheme` |
| `deck.title` | `title:` as written | `title:`, else the first heading of the first shown slide | the first heading of the first **shown** slide (owner, §8 question 1) |
| `deck.lang` | as written | `lang:`, the deck default when absent | `lib/core/resolve-narration.mjs` `frontMatterLang` |
| `deck.lenses` | the `lenses:` registry, parsed | n/a | Lente's `parseLensRegistry` |
| `deck.plugins` | the `plugins:` list | n/a | `lib/core/deck-plugins.mjs` `deckPluginList` |

**Any other key: `deck.setting(key)`.** It answers `{ declared, raw }` for every key the registries know: every
`DECK_SETTINGS` row (86 today, `lib/core/deck-settings.js`), every plugin register (`withPluginRegisters`). The key list is
read from the registries at build time, so a new key is answerable with no Lente code. It has no `effective`: the settings
table has no resolver field and its defaults are prose, and themes resolve across keys (the `editorial` theme sets
`typography: editorial`, `lib/core/front-matter-key.js:99`, while the table's `typography` default reads `classic`). A key
that needs an effective value earns a named fact and a resolver, one at a time.

**The trade, plainly.** A registry key answered through `setting(key)` gets only `{ declared, raw }`, and **never a permanent
name**: it is not in the lockfile, and its meaning is whatever the registry says today. Only the hand-named facts carry the
"never renamed, never reused" promise of §3. So a new key needs no Lente code to be read, and a key that matters enough to be
relied on over time is promoted to a named fact, with its resolver, in its own change.

**`deck.raw`** keeps every front-matter line as written, keys this catalog does not know included, in an object with a null
prototype, so a key named `__proto__` or `constructor` is plain data.

### 2.2 Tier 2: slide and pane facts, own and resolved

One record per written slide; each pane's facts sit inside it under `panes`. Two parts, cached separately:

| Part | Keyed on | Holds |
|---|---|---|
| **own** | the unit's fingerprint (S1) | what the slide's text alone says |
| **resolved** | (fingerprint, `inputs(u)`, context hash) | what the slide is once carried settings and the deck's `class:` apply |

Two identical slides share one **own** entry, rightly; their **resolved** entries differ when their inputs do.

| Fact | Part | Slide | Pane | From |
|---|---|---|---|---|
| `classWords` | own | the record's class words as written | the marker's words | the record, read once through the door's memoized `readRecord` |
| `title` | own | the slide's first heading at any level, else the record's `title` (S6); `slide-facts.mjs`'s `title` (today the first h1 or h2) follows at its next version (owner, §8 question 5) | the `###`, else the pane record's `title` | `lib/core/slide-facts.mjs`, S6 |
| `words` | own | words of the visible text, by the linter's own counter | same | `lib/authoring/review-core.js` `proseWordCount`, one copy |
| `media` | own | each image, video or audio `{ kind, src, alt }` | same | the model's tokens |
| `notes` | own | which of `@note`, `@say`, `@alt`, `@handout` it carries, and each one's words | n/a | `lib/core/note-grammar.mjs` |
| `fences` | own | each fenced block's language, sorted | same | the model's fence tokens |
| `records` | own | each record's **raw text**, as written | same | the comment text |
| `component`, `variant`, `modifiers`, `role` | resolved | the effective layout after `carry` and the deck's `class:`; the class words split by the catalog | same | the record, `inputs(u)`, the context, the layout catalog |
| `hidden` | resolved | the hide mark | n/a | the record |
| `lens` | resolved | the lens tags | n/a | Lattice's lens carrier |
| `plugins` | resolved | the plugins its content needs | same | the plugin registry |
| `tokens` | resolved | the style tokens it will carry (the `scanDocument` shape) | same | `lib/core/style-markdown-scan.mjs` |

**Records keep their raw text** because `readRecord` drops a field it does not know, and on a record written in a newer
grammar it can drop the whole record (`ok: false, d: {}`, reproduced by the trio). A newer deck read by an older Lente keeps
every record as written, even where this Lente cannot parse it.

### 2.3 Tier 3: derived answers

Folds over tier 2, computed on request, for the whole deck or one lens, memoized per revision. A fold over a lens folds only
the lens's members, in author order (2026-12-11 §3.2). Position-dependent answers live here, not in tier 2.

| Derived fact | Fold |
|---|---|
| `slides.written`, `slides.shown` | count of written slides; the same with hidden slides left out |
| `pages.written`, `pages.shown` | pages by `pages(lens, layout)` (2026-12-11 §6), with and without hidden slides |
| `words.written`, `words.shown` | sums, with and without hidden slides |
| `components` | the sorted set of slide and pane layouts |
| `uses(layout)` | `true`, `false`, or `unknown` when a slide carries a class word the catalog does not know (§3.1) |
| `has.closing`, `has.title`, `has.agenda` | any shown slide of that **layout** (`has.title` asks for a cover, the `title` layout that carries the deck's h1; it never means a slide's own title, which is the `title` fact of §2.2) |
| `sections` | the section list and each slide's section (S7) |
| `media`, `fences`, `plugins` | sorted unions |
| `cssModules` | §5: an estimate, computed on request only |
| `talkMinutes` | from shown words and `pace`, labeled an estimate |

### 2.4 Tier 4: render-only answers

Measured pages under a structural split (`lib/engine/structural-split.js`), pages a pane split makes at a size, overflow, the
exact CSS modules a render matches, real talk time. Each has a source-side estimate and answers `{ value, estimate: true }`
until the host hands in a render's measurement; then it is the render's, tagged with that render's revision. After an edit
the render answer stays, flagged `stale: true`, until the next render replaces it.

### 2.5 Tomorrow's facts

| From | Facts it adds | Tier |
|---|---|---|
| E3, the runtime boundary (#3543), and the use-case layer (2026-11-17 §4) | what `read_outline` returns per slide (words against the layout's budget, note and say length), `check_deck`'s finding counts, required vs advisory findings | 2, 3 |
| E4, fidelity (#3544) | the venue's scale, narration and Guide presence, motion, adaptive layout per size | 1, 2 |
| Compose (S13) | each slide's and pane's derived address | 2 |
| Narration | say-line words, voice, estimated seconds per slide | 2, 3 |
| Lenses v2 (S10) | select, layout, compose per lens; approval state | 3 |

Each arrives as a new name under the contract below.

## 3. The contract that holds over time

The owner's bar: an older Lente reading a newer deck, and a newer Lente reading an older one, must both give right answers or
say plainly what they do not know.

1. **A name never changes meaning.** It is never renamed and never reused. A change of meaning is a **new name**; the old one
   is marked `retired` in the catalog and keeps answering its old meaning where it still can, or answers
   `{ retired: true, use: '<new name>' }` where it cannot. (This settles the trio's point that the first draft's rules 1 and 2
   contradicted each other: no name survives a change of meaning.)

   **Amended 2026-12-21 (owner, via the command center): the rule binds from the first PUBLISHED catalog.** Before Lattice
   publishes catalog 1, a name may still change meaning once, with its lock row re-baselined, never by weakening the gate.
   The one use so far: the vocabulary rename (`2026-12-16-vocabulary-rename.md` §6.3) gave `deck.theme` the deck's whole
   look (`theme:`) and moved the palette it used to answer to the new `deck.palette`. Both stay `since: 1`, the catalog
   stays version 1, and from the first release on rule 1 holds as written.
2. **Additive.** Adding a name, or a field to a record-valued fact, changes no existing answer.
3. **The catalog has a version and a content hash.** The version `N` counts additions and retirements (it never goes down);
   the content hash covers every row. The cache key carries the hash, so a Lente upgrade never serves facts computed under
   another catalog, even one that kept its number.
4. **Five answer states:**
   - `{ value }`: known, here it is;
   - `{ absent: true }`: known, and the deck does not have it;
   - `{ unrecognized: true, raw }`: the deck has it, in a form this Lente does not recognize (`size: 8k-future`, which renders
     at 1280×720 today with no word; a layout word the catalog lacks);
   - `{ unknown: true, catalog: N }`: this Lente's catalog (version `N`) has no such name. An older reader cannot know which
     later version added a name, so it says which version it has, not which one it lacks;
   - `{ retired: true, use }`: rule 1.
   An answer is never `false` or `0` for a question this Lente cannot read.
5. **Unknown text passes through raw.** `deck.raw` (§2.1) and each slide's `records` (§2.2) keep the text as written.
6. **Version pinning.** `facts.get(name, { version: N })` answers as catalog `N` defines the name, and refuses a version this
   Lente does not have, in plain words, the way `slide-facts.mjs`'s `factsRefusal` refuses a package's declared version
   (`lib/core/code-shape.mjs:147`).
7. **`lattice facts --json` is versioned.** Its output names `catalog` and `catalogHash`. Every released version's output on a
   fixed set of decks is kept as a fixture (`test/fixtures/facts/<version>/`), and every later build must reproduce every
   answer whose name both versions know.

### 3.1 Worked: an older reader on a newer deck

A deck written for catalog 4 sets `narration-voice: ana` (not a key today) and uses a layout `timeline-v2` that catalog 3
lacks. Lente on catalog 3 reads it:

- `deck.raw['narration-voice']` is `"ana"` (rule 5);
- `facts.get('deck.narrationVoice')` is `{ unknown: true, catalog: 3 }` (rule 4);
- the slide's `component` is `{ unrecognized: true, raw: 'timeline-v2' }`, and `uses('timeline')` is `{ unknown: true, catalog: 3 }`, never `false`;
- every other answer is catalog 3's.

### 3.2 What a catalog row holds

```ts
interface FactDef {
  name: string;                      // permanent: 'deck.size', 'slide.component', 'slides.shown'
  tier: 'deck' | 'slide' | 'pane' | 'derived' | 'render';
  part?: 'own' | 'resolved';         // slide and pane facts
  type: 'string' | 'number' | 'boolean' | 'list' | 'record';
  since: number;                     // the catalog version that added it
  retired?: number; use?: string;    // rule 1
  source: string;                    // the reader it calls, e.g. 'resolve-color-mode:deckColorModeValue'
  fold?: 'union' | 'sum' | 'any' | 'count' | 'first';
  estimate?: true;
}
```

### 3.3 The lockfile

`lib/core/deck-facts.lock.json` lists every name with its tier, type and `since`. `npm run build:check` fails when a name in
the lockfile is missing from the catalog, or changed its tier or type, without a `retired` row; and when the catalog has a
name the lockfile lacks (add it, with the version bump). It is the "names are permanent" rule, enforced.

## 4. One API, in the host

**Where it lives.** The catalog, the versions, the answer states and `watch` live in **`lib/core/deck-facts.mjs`**, a sibling
of the Lattice adapter `lib/core/lente-host.mjs`, imported by the CLI and the Studio alike (HARD RULE #1). Lente's immutable
core gains only what the adapter needs to compute facts correctly: `inputs(u)`, `context(text)` and `Change.context.changed`
(see "What it builds on"). Lente's core stays free of Lattice and of Fuoco (`checkLenteBoundary`).

```ts
// lib/core/deck-facts.mjs — one object per open deck, beside the host's one writer (2026-12-11 §2.2)
interface DeckFacts {
  get(name: string, o?: { lens?: LensId; version?: number }): Answer;
  setting(key: string): Answer;                                  // { value: { declared, raw } } | { absent } | …
  slide(id: SlideId, o?: { version?: number }): Record<string, Answer>;
  watch(names: string[], o: { lens?: LensId }, cb: (moved: Moved[], revision: string) => void): () => void;
  advance(next: Doc, change: Change): { change: Change; moved: Moved[] };   // called by the host's writer, once per revision
}
type Moved = { name: string; lens?: LensId; before: Answer; after: Answer };
```

One call shape, one naming style: dotted names (`deck.colorMode`, `slides.shown`), one `get`. `Change` gets **no** facts
field: the writer calls `advance()` after each `type()` or `apply()`, and that returns `{ change, moved }`.

### 4.1 Listener semantics

- **What it computes.** Only watched names, for each watched lens. Own facts come from the fingerprint cache, so an edit inside
  one slide recomputes that slide; resolved facts recompute where `inputs(u)` or the context moved; then the folds that read
  them. Unwatched names stay lazy.
- **When it fires.** Only when a watched answer differs from the last revision's, compared as canonical JSON (§2). One call per
  watcher per revision, listing every name that moved. A revision whose `slides` lists are empty **and** whose
  `context.changed` is false moves no slide fact; any other revision is checked.
- **The baseline.** `watch()` computes the current answers and stores them as the baseline; it does not call back for them.
  The first call is the first move after registration.
- **Re-entrancy.** A callback that edits the deck does not re-enter `advance()`: the edit is queued, and its revision is
  delivered after the current dispatch finishes, in revision order.
- **A deleted lens** answers `{ absent: true }`, which a watcher of that lens sees as a move.
- **Render answers** stay until the next render, flagged `stale: true` after an edit (§2.4); the flag flipping is a move.
- **Not on the typing path**: `cssModules` (68 ms at 1,000 slides, §6) cannot be watched with `typing: true`; a watcher of it
  is called on the host's idle or save signal, not per keystroke.
- **Hosts.** The Studio (a "this deck needs the chart styles" note, a closing-slide check), `lattice facts --watch deck.md`
  (a line per move), and an MCP server's resource subscription (use-case layer §6).

## 5. The CSS path

**Exact, where a deck leaves the Studio.** `lattice css deck.md [--lens id]` renders the deck (for a lens, the materialized
lens, 2026-12-11 §5) and prunes the sheet with the existing exact per-file prune, `lib/export/player-prune.js`, which the HTML
player already ships. No new matcher: the render decides. **UNVERIFIED:** whether the pruned output carries a non-default
palette's sheet; F5's first proof checks it.

**An estimate, for a live loader only.** The source prediction (`scanMarkdown`, `lib/core/style-markdown-scan.mjs`, then
`neededModules`, `lib/core/style-needs-scan.mjs:57`) is `derived.cssModules`, always `{ value, estimate: true }`. It
**fails closed**: a host that uses it loads the floor, the estimate, and then the rest of the sheet when the render's scan
finds a miss, never a sheet smaller than the render needs. The trio reproduced four ways a per-slide fold under-matches:

| Miss | Example | Fix in the fold |
|---|---|---|
| the front matter's classes | 12 of 440 decks lose a `finish-*` | fold the context's tokens in |
| pane layouts | `examples/pane-layouts.md` | fold each pane's tokens |
| a carry from outside a lens | a lens whose member inherits a carried class | resolved tokens, keyed on `inputs(u)` (§2.2) |
| inline style text (`s`) | `examples/quadrant-label-sizing.md` | carry `s` through the fold |

**The floor.** On 2026-12-01 the always-needed floor was 335 KB of a 1,213 KB sheet, two thirds of it three modules the scan
matched on every deck (2026-12-01 §3.4); slice 1 of that note (#3722) re-keyed them. **At `0cf9ce4` the floor is 42 modules,
104 KB of the 1,242 KB sheet** (KiB, as 2026-12-01 counts: 106,302 and 1,271,700 bytes), plus 13 always-needed modules
(44,565 bytes), from `buildLatticeIndex()` in `tools/style-needs-lattice.js`; the trio counted 11 always-needed modules at
41 KB on its run, and F5 records the count at its own base. **First visit is not where it pays:** that note's slice 3 cleared
the Studio's first slide 0.12 s sooner against a 0.30 s bar and slowed the first tap 0.59 s, so the runtime loader stays
opt-in (2026-12-01 §7). The exact path pays where a deck leaves the Studio: a download, a shared player, a published lens.

## 6. The bench

Measured on this container, Node 22, the gallery baseline deck (`test/integration/baseline-decks/gallery.md`) tiled to size,
a third of the slides tagged into a lens, the method of 2026-12-11 Appendix A. A scratch prototype (Appendix A) computed own
slide facts: class words, lens, hide, title, words, images, fences, notes. Three runs each.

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

| `cssModules` over the deck text, p50 (two runs, `.scratch/facts/css.mjs`) | 100 slides | 1,000 slides |
|---|---:|---:|
| `scanMarkdown` | 1.1–1.4 ms | 10.4 ms |
| `neededModules` over those tokens | 7.0–7.1 ms | 68.3–68.8 ms |

**Read:** the desk's quick numbers reproduce: all facts 2.4 and 22 ms then, 2.2 to 2.3 and 22.4 to 23.1 ms here; one slide
0.04 ms p95 then and now; the trio measured 25 to 45% faster on its machine. Reading the record field by field costs ten
times as much per slide, because each `readMetaField` re-reads the slide's comments; the door's `readRecord` is memoized on
the comment text (0.001 ms p50 when it did not change). `cssModules` is the one expensive answer: `neededModules` scans each
module's `defines` names across the whole text, so it is linear in text × names. It is therefore computed on request, never on
the typing path (§4.1); F5 may index `defines` per slide so a one-slide edit re-scans one slide, and reports the number.

**The gates** (a `lente-facts` group in `npm run bench`, HARD RULE #19; set above the observed spread, #32, #34):

| Operation | Gate: 100 / 1,000 slides |
|---|---:|
| All facts, cold | ≤ 5 / ≤ 40 ms |
| One slide recomputed | ≤ 0.2 / ≤ 0.2 ms p95 |
| A fold, deck or lens | ≤ 0.1 / ≤ 0.2 ms p95 |
| A watch dispatch, 20 watchers | ≤ 0.1 / ≤ 0.2 ms p95 |
| `cssModules` on request | ≤ 15 / ≤ 120 ms p50 |
| A watched key's facts share: four watched facts (not `cssModules`), `advance()` after the key's `type()` | ≤ 0.6 / ≤ 0.6 ms p95; the keystroke keeps its own 2026-12-11 §7 gate (≤ 2 / ≤ 4.5 ms p95). The owner split the combined gate on 2026-12-14 (#4141): the keystroke alone used 3.3 to 4.15 ms of 4.5 at p95, so the combined number flipped on noise |

With no watcher, facts cost nothing on the typing path.

**The cold row over its gate (2026-12-19, followup 4351-p1).** `npm run bench:check` read the 100-slide cold row at 8.2 to
8.8 ms, and the same row read 3.7 ms with `node test/benchmark/lente-bench.mjs` alone. A CPU profile of the cold pass inside
the bench put the gap on one reader: `proseWordCount` took 167 ms of the profile's 384, against 35 of 181 alone. The cause was
the bench, not the reader. The slide-facts tier ran `charReads` (`test/helpers/work-count.js`) in the bench's own process,
and `charReads` patches `RegExp.prototype.exec`. The first change to that prototype turns off V8's regex fast paths for the
rest of the process, and a restore does not turn them back on. From then on, every regex `replace`, `split` and `match` in
every later in-process tier took the slow path. The word count's three-regex chain went from 6.0 to 32.9 µs a slide after
one `charReads` call. Two fixes, each worth having alone:

- the slide-facts tier counts its work in its own process (`test/benchmark/slide-facts-timer.mjs`), so later tiers no
  longer pay the patched prototype. A smaller in-process slowdown remains: the old chain read 7.4 to 8.3 µs a slide just
  before the Lente group, against 4.1 in a fresh process, with no prototype patched (the checker's measurement; cause
  not found). So the bench's facts rows still read somewhat above a fresh process (cold: 3.8 to 4.3 ms, against 3.4 to
  3.5 alone);
- `proseWordCount` counts in one character scan instead of the regex chain: 3.4 to 3.9 µs a slide in any process, pinned
  to the chain by a differential test (`test/unit/core/prose-words.test.js`).

| `npm run bench:check`, this container, same day | before (main f5000bd6) | after |
|---|---:|---:|
| facts · all cold (p50) · 100 slides (gate 5 ms) | 8.65 ms | 3.82 ms |
| facts · all cold (p50) · 1,000 slides (gate 40 ms) | 12.13 ms | 6.66 ms |

The gate stays at 5 ms. `bench:check` still exits 1 on some runs, on other rows this fix does not touch: the watch-dispatch
rows read 0.072 to 0.101 ms at 100 slides (gate 0.1) and 0.154 to 0.225 ms at 1,000 (gate 0.2), and `lente · type() ·
1,000 slides` read up to 4.92 ms once (gate 4.5). Those gates run close to their spread; followup 4351-p1 carries them.

**Every Lente row inside its gate (2026-12-20, #4416, followups 4351-p1 and 4382-p1 retired).** The gates did not move;
the code and the measurement did. Five causes, each measured:

- **The watched folds walked every slide.** A typed key changes one slide's record, but each whole-deck fold (slide and
  word counts, `components`, talk time) re-walked all of them, and the watcher serialized each fresh answer. The folds now
  step the last revision's answer by the positions whose record changed (`STEPS`, `stepsMemo` in
  `lib/core/deck-facts.mjs`), and hand back the same, frozen answer when nothing moved, which a watcher skips without
  serializing it. A differential test holds the steps to a fresh whole fold over 400 random edits.
- **The note reader parsed every slide.** Since #4371 a slide's notes came from a structural parse of the slide, about
  half the cold pass, though most slides hold none. A note starts with exactly `@note{`, `@say{`, `@alt{` or
  `@handout{`, so a slide without one skips the parse (`lib/core/slide-notes.mjs`, held to the full read on every example
  slide).
- **A keystroke kept every earlier revision alive**, about 1 MB a key at 1,000 slides (1,012 MB after 1,000 keys): memo
  keys that were V8 views of the deck, `memoGet` re-keying a hit by the caller's view, the facts' revision chain and
  slide records read from the deck. All four are gone (16 MB after 1,000 keys; `test/unit/core/lente-host-memory.test.js`).
  The 2026-12-11 note §7 records it.
- **The bench's own process.** Inside the bench's long-lived process, after twenty other tiers, the rows read 20 to 60%
  higher than the group alone, where the gates were set; `npm run bench` now runs the group in its own process.
- **Five samples.** The cold row took the median of five samples a run, so one GC pause read as the row's cost; it takes
  fifteen.

| row (gate) | `main` 6ffd529, alone | #4416, `bench:check`, 5 quiet runs | #4416, 5 runs beside two CPU-bound processes |
|---|---:|---:|---:|
| facts · all cold (p50) · 100 slides (5 ms) | 4.3-5.0 ms | 2.90-3.30 ms | 2.95-3.17 ms |
| facts · all cold (p50) · 1,000 slides (40 ms) | 7.7-8.2 ms | 5.41-5.85 ms | 5.70-6.04 ms |
| facts · watch dispatch, 20 watchers · 100 slides (0.1 ms) | 0.070-0.081 ms | 0.014-0.031 ms | 0.013-0.030 ms |
| facts · watch dispatch, 20 watchers · 1,000 slides (0.2 ms) | 0.129-0.162 ms | 0.019-0.033 ms | 0.021-0.048 ms |

`bench:check` exited 0 on all ten runs. A slowed build (25 µs added to each slide read, 0.1 ms to `advance`) exits 1 on the
cold and watch-dispatch rows at 100 slides (5.80 and 0.133 ms), so the gates still catch a regression.

## 7. The slices

All six go in **one PR on session B** (a 7th PR in the plan, §8 question 6), one commit each, so nothing waits on another
session's PR. Each names what it deletes, and each proof has a failing arm, a repeat-green run and a run under load (#34).
The owner answered every reader disagreement on 2026-12-12 (§8), so F3 settles each one as answered.

| # | Slice | Deletes (each caller moves to `deck-facts`) | Proof |
|---|---|---|---|
| F1 | **The catalog, the lockfile and the answer states**: `FactDef`, the five states, `catalog` and `catalogHash`, `deck.setting(key)` from the registries, version pinning | nothing (new) | a new settings key answers through `setting()` with no Lente code; removing a locked name fails `build:check`; an older catalog answers `{ unknown, catalog }`; `size: 8k-future` answers `unrecognized`; a pinned unknown version is refused |
| F2 | **Own and resolved slide facts, deck facts from `context()`**, behind #4077's fixed hook | `slideClassDirectives` in `lib/core/class-directive-scan.mjs:109` (the unmemoized copy; lint keeps its memoized one until F3); `commentClassReader` in `docs/src/lib/lente/suggest.ts:21` (a removed syntax) | every own and resolved fact equals today's reader on the 440-deck corpus; the trio's `carry` repro answers `divider` on slides 2 and 3; one-slide recompute ≤ 0.2 ms p95 |
| F3 | **Derived folds per lens, with `shown` and `written`** | `slideCount` in `docs/src/components/studio/ai/mastro-edits.js:339`; `countSlides` in `docs/src/components/studio/coach/coach-core.ts:145`; `slideWords` in `docs/src/components/studio/mastro-agent.ts:147` and `wordsOf` in `docs/src/components/studio/present/rehearsal.js:77` (to the linter's one counter); and, by the owner's answers (§8): the `.lattice` title rule at `lattice.js:2328` (to the first shown slide, as `:3540`); `divider light` counted as a section opener in `lib/core/agenda-autofill.js:163` and `lib/authoring/lint-core.js:9679`; empty slides dropped by `parseSlides` in `docs/src/components/studio/present/rehearsal.js:68`; the first-match `class:` reads in `tools/chart-authoring-census.mjs:125` and `tools/style-needs-audit.mjs:95`, and lint's any-line `splitsOnHeadings` (`lint-core.js:7498`) | each fold equals today's answer where today's readers agree; per-lens folds hold only members; `shown` and `written` differ exactly by the hidden slides |
| F4 | **The host API and `watch()`** with §4.1's semantics | `slideCount`'s 64-entry memo in `docs/src/components/studio/studio-store.ts:267` (the deck chips read `slides.shown`) | fires only on a move; once per revision; baseline not delivered; a re-entrant edit queued in order; a deleted lens moves to `absent`; no work for an unwatched name; `type()` gate held |
| F5 | **The CSS path**: `lattice css [--lens]` (render, then `player-prune`); `cssModules` as a fail-closed estimate with the four fold fixes | `warm`'s own class-word scan in `docs/src/lib/style-loader.ts:319` (the estimate replaces it) | the pruned sheet renders every corpus deck pixel-identical to the full sheet; the theme-sheet question answered; estimate misses counted against the render's scan on the 296 audit decks; `cssModules` ≤ 120 ms at 1,000 slides. `--lens` lands once S9's `materialize` is on `main` (a merged dependency, not a session's) |
| F6 | **`lattice facts --json` and its fixtures** | nothing (new) | output names `catalog` and `catalogHash`; a fixture per released version; a later build passes every fixture |

### 7.1 As built (2026-12-14, PR #4141)

The six slices are built in `lib/core/deck-facts.mjs`, `lib/cli/facts.mjs` and `lib/cli/css.mjs`. Where the build differs
from the table above, and why:

- **The folds read their own records, not `doc.facts()`.** That call fingerprints every slide (SHA-256 over its text) on
  each revision, about 1.5 ms at 1,000 slides, which a key with a watched fact would pay every time. The folds keep one
  record per slide per revision, read a slide's incoming carry from the adapter's `state.carry`, and reuse every record a
  change did not touch. A test holds the records equal to `doc.facts()` over 300 random edits. The hook stays, installed by
  deck-facts when it loads, so the Studio's startup path carries no facts reader.
- **The lens tag is read in the adapter's one settings pass**, beside class and hide: the lens carrier's field read cost
  110 µs a slide. It equals the carrier on every corpus slide.
- **Style tokens are on request** (`slide(id).tokens`, `cssModulesEstimate`), not in the slide record: the Markdown scan
  is the costliest reader, and only the CSS path asks for it (§4.1).
- **`slide.role` is not built**: §2.2 names it without a meaning. Adding it is additive (§3 rule 2).
- **F6 was built before F5**: its CLI is deck-facts' second consumer, which the structure check's `lib/core`
  single-consumer ceiling asks a new file to have.
- **`lattice css` renders through the plain `.html` export** (its per-file prune and computed-style gate), so it needs no
  matcher of its own. The non-default palette question (§5): answered yes; the palette's tokens are in the pruned sheet.
  Measured: 114 slides of 14 sampled decks render pixel-identical with the pruned sheet.
- **Kept, not deleted:** the Studio's deck-chip count (`studio-store.ts`), on the startup path, where deck-facts would ship
  every reader; it already reads Lente's pages. The style loader's `warm` hint: the estimate needs a module's tags too
  (the chart module wants the `svg` the engine draws), so it would stop prefetching charts.
- **After PR #4137 merged** (2026-12-15), in the files it held: `lattice facts` and `lattice css` are dispatched from
  `lattice.js`, and `css --lens` renders one approved lens; Lente's `commentClassReader` is gone, so
  `suggestMembership` takes its class reader as a required argument; the `.lattice` title reads the first shown slide
  (`firstShownHeading`, one function for both titles); lint reads `split:` through the engine's `resolveSplitMode`. `slideClassDirectives` is not deleted: four callers
  (lint's review, scorecard and bare-row-pill, and the CLI's fit-grace) read it, and moving them onto the linter would load
  the whole linter for one mapping. Instead the two copies became one: `classDirectivesOf(scan)` in
  `lib/core/class-directive-scan.mjs`, which the linter calls with its memoized scan.
- **The independent review** (2026-12-15, the checker the owner approved): `divider light` still counts as a section in
  the agenda fill and its lint. Skipping it there alone made the agenda disagree with the numbered dividers, which
  `lib/core/section-index.js` stamps counting every divider: "Two" read as item 2 in the agenda and 03 on its slide.
  Making all of them skip it changes rendered bytes, which §8 question 8 approved this design on the premise of not
  doing, so it waited for its own decision (the follow-up `4141-p2-divider-light-sections`). The owner decided the other
  way on 2026-12-18 (the correction under §8 question 2): every divider opens a section, so the facts' fold, Present and
  the outline now count a light divider as the agenda and the stamps did. The review's other fixes: the CLIs run from any install path (`lib/cli/run-as-script.mjs`); the deck's
  `class:` reaches the facts as the engine stamps it (`deckClassTokensFromFrontMatter`); `slide.component` is
  `unrecognized` only when the resolved words name no layout; the lockfile check refuses a moved `since`, a
  retirement outside a new version and a `use` that names nothing; a watcher that throws stops no other watcher and no
  queued revision; fences in comments, fences in list items, images in code spans and reference images read as the
  engine reads them; `deck.lenses.declared` holds `full` only when the deck writes it; `get('uses')` with no
  layout is a usage error.

### 7.2 The Studio's facts store (2026-12-23, PR #4491)

The Studio keeps each deck's slide structure beside its page count (#4482), under the same `fnv` fingerprint, so a later
loader can ask which layouts, class words or CSS modules a deck needs without parsing any deck. The code is
`docs/src/components/studio/deck-facts-store.ts`, a lazy chunk the save hook (`use-local-save.ts`) imports after a save
of the open deck, never at first paint. Plan and measurements: PR #4491's plan comment.

- **Where deck-facts comes from.** The store loads `lib/core/deck-facts.mjs` from the ESM engine build
  (`esm/deck-facts.js`), the way the lint core loads from `esm/lint.js`. A static import is not possible:
  deck-facts reads CommonJS lib/core modules with their own requires, which the docs dev server cannot serve
  (`vite-cjs-lib-dev.test.ts`). The record still reads the editor's own Doc, split under the deck's plugin admission;
  deck-facts' readers run over its slides, so there is no second parse. Those readers parse each slide's classes with
  the build's own boundary parser, so before each flush the store sets that parser to the deck's admission too
  (`setFactsPluginsOff`): under a host that leaves math out, a class comment after `$$` counts, as the engine reads it.
  deck-facts' caches start over when that parser's generation moves, and the index carries the host's plugin defaults
  beside the catalog: after `setPluginDefaults`, every deck reads unknown until its next save. The store also installs `DECK_FACTS_RULES` into
  the page's lente-host, so that copy's `doc.facts()` answers. The `pages.*` folds are not used: they call the build's
  own Lente functions, whose memos are not the page's. Until the load finishes, nothing is written and every deck reads
  unknown; decks saved meanwhile flush once it is in. The load is about 29 KB gzip, plus a 35 KB chunk shared with
  `esm/lint.js`. The lint worker loads that chunk in its own thread, so the page fetches it again, once, after the
  first save.
- **The record**, `lattice-studio-facts-<deckId>`: a name table `n` (each layout and class word once), then per slide
  `[layout, variant, modifiers, unrecognized, hidden, panes]` and per pane `[layout, variant, modifiers, unrecognized,
  classWords]` as indexes into `n`, empty tails dropped; `c`, the `components` fold; `i`, each image source the shown
  slides use, once (the `media` fold, images only). getting-started is 875 B; a 100-slide gallery deck is 1,929 B, about
  a fifth of the same facts as plain JSON.
- **The index**, `lattice-studio-facts-index`: the catalog it was classified under, one name table across decks and, per deck, `[of, layouts, words,
  unread?]` over shown slides. `of` is the fingerprint the record describes. A deck's answer counts only while `of`
  equals the list mirror's `[4]`, the fingerprint of its current text, so text from another tab or the vault reads
  unknown until the deck is opened and saved here. `unread` marks a word no catalog knows, so "does it use X" answers
  unknown rather than no, as `usesLayout` does. `decksUsing` answers from these two reads.
- **One write per burst.** A save whose editor index is of the very text saved (the page count's own test) only notes
  the deck and its text. About 2 s after the last save, on another deck's save, or when the page hides, the flush writes the record
  when its content changed, then the index entry. A words-only burst writes the index alone. The index goes last, so a
  failed record write leaves the old `of` and the deck reads unknown. A deck the mirror no longer lists leaves the
  index, and its record is removed, on the next flush.
- **Fails safe.** The index carries the deck-facts `CATALOG_HASH` it was classified under; an index from another catalog
  reads as empty, since the same text can classify differently. A flush that finds the list entry naming other text
  (its best-effort write refused) drops the deck's index entry. Two tabs flushing different decks at once can lose one
  entry to the race: that deck reads unknown until its next save. So does a deck saved while deck-facts loads, when
  the page closes before the load finishes.
- **No background fill** (owner, 2026-12-23, command center event `cc992abd`: "Not yet"): a deck gets a record when it
  is opened and saved; a background fill comes with the style loader that reads it.
- **CSS modules.** A loader runs `neededModules(needs.json, { c: words })`. Tokens only a render's scan finds stay with
  that scan, so the loader fails closed as §5 requires.

## 8. Questions for the owner, answered

The owner answered all eight on 2026-12-12, in the Lente desk's session by the question tool (Q6 to Q8 recorded on #4063,
comment 7645522254; Q1 to Q5 recorded on #4073). Each took the recommendation. On Q5 the owner first asked whether only a
slide with an h1 is a title slide; it was settled that the **title slide** is the cover (the `title` layout, carrying the
deck's h1), a different thing from a **slide's title** (its first heading, §2.2). This note uses the two words that way.

| # | Question | Options | Recommendation | Owner's answer |
|---|---|---|---|---|
| 1 | **Deck title with hidden slides.** `lattice.js:3540` takes the first heading of the first **shown** slide; `lattice.js:2328` takes the first heading anywhere, hidden slides included. Which is the deck's title? | A. First shown slide. B. First slide, hidden or not | **A**: a reader never sees a hidden slide, so its heading should not name the deck | **A** |
| 2 | **Does `divider light` open a section?** `present-sections.ts:22` says no; `agenda-autofill.js:163` and `lint-core.js:9679` count it | A. No (only dark dividers). B. Yes | **A**: `divider.docs.md` calls `light` "a narrower re-focus within a section", and the state-machine note already chose it (2026-12-11 §2.1) | **A** |
| 3 | **Empty slides.** `splitSlides` drops only a blank first chunk; `parseSlides` drops every empty slide; the kernel renders them | A. Count what the engine renders. B. Drop empties | **A**: the count should match the PDF | **A** |
| 4 | **The front matter's `class:` when repeated.** Most readers take the last line; `chart-authoring-census.mjs:125` and `style-needs-audit.mjs:95` take the first, and lint's `splitsOnHeadings` lets any `split: rule` line win | A. The last line wins everywhere, as the engine reads it. B. Leave the tools | **A**: one rule; the tools are wrong today | **A** |
| 5 | **A slide whose only heading is h3 to h6.** `slide-facts.mjs` gives it no title (h1 or h2 only); S6's `title-missing` treats any heading as a title | A. Any heading is a title (S6). B. h1 or h2 only (`slide-facts`) | **A**, and `slide-facts.mjs` follows at its next version: a `### Findings` slide is titled to a reader | **A** |
| 6 | **Where do F1 to F6 go?** | A. A 7th PR on session B, one more card checker (13 agents). B. Fold them into PR 5 | **A**: PR 5 is Fuoco's renames and the outliner glue; a facts PR reviews on its own | **A** |
| 7 | **Does `lattice css` ship?** | A. Yes, exact, as a download (CLI and the Studio's export). B. Also as a live loader. C. Not yet | **A**: §5's measurements say a live first-visit cut does not pay today; an exact download does | **A** |
| 8 | **Approve this design?** | A. Yes, build §7 after the slices already planned. B. Yes, after 1.0. C. Revise | **A**: none of it changes exported bytes; S1's hook is already built | **A** |

**Correction to question 2, 2026-12-18: a `divider light` opens a section.** Answer A above is withdrawn. The owner held
#4316, which built it, as a bug: authors must be able to choose a light or a dark divider (event 38b5ea5a). The owner
then approved the rule (event 2a27495f): every divider opens a section, light or dark; `light` and `dark` only choose its
look; anchors default to their dark look in a light deck and the author can override it. Asked "what does the color mode
of a slide have to do anything with the presence or absence of a slide? is there a systematic architectural design
flaw?", the owner chose one shared model, owned by Lente (event 2fdadcd2). That is the owner's 2026-11-06 call, "`divider light` still starts a section"
(`2026-11-06-section-rail-placement.md:89`), and the 2026-11-27 anchor rules (`2026-11-23-cover-layout.md:205–214`).
The recommendation's premise, `divider.docs.md` calling `light` "a narrower re-focus within a section", was itself the
drift: that wording is corrected too. One rule decides a boundary for every reader, `lib/core/section-boundary.mjs`;
Present's rail and the Lente outline (and so the `sections` fact) now count a light divider as the agenda, its lint and
the numbered stamps always did. Recorded on #4063.

## 9. The trio's eleven items, answered

| # | Item | Answered in |
|---|---|---|
| 1 | Cache key and context: own vs resolved, `section` to derived, a front-matter signal | §2.2, §2.3, "What it builds on" (`b9a91b7`: `inputs`, `context`, `Change.context`), §4.1 |
| 2 | A seam for deck facts | §2.1 (`context()`) |
| 3 | A small hand-named catalog, `deck.setting(key)`, effective only via resolvers, a lockfile | §2.1, §3.3 |
| 4 | Forward compatibility: `{unknown, catalog}`, raw records, unrecognized values, pinning, the rule contradiction | §2.1, §2.2, §3 rules 1, 4–6, §3.1 |
| 5 | Exact CSS where it leaves the Studio; the estimate fails closed; four misses; the palette sheet | §5 |
| 6 | `cssModules` benched and gated, not on the typing path | §6, §4.1 |
| 7 | One API, placed; no `Change.facts` | §4 |
| 8 | Listener semantics | §2 (canonical data), §4.1 |
| 9 | `shown` and `written` | §2.3 |
| 10 | All slices in one PR, deletions named, #34 proofs, disagreements to the owner | §7, §8 questions 1–5 (answered) |
| 11 | Counts (159 rows; always-needed modules), the hook quoted exactly at `b9a91b7`, author text and a null-prototype `deck.raw`, the content hash, title by reference, a real future key | §1, §5, "What it builds on", §2, §2.1, §3 rule 3, §2.2, §3.1 |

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
  return { layout: cls[0] || 'content', modifiers: cls.slice(1), title, words, images, fences, notes, hidden: hide, lens };
}

function fold(units, member = () => true) {
  const layouts = new Set(); let words = 0, slides = 0, closing = false, images = 0; const fences = new Set();
  for (const u of units) { if (u.f.hidden || !member(u)) continue; slides++; layouts.add(u.f.component); words += u.f.words; images += u.f.images; for (const x of u.f.fences) fences.add(x); if (u.f.component === 'closing') closing = true; }
  return { layouts: [...components].sort(), slides, words, images, closing, fences: [...fences].sort() };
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

The `cssModules` rows of §6 come from this second script, saved as `.scratch/facts/css.mjs`, two runs:

```js
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { frontMatterBlockOf, splitSlideChunks } from '../../lib/core/slide-boundaries.mjs';
import { scanMarkdown } from '../../lib/core/style-markdown-scan.mjs';
import { neededModules } from '../../lib/core/style-needs-scan.mjs';
const require = createRequire(import.meta.url);
const ix = require('../../tools/style-needs-lattice.js').buildLatticeIndex();
const src = readFileSync('test/integration/baseline-decks/gallery.md', 'utf8');
const fm = frontMatterBlockOf(src);
const chunks = splitSlideChunks(src.slice(fm.length)).chunks.map((c) => c.trim()).filter(Boolean);
const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.floor(p * a.length)];
for (const n of [100, 1000]) {
  const text = fm + Array.from({ length: n }, (_, i) => chunks[i % chunks.length]).join('\n\n---\n\n');
  const scan = [], need = [];
  for (let r = 0; r < 9; r++) { let t = performance.now(); const tok = scanMarkdown(text); scan.push(performance.now() - t); t = performance.now(); neededModules(ix.index, tok); need.push(performance.now() - t); }
  console.log(n, 'scanMarkdown p50', pct(scan, 0.5).toFixed(1), 'ms; neededModules p50', pct(need, 0.5).toFixed(1), 'ms');
}
```
