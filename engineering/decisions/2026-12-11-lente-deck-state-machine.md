---
status: proposed
summary: >
  Lente becomes the deck's state machine: one incremental object that holds a deck's outline (sections, written
  slides, panes), its source pages and every view cut from them, and hands out either the deck with its views or one
  materialized view. It builds on the slide spine (2026-11-28, whose four forks the owner settled) and adds what that
  note left out: sections, logical, physical and composed views, the two hand-overs, budgets per keystroke measured
  from today's code, how each persona and surface calls it, and its boundary with Fuoco. Lente owns what the document
  and its views ARE; Fuoco owns where a reader IS in one of them. A Lente view becomes the outline a Fuoco hub
  follows, so the index-keyed lens seam in the Studio goes. Recommends the object design (B) over pure functions (A)
  and a merge into Fuoco (C), no build before 1.0, and puts eight questions to the owner, each with a recommendation.
companion:
  - ./2026-11-28-slide-spine-on-segno.md
  - ./2026-07-13-lente-reader-lenses.md
  - ./2026-08-25-lens-view-defaults-and-depth.md
  - ./2026-10-15-fuoco-focus-sync.md
  - ./2026-10-23-fuoco-owns-preview-state.md
  - ./2026-11-17-use-case-layer.md
---

# Lente, the deck's state machine (2026-12-11)

**Asked.** The owner wants Lente to become "the state machine for the deck" (#3528, rulings of 2026-11-17,
2026-11-23 and 2026-11-25), and asked the 🔭 Lente Desk for three things, in detail: how it works, how each person and
surface uses it, and its relationship with Fuoco. This note answers all three. It builds nothing. The owner said the
build waits until after 1.0 (`followups.d/3456-p2-lente-outline-and-views.md`); §13 asks whether any of it should come
sooner.

**What is already settled, and not reopened here.**

| Settled | Where | What it means for this note |
|---|---|---|
| The slide spine grows **inside Lente**, fed Segno's deck model and Lattice's rules through a `lib/core` host adapter | `2026-11-28-slide-spine-on-segno.md` §1, fork 1 (owner: B) | #3528's question 1, "where it lives", is answered |
| Slide **ids stay in memory**, per session; fingerprints find slides across sessions | same, §2, fork 2 (owner: A) | #3528's question 2 is answered |
| The spine counts **source pages**; a render owns the pages only it can know, and `pageOf` maps them back | same, §7, fork 3 (owner: D) | #3528's question 3 is mostly answered; §6 here finishes it |
| Addresses resolve once against the base revision; `applyOps` is atomic and returns receipts | same, §3, §5, fork 4 (owner: A) | structural edits are designed; this note uses them |
| The machine says **lens**, the reader reads **view** | `2026-08-25-lens-view-defaults-and-depth.md` summary, decision 1 | used in §10's naming answer |
| A reader never sees a lens a person has not approved, and an ineligible lens fails closed | `2026-07-13-lente-reader-lenses.md` §6 | holds for every new kind of view (§4.4) |

The spine note designed the slide layer: written slides, heading sections, panes, hidden slides, ids, addressing,
`applyOps`, receipts and two views (`written`, `pages`). **This note designs the layers around it**: sections of the
deck, the view algebra, composed views, the two hand-overs, the budgets, the personas and surfaces, and the line with
Fuoco.

## The answer in eight lines

1. Lente holds **one object per open deck**: text, Segno model, outline, ids and view caches, updated by edit, never
   rebuilt by re-reading the deck (§2, §3).
2. The outline has four levels: **deck, section, slide, pane**. A section is a run of slides that a divider slide
   opens. Pages are not a level; they are what a **physical view** makes (§2).
3. A view is three optional parts: **select** (which slides or panes), **layout** (how they become pages) and
   **compose** (new slides made from panes). Lenses are one kind of select (§4).
4. Two ways out: **`handOver`** gives the deck with its approved views, for a receiver that switches views itself;
   **`materialize`** gives a new deck holding one view and nothing else (§5).
5. The editor and the export stop counting pages on their own: both read one physical view, and a render's extra
   pages map back through `pageOf` (§6).
6. Budgets: a keystroke costs **≤ 1 ms at p95 on a 100-slide deck and ≤ 3 ms on a 1,000-slide deck**, all of Lente
   included; today's outline alone costs 0.70 and 2.69 ms (§7).
7. **Lente owns what the document and its views are; Fuoco owns where a reader is in one view.** A Lente view
   becomes the outline a Fuoco hub follows, with Lente's ids (§10).
8. In Lente's API the word is **lens**. Fuoco's word for a widget becomes **surface**, and the player's
   reading modes become **modes**. "View" is left to readers (§10.4).

## 1. What today's code does, and where it breaks

**Three owners of structure, none of them whole.**

| Owner | Holds | Where |
|---|---|---|
| The deck outliner (Studio) | written slides as units with numeric ids carried by offset, heading sections as parts | `docs/src/lib/deck-outline/deck-outline.ts:83-125`, `:247`, `:349` |
| Fuoco's `Outline` contract | units, parts, `partBase`, and the id minting both outliners use | `docs/src/lib/fuoco/outline.ts:19-51`, `:78`, `:225` |
| Lente (reader lenses) | which written slides a lens shows, by author index, behind an approval hash | `docs/src/lib/lente/project.ts:30`, `:63`, `:74` |

**Where they disagree or fall short.** The census in §11 lists every splitter and counter. The defects that matter for
the design:

- **Lenses reach Fuoco by position.** The Studio hands the hub the author indices a lens shows
  (`StudioShell.tsx:2364`, `viewChunks`) as `StepOptions.view` (`docs/src/lib/fuoco/hub.ts:121-122`), and maps rail
  and minimap picks through `viewChunksRef.current.indexOf(...)` (`StudioShell.tsx:3903-3904`). An index is only
  right until the next structural edit.
- **A deleted slide hands its place to a neighbor.** When the focused unit's id is gone, the hub falls to the unit
  at the same index (`hub.ts:463-471`). The spine note's red team showed the outliner can also hand a deleted
  slide's id to its neighbor (`2026-11-28-slide-spine-on-segno.md` §0).
- **Approval breaks on edits a reader cannot see.** `approvalHash` puts each member's **author index** in its
  pre-image (`project.ts:67`), so inserting a slide that is in no lens, ahead of a lens's members, de-approves that
  lens. The reader's deck did not change.
- **Approval rehashes the whole lens on every check.** `lensEligibility` recomputes the hash over every member slide
  (`project.ts:74-87`). On a 1,000-slide deck that is 1.1 ms each call (§7).
- **Lens tags are read through a global.** `setLensTagCarrier` swaps a module-level carrier (`tags.ts:120-124`), so
  two hosts in one process (a test and Lattice, or two documents with different carriers) cannot coexist. A
  general-purpose library cannot keep that.
- **Nothing outside the Studio knows about lenses.** No `--lens` flag exists; the player and every export drop lens
  membership (`lattice.js:2780-2786` filters hidden slides only; `lib/export/player-core.mjs` has no lens code).
  #1853 and #1854 asked for both.
- **Panes have no identity.** A pane's slot is a hash of the whole source plus a counter (`lib/core/panes.js:161-169`,
  `:692`), there to stop forgery, not to name a pane. Nothing can point at "the chart pane of slide 7".
- **Sections are not a thing.** A divider slide marks a section for the audience
  (`lib/components/anchor/divider/divider.docs.md`), but no code groups slides under it, so no outline, table of
  contents or "skip to section" can be built.

## 2. The model

### 2.1 Levels

| Level | What it is | Identity | Derived from (Lattice adapter) |
|---|---|---|---|
| **Deck** | the whole document | its revision (spine §4) | the text |
| **Section** | a run of written slides opened by a section slide, up to the next one | the id of the slide that opens it; the run before the first opener is the **lead section**, id `lead` | a slide whose component is `divider` (any variant but `light`, which the divider docs call "a narrower re-focus within a section") opens a section |
| **Slide** | one written slide, the unit an author moves | session id `s<n>~<nonce>` (spine §2) | Segno's deck model boundaries (spine §1) |
| **Part** | one heading section of a slide under `split: headings` | `(slide id, k)` | `headingSplitPoints` over the slide's model tokens (spine §1) |
| **Pane** | one of a panes slide's two panes | `(slide id, n)`, `n` 0 or 1 | the `<!-- pane: … -->` markers (`lib/core/panes.js:1-16`) |
| **Page** | one page a physical view makes | a position in that view, never an address for an edit (spine §2) | §6 |

Two words change from the spine note, both to stop a collision:

- The owner's table in #3528 uses **section** for a run of slides under one heading. The spine note used "section"
  for a heading split inside one slide. This note gives the owner's meaning the word, and calls the heading split a
  **part**, which is Fuoco's word for the same thing (`outline.ts:5`, `:31`). The address form becomes
  `{ slide, part: k }`. Nothing is built yet, so nothing migrates (question 1, §13).
- **Page** means only a physical page. The deck outliner calls a part a "page" today
  (`DECK_KINDS = { unit: 'slide', part: 'page' }`, `deck-outline.ts:125`); that label moves to the physical view.

**Why sections are derived, not authored.** A deck already marks its sections with divider slides, for the audience.
A second marker (a front-matter list, a `@meta{section=…}` field) would be a second truth that drifts from what the
room sees. The adapter's rule can grow (a `title` slide, a `topic` slide) without a format change. An author who wants
a section with no divider on screen hides the divider (`<!-- hide -->`): it still opens the section.

### 2.2 The state

Lente's state for one open deck is:

```
DeckState = {
  text, revision                     the source and its hash (spine §4)
  model                              Segno's DeckModel, updated per edit (lib/core/deck-model.mjs)
  slides[]   { id, from, end, hidden, parts[], panes[], fingerprint? }     fingerprint lazy (spine §4)
  sections[] { id, first, last }     slide index ranges
  registry                           the views the deck declares (lenses: today; §4.5)
  caches     per revision: each view's projection, each slide's hash
}
```

Everything is immutable per revision. A new revision shares every slide record the edit did not touch.

### 2.3 Transitions

There are exactly two ways the state moves, as the spine note set out (§2 there):

| Transition | Who calls it | What it does | Ids |
|---|---|---|---|
| `deck.type(text, span?)` | an editor, for every keystroke or paste | updates the model over the edited slide (`updateDeckModel`, `lib/core/deck-model.mjs`), rebuilds only the slide records and sections the span touched | guessed by the typing passes, with retirement (spine §2) |
| `deck.apply(ops, { base })` | the palette, the rail, the chat, a CLI command | runs the spine's `applyOps` (spine §5) | carried exactly |

Both return the next `DeckState` and a **change record**:

```ts
type Change = {
  revision: string; base: string;
  slides: { added: SlideId[]; removed: SlideId[]; moved: SlideId[]; edited: SlideId[] };
  sections: { changed: boolean };
  views: { invalidated: ViewId[]; deapproved: ViewId[] };   // deapproved: advisory, as spine §6
};
```

A host that only shows an outline reads `slides` and `sections`. A host that shows a view reads `views`. Nobody
diffs two outlines to find out what happened.

## 3. The state machine, drawn

```
            editor keystroke                       palette / rail / chat / CLI
                  │ type(text, span)                       │ apply(ops, {base})
                  ▼                                        ▼
        ┌───────────────────────────────── Lente: DeckState ─────────────────────────────────┐
        │  Segno DeckModel ─► slides (ids, parts, panes, hidden) ─► sections                  │
        │                                    │                                                │
        │                  registry ─► views: select ∘ layout ∘ compose  (memo per revision) │
        └──────┬──────────────────────┬──────────────────────┬──────────────────────┬────────┘
               │ outline()            │ view(id)             │ handOver(ids)        │ materialize(id)
               ▼                      ▼                      ▼                      ▼
        rail, TOC, chat's read   a Fuoco outline         deck + approved views   a new deck: one view,
                                 (§10), page count       (Studio, HTML player)   nothing else (PDF, share)
```

## 4. Views

### 4.1 One shape

A view is a record with three optional parts. Lattice stores it in the deck's front matter, in the `lenses:` block that
Lente already owns (`2026-07-13-lente-reader-lenses.md` §8, "registry ownership"). Every field below is additive to
today's lens record (`docs/src/lib/lente/types.ts:33-60`), so a deck written today reads the same.

```ts
interface LensDef {                     // today's record, unchanged …
  id: string; label: string; base: 'none' | 'all';
  single?: boolean; hidden?: boolean; order?: number; kind?: 'rung' | 'cut'; approved?: string;
  // … plus
  select?: Select;                      // absent: today's tag membership (base + per-slide tags)
  layout?: Layout;                      // absent: the deck's own size and split
  compose?: ComposedSlide[];            // absent: no new slides
  for?: Persona[];                      // who it is meant for; absent: anyone (§4.6)
}
```

### 4.2 Select, the logical view

| Select | Meaning | Today |
|---|---|---|
| tags (the default) | a slide is in when its tag says so, against the lens's base | `memberOf`, `project.ts:12` |
| `{ sections: [id…] }` | every slide of the named sections | new |
| `{ range: [from, to] }` | written slides from one address to another, inclusive | new |
| `{ union / intersect / minus: [Select…] }` | set algebra over the above | new |
| `{ hidden: true }` | include hidden slides (an author's preview only; never reader-eligible) | new |

The result is always a **predicate filter over the author order**, the invariant the lens note locks
(`2026-07-13-lente-reader-lenses.md` §8: "`lensPairs` MUST be a predicate-filter"). Selects never reorder or duplicate.
Reordering is what compose is for.

Hidden slides leave every reader view, as today (`lib/engine/slides.js:321-333`): the select runs after the hide.

**What the chat reads is a view too.** The chat's tools call `view('chat')`, a built-in select whose ids and
fingerprints are the only ones the chat may address (spine §3: "Views bound what a caller can see").

### 4.3 Layout, the physical view

A layout says how the chosen units become pages:

```ts
interface Layout {
  size?: string;            // the deck's size: wide, square, portrait, story, mobile …
  split?: 'rule' | 'headings';   // today's `split:` (lib/core/resolve-split.mjs)
  panes?: 'together' | 'apart';  // derived from size today (panes.js:39-43); a layout may only make it stricter
}
```

`pages(view)` is the source-side page list for that layout: parts per the split, panes apart at every size but wide
(`lib/core/panes.js:39-43`, `installPaneSplit` at `:584`), hidden slides out, empty slides kept as the engine renders
them (spine §7). Each page is `{ slide, part, pane? }`. §6 explains why this one function ends the export trouble.

### 4.4 Compose, a new slide from panes

A composed slide takes panes or parts from slides and lays them out as one new slide, without copying or editing the
source:

```yaml
lenses:
  recap:
    label: Recap
    base: none
    compose:
      - title: Where we landed
        panes: [ { from: q3-revenue, pane: 0 }, { from: churn, pane: 1 } ]
        at: end            # or: { after: <name> }
    approved: sha256:…
```

**How a composed slide names its source.** Ids are memory-only (fork 2), so a front-matter record cannot hold one.
Three choices:

| | Reference by | Holds across | Cost |
|---|---|---|---|
| A | an author **name** on the source slide, a new `@meta{name=…}` field (lint keeps names unique) | edits, moves, reloads, `git merge` | one optional field, written only on slides something composes from |
| B | the source slide's fingerprint | nothing: any edit to the source breaks it | none, and useless after the first edit |
| C | the source slide's number | nothing: any insert above it re-points it | none, and wrong without warning |

**Recommendation: A** (question 4). A name is not an id: the author writes it, as they write a heading. It does not
undo fork 2: the spine still keys every slide by its session id, and a name is only how a front-matter record finds a
slide. It is the same contract as a link-reference label.

**When the source changes.** The composed view's approval hash covers the composed slide's content, which is the source
pane's content. Edit the source pane and the view **drifts and fails closed** (§4.5), exactly as a lens does when a
member slide changes. The author sees it in the Lenses panel, previews the new recap, and approves again. A renamed or
deleted source is `NOT_FOUND` at validation, and the view is unavailable with reason `broken`.

**What a composed slide is, rendered.** The engine already renders a two-pane slide (`panes.js`). Lente writes the
composed slide as an ordinary panes slide, `<!-- panes -->` plus two `<!-- pane: … -->` blocks copied from the sources,
into the **projection**, never into the source. Only two panes fit, because a panes slide holds two
(`panes.js:213`); a three-pane composition waits for the engine.

### 4.5 Approval survives change, and only the right change

Today's approval hash binds `[lensId, base, [[authorIndex, slide]…]]` (`project.ts:67`). Two problems (§1): an
unrelated insert de-approves, and every check rehashes everything.

**Proposed pre-image:** `[lensId, base, layout, [slideHash…], [composedHash…]]`, where `slideHash` is the hash of the
member slide's normalized text (the spine's one normalization, spine §3) and is cached per slide per revision.

- **Order stays bound**: the list is in author order, so a reorder of members drifts.
- **Unrelated slides are free**: a slide outside the lens moves no member's hash.
- **Layout is bound**: a reader approved pages, so changing the lens's size or split drifts.
- **A keystroke costs one slide hash**: the edited slide's, only if it is a member, only when someone reads the view.

**Migration.** A deck approved before this change carries a hash of the old pre-image. The read path checks the new
form first, then the old one; a match on the old one is valid and the next Approve writes the new form. Nothing
de-approves on upgrade. (Question 5.)

This keeps everything the 2026-07-18 correction says: the hash detects drift, not forgery; the person clicking Approve
is the human-in-the-loop guarantee (`2026-07-13-lente-reader-lenses.md`, correction 1).

### 4.6 Persona views

The owner names four people (#3528 §Personas). Which views are built in:

| Built-in | For | What it is |
|---|---|---|
| `full` | anyone | the identity, as today (`types.ts:111`) |
| `author` | the author | `full` plus hidden slides, dimmed; never reader-eligible |
| `presenter` | the presenter | the presenting view, with notes and the next page (not a select: a surface over the chosen view, §8.2) |
| `chat` | the chat and agents | what the chat may read and address (§4.2) |

**Recommendation: nothing else is built in** (question 6). "The room" and "not in the room" are not views. They are
two ways of receiving one: the room watches the presenter's view through the presenter's position; someone outside
gets a hand-over or a materialized view. Every audience view (brief, evidence, the ask) stays authored and approved, as
the lens note decided. A built-in "for executives" view would be a machine choosing what a reader sees, which is the
thing the human gate exists to stop.

## 5. The two ways out

### 5.1 `handOver(deck, viewIds?)` — the deck with its views

Returns the full deck plus the definitions and projections of every **reader-eligible** view named (default: all of
them). For a receiver that switches views itself: the Studio, and the HTML player.

- **What it guarantees**: every view in it is approved and not drifted at the moment of hand-over; an ineligible one
  is left out, with its reason in a manifest, never shown in place.
- **What it does not**: it hides, it does not withhold. A receiver holds every slide's bytes
  (`2026-07-13-lente-reader-lenses.md`, correction 2). The player's lens picker says so to the author before export.
- **The player (#1854)**: the export embeds each view's page list as data; the player's picker switches between them.
  Membership survives the export boundary as page lists, not as tags, so the player needs no Lente code. The player's
  present, read-slides and read-article modes (`player-core.mjs:2858`) stay; a view and a mode combine.

### 5.2 `materialize(deck, viewId)` — one view and nothing else

Returns **a new deck source** that holds only that view: its slides in view order, its composed slides written out, its
pages renumbered 1..N, and nothing a reader of that view was not meant to have. For a reader who must not receive the
rest: a PDF handout, a deck sent outside the company, a share link served by a host.

What it strips, and why:

| Stripped | Why |
|---|---|
| every slide not in the view | the point |
| the `lenses:` block and every slide's lens tag | membership of other views is information about withheld slides |
| speaker notes, unless the receiver is a presenter | notes are the author's; a handout policy can keep them |
| comments and review state | the author's workspace |
| link-reference definitions no kept slide uses | a definition names a URL from a withheld slide |

It fails closed, with one named reason, as #1853 asks: `unknown`, `hidden`, `unapproved`, `empty`, `drifted`, and the
new `broken` (§4.4). A materialized deck is an ordinary deck: the engine renders it, the lint checks it, and its page
count equals `pages(view).length` at `wide` by construction.

**This is true withholding**, which the lens note says client-side projection is not (correction 2). The CLI path and
any server-side share get it. A Studio share made in the browser materializes before it builds the file, so the file
never holds a withheld byte.

**And it fixes #2053** for every materialized output. #2053 is that slide CSS selecting by position
(`section:nth-of-type(3)`) lands on a different slide once earlier slides are dropped, and no text or markup diff can
see it. A materialized deck is rendered as a deck of its own: positions are its positions, and the cross-slide check
the issue asks for can run on what will actually be shown. For `handOver` (the player switching views), the bound
stays: the stylesheet is the whole deck's, so positional CSS still resolves against the full list. §12 says what the
design does there.

## 6. Pages, and the export trouble

The owner: "we have had trouble with this and the export". Here is the trouble, on one deck. Six written slides;
slide 2 has two `##` headings; slides 4 and 5 are hidden; slide 6 is a panes slide; the deck is `portrait`. (Fixture
F1 of the spine note, with a second hidden slide and a pane slide.)

| Who counts | What it counts | Count | Where |
|---|---|---:|---|
| `deck-ops.slideCount`, the lint, the chat's `slideCount`, the share sheet | written slides, hidden included | 6 | `deck-ops.ts:340`, `docs/src/lib/deck-lint.ts:46`, `docs/src/components/studio/ai/mastro-edits.js:339`, `ShareSheet.tsx:202-205` |
| the deck chip (`studio-store.slideCount`, "the PDF's") and `deck-ops.renderedCount` | heading parts, hidden included, panes not split | 7 | `studio-store.ts:266-270`, `deck-ops.ts:258` |
| the engine and the PDF at `portrait` | panes split before slides form, then heading parts, hidden left out | 6 (1, 2a, 2b, 3, 6a, 6b) | `panes.js:584-585`, `lib/engine/slides.js:321-333`, `lattice.js:2243-2249` |
| the same deck exported at `wide` | panes stay together | 5 | `panes.js:585` |
| the PDF at `portrait`, any slide that overflows | plus the structural and measured split's pages | ≥ 6 | `lib/engine/structural-split.js`, `docs/src/lib/measured-split.ts` |
| the preview's page label | reconciles `slideCount` with `paneCounts`, and shows "1 of 1" when they do not line up | varies | `docs/src/playground/single-slide-render.ts:1955-1985` |

Two of the counts read 6, and they name different slides: the share sheet's sixth is the panes slide whole, the
PDF's sixth is its second pane. The share sheet's comment says its count "matches exactly what the export embeds"
(`ShareSheet.tsx:202-205`); on this deck it does not.

Four answers to "how many pages". After this design there is one source-side answer and one render-side translation:

- **`pages(view)`** counts the source side once: parts, panes apart at this size, hidden out. **6** at `portrait`,
  **5** at `wide`, each naming its slides. The deck chip,
  narration, rehearsal, the editor's "page 3 of 6" and the export's expected count all read it.
- **`pageOf(view, stamp)`** maps a render's page stamp (`data-lattice-slide="N.k"`, spine §7) back to
  `{ slide, part, pane, k }`. The structural auto-split and the measured split (`fit: pack`, #2988) only exist in a
  render, so the render keeps them; anything that shows "page 7 of 9" asks `pageOf` which slide page 7 is.
- **A test holds them together**: at `wide`, where nothing auto-splits, the engine's shown numbers equal `pages`; at
  every size, `pageOf` round-trips every stamp (spine §9 slice 6).

The size is part of the view's layout (§4.3). That closes the case the spine note did not: the editor at `wide` and an
export at `portrait` count different pages **on purpose**, and now each says which layout it counted.

## 7. Super fast: the budgets

**Measured today** (this branch, `.scratch/lente-bench`, Node 22, this container; the gallery baseline deck tiled to
size; 200 keystrokes at the middle of the deck, each one character):

| Deck | Characters | Full outline build | Outline update per key, p50 / p95 | `lensPairs` | `approvalHash` | `lensEligibility` |
|---|---:|---:|---:|---:|---:|---:|
| 10 slides | 4.8 K | 5.5 ms (cold) | 0.07 / 0.24 ms | 0.04 ms | 0.06 ms | 0.05 ms |
| 100 slides | 50 K | 4.3 ms | 0.35 / 0.70 ms | 0.15 ms | 0.16 ms | 0.15 ms |
| 1,000 slides | 507 K | 25 ms | 1.34 / 2.69 ms | 1.1 ms | 1.2 ms | 1.1 ms |

The outline update is incremental in parsing (the bench's `parses/key` is 1 and `deckParses` 0,
`test/benchmark/baseline.json`), but it still grows with the deck: it rebuilds the unit array and shifts every offset
after the edit. The lens calls are linear by design.

**Budgets** (the bench scenario holds them, HARD RULE #19):

| Operation | 100 slides | 1,000 slides | How |
|---|---:|---:|---|
| `type()`: model, slides, sections, active view, change record | **≤ 1 ms p95** | **≤ 3 ms p95** | the outline's own cost today plus about 0.3 ms; slide records after the edit are shared, with offsets stored relative to a per-block base so a keystroke shifts one number per block, not per slide |
| `apply()`: one structural op | ≤ 2 ms | ≤ 8 ms | one region re-read; ids carried, not guessed |
| `view(id)` read after a keystroke | ≤ 0.2 ms | ≤ 0.5 ms | a view's projection is memoized per revision, and a keystroke inside one slide invalidates only that slide's membership |
| `eligible(id)` | ≤ 0.2 ms | ≤ 0.5 ms | §4.5's per-slide hashes; at most one hash per keystroke |
| `pages(view)` | ≤ 0.2 ms | ≤ 1 ms | parts and panes are per-slide facts already held |
| `materialize(id)` | ≤ 5 ms | ≤ 30 ms | linear, once per export; render excluded |
| hostile input: 8,000 unclosed `<div>`s | ≤ 3 ms p95 | | the bench's existing scenario (`engine-bench.mjs:174`); Segno's deck model is bounded by markdown-it's own rules, held by work-count ladders (`docs/src/lib/segno-languages/README.md:170-181`) |

The 1 ms at 100 slides is the line that matters: a 60 Hz frame is 16.7 ms, and the Studio's measured edit path already
spends 24 ms before the preview changes (`2026-10-23-fuoco-owns-preview-state.md`, "How an edit travels today"). Lente
must not show up in that number.

**What makes it fast, in one list:** Segno's incremental model (no re-parse), shared immutable slide records, ids
carried by ops, per-slide hashes, memo per revision, and laziness: nothing is hashed or projected until a caller
reads it.

## 8. The API, general purpose

### 8.1 The core knows units, not slides

Lente's core knows **a document of nested units and the views cut from them**. It does not know Markdown, slides or
Lattice. A host plugs in an adapter that extends the spine's three seams (spine §1: `DeckSource`, `SlideRules`,
`Parsers`):

```ts
// the host says what its levels are and how to find them
interface DocAdapter<Unit = unknown> {
  kinds: { group: string; unit: string; part: string; piece: string };  // Lattice: section, slide, part, pane
  parse(text: string): DocSource;                         // spine's DeckSource: units' ranges and tokens
  update(prev: DocSource, text: string, span?: EditSpan): DocSource;    // incremental; Lattice: updateDeckModel
  rules: {
    hidden(u: Unit): boolean;
    parts(u: Unit): number[];                             // offsets; Lattice: headingSplitPoints
    pieces(u: Unit): Range[];                             // Lattice: panes
    opensGroup(u: Unit): boolean;                         // Lattice: a divider slide
    tags(u: Unit): string | null; writeTags(u: string, tokens: string): string;   // replaces setLensTagCarrier
    name(u: Unit): string | null;                         // §4.4; Lattice: @meta{name=…}
  };
  layout(view: Layout): PageRules;                        // Lattice: which pieces split at which size
  parsers: { body(text: string): DocSource; frontMatter(text: string): { lenses: unknown } };  // spine §1
  write(pieces: WrittenDoc): string;                      // materialize's output; Lattice: a deck source
}

function openDoc<U>(adapter: DocAdapter<U>, text: string, opts?: { session?: string }): Doc;

interface Doc {
  readonly revision: string;
  type(text: string, span?: EditSpan): { doc: Doc; change: Change };
  apply(ops: Op[], o: { base: string }): { doc: Doc; change: Change; receipts: OpReceipt[] } | Refusal;
  outline(): OutlineTree;                                 // groups → units → parts, pieces; ids; titles
  lenses(): LensDef[];                                    // the registry, built-ins first
  view(id: string, o?: { author?: boolean }): Projection; // reader path fails closed; author path previews
  pages(id: string, layout?: Layout): Page[];             // layout overrides the view's own (§4.3)
  pageOf(id: string, stamp: string, layout?: Layout): PageRef | null;
  nearestIn(id: string, unit: UnitId): UnitId | null;     // the member at or before a unit, in author order (§10.3)
  asOutline(id: string): Outline;                         // a Fuoco outline of this view (§10)
  handOver(ids?: string[]): HandOver;
  materialize(id: string): { text: string; pages: number } | Unavailable;
}
```

**Instance state, not globals.** The adapter replaces `setLensTagCarrier`'s module-level carrier (`tags.ts:122`), so
two hosts in one process each keep their own.

**What stays.** Today's pure functions (`lensPairs`, `lensEligibility`, `approvalHash` and the rest,
`docs/src/lib/lente/index.ts:17-41`) keep working on a string array, and become thin calls into a `Doc` opened on
those slides. Lente is published with 1.0 as reader lenses (#3449); none of its 1.0 API breaks.

### 8.2 Lattice is the first user; another domain is the test

- **Lattice's adapter** is `lib/core/lente-host.mjs`, as the spine note names it (spine §1). The CLI and the Studio
  import the same file (HARD RULE #1).
- **The proof that it is general** is a second adapter in Lente's own tests, with no Lattice code: a **book** (part,
  chapter, section, figure). A chapter is a unit, a book part is a group, a figure is a piece; a view is "the
  instructor's edition" or "chapters 3 to 5"; `materialize` gives a sample chapter with nothing else in it. The spine
  note already requires a fake `DeckSource` test (spine §9, slice 1); this extends it to the whole API.
- **What Lente reuses**: Segno's deck model for parsing (through the adapter, never imported by the core), Lente's
  own synchronous `sha256Hex` (`docs/src/lib/lente/hash.ts:42`), Filo's `History` for one changeset per undo step
  (spine §5), and Fuoco's `Outline` type at the edge to a hub (§10). No new parser, no new dependency in the core.

## 9. How it is used

Each walk-through names the calls. `doc` is the Lente `Doc` the host opened.

### 9.1 The author, in the Studio

1. Opens a deck: `doc = openDoc(latticeAdapter, text)`. The rail, the outline panel and the table of contents read
   `doc.outline()`: sections, slides under them, parts and panes, each with an id and a title.
2. Types in the editor: each keystroke calls `doc.type(text, span)`. The rail re-renders the slides in
   `change.slides.edited`; nothing else does.
3. Drags slide 7 above the section "Results": `doc.apply([{ op: 'slide.move', slide: id7, after: idOfLastBefore }],
   { base })`. The receipt says the move landed; `change.views.deapproved` lists `brief`, because slide 7 is in it and
   moved. The Lenses panel marks `brief` drifted.
4. Builds a recap: adds `name=q3-revenue` and `name=churn` to two slides (one field each, from the slide's settings),
   adds a `recap` lens with a `compose` entry, previews with `doc.view('recap', { author: true })`, and clicks Approve.
   Approve writes the hash the read path computes; the edit path cannot write it (spine §5's gate).
5. Asks "how many pages at portrait?": `doc.pages('full', { size: 'portrait' })`. The chip shows 6; the export will produce 6 plus
   whatever the measured split adds, and says which.

### 9.2 The presenter

1. Opens Present on `brief`: `doc.view('brief')` (reader path: fails closed if `brief` drifted, so a presenter cannot
   show an unapproved cut).
2. The presenter's surfaces (the stage, the notes, the next-page strip, the outline drawer) all follow **one Fuoco
   hub** whose outline is `doc.asOutline('brief')`. Notes are each slide's own `@note` (`lattice-speaker-notes`
   skill); the outline drawer shows the brief's sections, not the full deck's.
3. "Where am I?": the hub's focus names a slide id and a part; `doc.pages('brief')` turns it into "page 4 of 9".
4. Jumps to a backup slide not in `brief`: the presenter switches the view, not the position. The hub re-takes
   `doc.asOutline('full')` and keeps the focus on the same slide id (§10.3). Going back keeps it again.

### 9.3 The people in the room

They see one surface: the stage on the screen or a follower's device. It shows the presenter's view, at the
presenter's position. The position travels by the present transport (`lib/core/present-transport.mjs`), not by Lente:
the follower holds the same hand-over (§5.1) and moves when told "slide id, part, page". Because the follower addresses
by **slide id within a view it holds**, an edit the presenter makes during the talk (fix a typo) does not throw the
room onto the wrong slide. Ids are per session (fork 2), so the transport sends the presenter's session with each
position, and a follower with a different session matches by fingerprint (spine §3).

### 9.4 The people not in the room

Two cases, and the author picks:

- **They may explore**: `doc.handOver(['full', 'brief', 'evidence'])`, exported as the HTML player (#1854). They pick
  a view from the player's picker, and read it in present, read-slides or read-article mode.
- **They get one view and nothing else**: `doc.materialize('brief')`, exported as a PDF or a player with one view
  (#1853). The file holds no withheld byte.

### 9.5 The CLI export

```
lattice deck.md --lens brief out.pdf
```

1. `doc = openDoc(latticeAdapter, readFile('deck.md'))`.
2. `m = doc.materialize('brief')`. If it is unavailable, exit non-zero with the reason (`unapproved`, `drifted` …),
   never a fall-back to the full deck (#1853).
3. Render `m.text` with the ordinary engine. The page count of the PDF must equal `m.pages` plus the render's own
   split pages, each of which `doc.pageOf` resolves. A mismatch is a failed export, not a warning.

`lattice deck.md --views full,brief out.html` calls `doc.handOver([...])` and writes one player with both.

### 9.6 The chat and agents

1. Reads the deck: `doc.view('chat')`, then `doc.outline()` restricted to that view: ids, fingerprints, titles,
   sections, page numbers.
2. Edits: `doc.apply(ops, { base: revision })`, ops addressed by id or by fingerprint and ordinal (spine §3). A stale
   base is `STALE`; an edit that would change an approval is `GATED` (spine §5).
3. Reports back with the receipt: which slides moved, which lenses went unavailable, what page each slide is now.
4. An agent in another process (`lattice mcp`) opens its own `Doc`; ids do not cross, fingerprints do (fork 2).

### 9.7 Summary: who calls what

| Surface | `outline` | `type` | `apply` | `view` | `pages`/`pageOf` | `asOutline` | `handOver` | `materialize` |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Studio editor and rail | ✓ | ✓ | ✓ | author | ✓ | ✓ | | |
| Studio Present | ✓ | | | reader | ✓ | ✓ | | |
| Studio share | | | | | | | ✓ | ✓ |
| CLI export | | | | | ✓ | | ✓ | ✓ |
| HTML player | | | | | | | reads one | |
| Chat and agents | ✓ | | ✓ | chat | ✓ | | | |

## 10. Lente and Fuoco

### 10.1 The boundary

**Lente owns what the document and its views are. Fuoco owns where a reader is in one of them.**

```
                 ┌──────────────────────────── LENTE (structure) ───────────────────────────┐
  deck text ───► │ Segno model → sections · slides (ids) · parts · panes → views → pages     │
                 │        type() / apply()  ──► Change { slides, sections, views }           │
                 └───────────────┬──────────────────────────────┬────────────────────────────┘
                                 │ asOutline(view)               │ pages(view), pageOf(stamp)
                                 │ (units = the view's slides,   │
                                 │  ids = Lente's ids)           │
                 ┌───────────────▼─────────────── FUOCO (position) ─────────────────────────┐
                 │ one hub per open view: focus {unit id, part, page, caret}, stamps, lanes   │
                 │   report / go / step / pages / pick          subscribe(sync | frame | idle)│
                 └───────┬──────────────┬──────────────┬──────────────┬──────────────────────┘
                         ▼              ▼              ▼              ▼
                      editor          rail         preview        minimap      ← surfaces
```

| Question | Owner | Why |
|---|---|---|
| What are the slides, their ids, their order | **Lente** | structure; the CLI needs it, and Fuoco does not run in the CLI (catalog page: "The Lattice engine and its command-line tool don't use Fuoco") |
| Which slides a reader sees, and their pages | **Lente** | views and approval are Lente's contract |
| Which slide the reader is on, which part, which page of a render | **Fuoco** | position; per tab, per hub |
| How many pages the **render** of the shown part has | **Fuoco** (reported by the preview, `hub.pages`, `hub.ts:162`) | only the render knows; Lente's `pageOf` names them |
| Where the caret is, what was picked, who moved | **Fuoco** | as today |
| Remembering or sharing position | neither: the host (the present transport, Custode #3527) | Fuoco's catalog page: "It doesn't save or share the focus" |

### 10.2 What moves, merges and stays

| Today | After | Kind |
|---|---|---|
| `deckOutliner` builds the deck's outline and mints ids by offset (`deck-outline.ts:247`, `:492`) | Lente's `asOutline(view)` is the outliner; ids come from Lente | **moves** to Lente (the spine's slice 1 already turns `buildDeckIndex` into an adapter) |
| `nextUnitId`, `carryIds` (`outline.ts:78`, `:225`) | stay in Fuoco for its text outliner; Lente does not use them for decks (it carries ids by op) | **stays** |
| `Outline` type (`outline.ts:42-51`) | unchanged; Lente produces it | **stays**, used at the edge |
| `StepOptions.view`, the index list a lens passes to `step` (`hub.ts:121-122`, `StudioShell.tsx:2364`) | deleted: the hub follows a Lente view's own outline, whose units are exactly the shown slides | **goes** |
| `viewChunksRef.current.indexOf(...)` in rail and minimap picks (`StudioShell.tsx:3903-3904`) | the pick carries a slide id; no index translation | **goes** |
| Deck "part" counting in two places (deck outline parts, Lente none) | one: `doc.pages(view)`; Fuoco's `partBase` is computed from it | **merges** |
| Fuoco hub, lanes, stamps, `pages` report, `go({after})` | unchanged | **stays** |
| `deck-frame.ts`, `caret-line.ts` (where a caret lands, line mapping) | stay with the Studio: they are about the editor, not structure | **stays** |

### 10.3 How a structural edit reaches Fuoco's surfaces

1. The rail drags slide 7: the Studio calls `doc.apply(ops, { base })`.
2. Lente returns the next `Doc`, the new text, and a change record where slide 7 **kept its id**.
3. The Studio sets the editor's text and calls `hub.update(text, { by: 'rail' })`.
4. The hub's outliner is `doc.asOutline(view)`; it returns the outline Lente already built for that revision. No
   re-derivation, no guessing.
5. The hub re-expresses the focus by id (`hub.ts:463-466`): slide 7 kept its id, so the focus stays on slide 7 at its
   new index. Every surface hears one change, stamped with the new revision.
6. A **deleted** focused slide is the one case the hub guesses today ("falls to the unit that now holds its old
   position", `hub.ts:463-471`). With Lente, the change record names the removed id; the host can tell the hub where to
   go (the next slide in the view) with `go(..., { after: text })`. Proposed as a small hub change, a
   `removed` hint on `update`, so the rule lives in one place.

**Switching views** works the same way: the host calls `hub.update` with the new view's outline (a different
`Outline` object for the same text). The focus unit id survives if the slide is in both views; if not, the hub lands on
the nearest member before it in author order, which Lente answers (`doc.nearestIn(view, id)`).

This needs one change in Fuoco's contract: today an outliner is a function of text (`Outliner.update(prev, text)`,
`outline.ts:65-67`). A view outline is a function of text **and** view. The adapter closes over the view, so
`Outliner` does not change; the host makes one outliner per view.

### 10.4 Does "view" mean the same thing? No. Rename.

Today the word means three things:

| Who | "View" means | Where |
|---|---|---|
| Fuoco | a widget that reports and follows: the editor, the rail, the preview | catalog page "Every view of a document agrees…"; the API names it `Origin` (`hub.ts:44`) |
| The HTML player | a reading mode: present, read-slides, read-article | `data-lp-view`, `player-core.mjs:2858` |
| Lente (the owner's word in #3528) | a selection of the deck: logical, physical, composed | this note |

**Recommendation** (question 7):

- **Lente's API says `lens`**, as the 2026-08-25 note already ruled for the machine register, and a lens now has
  select, layout and compose. Readers and the Studio say **view** ("Reader views"), as that note ruled.
- **Fuoco's prose says "surface"** for a widget. Its API does not change: the parameter is typed `Origin`, so only
  parameter names and docs move, before Fuoco publishes with 1.0. The promise reads "Every surface showing a document
  agrees on where the reader is."
- **The player's `data-lp-view` stays** (exported bytes, and it is an attribute name no reader sees), and its docs call
  the three choices **modes**.

## 11. The census this replaces

The spine note's §0 census (`2026-11-28-slide-spine-on-segno.md:31-61`) still holds in substance; a re-run on
`main` at `ad129cb` (2026-12-11) updates it. Every product splitter that **numbers** slides takes its boundaries from
`lib/core/slide-boundaries.mjs` (`splitSlideChunks` at `:364`, `separatorRanges` at `:484`, `bodyModel` through the deck
model). The rehearsal comment #3287 quotes ("the index spaces STILL do not line up") is gone. What still disagrees:

**Cutters and counters, by what they count.**

| Function | Where | Counts | Edge rule that differs |
|---|---|---|---|
| `splitTopLevel` (authoring) | `lib/authoring/slide-split.js:64` | written slides | own front-matter regex (`:27`) |
| `splitSlides` (review) | `lib/authoring/review-core.js:63` | written slides | own front-matter regex (`:71`) |
| `splitSlides` (slice equivalence) | `lib/diagnostics/slice-equivalence-core.mjs:62` | written slides | |
| `splitSlides` (Studio lint) | `docs/src/lib/deck-lint.ts:46` | written slides | keeps a leading chunk the engine drops (`:57-61`), on purpose: dropping it would delete a link definition on a rejoin |
| `splitSlides` / `countSlides` (coach) | `docs/src/components/studio/coach/coach-core.ts:142`, `:145` | written slides | as the Studio lint |
| `deckSlides` | `docs/src/components/studio/mastro-agent.ts:136` | written slides | |
| `splitTopLevel`, `sliceSlide`, `slideCount` (chat edits) | `docs/src/components/studio/ai/mastro-edits.js:78`, `:345`, `:339` | written slides | a copy of the authoring `splitTopLevel`; own front-matter regex (`:20`) |
| `slideCount` (deck chip) | `docs/src/components/studio/studio-store.ts:267` | heading parts, **hidden included** | calls itself "the PDF's" (`:266`) |
| `slideCount`, `renderedCount` (deck ops) | `docs/src/components/studio/deck-ops.ts:340`, `:258` | written slides; heading parts | |
| `buildDeckIndex` / `updateDeckIndex` | `docs/src/lib/deck-outline/deck-outline.ts:287`, `:349` | written slides as units, heading parts as parts | keeps the Studio lint's leading-chunk rule (`rawChunks`, `:207-216`) |
| `parseSlides` (rehearsal) | `docs/src/components/studio/present/rehearsal.js:68` | written slides | **drops empty slides** (`:71`), which the engine renders |
| `splitSourceToSections` (CLI narration) | `lib/core/section-source-split.js:59` | heading parts | drops a leading group when it trims empty (`:78`), not when it holds no tokens |
| `foldPaneSplits` | `docs/src/components/studio/narration-projection.ts:154` | pane pages | folds only when pane pages account for every section |
| `pane-pages.ts`, `paneCounts` | `docs/src/components/studio/pane-pages.ts:1-20`, `single-slide-render.ts:1955-1985` | pane pages beside the outline | a separate map the preview reconciles |
| `slideCount` (golden bless, a tool) | `tools/golden-bless.mjs:86` | written slides | ignores the leading-empty rule |

**Still on their own regex**, contradicting the spine note's "no product splitter cuts on `---` with its own regex any
more" (`:33-36`):

| Function | Where | Rule | Effect |
|---|---|---|---|
| `chunkStartLines` | `docs/src/lib/editor-diagnostics.js:41`, `:52` | `lines[i] === '---'` | a deck with `***`, `--- ` or a fenced `---` puts a lint underline on the wrong slide |
| `slideCount` (galleries) | `docs/src/playground/galleries.mjs:98-101` | `/^---[ \t]*$/gm` | miscounts a gallery with a fenced `---` or a `***` |
| `splitDeck` (tier filter, build time) | `lib/exemplars/tier-filter.js:65` | `split(/\n-{3}\n/)` | as above |
| `close-slides` | `docs/src/components/landing/close-slides.ts:30` | `split(/\n---\n/)` | landing page decks only |
| `chat-figures` | `docs/src/components/studio/chat-figures.ts:52` | first chunk only | reads a model's code sample, not a deck (spine §9 slice 6 keeps it) |

**Known disagreements, each a test.** The spine note's fixtures F1 to F10 (spine §10) cover the written-slide and
source-page cases. This note adds four:

| # | Fixture | Holds |
|---|---|---|
| F11 | the §6 deck (two `##`, two hidden, a panes slide), at `wide` and at `portrait` | lint, the deck chip, narration, rehearsal and the PDF agree on `pages(view)` at each size, and the share sheet stops claiming the export's count |
| F12 | a deck with `***` and a fenced `---` | the editor's lint underlines and the gallery count agree with the kernel |
| F13 | a deck with two dividers, one hidden, and slides before the first | `outline()` gives three sections; the hidden divider opens one |
| F14 | a lens, then a slide inserted outside it ahead of its members | the lens stays approved (§4.5); an inserted member drifts it |

The slices that delete each row are the spine's 2, 3, 4 and 6, plus this note's 9 (narration's pane fold, the chip) and
a one-line fix for `chunkStartLines` and `galleries.slideCount`, which is small enough to ride with slice 3 (#18).

## 12. #2053, said plainly

- **Materialized outputs: fixed by construction.** The materialized deck is rendered as itself, so positional CSS
  resolves against the slides the reader gets, and the check #2053 asks for runs on the real output.
- **Hand-over (the player switching views): not fixed by materializing.** The player holds every slide and one
  stylesheet. The design's answer is to make `handOver` render **each view as its own document** inside the player
  (one stylesheet scope per view), so positions are again the view's own. That costs file size (each view's slides
  appear once per view that holds them). Measured cost waits for the #1854 slice.
- **The guard itself** does not exist on `main` (`lib/core/lens-export.mjs` and `crossSlideDrift` are absent; #2053's
  body says so). With per-view documents, the guard becomes the ordinary render-time check on one document, and the
  text scanner #2007 tried (refusing 7 of 12 harmless idioms, missing 6 of 12 dangerous ones, per #2053) is not
  needed. #2053 stays open until the #1854 slice proves it.

## 13. Designs considered

**Axes.** (1) Where the state lives: re-derived on every call, or held. (2) Who owns position. (3) How a view leaves
the app: definitions or contents.

| | Design | For | Against |
|---|---|---|---|
| **A** | **Pure functions over text**, as Lente is today: every call takes the slides and re-derives | simplest; nothing to keep in step | linear per call (1.1 ms per lens check at 1,000 slides, §7) and per caller; ids cannot be carried by ops, because nothing holds them between calls; each caller re-cuts the deck, which is how today's dozen splitters arose |
| **B** | **One `Doc` object per open deck**, immutable per revision, incremental, pure core with an injected adapter; views are lazily projected and memoized per revision | meets the budgets (§7); carries ids exactly; one cut for every caller; works in the CLI with no DOM | a stateful object to manage per host; the old pure functions must stay as wrappers for 1.0 |
| **C** | **Merge Lente into Fuoco's hub**: the hub holds structure and position | one library to learn | Fuoco is per tab and knows nothing about documents by design (catalog page, "It knows nothing about your document"); the CLI does not run a hub; structure would inherit a UI library's lifetime |

**Recommendation: B.** It is the only one that meets "super fast" and the spine's exact-id rule at once, and it keeps
Fuoco the small, document-blind library it was built to be.

## 14. Slices

The spine note's slices come first, in its order: 1 (spine core), 5 (`applyOps`), then 2, 3, 4, 6 (spine §9). These
follow, each its own branch and PR, each deleting what it replaces and carrying its bench numbers:

| # | Slice | Replaces | Proof it owes |
|---|---|---|---|
| 7 | **`Doc` and the adapter**: `openDoc`, `type`, change records, instance carrier, the book adapter test | `setLensTagCarrier`'s global; the pure functions become wrappers | budgets of §7 in a bench scenario; the book adapter passes the full API with no Lattice code; Lente's 1.0 API tests unchanged |
| 8 | **Sections and the outline**: `opensGroup`, `outline()`, the Studio's outline panel and a table of contents | nothing (new) | a deck with dividers, a hidden divider and no divider; outline equals the rail. **Visible**: demo deck and screenshots (#9) |
| 9 | **Views and pages**: select algebra, layout, `pages`, the per-slide approval hash with migration | the deck chip's count; narration's `foldPaneSplits` | the §6 deck gives one count everywhere; old approvals still read approved (failing arm: a tampered old hash) |
| 10 | **Fuoco follows a Lente view**: `asOutline`, the hub's `removed` hint, the renames of §10.4 | `StepOptions.view`, `viewChunks` index maps, `deckOutliner`'s id minting | Fuoco's hub suite green; the Studio's 123-slide interaction table (catalog page) no slower |
| 11 | **`materialize` and `--lens`** (#1853) | nothing (new) | every refusal reason tested; page count rule of §9.5; **export bytes change**: dark and light renders for the owner's sign-off |
| 12 | **`handOver` and the player's view picker** (#1854), per-view documents (§12) | nothing (new) | #2053's two cases (a hidden sentence, a `::after` mark) rendered correctly in every view; file size measured |
| 13 | **Composed views** and `@meta{name=…}` | nothing (new) | drift on a source pane edit; `broken` on a deleted source; **Visible**: demo deck |

## 15. Questions for the owner

Each has a recommendation. Questions 1 to 3 of #3528 are already answered (top of this note).

| # | Question | Options | Recommendation |
|---|---|---|---|
| 1 | **Words.** "Section" for a run of slides (your #3528 table), and "part" for a heading split inside a slide, renaming the spine note's term? | A. Yes. B. Keep the spine note's "section" for heading splits and find another word for the run | **A.** Your word wins, and "part" is already Fuoco's word for the same thing. Nothing is built, so nothing migrates |
| 2 | **What opens a section?** | A. A divider slide (not `light`), derived. B. An authored marker (`@meta{section=…}` or a front-matter list). C. Both | **A.** Dividers already mark sections for the room; a second marker drifts. A hidden divider opens a section with nothing on screen |
| 3 | **Who owns pages?** Your 2026-11-28 fork 3 made the spine own source pages. Should the size be part of a view, so the editor at `wide` and the export at `portrait` each say which layout they counted? | A. Yes, layout is part of a view. B. One global page count per deck | **A.** It is the only way the two counts can be different and both right |
| 4 | **How does a composed view name a pane on another slide?** | A. An author name, `@meta{name=…}`, on the source slide. B. Its fingerprint. C. Its number | **A.** It survives edits and reloads and does not undo memory-only ids; B breaks on the first edit, C re-points silently |
| 5 | **Approval surviving change.** Drop the author index from the approval hash, so a slide added outside a lens no longer de-approves it, with old hashes still accepted? | A. Yes. B. Keep today's hash | **A.** A reader's deck did not change, so their approval should not lapse; order, content and layout stay bound |
| 6 | **Persona views.** Build in only `full`, `author`, `presenter` and `chat`, and keep every audience view authored and approved? | A. Yes. B. Also build in audience views (an executive brief) | **A.** A built-in audience view is a machine choosing what a reader sees |
| 7 | **"View" means three things.** Lente's API says `lens`, Fuoco's prose says "surface", the player's three choices are "modes"? | A. Yes. B. Rename Lente's to something new. C. Leave all three | **A.** Matches your 2026-08-25 ruling; Fuoco's API is already typed `Origin`, so only docs and parameter names change, before 1.0 |
| 8 | **Build before 1.0?** `followups.d/3456` deferred the build until after 1.0 | A. None before 1.0; design approved now, slices after the spine's slices 1 and 5. B. Slice 11 (`--lens` export, #1853) before 1.0. C. Start slice 7 now, behind no flag (no user-visible change) | **A.** 1.0 (#3449) ships Lente as reader lenses; slice 11 changes exported bytes and would need your sign-off in the release window; slice 7 waits on the spine's slice 1, which is not built |

## 16. Adversarial review

REVIEW_PLACEHOLDER
