# Lente

**Read one deck at the altitude the reader chose — but only ever a view a human approved.**

A deck is written once. Different readers open it for different jobs: the executive wants the
bottom line, the auditor wants the data, the skeptic wants the story. Lente projects the *same*
source at the altitude a reader picks. Membership lives on each slide as an **author-approved**
comment tag; a deterministic, no-AI suggester only *proposes* — nothing a machine suggested reaches
a reader until a human has looked at that reader's actual deck and said yes.

It is **framework-free** (imports nothing but its own folder), **zero-dependency**, and **has no
DOM** — the whole thing is a pure function from `(slides, registry, lensId)` to an ordered slide
subset.

> The full design contract, the communication-science grounding, the adversarial review that shaped
> it, and the human-in-the-loop guarantee live in
> [`engineering/decisions/2026-07-13-lente-reader-lenses.md`](https://github.com/Laticent/lattice/blob/main/engineering/decisions/2026-07-13-lente-reader-lenses.md).

## Install

```sh
npm i @laticent/lente
```

## 60-second start

A deck declares its lenses in front matter, and each slide opts in with a comment tag:

```md
---
title: Q3 review
lenses:
  brief: { label: "Bottom line", base: none }
---
<!-- _lens: brief -->
# Q3 in one line
---
# Context
---
<!-- _lens: brief -->
# Revenue up 12%
```

```ts
import { approvalHash, lensEligibility, lensSlides, parseLensRegistry, readerLenses, upsertLensRegistry } from '@laticent/lente';

const slides = splitDeckIntoSlides(body);       // your own `---` splitter: one string per slide
const registry = parseLensRegistry(frontMatter); // the text between the `---` fences

// AUTHOR PREVIEW only: the slides "brief" WOULD show, ignoring approval. Never show this to a reader.
lensSlides(slides, registry, 'brief');          // slides 0 and 2

// What a READER sees always goes through the eligibility gate, which fails CLOSED:
lensEligibility(slides, registry, 'brief');     // { status: 'unavailable', reason: 'unapproved' }

// A human looked at that view and said yes: stamp it, and write the front matter back.
registry.lenses.find((l) => l.id === 'brief')!.approved = approvalHash(slides, registry, 'brief');
const saved = upsertLensRegistry(frontMatter, registry);
// lenses:
//   brief: { label: "Bottom line", base: none, approved: "sha256:9456ad8a…" }

const view = lensEligibility(slides, parseLensRegistry(saved), 'brief');
if (view.status === 'ok') render(view.pairs); // [{ slide, index: 0 }, { slide, index: 2 }]
else showUnavailable(view.reason);            // 'unapproved' | 'drifted' | 'empty' | 'hidden' | 'unknown'

// The lenses a reader may pick: full, plus every approved, non-empty, visible lens.
readerLenses(slides, parseLensRegistry(saved)); // [full, brief]
```

Edit slide 2 after approving (say, 12% becomes 14%) and the same call returns
`{ status: 'unavailable', reason: 'drifted' }` until someone approves the new view.

### Or chain it — the `lens()` front door

For call-sites that would otherwise thread `(slides, registry, lensId)` through every call, `lens()`
collects them once and you pick a terminal. It is **pure sugar over the read path** — each terminal
is exactly the matching `project.ts` function, guarded by a parity test — so it stays fail-CLOSED and
adds no behavior:

```ts
import { lens } from '@laticent/lente';

const view = lens(slides).registry(frontMatterText).pick('brief').project();
if (view.status === 'ok') render(view.pairs);

const brief    = lens(slides).registry(registry).pick('brief').slides();   // === lensSlides(…)
const pickable = lens(slides).registry(registry).pickable();               // === readerLenses(…)
```

Read-path only by construction: `lens()` never imports the suggester and has **no `.approve()` /
`.suggest()` verb** — the human-Approve gate is still the only bridge from a proposal to a reader.

## The two paths never touch

- **Read** (`project.ts`) computes a reader's view from approved tags + the registry. It **does not
  import the suggester** — a boundary kept by construction (the read module simply never references
  `./suggest`). It is a convention, not a CI-enforced gate.
- **Suggest** (`suggest.ts`) is a transparent rule table over each slide's class. It reads `_class` comments by default; a host with the engine passes its own reader as `suggestMembership`'s fourth argument (`classOf`), and the Studio passes the engine's, so a `@meta{layout=…}` record counts too. It returns
  *proposals* and writes nothing.

The only bridge is a human pressing **Approve** in the Studio, which writes the tags and stamps a
**content hash** (`approved: "sha256:…"`) over an injective encoding of exactly what the reader would
see. **What the hash does and does not do:** it binds the reader-visible content, so any later edit,
reorder, or retag **de-approves the lens** at read — for every consumer (editor, export, share link,
headless), not just the Studio picker. It is an *unkeyed* SHA-256, so it detects **drift**, not
**forgery**: an actor that can already write the deck source can recompute a matching digest. The
human-in-the-loop assurance is the **Approve gate itself** (a person looked and clicked), not a
cryptographic property of the hash.

## The default lenses

Lente ships no lenses of its own except `full`. A host passes its defaults as the second argument,
`parseLensRegistry(frontMatter, workspace)`, and a deck's `lenses:` block overrides them lens by lens.
The table is the set Lattice's Studio offers; its "Default reader views" setting starts every deck
with two of them, `brief` and `evidence`. The suggester (`suggestMembership`) has a rule for each of the four below `full`:

| Lens | Base | Kind | Serves | Suggests |
|---|---|---|---|---|
| `full` | — | rung (top) | the whole case; the safe default | identity (every slide) |
| `brief` | none | **rung** | bottom-line / TLDR / exec summary / so-what | bookend frame · assertions · headline metrics |
| `ask` | none, single | cut | the ask | one slide: the CTA / decision / top metric — or none |
| `story` | none | cut | story / problem statement | anchors (incl. dividers) · the journey · the problem setup |
| `evidence` | all | **rung** | technical depth (the auditor) | everything substantive; drops decoration / logistics / dividers |

**Three lenses are built in**, and a deck can define none of them: `full`, above; `author`, every unit with hidden ones
included, the deck as its author edits it; and `chat`, what a chat or an agent may read and address, today every unit,
hidden ones included, by its written place (`AUTHOR_LENS_ID`, `CHAT_LENS_ID`). Neither `author` nor `chat` is ever a
reader's: `docLensEligibility` answers `unavailable: hidden`, so `materialize` refuses them. `lensMembers` and
`pages(doc, { lens })` take both. A deck or workspace entry under a built-in id is dropped, and a slide tag naming one is
an unknown token (`unknownLensTokens`).

Membership is a **diff from the base**: a `base:none` lens carries an include token
(`<!-- _lens: brief -->`) only for members; a `base:all` lens carries a `-`exclude
(`<!-- _lens: -evidence -->`) only for non-members. Slides stay clean.

## Depth — rungs and cuts

Views are two different kinds of thing, and only one has a "deeper". **Rungs** are
altitudes in one containment-checked chain (`brief` ⊂ `evidence` ⊂ `full`): each
contains the one below, so climbing is guaranteed *additive* and a reader never
loses a slide they just read. **Cuts** are arbitrary subsets — `ask`, `story` — with
no order and no containment; you land on a cut or you are handed one.

```ts
import { ladderRungs, validateLadder, deeperLens } from '@laticent/lente';

ladderRungs(slides, registry);            // [brief, evidence, full] — narrowest first
validateLadder(slides, registry);          // [] when every rung contains the one below

// The read-path primitive a "go deeper" affordance is built on. Fails CLOSED: it
// returns the next rung that is reader-eligible AND strictly contains the current
// view, stepping over one that is neither — and `undefined` from a cut, from
// `full`, and whenever nothing honest is available.
deeperLens(slides, registry, 'brief');
```

`kind: 'rung'` on a `LensDef` declares an altitude; **absent means `cut`**, so a
view that never claimed to nest promises nothing. Altitude itself is *derived* from
what each rung projects, not declared — `order` is a picker position and
deliberately not this. Design note:
[`2026-08-25-lens-view-defaults-and-depth.md`](https://github.com/Laticent/lattice/blob/main/engineering/decisions/2026-08-25-lens-view-defaults-and-depth.md) §4.

## The Doc — one open document, kept current

Lente also holds **one `Doc` per open document**: its units (a deck's slides), the parts inside them, the groups above
them, and an id for every unit that survives edits. A host plugs in a `DocAdapter` that cuts its text into units;
Lente knows nothing about Markdown or slides.

```ts
import { openDoc } from '@laticent/lente';

let doc = openDoc(adapter, text);                 // ids: s<n>~<session nonce>, valid for this session
const { doc: next, change } = doc.type(edited);   // one keystroke, paste or cut
change.slides;   // { added, removed, moved, edited }: ids, so no caller diffs two outlines
change.lenses;   // { invalidated, deapproved }: the lenses the edit touched
change.land;     // where a reader on a removed unit should go
next.revision;   // SHA-256 of the normalized text, 128 bits, hashed when read
```

- **One writer.** A host keeps one `Doc` per document and advances it from one place; every reader reads it.
- **Typing guesses ids; a deleted unit's id is retired.** A unit retyped in place keeps its id. A unit whose whole content
  an edit deleted hands its id to no one, so its neighbor keeps its own.
- **Lens tags come through the adapter's carrier**, not the module-level one, so two hosts in one process can differ.
- **Groups come from the units that open them.** The adapter marks each unit that opens a group (Lattice: a divider
  slide, any variant but `light`, after carried classes); the run before the first opener is the lead group.

```ts
doc.outline();                    // { groups: [{ opener, title, units: [{ id, title, hidden, parts, pieces }] }] }
doc.outline({ reader: true });    // hidden units left out; a group whose opener is hidden stays, untitled
```

The adapter's `rules.outline(unitText)` reads each unit's title, hide mark and pieces' titles. It is read once per unit
record and carried while an edit leaves the unit alone.

### Pages: `pages`

`doc.units` is the **written** view: every unit, hidden ones included. `pages(doc, { lens?, pieces? })` is the **pages**
view: each part of each unit that renders, a hidden unit (`rules.hidden`) and one the source says renders nothing
(`source.renders`) left out, numbered 1 to N with no gap. `pieces(unitText)` says how many pages a unit's last part
splits into at the size the caller renders (Lattice: a panes slide); absent, every unit is whole. What only a render
knows (a measured split) is the render's.

### Structural edits: `applyOps`

Typing guesses ids. An op knows them, so `applyOps` carries every id by construction: a move or a replace keeps its
unit's id, and an insert or a copy gets a new one.

```ts
import { applyOps } from '@laticent/lente/apply';

const r = applyOps(doc, [
  { kind: 'slide.move', target: { slide: id }, after: null },          // null: first
  { kind: 'slide.replace', target: { number: 3 }, body: '# Three' },   // a number or fingerprint needs `base`
], { base: doc.revision, writer });
if (r.ok) { r.doc; r.change; r.receipts; }   // one receipt per op: applied, its target and the unit as it now is
else { r.code; r.reason; r.receipts; }       // STALE, AMBIGUOUS, NOT_FOUND, GATED or INVALID; the text unchanged
```

- **Seven unit ops**: `slide.replace`, `slide.insert`, `slide.delete`, `slide.move`, `slide.copy`, `slide.hide`,
  `slide.show`.
- **Three section ops**: `section.move`, `section.copy`, `section.delete`, the same op on every unit of a group's run.
  A section is named by its opener, `{ section: id }` (the lead units before the first opener have none). It lands
  between sections, never inside one: `after: { section }` is after that section's last unit, `after: null` the first
  section's place. A copy's receipt names the new opener in `made`; every section receipt counts its `units`.
- **Two pane ops**: `pane.swap` swaps a unit's two panes; `pane.replace` writes pane `0` or `1` (`body` is the pane's
  whole source). The writer does the text (`panes`, `swapPanes`, `replacePane`); the unit must hold exactly two panes
  before and after, or the op is `INVALID`. A host with no pane hooks refuses them.
- **Resolved once, against the base; atomic.** Every address names a unit of the text the caller read. One refused op
  refuses them all, and its receipt says why; the others name it in `blocked_by`.
- **Exact or refused.** Out of range is `NOT_FOUND`; a no-op is `INVALID`; nothing is clamped or trimmed. A body must
  cut to exactly one unit with no settings block.
- **The result is checked, not trusted.** The written text is cut again and must hold exactly the planned units with
  exactly their planned text; the settings bytes must be untouched, and an `approved` lens value a changeset would add
  or change is `GATED` (`lensRegistryUnchanged`, over the parsed registries).
- **Anchors.** A host that keeps marks by position passes their units' ids as `anchors`; the result maps each to its
  id, or `null` when its unit was deleted, and each receipt counts the marks it moved or orphaned.
- **The writer is the host's.** A `DocWriter` lays the units out again one primitive at a time and says how to hide a
  unit and, optionally, how to edit its panes. Pass it on the adapter, or per call (`writer`) when the host loads it on demand.
- **Its own entry.** `applyOps` comes from `@laticent/lente/apply`, not the main entry, so a host that only types loads
  none of the planner. Both entries share one copy of the Doc's internals, so a Doc from `openDoc` is the one
  `applyOps` takes.

### One lens out, withheld: `materialize`

A reader lens hides; a file sent outside the room must withhold. `materialize(doc, lensId)` returns the text of a
document holding that lens and nothing else, or the one reason it cannot:

```ts
import { materialize } from '@laticent/lente';

const r = materialize(doc, 'brief');
if (r.ok) { r.text; r.members; }   // the new document, and the ids of the units it keeps
else { r.reason; }                 // unknown, hidden, unapproved, empty, drifted or broken (also: a compose that names no pane, or two)
```

- **Only a reader-eligible lens leaves**: approved, current, not staged, not empty. Hidden units leave first.
- **The host writes the text** (`adapter.cut`): what earlier units pass in, definitions the kept units use, and nothing
  of the removed units or the lens registry. Private channels (notes) are the caller's to strip with its own audited
  strip.
- **The result is checked, not trusted.** It is cut again and must hold exactly the lens's units, each shown, or the
  answer is `broken`. `lensKeep(doc, lensId)` is the selection alone.
- **`handOver(doc, ids?)`** is the deck with its lenses, for a receiver that switches lenses itself: every eligible lens
  named (default: all, `full` first) materialized, and every other one in `left` with its reason. It hides, it does
  not withhold: whoever holds a hand-over holds every lens in it.

### Approval v2 and select: `approvalHashV2`, `docLensEligibility`

Over a `Doc`, a lens can select by section (`select: { sections: [title…] }`) and carry a layout
(`layout: { size, split }`), and Approve binds more than the member text: `approvalHashV2(doc, lensId)` hashes the
reader-affecting record with its layout resolved, the deck's settings without the registry plus what the host adds
(`rules.context`), and each member with what earlier units pass into it (`rules.inputs`). `docLensEligibility`
reads both forms: a `sha256v2:` approval, or a legacy `sha256:` one while the record has none of the new fields
(`usesV2Fields`), so adding one needs a fresh approval. `approvalHash` and `lensEligibility` are unchanged.

### Compose: `composePlan`, `followCompose`

A lens can hold slides the document does not: `compose: [{ title, panes: [address, address], at }]` (note §3.4). An
address is derived from titles, never an id or a position: `[section ›] slide [› pane]`, the section only when the slide
title alone is not unique. `composePlan(doc, lens)` resolves every address to exactly one unit and piece, or names the
one that names none or two; that lens reads `broken` (`docLensEligibility`, `materialize`). The host's `rules.piece`
reads a piece's source, and its `cut` writes each composed slide (`o.compose`); the re-parse counts them. The v2 hash
binds each composed slide's title and pane sources, how many kept slides come before it and what it inherits where it
lands (`rules.inputs` with its text), so a source edit, a carried setting or a reorder drifts the lens.
A lens that composes is a cut (`lensKind`; `validateRegistry` says `rung-composes`). After a retitle, a host that advances one `Doc` by `type` keeps
`pinCompose` from before the edit and calls `followCompose` to write the new addresses; `addressOf` gives the shortest
unique address of a unit or piece. `previewLens(doc, lensId)` is the file `materialize` would write, before approval, for
the author to look at (§4.3): the Studio draws it read-only when a view composes.

Lattice's adapter is `lib/core/lente-host.mjs` (a section, a slide, a heading split, a pane), its cut
`lib/core/lente-cut.mjs`, and its writer
`docs/src/lib/lente-write.mjs`. The package's own tests
hold a second adapter with no Lattice code: a course of modules, lessons, sections and exercises. Design:
[`engineering/decisions/2026-12-11-lente-deck-state-machine.md`](https://github.com/Laticent/lattice/blob/main/engineering/decisions/2026-12-11-lente-deck-state-machine.md).

## Where things live

| File | Role |
|---|---|
| `types.ts` | the shared type surface |
| `doc.ts` | the `Doc`: `openDoc`, `type`, the `Change` record, unit ids with retirement, lazy revision and fingerprints, the outline, and the internal hooks (`docCore`) `applyOps` runs on |
| `apply.ts` | the `@laticent/lente/apply` entry: `applyOps`, the op and receipt shapes, the address resolver and the planner |
| `tags.ts` | per-slide tag parse + `applyTag` writer, over a `LensTagCarrier` (where a tag lives). The default reads and writes a `<!-- _lens: … -->` comment; a host installs its own with `setLensTagCarrier` (Lattice: the slide's `<!-- @meta{lens=…} -->` record, `docs/src/lib/lente-host.ts`) |
| `registry.ts` | the front-matter `lenses:` block parse / emit / upsert (Lente is the sole writer), and the lens gate `lensRegistryUnchanged` |
| `project.ts` | the read path — `lensPairs`/`lensSlides`/`lensIndices`, `readerLenses`, `approvalHash`, eligibility, and the ladder (`lensKind`, `ladderRungs`, `lensEscapees`, `deeperLens`) |
| `approve.ts` | approval v2, `select` membership (`lensMembers`), `docLensEligibility` and the migration rule |
| `materialize.ts` | `materialize` and `lensKeep`: one lens out as its own document, over the host's `cut` |
| `compose.ts` | Compose: `parseCompose`, the derived-address resolver `composePlan`, `addressOf`, and `pinCompose`/`followCompose` for a retitle |
| `builder.ts` | the fluent `lens()` front door — a pass-through over `project.ts` (read-path only) |
| `suggest.ts` | the suggest path — the no-AI heuristic rule table (a separate module) |
| `validate.ts` | `unknownLensTokens`, `validateRegistry`, `validateLadder`, `rebaseLensTags` |
| `hash.ts` | a pure, dependency-free SHA-256 (deterministic in Node + browser) |
| `index.ts` | the curated public surface |

Everything is covered by co-located `*.test.ts` (vitest), including the caption-coupling invariant
(`lensPairs` is a predicate filter, so author indices stay unique and monotonic) and the
registry round-trip (`parseLensRegistry(emitRegistry(x))` ≡ `x`).

## License

AGPL-3.0-only. The full text ships as `LICENSE` in the package.
