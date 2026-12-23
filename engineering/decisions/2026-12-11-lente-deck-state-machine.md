---
status: shipped
summary: >
  Lente becomes the deck's state machine: one incremental object per open deck that holds its outline (sections,
  written slides, parts, panes), its source pages and every lens cut from them, and hands out either the deck with its
  lenses or one materialized lens. It builds on the slide spine (2026-11-28, whose four forks the owner settled) and
  adds sections, the lens record (select, layout, compose), the two hand-overs, budgets set against today's measured
  costs, walk-throughs per persona and surface, and the line with Fuoco: Lente owns what the document and its lenses
  are, Fuoco owns where a reader is. Hardened by the adversarial trio and a fact-check, which retracted a claimed fix
  for #2053, closed a fail-open approval migration, and corrected a lens benchmark that had measured an empty lens.
  Recommends one Doc object (B) over pure functions (A) or a merge into Fuoco (C), spine-first slices with `--lens`
  right after the spine's page functions, no Lente build before 1.0 (only Fuoco's lens filter moving from indices to
  ids before Fuoco publishes), and puts nine questions to the owner, each with a recommendation.
  Shipped 2026-12-23: every slice is built, or dropped with the owner's reason (approving a lens with its style
  differences, §12); how each ended is in ./2026-12-21-lente-code-complete-plan.md §6.
companion:
  - ./2026-11-28-slide-spine-on-segno.md
  - ./2026-07-13-lente-reader-lenses.md
  - ./2026-08-25-lens-view-defaults-and-depth.md
  - ./2026-10-15-fuoco-focus-sync.md
  - ./2026-10-23-fuoco-owns-preview-state.md
  - ./2026-11-17-use-case-layer.md
---

# Lente, the deck's state machine (2026-12-11)

**Asked.** The owner wants Lente to become "the state machine for the deck" (#3528; rulings of 2026-11-17, 2026-11-23
and 2026-11-25), and asked the 🔭 Lente Desk for three things in detail: how it works, how each person and surface
uses it, and its relationship with Fuoco. This note answers all three. It builds nothing. The build waits until after
1.0 (the former `followups.d/3456-p2-lente-outline-and-views.md`, retired 2026-12-13 because this note answers it); question 8 (§16) asks whether any of it should come sooner.

**Already settled, and not reopened.**

| Settled | Where | What it means here |
|---|---|---|
| The slide spine grows **inside Lente**, fed Segno's deck model and Lattice's rules through a `lib/core` host adapter | `2026-11-28-slide-spine-on-segno.md` §1, fork 1 (owner: B) | #3528's question 1, "where it lives", is answered |
| Slide **ids stay in memory**, per session; fingerprints find slides across sessions | same, §2, fork 2 (owner: A) | #3528's question 2 is answered |
| The spine counts **source pages**; a render owns the pages only it can know; `pageOf` maps them back | same, §7, fork 3 (owner: D) | #3528's question 3 is mostly answered; §6 finishes it |
| Addresses resolve once against the base revision; `applyOps` is atomic, exact or refused, with receipts | same, §3, §5, fork 4 (owner: A) | structural edits on slides are designed; this note adds sections and panes |
| The machine says **lens**, the reader reads **view** | `2026-08-25-lens-view-defaults-and-depth.md:4-6`, `:101` | every API name here says `lens` (§10.4) |
| A reader never sees a lens a person has not approved; an ineligible lens fails closed | `2026-07-13-lente-reader-lenses.md` §6 | holds for every new kind of lens (§4) |

## The answer in nine lines

1. Lente holds **one `Doc` per open deck**: text, Segno model, slides with ids, sections, lens caches. Edits update it;
   nothing re-reads the whole deck (§2).
2. The outline has four levels: **deck, section, slide, pane**, and a slide has **parts** (its heading splits). A
   section is a run of slides that a divider slide opens. A **page** is what a lens's layout makes (§2).
3. A lens has three optional parts: **select** (which slides), **layout** (how they become pages) and **compose** (new
   slides made from panes). Today's tag lenses are the default select (§3).
4. Two ways out: **`handOver`** gives the deck with its approved lenses, which hides; **`materialize`** gives a new deck
   holding one lens and nothing else, which withholds (§5).
5. The editor and the export stop counting pages on their own: both read one `pages(lens, layout)`, and a render's
   own pages (measured split, auto-split) map back through `pageOf` and are shown as the render's (§6).
6. Approval binds everything a reader of the lens would see, including what other slides pass into it (carried
   settings, deck styles, link definitions), and stays cheap by hashing each slide once (§4).
7. Budgets: a keystroke stays within today's outline cost (gated above its measured noise), and a lens check drops
   from **12.8 ms to ≤ 1 ms** on a 1,000-slide deck (§7, measured).
8. **Lente owns what the document and its lenses are, ids included; Fuoco owns where a reader is.** The hub holds
   Lente's ids as opaque keys, and a lens reaches it as a list of ids, never indices (§10).
9. #2053 is **not** fixed by materializing; it is fixed by approving on the reader's actual render and checking it
   against the full deck (§12).

## 1. What today's code does, and where it breaks

| Owner today | Holds | Where |
|---|---|---|
| The deck outliner (Studio) | written slides as units; ids carried by text, then by offset; heading parts | `docs/src/lib/deck-outline/deck-outline.ts:83-125`, `assignIds` `:247`, `:349` |
| Fuoco's `Outline` contract | units, parts, `partBase`, numeric `UnitId`, id minting | `docs/src/lib/fuoco/outline.ts:16`, `:19-51`, `:78`, `:225` |
| Lente (reader lenses) | which written slides a lens shows, by author index, behind an approval hash | `docs/src/lib/lente/project.ts:30`, `:63`, `:74` |

Where they fall short:

- **Lenses reach Fuoco by position.** The Studio passes the author indices a lens shows (`viewChunks`,
  `StudioShell.tsx:2364`) as `StepOptions.view` (`docs/src/lib/fuoco/hub.ts:121-123`), and maps rail and minimap picks
  through `viewChunksRef.current.indexOf(...)` (`StudioShell.tsx:3903-3904`). An index is right only until the next
  structural edit.
- **A deleted slide hands its place to a neighbor.** When the focused unit's id is gone, the hub falls to the unit at
  the same index (`hub.ts:463-471`). The outliner can also hand a deleted slide's id to its neighbor (spine §0, red team).
- **Approval breaks on edits a reader cannot see, and misses edits a reader can.** `approvalHash` binds each member's
  **author index** (`project.ts:67`), so a plain slide inserted ahead of a lens's members de-approves it. But it binds
  nothing outside the members, and a slide outside the lens can change what its readers see: a
  `<!-- @meta{background-color=red, carry} -->` on one slide paints the slides after it; a `<style>` in one slide lands
  document-wide; a link definition on one slide resolves a link on another (red team, run on `lib/engine`).
- **A lens check rehashes every member, every time.** `lensEligibility` recomputes the hash over all members
  (`project.ts:74-84`): **12.8 ms** per call on a 1,000-slide deck with 334 members (§7).
- **Lens tags are read through a global.** `setLensTagCarrier` swaps a module-level carrier (`tags.ts:119-124`), so two
  hosts in one process cannot keep different carriers.
- **Nothing outside the Studio knows lenses.** There is no `--lens` flag. The export filters hidden slides only
  (`lattice.js:2779-2786`), and `lib/export/player-core.mjs` has no lens code (#1853, #1854).
- **Panes have no identity.** A pane's slot is a hash of the whole source plus a counter (`lib/core/panes.js:161-169`,
  `:692`), there to stop forgery. Nothing can point at "the chart pane of slide 7".
- **Sections are not a thing.** A divider marks a section for the room
  (`lib/layouts/anchor/divider/divider.docs.md`), but no code groups slides under it.

## 2. The model

### 2.1 Levels

| Level | What it is | Identity | Derived from (Lattice adapter) |
|---|---|---|---|
| **Deck** | the document | its revision (spine §4) | the text |
| **Section** | a run of written slides from one section opener to the next; the run before the first opener is the **lead section** | the opener's slide id (memory); its title when a lens record points at it (§3.4) | a slide whose **effective** layout is `divider`, in any variant, `light` included (corrected 2026-12-18, below; the one rule is `lib/core/section-boundary.mjs`). Effective means after `carry` and the deck's `class:`, resolved as the renderer resolves them. One known limit, since a unit is a slide: on a slide that splits on headings the engine resolves the class per part, so a divider record after the first heading makes only a later part a divider, while the section opens at the slide |
| **Slide** | one written slide, the unit an author moves | session id `s<n>~<nonce>` (spine §2) | Segno's deck model boundaries (spine §1) |
| **Part** | one heading split of a slide under `split: headings` (the default, `lib/core/resolve-split.mjs:49`) | `(slide id, k)` | `headingSplitPoints` over the slide's model tokens (spine §1) |
| **Pane** | one of a panes slide's two panes | `(slide id, n)`, `n` 0 or 1 | the `<!-- pane: … -->` markers (`lib/core/panes.js:9-16`) |
| **Page** | one page a lens's layout makes | a position in that lens, never an address for an edit (spine §2) | §6 |

**Two words change from the spine note**, before anything is built, so nothing migrates (question 1):

- #3528's table uses **section** for a run of slides. The spine note used "section" for a heading split inside a slide.
  This note gives the owner's meaning the word, and calls the heading split a **part**, Fuoco's word for the same thing
  (`outline.ts:4-5`). The address becomes `{ slide, part: k }`.
- **Page** means only a page a layout makes. The deck outliner calls a part a "page" today (`DECK_KINDS`,
  `deck-outline.ts:125`); that label moves.

**Why sections are derived, not authored.** A deck already marks its sections with dividers, for the room. A second
marker would drift from what the room sees. ~~An author who wants a section with no divider on screen hides the
divider (`<!-- hide -->`): it still opens the section.~~ A hidden divider opens no section (corrected 2026-12-18, below):
its slides belong to the section before, as the room sees them. In a reader's outline, a section whose opener is not in
the lens is shown untitled ("Part 2"), because its title is text the author chose not to show (question 2).

**Correction, 2026-12-18: a hidden divider opens no section.** Question 2's answer A said a hidden divider opens one,
untitled for readers. That reversed, without saying so, the owner's 2026-11-06 call that the audience's view decides
(`2026-11-06-hidden-slides.md`), which the engine, the agenda fill, the lint, Present's rail and the stamps all follow;
so Lente's outline and `sections` fact counted one section more than every other reader on a deck with a hidden
divider. Asked to pick, the owner chose "the sound solution" (event 9c99e86f, recorded on #4063): one rule, in one place,
keyed to what the audience sees. `lib/core/section-boundary.mjs` `opensSection(classes, { hidden })` takes the hide fact,
and the Lente host passes it. The Studio's strip and map still show the author the hidden divider, eye-off.
**What follows for lenses:** a `select: { sections }` lens and a `compose` section address resolve against the sections the
audience sees. On a deck with a hidden divider, the hidden divider's slides join the section before, a lens that names
the hidden divider's title selects nothing, and an approval taken before 2026-12-18 on such a deck reads as drifted until
it is approved again. No tracked deck has a lens, a hidden slide and a divider together.

**Correction, 2026-12-18: a `divider light` opens a section.** This note first excluded `light` ("a narrower re-focus
within a section"). The owner held that as a bug: authors must be able to choose a light or a dark divider (event
38b5ea5a). The owner approved the rule that every divider opens a section, light or dark, with `light` and `dark` only
choosing its look (event 2a27495f), then asked "what does the color mode of a slide have to do anything with the presence
or absence of a slide? is there a systematic architectural design flaw?" and chose one shared model, owned by Lente
(event 2fdadcd2). That restates the owner's 2026-11-06 call, "`divider light` still starts a section"
(`2026-11-06-section-rail-placement.md:89`), and fits the 2026-11-27 anchor rules (`2026-11-23-cover-layout.md:205–214`).
One rule in `lib/core/section-boundary.mjs` now decides a boundary for the outline and every other reader, reading no
color, layout or variant word; `test/unit/core/section-boundary-gate.test.js` fails on a boundary decided anywhere else.
Question 2's answer A stands without its "(not `light`)" (struck in the table below). Recorded on #4063.

### 2.2 State and transitions

```
Doc (immutable per revision) = {
  text, revision                       the source and its hash (spine §4)
  model                                Segno's DeckModel, updated per edit (lib/core/deck-model.mjs:87)
  slides[]   { id, from, end, hidden, parts[], panes[], address, inputs?, hash? }   address derived; inputs, hash lazy
  sections[] { opener, first, last }
  registry                             the deck's lenses (the `lenses:` block Lente already owns)
  caches                               per revision: each lens's projection and pages
}
```

A new revision shares every slide record the edit did not touch. There are two transitions, as the spine set out:

| Transition | Called by | Does | Ids |
|---|---|---|---|
| `doc.type(text, span?)` | the editor, per keystroke or paste | updates the model over the edited slide and rebuilds only the records the span touched | guessed by the typing passes, with retirement (spine §2) |
| `doc.apply(ops, { base })` | the palette, the rail, the chat, a CLI command | runs the spine's `applyOps` (spine §5), plus section and pane ops (§2.3) | carried exactly |

Both return the next `Doc` and a change record, so no caller diffs two outlines:

```ts
type Change = {
  revision: string; base: string;
  slides: { added: SlideId[]; removed: SlideId[]; moved: SlideId[]; edited: SlideId[] };
  sections: { changed: boolean };
  lenses: { invalidated: LensId[]; deapproved: LensId[] };   // deapproved is advisory, as spine §6
  land?: SlideId;                                             // where a reader on a removed slide should go (§10.3)
};
```

**One writer per `Doc`.** A host keeps one `Doc` per open document and advances it from one place (in the Studio, the
source setter that every edit already passes through). Every reader (rail, outline, preview, Fuoco's outliner) reads
that `Doc`; none advances its own. Two `Doc`s on one text would guess different ids.

### 2.3 Edits at every level

#3528 asks for structural edits "at every level". The spine's seven slide ops (spine §5) stay; these are added, each one
atomic changeset that `applyOps` checks the same way (exact or refused, receipts, front matter untouched):

| Op | Does |
|---|---|
| `section.move`, `section.copy`, `section.delete` | the same op on every slide of the section's run, as one changeset |
| `pane.replace` | a pane's body, inside its slide; refused if the result does not parse as two panes |
| `pane.swap` | the two panes of one slide |

A part has no ops of its own: it is a heading inside a slide, edited with `slide.replace`.

**As built (2026-12-21, the Lente plan's PR 6).** All five ops are in `applyOps` (`docs/src/lib/lente/apply.ts`), core
only, with no Studio drag (the owner's pick on the plan, 2026-12-21). A section is named by its opener's id and its run
is resolved against the base; it lands between sections, never inside one, so every other section keeps its run
(`after: null` is the first section's place, after the lead slides). The pane ops go through three optional writer hooks;
Lattice's (`docs/src/lib/lente-write.mjs`) cut a slide at its panes with the engine's own split and pane catalog (so a
`team-profile` pane keeps its `###`s), and refuse any write that does not cut back into the same title, gap and other
pane, byte for byte. Two cases refuse: a `###`-started pane with an eyebrow pill above it cannot be swapped to first
place, where the pill would read as the slide's subtitle (give it a marker and it can); and the older `panes:` alias is
never edited, because there only the second pane's closing insight belongs to the slide. The plan named the pane ops "insert, delete, move"; a Lattice panes slide holds exactly two
panes (a third folds into the second), so there is nothing to insert or delete, and a move is the swap. The three section ops
are benched but not gated: they run past §7's one-region budget, for a reason still open
(`followups.d/4436-p2-section-op-cost.md`); the two pane ops are gated at §7's `apply()` one-op budget.

```
            editor keystroke                         palette / rail / chat / CLI
                  │ type(text, span)                         │ apply(ops, {base})
                  ▼                                          ▼
        ┌───────────────────────────────── Lente: Doc ───────────────────────────────────────┐
        │  Segno DeckModel ─► slides (ids, parts, panes, hidden, address) ─► sections         │
        │                    registry ─► lenses: select ∘ layout ∘ compose   (memo per rev)  │
        └──────┬──────────────────────┬──────────────────────┬──────────────────────┬────────┘
               │ outline()            │ lens(id), pages()     │ handOver(ids)        │ materialize(id)
               ▼                      ▼                       ▼                      ▼
        rail, TOC, chat's read   Present, page counts,   deck + approved lenses   a new deck: one lens,
                                 Fuoco's outliner (§10)  (Studio, HTML player)    nothing else (PDF, share)
```

## 3. Lenses

### 3.1 One record

A lens stays a record in the front-matter `lenses:` block that Lente already owns (`2026-07-13-lente-reader-lenses.md`
§8). Every new field is optional, so a deck written today reads the same:

```ts
interface LensDef {                     // today's record (docs/src/lib/lente/types.ts:25-44), unchanged …
  id: string; label: string; base: 'none' | 'all';
  single?: boolean; hidden?: boolean; order?: number; kind?: 'rung' | 'cut'; approved?: string;
  // … plus
  select?: Select;                      // absent: today's tag membership
  layout?: Layout;                      // absent: the deck's own size and split, RESOLVED at approval (§4.1)
  compose?: ComposedSlide[];            // absent: no new slides
}
```

### 3.2 Select, the logical part

| Select | Meaning |
|---|---|
| tags (the default) | a slide is in when its tag says so, against the lens's base (`memberOf`, `project.ts:12`) |
| `{ sections: [title…] }` | every slide of the sections those divider titles open (a derived pointer, §3.4) |

The result is always a **predicate filter over the author order** (`2026-07-13-lente-reader-lenses.md` §8, "`lensPairs`
MUST be a predicate-filter"). Hidden slides leave every reader lens first, as today (`lib/engine/slides.js:321-333`).
Front matter holds derived pointers, never ids, because ids are memory-only (fork 2). Ranges, set algebra (union,
minus) and persona targeting are left out: tags and sections cover the decks we have.

**The chat's read is a lens too.** The chat's tools read `lens('chat')`, and may address only the ids and fingerprints
it shows (spine §3, "Views bound what a caller can see").

### 3.3 Layout, the physical part

```ts
interface Layout { size?: string; split?: 'rule' | 'headings' }
```

A layout names the size and the split. **The adapter** decides from it which panes split, with the engine's own rule:
at every size but `wide` a panes slide always splits; at `wide` it splits when the pair fits neither way
(`arrangePanes`, `lib/core/panes.js:584-628`; `pane-pages.ts:5-6`). Lente does not re-implement the rule; the adapter
calls the same function the engine does.

### 3.4 Compose, a new slide from panes

```yaml
lenses:
  recap:
    label: Recap
    base: none
    compose:
      - title: Where we landed
        panes: [ "Results › Q3 revenue › Revenue by line", "Risks › Churn by cohort › Retention by month" ]
        at: end            # or: { after: "Results › Q3 revenue" }
    approved: sha256v2:…
```

**A lens points at a slide with an address derived from what the slide already has**, never a name the author adds
(owner, question 4):

```
address = [section title ›] slide title [› pane title]
```

**Every slide and every pane has a title** (the owner's rule, question 4):

1. **A slide's title is its heading**, when it has one.
2. **A pane's title is its `###`**, when it has one. The docs already ask authors to write one ("each pane names what it
   holds", `lib/base/base.docs.md:144-147`), and `no-title` keeps it in the document while hiding it from the eye
   (`:151-152`).
3. **Otherwise the author gives one in the metadata**: `<!-- @meta{layout=quote, title=Customer voice} -->` on a slide,
   `<!-- @meta{pane=chart, title=Revenue by line} -->` on a pane. A metadata title is not drawn on the slide. It is the
   slide's or pane's name for the outline, the table of contents, the chat's read and a lens's address. `title` is not
   a meta field today (`lib/plugins/meta/meta.manifest.json` has none), so it joins `lens` as a known field the engine
   strips and never writes as a `data-title` attribute (`lib/plugins/meta/meta.docs.md:50`).
4. **The lint warns when a slide or a pane has neither** (a new rule, `title-missing`, through `lib/authoring/lint-core.js`,
   HARD RULE #7), the owner's reason for panes: "so context is understood when you are not in the room". In the decks
   we ship that is **64 of 3,798 slides**, all from four layouts (quote 27, big-number 21, split-panel 9, contact 7), and
   **76 of 106 panes**, in 15 decks (list 22, content 15, table 6, image 5, and 12 other layouts). Pane titles are
   optional today, so most panes have none; the warning is how they get one.
   **Narrowed (the owner, 2026-12-14):** the warning fires only for a slide in a lens (`lens=` in its record) and its
   panes, since a lens is what needs a confirmed title; elsewhere the fill rule's suggestion stands in (#4261).

**The section title** is the opener divider's heading; the address carries it only when the slide title alone is not
unique. **Position is never part of an address**: left, right, top and bottom change with size, because panes
re-orient and stack at narrow sizes (`panes.js:39-49`).

**How the author fixes a missing title.** The field comes prefilled with a guess from the slide's own words, and a
person confirms it: nothing is written until they press Done, and the finding is left out of "Fix all"
(`StudioShell.tsx:6703`, `:8043`).

**The guess** is deterministic, needs no AI, and runs inside the lint (pure and fs-free, HARD RULE #7), so `lattice lint`
prints it too. It takes the first of these that exists, for a slide or a pane:

| Order | Source | Example |
|---|---|---|
| 1 | the eyebrow line (`` `Net revenue retention · FY26` ``) | `Net revenue retention · FY26` |
| 2 | the layout's own label: a contact card's `name`, a big number's figure and caption, a quote's attribution | `Ada Slide`; `128% · Up from 112%`; `Mara Okafor, artistic director` |
| 3 | the opening words of the main text, cut to six | `The signal was always there. We…` |

A guess is offered only if it is **good**: one to eight words, markup removed, and not already another title in the
deck. Otherwise the field is empty, with a placeholder. On the decks we ship, every one of the 64 untitled slides gets a
guess: 27 from the eyebrow, 21 from an attribution, 9 from a quote's opening and 7 from a contact name. For the 76
untitled panes the guess comes mostly from the pane's opening words (71), which reads well for a chart's caption
("Revenue by line, $M.") and an image's alt text, and less well for a list's first item; one comes from an eyebrow, and
four have no text to guess from. The rough ones are why a person still confirms each.

- **In Compose**, a slide whose layout has no title slot (no `h1`/`h2` slot in its manifest: today `quote` and
  `big-number`) shows a **Title · not shown** field in the spot a drawn title
  would take, in the pane heading's frame, dashed: its `title` field, or the guess, marked "Suggested". Typing writes the
  `title` field after a short pause, never drawn; Escape puts back what it held. A slide with a heading shows no field,
  since its heading is its title, edited where it stands; any other slide takes its title as a typed `##`. It was
  first built as a row on each slide's top edge, whose 30px sat in the hidden bar a blank deck reserves, so a pasted deck
  and the phone's start grid jumped; then in the layout menu (owner, 2026-12-13). The owner then ruled (2026-12-14, PR
  #4150) that words are edited where they sit and menus hold choices, and that the field match the pane heading's widget
  (design/editorial.md §One title per slide, one heading per pane).
- **In the source editor**, the `title-missing` finding carries a text field, prefilled with the guess, and a **Done**
  button in place of a fix button. Done writes the `title` field into the slide's or pane's metadata record, through the one metadata writer
  (`lib/core/meta-edit.mjs`, `writeMeta`).

**Why a derived pointer is safe even when it is wrong.** The approval hash binds the content each address resolved to
(§4.1). If an edit makes an address land on a different slide or pane, the content differs, the lens drifts, and it fails
closed until a person approves again. A pointer can go stale; it can never show a reader something unapproved.

**How often a title is enough**, measured on the 438 decks in `examples/` and `test/integration/baseline-decks/`
(3,798 slides): 1.7% of slides have no heading (the four layouts above, which the lint now names), and 1.2% share a
title with another slide of the same deck, every one a gallery showing a slide twice to compare a variant. The section
title separates those; a pair that is still identical is resolved at Approve.

**Rules:**

- **Never guessed.** If an address matches two slides when the author approves, Lente asks which and writes the section
  title in; if they share a section too, it asks the author to retitle one. A slide with no title cannot be pointed at
  until it has one. At read time an address that matches two slides, or none, makes the lens
  unavailable with reason `broken`.
- **A retitle breaks the pointer only where approval already breaks.** A new title changes what readers see, so the lens
  drifts and needs approving again (§4). Within a session Lente follows the slide by its id, so the Approve that follows
  rewrites the address to the new title. After a hand edit outside the Studio, the lens is `broken` until the author
  points it again.
- **Composed from anywhere the author chooses**, hidden slides included: the approval render shows it.
- **Two panes, and it splits off `wide`.** Lente writes the composed slide as an ordinary panes slide, into the
  projection, never the source. A panes slide holds two (`panes.js:213`), and at every size but `wide` it becomes two
  pages, like any panes slide.
- **A pane reaches no further than its slide.** Its `carry` records keep their settings on the composed slide but do
  not run on, and its link definitions go: the cut keeps the definition the source uses wherever a slide uses it.
  Like a member, a composed slide inherits the carried settings before where it lands, and the approval binds them.
- **The title is one line of plain text**, escaped; the output is re-parsed and must hold exactly the slides the lens
  says (§5.2).
- **A rung cannot compose.** A rung promises to contain the rung below it (`2026-08-25-lens-view-defaults-and-depth.md`
  §4); a composed slide is in no other lens, so composing makes a lens a cut.

When a source pane changes, the lens drifts and fails closed (§4), as a lens does when a member changes. A renamed or
deleted source makes the lens unavailable with reason `broken`.

### 3.5 Built-in lenses, and the personas

| Built-in | For | What it is |
|---|---|---|
| `full` | anyone | the identity, as today (`types.ts:111-112`) |
| `author` | the author | `full` plus hidden slides, dimmed; never reader-eligible |
| `chat` | the chat and agents | what the chat may read and address |

**As built (2026-12-21, the Lente plan's PR 7).** `AUTHOR_LENS_ID` and `CHAT_LENS_ID` in `docs/src/lib/lente/types.ts`.
Both hold every unit, hidden ones included (`lensMembers`, `pages`); both answer `unavailable: hidden` to
`docLensEligibility`, so `materialize` refuses them; a deck or workspace entry under their ids is dropped, as one named
`full` is. The Studio chat reads `chat`: `deckSlides` (`docs/src/components/studio/mastro-agent.ts`) is the lens's units
(`docs/src/lib/chat-read.ts`), from one Doc it advances source to source, and it reads the slides the chat's splice numbers
(`ai/mastro-edits.js` `slideTexts`, Lente's written slides) on every deck in the repo (`mastro-chat-lens.test.ts`), a lead
chunk of link definitions included, so the slide the chat names is the slide its edit lands on. A new source costs one `type()` on
the held Doc, not a split of the whole deck; the first open pays the full cut once.

**Nothing else is built in** (question 6). The presenter presents a lens; the presenter's notes and next-page strip are
a surface over it, not a lens. "The room" and "not in the room" are two ways of receiving a lens (§9). Every audience
lens stays authored and approved: a built-in "for executives" lens would be a machine choosing what a reader sees,
which is what the human gate exists to stop. `lens-default:` (the landing lens) and the hard pin of the 2026-08-25 note
stay as they are; `materialize` is a pin by construction.

## 4. Approval

### 4.1 What a reader approved

Today's pre-image is `[lensId, base, [[authorIndex, slide]…]]` (`project.ts:67`). Proposed, versioned **`sha256v2:`**:

```
[ 'v2', lensId,
  record:   every reader-affecting field (base, single, select, compose), and the layout RESOLVED to the deck's size and split,
  context:  hash(front matter without `lenses:`, every <style> block in the deck),
  members:  [ slideHash… ]   in author order,
  composed: [ each composed slide as written, how many members come before it, what it inherits where it lands ],
  styles:   digest of the computed-style differences the author approved with them shown, or none (§12) ]

slideHash = hash(normalized slide text, the carried settings it inherits, the link definitions it uses)
```

- **Order is bound**: a reorder of members drifts.
- **What other slides pass in is bound**: a member's inherited settings and link definitions, and every deck style. A
  slide outside the lens that carries a setting, adds a style or redefines a link drifts the lens. A plain slide outside
  the lens does not.
- **The layout is bound resolved**: changing the deck's `size:` drifts a lens that had no layout of its own.
- **Fast**: each `slideHash` is cached per slide per revision; a keystroke rehashes one slide, and only when someone
  reads the lens. The adapter supplies a slide's inherited inputs (`inputs(u)`) from the resolver the renderer uses.

This keeps the 2026-07-18 corrections: the hash detects drift, not forgery; the person clicking Approve is the guarantee
(`2026-07-13-lente-reader-lenses.md`, correction 1).

### 4.2 Migration, closed

A deck approved today carries `sha256:` over the old pre-image. The read path accepts it **only while the lens record has
none of the new fields** (`select`, `layout`, `compose`), recomputed with the unchanged legacy function. A record that
gains a new field needs a `sha256v2:` approval. Otherwise an `fm.*` op could add `compose:` to an old-approved lens and
keep it eligible on the old hash (red team, B2). Approve always writes v2. The legacy form is accepted until the next
major version, **with today's guarantees only**: it binds no context, so a `carry` or a `<style>` added outside an
old-approved lens leaves it eligible until someone approves it again, exactly as today. The Lenses panel marks such
lenses "approved under the old rule" and offers a re-approve.

**No 1.0 API breaks.** `approvalHash` stays exported and unchanged (`index.ts:17`); v2 belongs to the `Doc`. The global
`setLensTagCarrier` stays, and a `Doc`'s adapter carrier takes precedence over it (`tags.ts:122`). Both changes are
additive (question 5).

### 4.3 Approve on the reader's render

The Lenses panel's preview renders **the materialized deck** (§5.2), the bytes a reader will get, not the full deck
filtered. The author approves what the reader will see. §12 explains why that matters for #2053.

## 5. The two ways out

### 5.1 `handOver(lensIds?)`: the deck with its lenses

For a receiver that switches lenses itself: the Studio, and the HTML player (#1854). It returns the deck and every
reader-eligible lens named (default: all); an ineligible lens is left out, with its reason in a manifest.

- **In the player**, each lens is **its own rendered document**, built by `materialize` and approved as in §4.3; the
  picker switches documents. The player needs no Lente code, and positions in a lens are that lens's own. The cost is
  size: a slide is in the file once per lens that holds it (measured in the slice).
- **It hides; it does not withhold.** The file holds every handed-over lens's slides, so a reader of `brief` holds
  `full` too if `full` was handed over (`2026-07-13-lente-reader-lenses.md`, correction 2). The export dialog says so.
- The player's present, read-slides and read-article choices (`player-core.mjs:2858`) work inside any lens.

### 5.2 `materialize(lensId)`: one lens and nothing else

Returns **a new deck source** that holds only that lens: its slides in order, its composed slides written out, and
nothing its reader was not meant to have. For a PDF handout, a deck sent outside the company, a share link served by a
host. It fails closed with one named reason, as #1853 asks: `unknown`, `hidden`, `unapproved`, `empty`, `drifted`, and
the new `broken` (§3.4).

| It handles | How |
|---|---|
| slides not in the lens | removed; settings they **carry** into kept slides are written onto the first kept slide that inherits them, so kept slides render as approved |
| link definitions | a definition a kept slide uses is kept, wherever it was; the rest are removed |
| `<style>` blocks in removed slides | removed; their effect on kept slides is caught by the approval render (§4.3) and by #2053's check (§12) |
| the `lenses:` block and lens tags | removed: they describe other lenses |
| speaker notes, `@say` narration, private comments | removed unless the lens is exported for a presenter (`stripNotesFromSource`, `lib/authoring/notes-core.js:1208`; `stripChannelsFromSource`, `:1741`). As built, by the caller: lib/core imports no notes kernel, so `--lens` turns on `--strip-notes` and `--strip-say` (the audited strip) and `--lens-notes` keeps them |
| other front-matter keys (title, author, custom keys) | kept only if the engine reads them to render, from an allowlist in the adapter; the author can keep more per lens |
| the result | re-parsed; it must hold exactly the lens's slides, or `materialize` refuses |

**This withholds**, which the 2026-07-18 correction says a client-side projection does not. The CLI and any server-side
share get it. A Studio share made in the browser materializes before it builds the file.

## 6. Pages, and the export trouble

The owner: "we have had trouble with this and the export". One deck shows it. Six written slides; `split: headings`
(the default); slide 2 has two `##` headings; slides 4 and 5 are hidden; slide 6 is a panes slide whose pair fits side
by side; the deck is `portrait`.

| Who counts | What it counts | Count | Where |
|---|---|---:|---|
| `deck-ops.slideCount`, the Studio lint, the chat's `slideCount`, the share sheet | written slides, hidden included | 6 | `deck-ops.ts:340`, `docs/src/lib/deck-lint.ts:46`, `mastro-edits.js:339`, `ShareSheet.tsx:201-204` |
| the deck chip (`studio-store.slideCount`, "the PDF's") and `deck-ops.renderedCount` | parts, hidden included, panes whole | 7 | `studio-store.ts:266-270`, `deck-ops.ts:258` |
| the engine and the PDF at `portrait` | panes split before slides form, then parts, hidden left out | 6 (1, 2a, 2b, 3, 6a, 6b) | `panes.js:584-585`, `lib/engine/slides.js:321-333`, `lattice.js:2779-2786` |
| the same deck at `wide` | the pair fits, so it stays one slide | 5 | `panes.js:611-628` |
| the PDF, when a slide overflows | plus the measured split's pages, on by default (`docs/src/lib/measured-split.ts:24-28`), and the structural auto-split's | more | `lib/engine/structural-split.js` |
| the preview's page label | reconciles `slideCount` with `paneCounts`; "1 of 1" when they do not line up | varies | `docs/src/playground/single-slide-render.ts:1955-1985` |

Two of the counts read 6 and name different slides: the share sheet's sixth is the panes slide whole, the PDF's is its
second pane. The share sheet says its count "matches exactly what the export embeds" (`ShareSheet.tsx:201-203`); here it
does not.

After this design:

- **`pages(lens, layout?)`** is the one source-side count: parts, panes as the adapter's rule splits them at that size,
  hidden out. **6** at `portrait`, **5** at `wide`, each naming its slides. The chip, narration, rehearsal and the
  export's expected count all read it, at a stated layout.
- **The render's own pages are the render's.** The measured split and the auto-split exist only in a render. Once a
  render exists, anything that shows "page N of M" uses the render's count (Fuoco's `pages` report, `hub.ts:162`) and
  `pageOf(lens, stamp)` to name the slide. Before a render, the label said "6 pages, more if a slide overflows", never a
  bare 6 that the PDF will contradict. **Amended 2026-12-22 (owner, events a4895bb3 and bad7dac7; PR #4482):** the label
  is the last known count, with no hedge. A built-in deck ships the count its PDF render measured (builtin-pages.json,
  tools/build-builtin-pages.mjs); each slide the preview splits counts as it rendered, stored under its text's
  fingerprint; an export stores its total; every other slide counts as `pages` says (studio-store `deckPages`).
- **A test holds them together**: where nothing overflows, the engine's shown numbers equal `pages` at every size; at
  every size, `pageOf` round-trips every stamp (spine §9 slice 6).

## 7. Super fast: the budgets

**Measured today**: this branch, Node 22, this container; the gallery baseline deck
(`test/integration/baseline-decks/gallery.md`) tiled to size, a third of the slides tagged into a lens through Lattice's
own carrier (`docs/src/lib/lente-host.ts`); 200 one-character edits at the deck's middle and 200 at its first slide;
the median of three runs. Script: Appendix A.

| Deck | Characters | Outline update per key, p95 (middle / top) | `lensPairs` p50 | `approvalHash` p50 | `lensEligibility` p50 |
|---|---:|---:|---:|---:|---:|
| 10 slides | 5.0 K | 0.14 / 0.10 ms | 0.03 ms | 0.57 ms | 0.59 ms |
| 100 slides (99 units) | 51 K | 0.64 / 0.16 ms (range across runs 0.57 to 1.92) | 0.19 ms | 0.90 ms | 1.09 ms |
| 1,000 slides | 507 K | 2.57 / 2.58 ms (range 2.55 to 4.21) | 1.82 ms | 11.0 ms | 12.8 ms |

The outline's p95 is noisy: across this desk's, the fact-checker's and the checker's runs it ranged 0.57 to 1.92 ms at
100 slides and 2.55 to 4.21 ms at 1,000, on one shared container. The lens columns reproduce within 10%. The parse is incremental (`parses` 1, `deckParses` 0, `test/benchmark/baseline.json`), but the update still
grows with the deck: it rebuilds the unit array and shifts every offset. The lens check is linear in its members and
pays a synchronous SHA-256 over every member's text on each call.

**Budgets.** A new `lente` group in `npm run bench` holds them (HARD RULE #19). The **gate** is the ship bar, set
above today's observed spread so it fails on a regression and never on noise (HARD RULES #32, #34): it reads the
median of five runs' p95, 1,000 samples each. The **target** is what the design aims at; the slice that reaches it
reports it.

| Operation | Gate: 100 / 1,000 slides | Target | How |
|---|---:|---:|---|
| `type()` per key, p95: model, slides, sections, change record, Fuoco outline | ≤ 2 / ≤ 4.5 ms (above today's outline at its worst run) | ≤ 0.5 / ≤ 1.5 ms | shared slide records; offsets relative to a block base, so a key shifts one number per block |
| `eligible(lens)` after a key | ≤ 0.2 / ≤ 1 ms | same | §4.1's cached slide hashes: one rehash, then one hash over the cached digests |
| `lens(id)` after a key | ≤ 0.2 / ≤ 0.5 ms | same | memo per revision; a key inside one slide re-tests that slide, unless it flips a divider, a `carry`, a title a lens points at, or a `single` lens, which re-tests that lens |
| `pages(lens)` | ≤ 0.2 / ≤ 1 ms | same | parts and panes are per-slide facts already held |
| `apply()`, one op | ≤ 2 / ≤ 8 ms | same | one region re-read; ids carried |
| `materialize(id)`, render excluded | ≤ 5 / ≤ 30 ms | same | linear, once per export |
| `type()` on 8,000 unclosed `<div>`s | ≤ 3 ms p95 | same | a new Lente scenario; Segno's model is bounded by markdown-it's rules, held by work-count ladders (`docs/src/lib/segno-languages/README.md:170-181`) |

The line that matters is `type()`. A 60 Hz frame is 16.7 ms, and the Studio's edit path already takes 24 ms before the
preview changes (`2026-10-23-fuoco-owns-preview-state.md`). Lente may not show up in that number.

**Measured again (2026-12-20, #4416).** `npm run bench` runs this group in its own process now. Inside the bench's
long-lived process it read 20 to 60% above the group alone, where these gates were set. Ten `bench:check` runs, five
quiet and five beside two CPU-bound processes on this 4-core container, all within the gates:

| Row (gate) | Quiet | Under load |
|---|---:|---:|
| `type()` · 100 slides (2 ms) | 0.13-0.20 ms | 0.13-0.16 ms |
| `type()` · 1,000 slides (4.5 ms) | 2.42-2.97 ms | 2.83-3.66 ms |
| `apply()` one op · 1,000 slides (8 ms) | 4.61-5.42 ms | 4.51-5.35 ms |

What is left of `type()` at 1,000 slides is mostly the text itself. The Studio hands the Doc a fresh rope from
CodeMirror on each key, and the Doc's first read flattens it. That is a 1 MB copy at 1,000 slides: 0.56 ms at the median
and 2.0 ms at p95 on its own. With an already-flat string, the same key reads 0.85 ms p50 and 1.1 ms p95, under the
1.5 ms target. That copy is the editor's and the keystroke's, not Lente's algorithm, but the Studio pays it, so the row
keeps it.

**The lens rows, built and gated (2026-12-21, #4429; the owner: "Fix it now").** The four rows above that had none
(`eligible`, `lens(id)`, `pages`, `materialize`) were 3 to 70 times over their gates when first measured: `eligible`
after a key took 72 ms at 1,000 slides, because approval v2 rebuilt its per-slide input tables on every call, hashed
every member, and parsed every slide's tags each time. The "How" column is now built, and changes no byte of any hash
(`test/unit/core/lente-speed.test.js`: an evolving Doc against a fresh one on seeded edits, and a hash pinned on `main`):

- each slide's record carries a memo while its text holds, as its fingerprint does: its parsed tags, what it passes on
  (carry records, link definitions), its style check and its slide hash beside the inputs it was taken with;
- a revision `type()` made by editing inside slides, one for one, keeps a lineage to the last revision's memo (never the
  Doc, so no revision chain stays alive), and derives from it the members list, the input tables, the style check and
  the member hashes of every slide the key did not touch (the host says so with `inputsStable`);
- once a revision matched its approval, the parts it matched are carried forward: a later revision holds exactly when
  its parts are the same, so neither a key back to the approved text nor one that drifts needs a hash over the lens;
- `sha256Hex` runs on typed arrays and the platform's encoder (the same digest as `node:crypto`), and the cut skips a
  parse that a precondition proves empty (no `carry` once the characters a record value drops are dropped, no `]:`).

Ten `node test/benchmark/lente-bench.mjs` runs, five quiet and five beside two CPU-bound processes, each row the median of
five runs' p95 over 1,000 keys:

| Row (gate, 100 / 1,000 slides) | Before | After, the ten runs |
|---|---:|---:|
| `eligible(lens)` after a key (0.2 / 1 ms) | 10.2 / 72.4 ms | 0.06-0.09 / 0.11-0.16 ms |
| `lens(id)` after a key (0.2 / 0.5 ms) | 9.7 / 63.8 ms | 0.06-0.10 / 0.12-0.24 ms |
| `pages(lens)` (0.2 / 1 ms) | 0.20 / 3.7 ms | 0.01-0.03 / 0.14-0.29 ms |
| `materialize(id)`, read at the median (5 / 30 ms) | 10.8 / 92.9 ms (at p95) | 1.8-2.3 / 17.5-19.4 ms (at the median) |

`materialize` reads the median of five runs' medians over 30 calls, not their p95: at p95 the collector's pauses put it at
4.6 to 5.5 ms at 100 slides, around its 5 ms gate, while the typical call takes about 1.8 ms. The owner chose the median,
as the deck facts note reads its cold rows (#4429, through the command center, 2026-12-21, event 54d88b5b). Its numbers
above are four runs, one beside two CPU-bound processes. The same work found a memo that kept every edited revision
alive (lib/core/meta-record.mjs, keyed by the caller's slice of the deck): 37 MB after 120 keys on 300 slides, now 3.

**A keystroke kept every earlier revision alive (fixed 2026-12-20, #4416).** In V8, a slide sliced out of the deck is a
view that keeps the whole deck text alive. Four holders kept such views:

- lente-host's settings and heading-split memos keyed by them;
- the shared memo's `memoGet` re-keyed a hit by the caller's view;
- deck facts chained each revision to the one before;
- a slide's facts record kept strings sliced from the deck.

At 1,000 slides that was about 1 MB a key: 1,012 MB live after 1,000 keys. It is now 16 MB, and with a facts watcher it
stays near 30 MB after 3,000 keys (bounded caches). `test/unit/core/lente-host-memory.test.js` measures the heap after a
forced collection, and fails on each old holder. That is Node: the bench, the CLI and any long-running Node host. The
Studio in Chromium did not show it. Its live heap while typing 600 keys into a 300-slide deck went 75 to 88 MB on `main`
and 75 to 86 MB with the fix, so the Studio's own path keeps no revision either way. WebKit (the desktop app) was not
measured.

## 8. The API, general purpose

### 8.1 The core knows units, not slides

Lente's core knows **a document of units, with groups above them and parts and pieces inside them, and the lenses cut
from them**. It does not know Markdown, slides or Lattice, and it imports nothing outside its folder: the boundary gate
(`checkLenteBoundary`, `tools/check-ownership.js:12296`) does not change. A host plugs in an adapter that extends the
spine's three seams (`DeckSource`, `SlideRules`, `Parsers`, spine §1):

```ts
interface DocAdapter {
  kinds: { group: string; unit: string; part: string; piece: string };   // Lattice: section, slide, part, pane
  source: DeckSource;                     // spine §1: parse and incremental update (Lattice: deckModel, updateDeckModel)
  rules: SlideRules & {                   // spine §1: parts, pieces, hidden …
    // opens: on each unit the source cuts, not a rule over one unit's text: an effective divider depends on carried
    // settings and the deck's class, so the adapter, which holds the model, decides and re-cuts a range it changes
    tags: LensTagCarrier;                 // replaces the global carrier
    address(u): string | null;            // Lattice: [section title ›] slide title [› pane title]; null when untitled, §3.4
    inputs(u): string;                    // what other units pass into u (carried settings, link definitions)
    context(text): string;                // deck-wide inputs (front matter minus lenses, styles)
    pages(u, layout): number;             // Lattice: parts × pane split at that size (arrangePanes)
  };
  parsers: Parsers;                       // spine §1: body and front matter
  write(doc: WrittenDoc): string;         // materialize's output and its strip rules (§5.2)
}

function openDoc(adapter: DocAdapter, text: string, opts?: { session?: string }): Doc;

interface Doc {
  readonly revision: string;
  type(text: string, span?: EditSpan): { doc: Doc; change: Change };
  apply(ops: Op[], o: { base: string }): { doc: Doc; change: Change; receipts: OpReceipt[] } | Refusal;
  outline(o?: { reader?: boolean }): Outline;      // sections → slides → parts, panes; ids, titles (built, slice 5);
                                                    // per lens and with addresses when select (slice 6) and Compose (slice 9) land
  lenses(): LensDef[];                              // built-ins first
  lens(id: LensId, o?: { author?: boolean }): Projection;   // reader path fails closed; author path previews
  eligible(id: LensId): { ok: true } | { ok: false; reason: Reason };
  pages(id: LensId, layout?: Layout): Page[];
  pageOf(id: LensId, stamp: string, layout?: Layout): PageRef | null;
  nearestIn(id: LensId, slide: SlideId): SlideId | null;   // the member at or before a slide, author order
  handOver(ids?: LensId[]): HandOver;
  materialize(id: LensId): { text: string; pages: number } | Unavailable;
}
```

**As built (slice 2, 2026-12-12).** `doc.apply` is the free function `applyOps(doc, ops, { base, anchors, writer })`
(`docs/src/lib/lente/doc.ts`, planner in `apply.ts`), so a host that only types loads none of it: the planner and the
Lattice writer cost about 4.7 KB gzip, which the Studio loads on the first slide op. An op is `{ kind, target, after?,
body? }` (`slide.move` with `target: { slide }` and `after: { slide } | null`). The adapter's `write` is a `DocWriter`
that lays units out one primitive at a time (insert, copy, remove, move, replace) and hides a unit; Lattice's is
`docs/src/lib/lente-write.mjs` (`applyDeck`), beside its one user until the use-case layer's `edit_slides` is its second.
`base` is required only for a number or a fingerprint; ids need none. The result is re-cut and checked: exactly the
planned units with exactly their planned text, the settings bytes held, an approval never minted.

**Its own entry (2026-12-18).** Lente's dist was one module, so a bundler kept the lazy `applyOps` in the chunk the
Studio loads at startup (#4119 declared studio +4,034 B). `applyOps` now lives in `apply.ts` and ships as
`@laticent/lente/apply`; it drives the Doc through hooks `doc.ts` exports (`docCore`: the class check, the id counter,
the fingerprint carry and the change record). The library builder's `splitting` setting builds both entries in one
esbuild call, so the Doc's class, counter and WeakMaps live once, in a chunk both entries import.

**What stays.** Today's pure functions (`docs/src/lib/lente/index.ts:17-41`) keep their behavior and become thin calls
into a `Doc` opened on the given slides. Lente publishes with 1.0 as reader lenses (#3449); none of that API breaks.

### 8.2 Lattice first; proof that it is general

- **Lattice's adapter** is `lib/core/lente-host.mjs` (spine §1). The CLI and the Studio import the same file (HARD RULE
  #1). It also holds the glue that turns a `Doc` into a Fuoco outliner (§10), so Lente never imports Fuoco.
- **The proof** is a second adapter in Lente's own tests with no Lattice code: a **course** (a module is a group, a
  lesson a unit, a lesson's sections its parts, an exercise a piece). It extends the spine's fake-`DeckSource` test
  (spine §9, slice 1) to the whole API. **The limit, stated:** one group level. A book with parts that hold chapters
  that hold sections needs nested groups, which this design does not have.
- **What it reuses**: Segno's deck model, through the adapter, never imported by the core; Lente's own synchronous
  `sha256Hex` (`docs/src/lib/lente/hash.ts:42`). Undo stays with the host, one changeset per Filo `History` step (spine
  §5, §8).

## 9. How it is used

`doc` is the one `Doc` the host opened.

### 9.1 The author, in the Studio

1. Opens a deck: `openDoc(latticeAdapter, text)`. The rail, outline panel and table of contents read `doc.outline()`.
2. Types: each keystroke calls `doc.type(text, span)`. The rail re-renders `change.slides.edited` only.
3. Drags slide 7 above the "Results" section: `doc.apply([{ op: 'slide.move', slide: id7, after: idBefore }], { base })`.
   The move lands; `change.lenses.deapproved` lists `brief`, which holds slide 7. The Lenses panel marks `brief` drifted.
4. Moves the whole "Appendix" section to the end: one `section.move`, one undo step.
5. Builds a recap: picks the pane "Revenue by line" on "Q3 revenue" and the pane "Retention by month" on "Churn by
   cohort"; the Studio writes their
   addresses into a `recap` lens's `compose` entry (the author types none of them),
   previews the materialized recap with `doc.lens('recap', { author: true })`, and clicks Approve. Approve writes the
   hash the read path computes; no edit path can write it (spine §5's gate).
6. Asks how many pages at `portrait`: `doc.pages('full', { size: 'portrait' })`. The chip shows "6 pages, more if a
   slide overflows"; after a preview render it shows the render's count.

### 9.2 The presenter

1. Opens Present on `brief`: `doc.eligible('brief')`, then `doc.lens('brief')`. A drifted lens does not open, so a
   presenter cannot show an unapproved cut.
2. The stage renders `doc.materialize('brief')`, the same bytes the author approved (§4.3), so positional CSS resolves
   as approved. The stage, notes, next-page strip and outline drawer follow the document's one Fuoco hub, stepping only
   through `brief`'s ids (§10); the stage maps the focused id to its page in the materialized deck with `doc.pages`. The
   drawer reads `doc.outline('brief')`.
3. "Where am I?": the focus names a slide id and a part; the render's page report and `doc.pageOf` give "page 4 of 9".
4. Jumps to a backup slide outside `brief`: switches to `full`. The focus stays on its slide id; switching back lands on
   `doc.nearestIn('brief', id)` if the slide is not in `brief`.

### 9.3 The people in the room

They watch one screen: the stage, at the presenter's lens and position. On the presenter's own machine that is today's
stage window, which takes an index (`stage-window.js:721`). **A follower on another device needs a transport that does
not exist yet**: `lib/core/present-transport.mjs` is a local machine with no messages. This design asks one thing of
it: the follower holds a hand-over (§5.1), a frozen snapshot, and the presenter sends "lens, page" within it. A typo the
presenter fixes mid-talk reaches the room at the next hand-over, not live. A follower can see a backup slide only if the
hand-over held `full`, which means holding every byte of the deck; the author chooses.

### 9.4 The people not in the room

- **They may explore**: `doc.handOver(['full', 'brief', 'evidence'])`, exported as one HTML player (#1854). They open
  it, pick a lens, and read it in present, read-slides or read-article.
- **They get one lens and nothing else**: `doc.materialize('brief')`, exported as a PDF or a one-lens player (#1853).

### 9.5 The CLI export

```
lattice deck.md --lens brief out.pdf
```

1. `doc = openDoc(latticeAdapter, readFile('deck.md'))`.
2. `m = doc.materialize('brief')`. Unavailable: exit non-zero with the reason, never a fall-back to the full deck.
3. Run #2053's check (§12) on `m.text` against the full deck.
4. Render `m.text` with the ordinary engine, at the lens's resolved layout. The PDF holds `m.pages` plus the render's own
   split pages, each of which `doc.pageOf` names. Any other count fails the export. (Built 2026-12-13, #4137: the
   lens deck's render, one count per written page stamp so the render's own `N.k` splits count once, against `pages`
   with the lint core's pane rule.)

`lattice deck.md --lenses full,brief out.html` calls `doc.handOver([...])`.

### 9.6 The chat and agents

1. Reads: `doc.outline('chat')`: ids, fingerprints, addresses, titles, sections and page numbers of what the chat may see.
2. Edits: `doc.apply(ops, { base: revision })`, addressed by id or by fingerprint and ordinal (spine §3). A stale base is
   `STALE`; a change to an `approved` value is `GATED` (spine §5). An edit that de-approves a lens succeeds and says so.
3. Reports back with the receipts: what moved, which lenses went unavailable, what page each slide is now.
4. An agent in another process (`lattice mcp`) opens its own `Doc`; ids do not cross, fingerprints do (fork 2).

### 9.7 The HTML player, as a surface

It receives a hand-over and calls nothing: each lens is a document in the file (§5.1), its picker switches documents,
and its modes work inside any lens. A one-lens player is a materialized lens with the picker hidden.

| Surface | `outline` | `type` | `apply` | `lens` | `eligible` | `pages`/`pageOf` | `handOver` | `materialize` |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Studio editor and rail | ✓ | ✓ | ✓ | author | ✓ | ✓ | | |
| Studio Present | ✓ | | | reader | ✓ | ✓ | | |
| Studio share | | | | | ✓ | | ✓ | ✓ |
| CLI export | | | | | ✓ | ✓ | ✓ | ✓ |
| HTML player | | | | | | | receives | |
| Chat and agents | `chat` | | ✓ | `chat` | | ✓ | | |

## 10. Lente and Fuoco

### 10.1 The boundary

**Lente owns what the document and its lenses are. Fuoco owns where a reader is.**

```
                 ┌──────────────────────────── LENTE (structure) ────────────────────────────┐
  deck text ───► │ Segno model → sections · slides (ids) · parts · panes → lenses → pages      │
  (one writer)   │        type() / apply()  ──► Change { slides, sections, lenses, land }      │
                 └───────────────┬──────────────────────────────┬─────────────────────────────┘
                                 │ outliner (host glue,          │ lens ids, pages(), pageOf()
                                 │ lib/core/lente-host.mjs)      │
                 ┌───────────────▼─────────────── FUOCO (position) ──────────────────────────┐
                 │ one hub per document: focus {unit id, part, page, caret}, stamps, lanes     │
                 │ report / go / step({only: ids}) / pages / pick     subscribe(sync|frame|idle)│
                 └───────┬──────────────┬──────────────┬──────────────┬───────────────────────┘
                         ▼              ▼              ▼              ▼
                      editor          rail         preview        minimap      ← panels
```

| Question | Owner | Why |
|---|---|---|
| What the slides are, their ids, order, sections | **Lente** | structure; the CLI needs it and does not run Fuoco (`docs/src/content/catalog/libraries/fuoco.md:130`) |
| Which slides a lens shows, and its pages | **Lente** | lenses and approval are Lente's contract |
| Which slide, part and render page the reader is on | **Fuoco** | position, per tab |
| How many pages a **render** of the shown part has | **Fuoco**, reported by the preview (`hub.ts:162`); Lente's `pageOf` names them | only the render knows |
| Caret, picks, who moved | **Fuoco** | as today |
| Saving or sharing position | neither: the host (a present transport, Custode #3527) | "It doesn't save or share the focus" (`fuoco.md:136`) |

### 10.2 What moves, merges and stays

| Today | After | Kind |
|---|---|---|
| `deckOutliner` builds the deck outline and guesses ids (`deck-outline.ts:247`, `:492`) | spine slice 1 makes it an adapter over Lente; the hub's outliner reads the one `Doc` (§10.3) | **moves** to Lente (spine slice 1) |
| Fuoco's numeric `UnitId` (`outline.ts:16`) | **opaque**: Fuoco stores and compares the id Lente hands it, and never mints, carries or reads one for a deck. Lente's `s<n>~<nonce>` crosses as is; no translation | **changes** (Fuoco type, before it publishes) |
| `Outline`, `Outliner` (`outline.ts:42-67`) | unchanged; the glue in `lente-host.mjs` produces them, so Lente's core never imports Fuoco | **stays** |
| `nextUnitId`, `carryIds` (`outline.ts:78`, `:225`) | stay for Fuoco's text outliner; decks do not use them | **stays** |
| `StepOptions.view`, author **indices** (`hub.ts:123`, `StudioShell.tsx:2364`) | becomes `only`: the lens's slide **ids** | **changes** (Fuoco API, before it publishes) |
| `indexOf` maps in rail and minimap picks (`StudioShell.tsx:3903-3904`) | the pick carries a slide id: `go('rail', { unit: id })` (`hub.ts:156`) | **goes** |
| the hub's same-index fallback for a deleted unit (`hub.ts:463-471`): Fuoco guessing structure | `update(text, { land })` from Lente's change record: Lente decides where a reader lands, the hub applies it and publishes once. The fallback stays only for hosts with no state machine (Fuoco's text outliner) | **changes** (Fuoco API, additive) |
| part counting in the outliner and in pane maps (`pane-pages.ts`) | one: `doc.pages()`; Fuoco's `partBase` comes from Lente's parts | **merges** |
| the hub, lanes, stamps, the `pages` report, `go({ after })` | unchanged | **stays** |
| `deck-frame.ts`, `caret-line.ts` | stay with the Studio: they are about the editor | **stays** |

### 10.3 How a structural edit reaches the panels

1. The rail drags slide 7: the Studio calls `doc.apply(ops, { base })`.
2. Lente returns the next `Doc` and a change record in which slide 7 kept its id.
3. The Studio's source setter, the `Doc`'s one writer, adopts it and calls `hub.update(text, { by: 'rail' })`.
4. The hub calls its outliner, the glue over the `Doc`. The glue checks the text is the `Doc`'s and returns its outline
   (if another writer changed the text, it calls `doc.type` first). No outline is re-derived.
5. The hub keeps the focus by id (`hub.ts:463-466`): slide 7 kept its id, so the focus follows it. Every panel hears
   one change, stamped with the new revision.
6. If the focused slide was **deleted**, the host passes `land: change.land`, and the hub publishes once, to that slide.

**Switching lens** does not change the outline. The editor shows the whole document, so the hub follows the whole
outline, and a lens is a filter on stepping (`only`). If the focused slide is not in the new lens, the host calls
`go('present', { unit: doc.nearestIn(lens, id) })`.

**Who owns ids.** Lente, alone: it mints them, carries them through every edit, retires them, and decides where a
reader lands when one goes. Fuoco only **holds** one, as a cursor holds a row key, so that the focus stays on a slide
when slides move. So Fuoco's `UnitId` becomes opaque (today it is a `number`, `outline.ts:16`): the hub stores and
compares whatever id the outline carries, and `only`, `land` and `go` pass Lente's ids through untouched. Fuoco's own
id minting (`nextUnitId`, `carryIds`, `outline.ts:78`, `:225`) stays only for its plain-text outliner, which serves
hosts with no state machine. `update`'s options today are `span`, `by` and `duringRender` (`hub.ts:142`); `land` is one
more.

**What the hub costs.** The glue builds a Fuoco `Outline` with absolute offsets and a `partBase` prefix sum
(`outline.ts:49`), linear in the deck. That cost is inside `type()`'s budget (§7), as the outliner's is today.

### 10.4 Does "view" mean the same thing? No.

| Who | "View" means | Where |
|---|---|---|
| Fuoco | a widget that reports and follows: editor, rail, preview | the promise "Every view of a document agrees…" (`fuoco.md:5`); typed `Origin` (`hub.ts:44`); `step({ view })` (`hub.ts:123`) |
| The HTML player | a reading choice: present, read-slides, read-article | `data-lp-view`, `player-core.mjs:2858` |
| Lente | a selection of the deck (the owner's word in #3528) | this note |

**Recommendation** (question 7):

- **Lente says `lens`** in every name, as the 2026-08-25 ruling requires (`:101`). Readers and the Studio say **view**.
- **Fuoco's prose says "panel"** for a widget: the editor, rail and preview already are panels in the Studio, and the
  promise reads "Every panel showing a document agrees on where the reader is." "Display" is too generic, "surface"
  already names product surfaces (this note, CLAUDE.md), and "viewer" names a person in the catalog
  (`docs/src/content/catalog/libraries/lente.md:114`). Fuoco's type is already
  `Origin`, so only docs, parameter names and `step({ view })` (which becomes `only`, §10.2) change, before Fuoco
  publishes with 1.0.
- **The player's `data-lp-view` stays**: it is in exported bytes, and no reader sees it. Its docs call the three choices
  **modes**.

## 11. The census this replaces

The spine note's §0 census (`2026-11-28-slide-spine-on-segno.md:31-61`) still holds in substance. Re-run on `main` at
`ad129cb` (2026-12-11): every product splitter takes its boundaries from `lib/core/slide-boundaries.mjs`
(`splitSlideChunks` `:364`, `separatorRanges` `:484`, the deck model) **except the five below**, and the rehearsal
comment #3287 quotes ("the index spaces STILL do not line up") is gone.

| Function | Where | Counts | Edge rule that differs |
|---|---|---|---|
| `splitTopLevel` (authoring) | `lib/authoring/slide-split.js:64` | written slides | own front-matter regex (`:27`) |
| `splitSlides` (review) | `lib/authoring/review-core.js:63` | written slides | own front-matter regex (`:71`) |
| `splitSlides` (slice equivalence) | `lib/diagnostics/slice-equivalence-core.mjs:62` | written slides | |
| `splitSlides` (Studio lint) | `docs/src/lib/deck-lint.ts:46` | written slides | keeps a leading chunk the engine drops (`:57-61`), on purpose: dropping it would delete a link definition on a rejoin |
| `splitSlides`, `countSlides` (coach) | `docs/src/components/studio/coach/coach-core.ts:142`, `:145` | written slides | as the Studio lint |
| `deckSlides` | `docs/src/components/studio/mastro-agent.ts:136` | written slides | |
| `splitTopLevel`, `sliceSlide`, `slideCount` (chat edits) | `docs/src/components/studio/ai/mastro-edits.js:78`, `:345`, `:339` | written slides | a copy of the authoring `splitTopLevel`; own front-matter regex (`:19`) |
| `slideCount` (deck chip) | `docs/src/components/studio/studio-store.ts:267` | parts, **hidden included** | calls itself "the PDF's" (`:266`) |
| `slideCount`, `renderedCount` (deck ops) | `docs/src/components/studio/deck-ops.ts:340`, `:258` | written slides; parts | |
| `buildDeckIndex`, `updateDeckIndex` | `docs/src/lib/deck-outline/deck-outline.ts:287`, `:349` | written slides; parts | the Studio lint's leading-chunk rule (`rawChunks`, `:207-216`) |
| `parseSlides` (rehearsal) | `docs/src/components/studio/present/rehearsal.js:68` | written slides | **drops empty slides** (`:71`), which the engine renders |
| `splitSourceToSections` (CLI narration) | `lib/core/section-source-split.js:59` | parts | drops a leading group that trims empty (`:78`), not one that holds no tokens |
| `foldPaneSplits` | `docs/src/components/studio/narration-projection.ts:154` | pane pages | folds only when pane pages cover every section |
| `pane-pages.ts`, `paneCounts` | `docs/src/components/studio/pane-pages.ts:1-20`, `single-slide-render.ts:1955-1985` | pane pages beside the outline | a separate map the preview reconciles |
| `slideCount` (golden bless, a tool) | `tools/golden-bless.mjs:86` | written slides | ignores the leading-empty rule |

**On their own regex**, against the spine note's "no product splitter cuts on `---` with its own regex any more"
(`:33-36`):

| Function | Where | Rule | Effect |
|---|---|---|---|
| `chunkStartLines` | `docs/src/lib/editor-diagnostics.js:41`, `:52` | `lines[i] === '---'` | a deck with `***`, `--- ` or a fenced `---` gets lint underlines on the wrong slide (gone 2026-12-12: reads the kernel's `chunkBoundaryLines`) |
| `slideCount` (galleries) | `docs/src/playground/galleries.mjs:98-101` | `/^---[ \t]*$/gm` | miscounts a gallery with a fenced `---` or `***` |
| `splitDeck` (tier filter, build time) | `lib/exemplars/tier-filter.js:65` | `split(/\n-{3}\n/)` | as above (keeps its cut: it runs in the 4 KB `exemplar-core` browser bundle on our own LF exemplars; spine §9 slice 3) |
| `close-slides` | `docs/src/components/landing/close-slides.ts:30` | `split(/\n---\n/)` | landing-page decks only (gone 2026-12-12: the kernel's `deckFrontMatter` and `splitSlideChunks`) |
| `chat-figures` | `docs/src/components/studio/chat-figures.ts:52` | first chunk only | reads a model's code sample, not a deck; keeps its cut (spine §9 slice 6) |

**Fixtures**, one per disagreement. The spine's F1 to F10 (spine §10) stay. This note adds:

| # | Fixture | Holds |
|---|---|---|
| F11 | the §6 deck at `wide` and `portrait`, plus a pair that fits neither way at `wide` | every count agrees with `pages(lens, layout)`; the share sheet stops claiming the export's count |
| F12 | a deck with `***` and a fenced `---` | the editor's lint underlines and the gallery count agree with the kernel |
| F13 | two dividers, one hidden, a divider class set by `carry`, slides before the first | `outline()` gives the sections the room sees; the hidden divider opens none (corrected 2026-12-18, §2.1) |
| F14 | a v2-approved lens; then a plain slide inserted ahead of its members; then a slide with `carry`; then one with `<style>` | the first keeps the lens approved; the other two drift it. A legacy-approved lens keeps today's behavior (§4.2) |
| F15 | an old-approved lens, then `compose:` added by an `fm.*` op | the lens is unavailable until approved again (§4.2) |

Each row of these tables but `chat-figures`, which keeps its cut, is deleted by exactly one slice: the spine's, as
spine §9 lists them (`galleries.slideCount` in spine slice 2), plus `chunkStartLines`, `tier-filter` and `close-slides`
in spine slice 3, and `pane-pages.ts` with `paneCounts` in spine slice 6 (§14).

## 12. #2053, said plainly

#2053: slide CSS that selects by position (`section:nth-of-type(3)`) lands on a different slide once earlier slides are
dropped. The issue measured a hidden sentence showing in the sent file and a `CONFIDENTIAL` `::after` mark disappearing
from the PDF. No text or markup diff sees it; only computed style changes.

**Update 2026-12-22 (the plan on #4461, S2):** the cut now rewrites a rule that picks a slide by its place to the
places its slides take in the lens (engineering/decisions/2026-12-22-positional-css.md §3), so that case exports. The
check below still runs on every export, for what the rewrite leaves as written.

**Materializing does not fix it; materializing is its case.** A materialized deck drops earlier slides and renumbers.
So the design fixes it in two places:

1. **The author approves the reader's render** (§4.3): the preview the author approves is the materialized document,
   so what they saw is what ships.
2. **#2053's check runs on every lens export**: the computed style of each kept slide in the full deck against the same
   slide in the materialized deck, the comparison the issue asks for (about 5.2 s per export, its own measurement). A
   difference is shown at Approve. Approving with differences shown binds their digest (the slides and properties that
   differ) into the v2 pre-image as one more field; `--lens` export re-runs the check and refuses when its digest is
   not the approved one.

Each lens inside a hand-over is a materialized document (§5.1), so the player gets the same check.

**Built (2026-12-13, #4137, slice 4).** `lib/export/lens-guard.js` renders both decks with the CLI's own engine in the
export's browser and compares, per element of each kept slide, `display`, `visibility`, `opacity`, the box size, and what
`::before` and `::after` draw with every digit folded (page numbers change by design). Kept slides pair by their markup
with the engine's position marks removed (page numbers and stamps, a section's progress dots, a divider's "2 of 5"
marker, `data-lat-section`); on a 38-slide and a 232-slide deck every kept slide pairs. Measured: 1.1 s at 38 slides and
2.2 s at 232, against exports of 15 s and 72 s, over the 1 s the desk aimed for, so "every export or at approval only"
went to the owner (#4137 issuecomment-7677472576), who chose every export (command center event cf1cab73).

**Dropped: approve with differences shown** (the owner, 2026-12-22, "close #4461"). #4461 built it; the owner held it
for a lighter design and closed it unmerged. Instead a rule that picks a slide by its place lands on its slide in every
format (#4468) and keeps its slide in a lens (#4481); the linter names the slide-picking CSS no export can place (#4483);
and the check still refuses any difference that is left, so the author's way out is a class on the slide. Approval v2's
`styles` field stays written as none. #2053 is closed by those three PRs.

**Closed out (2026-12-23).** The check now folds only the engine's own position numbers in what `::before` and `::after`
draw (the page-number chrome, a numbered divider's `data-lat-section`); a figure deck CSS draws is compared as written
(was `followups.d/4137-p1`). It vouches for the HTML layout, where slides are siblings: the PDF puts each slide in its own
subtree, so a neighbor rule reaches no PDF page and the check can only refuse more than a PDF needs (was
`followups.d/4137-p2`; the bound is in `lib/export/lens-guard.js`).

**A bound.** The check runs where the CLI renders. A `.lattice` output (`lattice deck.md lens.lattice --lens brief`) is
source, not a render, so the check cannot run on it, and a deck whose CSS selects by position could restyle a slide when
the receiver renders that file. The check runs on every export (owner ruling), so `--lens` refuses a `.lattice` output
and writes nothing (fail closed). Both #2053 cases are tested through the real CLI
(test/integration/export/lens-export.test.js): the hidden sentence comes back at 770×36 pixels, as #2053 measured, and
the confidential mark goes. One finding: the engine's own `section::after` outranks deck CSS, so #2053's mark on the
section itself no longer shows in any render; on an element inside the slide it does, and the check catches it.

## 13. Designs considered

**Axes.** (1) Is the state re-derived on every call, or held? (2) Who owns position? (3) Does a lens leave as
definitions or as contents?

| | Design | For | Against |
|---|---|---|---|
| **A** | **Pure functions over text**, as Lente is today | simplest; nothing to keep in step | a lens check costs 12.8 ms at 1,000 slides (§7), for every caller; ids cannot be carried by ops, because nothing holds them between calls; each caller re-cuts the deck, which is how the census's twenty cutters arose |
| **B** | **One `Doc` per open deck**: immutable per revision, incremental, one writer, a pure core with an injected adapter; lenses projected lazily and memoized | meets the budgets; carries ids exactly; one cut for every caller; runs in the CLI with no DOM | a stateful object each host must keep with one writer; the old pure functions stay as wrappers |
| **C** | **Merge Lente into Fuoco's hub** | one library | Fuoco is per tab and "knows nothing about your document" by design (`fuoco.md:48`); the CLI runs no hub; structure would inherit a UI library's lifetime |

**Recommendation: B.** It is the only one that meets the budgets and the spine's exact-id rule together, and it keeps
Fuoco the small, document-blind library it was built to be. On the axes: (1) held; (2) Fuoco; (3) definitions for
`handOver`, contents for `materialize`.

## 14. Slices

Spine-first, then the owner's named export ask as soon as the page functions it needs exist. Each slice is its own branch and PR, deletes what it replaces,
and carries its bench numbers.

| Order | Slice | Replaces | Proof it owes |
|---|---|---|---|
| 1 | **Spine slice 1, building the `Doc` shape** (built 2026-12-12, `feat/lente-doc-shape`) (`openDoc`, `type`, the change record, the adapter's carrier), so it is built once (question 9) | as spine §9 slice 1, plus the global carrier's role | spine slice 1's proofs; the course adapter passes with no Lattice code; §7's `type()` gate |
| 2 | **Spine slice 5**: `applyOps` (built 2026-12-12, `feat/lente-apply-ops`; as built in §8.1) | as spine §9 slice 5 | as spine §9 slice 5 |
| 3 | **Spine slices 2, 3, 4, 6**: `pages` and `pageOf` land here (slice 2, counts and `pages`, built 2026-12-12 on `feat/lente-apply-ops`) | as spine §9, plus the own-regex cutters and pane maps of §11 | as spine §9; F11, F12 |
| 4 | **`materialize` and `--lens`** (built 2026-12-13, `feat/lente-materialize`, #4137) for today's tag lenses (#1853): the adapter's `inputs(u)` (to fold carried settings), the strip rules, #2053's check, and the Lenses panel's preview on the materialized deck (§4.3) | nothing (new) | each refusal reason; §9.5's page rule; #2053's two cases against the full deck; **export bytes change**: dark and light renders for the owner's sign-off |
| 5 | **Sections, the outline, titles, section and pane ops** (titles and the outline built 2026-12-12, `feat/lente-titles`; section and pane ops built 2026-12-22, #4436): the `title` field on slides and panes, the `title-missing` lint rule and its guess, the Compose title field and the source editor's prefilled text field with Done | nothing (new) | F13; the outline equals the rail; the 64 untitled slides and 76 untitled panes warn and a title clears each warning; the slides get the guesses the table predicts; Fix all skips the finding. **Visible**: a demo deck and screenshots at 1440, 820 and 390 px (#9) |
| 6 | **Select and layout, approval v2 and its migration** (built 2026-12-13, `feat/lente-materialize`, #4137: `docs/src/lib/lente/approve.ts`; the `styles` field is written as none; approving with differences was dropped, §12) | today's pre-image, for new approvals | F14, F15; every old approval still reads approved (failing arm: a tampered old hash) |
| 7 | **Fuoco follows Lente** (built 2026-12-13, `feat/lente-fuoco-follows`; opaque ids, `step({ only })` and the renames had landed with slices 1 to 3): the outliner glue, `step({ only })`, `update({ land })`, the renames of §10.4. As built, the deck outline also carries Lente's `land`, so a typed delete lands as an applied one does; a landing decides only when the focused slide's whole content went, so a caret whose text survived a merge stays with it | `StepOptions.view`, the `indexOf` maps | Fuoco's hub suite green; the Studio's 123-slide interaction table (`fuoco.md:120`) no slower |
| 8 | **`handOver` and the player's lens picker** (#1854) (built 2026-12-13, #4137: `--player --lenses`, `lib/export/lens-handover.js`; each view a whole player, 597 KB of 1,205 KB for two views on the demo deck) | nothing (new) | #2053's two cases in every lens of a player; file size measured |
| 9 | **Compose**, with derived addresses (built 2026-12-15, `feat/lente-fuoco-follows`: `docs/src/lib/lente/compose.ts`, the cut's `composedSlide` in `lib/core/lente-cut.mjs`, the host's `rules.piece`; the Studio's Reader views panel reads `Broken` and offers **Follow the retitle**, which writes the new address and leaves the re-approve to a preview; Preview on a view that composes also draws the reader's file read-only, `previewLens` in `materialize.ts` and `LensFilePreview.tsx`, since the editor's preview draws only slides the author can edit (the ❓ on #4136); demo `examples/lens-compose.md`) | nothing (new) | drift on a source pane edit; `broken` on an address that matches no slide or two; the address survives a move and is rewritten at re-approve after a retitle; the output re-parse holds. **Visible**: a demo deck |

## 15. Adversarial review (2026-12-11)

The red team, an inversion pass, an independent checker and a fact-checker read the first draft (`587cff6`). What they
found and what changed:

| Lens | Finding | Change |
|---|---|---|
| Red team, checker | Materialize does not fix #2053; it is #2053's own case | §12 rewritten: approve on the reader's render, plus the issue's computed-style check; #2053 stays open |
| Red team | The old-hash migration failed open: an old-approved lens could gain `compose:` and stay eligible | §4.2: the old form counts only on a record with no new fields; v2 binds every reader-affecting field; F15 |
| Red team | "Unrelated slides are free" let `carry`, `<style>` and link definitions on other slides change a lens unseen (shown on `lib/engine`) | §4.1: each member's hash covers its inherited inputs, and deck styles are bound; F14 |
| Red team, fact-checker | The lens bench measured an **empty** lens: it never installed Lattice's carrier | re-measured with the carrier, median of three runs: a lens check is 12.8 ms at 1,000 slides, not 1.1; §7, Appendix A |
| Red team | Selects in front matter pointed at memory-only ids | §3.2, §3.4: derived addresses (the owner's question 4 answer); ranges dropped |
| Red team, inversion, checker | Fuoco could not follow a lens as drawn: a hub's outliner is fixed at creation, `update` returns early on unchanged text, `UnitId` is a number, and a sparse outline sends the editor's caret to the wrong slide | §10: one hub over the whole document; the lens is `step({ only: ids })`; Fuoco's id becomes opaque; `land` for deletions |
| Owner (2026-12-11, in this session) | "why do we have to give anything a name?", then the title rule (question 4) | §3.4: derived addresses from titles; an optional `title` field on slides and panes; a `title-missing` warning; a title field in Compose and a text field with Done in the source editor |
| Owner (2026-12-11, in this session) | "why does fuoco [work] on ids? shouldn't that be owned by the state machine?" | §10.3 "Who owns ids": Lente mints, carries, retires and lands; Fuoco only holds an opaque id; no number translation; the same-index guess is for hosts with no state machine only |
| Red team | The room's sync rested on a transport that does not exist | §9.3 marks it new and unbuilt; followers hold a frozen hand-over |
| Red team | The strip list missed carried settings, used link definitions, other front-matter keys, `@say`, and `name` becoming `data-name` | §5.2's table; the owner's question 4 answer then removed `name` altogether |
| Inversion | Lente's core importing Filo and Fuoco types breaks `checkLenteBoundary` | §8.2: undo stays with the host; the Fuoco glue lives in `lente-host.mjs` |
| Inversion | Changing `approvalHash` or removing the global carrier would break the 1.0 API | §4.2: both stay; v2 and the instance carrier are additive |
| Inversion, fact-checker | At `wide` a pane pair that fits neither way still splits | §3.3: the adapter uses the engine's `arrangePanes`; §6 and F11 |
| Inversion | The measured split is on by default, so a source count alone keeps the owner's trouble on screen | §6: "page N of M" uses the render's count once one exists, and says "more if a slide overflows" before |
| Inversion, checker | The slices duplicated the spine's (the chip, `foldPaneSplits`, id minting) and put `--lens` tenth | §14: spine-first, `--lens` right after the spine's page functions, each deletion in one slice; the `Doc` shape built inside spine slice 1 |
| Inversion | Set algebra, persona targeting, and a "general" claim the book test could not back | §3.2 drops them; §8.2 uses a course and states the one-group limit |
| Inversion | An absent layout bound nothing, so a `size:` change drifted nothing | §4.1 binds the resolved layout |
| Inversion | Composed slides split off `wide`; §5.1 and §12 disagreed about the player | §3.4 says so; §5.1 and §12 now both use a materialized document per lens |
| Checker | API names said "view", against the 2026-08-25 ruling | every name says `lens` |
| Checker | The budgets did not reproduce within their margin; the hostile row cited a render scenario | §7: gate at today + 25%, a separate target; a new Lente hostile scenario |
| Checker | §9 used calls §8 lacked (`eligible`, `outline(lens)`, `nearestIn`); "GATED" misdescribed a de-approving move; no section or pane edits; no player walk-through; the 2026-08-25 rules were missing | all added or corrected (§2.3, §3.4, §3.5, §8.1, §9.6, §9.7) |
| Red team | "Surface" collides with product surfaces | §10.4: "panel" (the owner judged "display" too generic) |
| Fact-checker | 52 claims confirmed, 7 refuted: the bench (above), `lattice.js:2243-2249` (now `:2779-2786`), `types.ts:33-60` (now `:25-44`), panes at `wide`, ids "by offset" (by text, then offset), the census's "every splitter" (five exceptions), `mastro-edits.js:20` (now `:19`), and two cross-references | all corrected |

**Raise loop, round 1** (the card's checker graded HIGH at `294250e`; the fact-checker read the changes since
`e82edb0`): the title census had never counted panes (now 76 of 106 untitled, and the owner chose to warn on each);
§12's style digest was missing from §4.1's pre-image (added); §8.1's address marked the section title required (now
optional); an example pointed at a pane by its layout (now by its title); §16's as-put question 7 had been edited
(restored).

**Second round** (the checker and the fact-checker on `0e857c0` and `e82edb0`): the fact-checker confirmed 50 claims
and refuted none about today's code (two internal slips fixed). The checker found: the `type()` gate sat inside today's
noise (now set above the observed spread, read as a median of five runs); `--lens` came before the `pages` and `pageOf`
it needs (now after the spine's slices, with `inputs` and the materialized preview in its slice); legacy approvals keep
today's weaker guarantee (§4.2 and F14 now say so); Present filtered the full deck, against §12 (the stage now renders
the materialized lens); "approved with it shown" was undefined (now a bound digest); question 8 contradicted itself
(option D); and slice ownership and the seam's id types were loose (§11, §10.3).

**Not verified.** No count in §6 was rendered; each is traced from code and confirmed by the fact-checker's trace. The
budgets are measured on Node in a container, not in a browser. #2053's 5.2 s and its two failures are the issue's own
measurements.

## 16. Questions for the owner

**Answered (the owner, 2026-12-11, in this desk's session, by the question tool):**

| # | Answer |
|---|---|
| 1 | The owner did not follow the question and left it to the desk: **A** ("section" is a run of slides, "part" a heading split inside a slide) |
| 2 | **A**, a divider slide opens a section |
| 3 | **A**, layout is part of a lens |
| 4 | First left to the desk (an author name); then the owner asked "why do we have to give anything a name?", reasoned that "a slide has a title, which essentially is the name of the slide in conjunction with a layout name", and chose **derived pointers**. Then the rule for the rare untitled case: "if there is a title on a slide default to using it, if a pane has a title, use it, if title is missing allow pane and meta tags to have an optional title and have the linter warn about the absence of a title", fixed in Compose "in the layout editor where the title is show and editable at the top of the slide editor where one could choose slide variants", and in the source editor by "an input field with done button in lieu of fix it button"; and "we should have a guess if the guess is good and use it to prefill the inputs". Asked whether panes (72% untitled) should warn too: "warn. they are optional today so the warning should be about giving them a title so context is understood when you are not in the room" (§3.4) |
| 5 | **A**, approval binds what readers see |
| 6 | **A**, built in: `full`, `author`, `chat` |
| 7 | Rename two, "but let's consider the names and see if there is a better name. display is very generic right?"; then **"panel"** for Fuoco's widgets, and "modes" for the player's choices |
| 8 | **D**: nothing of Lente before 1.0; Fuoco takes Lente's slide ids (opaque ids, `step({ only })`) before it publishes |
| 9 | **A**, spine slice 1 builds the `Doc` shape, once |

The table below is the round as it was put.

Each has a recommendation. #3528's questions 1 to 3 are answered by the spine note (top of this note).

| # | Question | Options | Recommendation |
|---|---|---|---|
| 1 | **Words.** "Section" for a run of slides (your #3528 table) and "part" for a heading split inside a slide, renaming the spine note's term? | A. Yes. B. Keep the spine note's "section" for heading splits | **A.** Your word wins, and "part" is Fuoco's word for the same thing. Nothing is built, so nothing migrates |
| 2 | **What opens a section?** | A. A divider slide ~~(not `light`)~~ (struck 2026-12-18, §2.1), derived; ~~a hidden divider opens one, untitled for readers~~ a hidden divider opens none (corrected 2026-12-18, §2.1, owner event 9c99e86f). B. An authored marker. C. Both | **A.** Dividers already mark sections for the room; a second marker drifts |
| 3 | **Layout is part of a lens**, so the editor at `wide` and the export at `portrait` each say which pages they counted, and "page N of M" uses the render's count once one exists? | A. Yes. B. One page count per deck | **A.** It is the only way two different counts are both right |
| 4 | **How does a lens record name a slide** (a composed pane's source, a section, a range end)? | A. An author name, `@meta{name=…}`, unique, never rendered. B. A fingerprint. C. A number | **A.** It survives edits and reloads, and ids stay memory-only; B breaks on the first edit, C re-points silently |
| 5 | **Approval v2**: bind everything a reader sees (member order and text, what other slides pass in, deck styles, the resolved layout), drop the author index, and accept old approvals only on lenses that gained no new field? | A. Yes. B. Keep today's hash | **A.** A plain unrelated insert stops de-approving; a `carry` or a style on another slide starts de-approving, as it should; no old approval lapses |
| 6 | **Built-in lenses**: only `full`, `author` and `chat`, with every audience lens authored and approved? | A. Yes. B. Also built-in audience lenses | **A.** A built-in audience lens is a machine choosing what a reader sees |
| 7 | **"View" means three things.** Lente says `lens`, Fuoco's prose says "display" (and `step({ view })` becomes `only`), the player's choices are "modes"? | A. Yes. B. Another word for Fuoco. C. Leave all three | **A.** It follows your 2026-08-25 ruling; Fuoco is not published yet, so the change is cheap now and a major version later |
| 8 | **Build before 1.0?** `followups.d/3456` deferred it | A. Nothing before 1.0. B. `--lens` export (#1853) before 1.0. C. Start the `Doc` shape now. D. Nothing of Lente before 1.0, but make Fuoco's ids opaque and change `step({ view })` to `only` with ids before Fuoco publishes | **D.** 1.0 (#3449) ships Lente as reader lenses; `--lens` changes exported bytes and needs your sign-off in the release window; the `Doc` shape waits on spine slice 1. Fuoco's two API changes are cheap now and a major version after 1.0 |
| 9 | **Spine slice 1 builds the `Doc` shape**, so the object is built once? Slice 1 belongs to the agent-native desk, under E3 (spine §8) | A. Yes, and this desk agrees the shape with that desk. B. Spine slice 1 as written, then a reshaping slice | **A.** B builds the core twice |

## Appendix A. The benchmark

From the repository root: `docs/node_modules/.bin/esbuild bench.ts --bundle --platform=node --format=esm
--outfile=bench.mjs --alias:@=./docs/src`, then `node bench.mjs test/integration/baseline-decks/gallery.md`. The §7 table
is the median of three runs of the fuller version this condenses (`.scratch/lente-bench/bench.ts`, not committed).

```ts
import { readFileSync } from 'node:fs';
import { buildDeckIndex, updateDeckIndex } from './docs/src/lib/deck-outline/deck-outline';
import { approvalHash, lensEligibility, lensPairs, parseLensRegistry } from './docs/src/lib/lente-host'; // Lattice's carrier
import { frontMatterBlockOf, splitSlideChunks } from './lib/core/slide-boundaries.mjs';

const src = readFileSync(process.argv[2], 'utf8');
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))];
for (const n of [10, 100, 1000]) {
  const fm = frontMatterBlockOf(src);
  const chunks = splitSlideChunks(src.slice(fm.length)).chunks.map((c: string) => c.trim()).filter(Boolean);
  const slides = Array.from({ length: n }, (_, i) => (i % 3 === 0 ? `<!-- @meta{lens=brief} -->\n` : '') + chunks[i % chunks.length]);
  const reg0 = parseLensRegistry('lenses:\n  brief: { label: Brief, base: none }\n');
  const approved = approvalHash(slides, reg0, 'brief');
  const reg = { ...reg0, lenses: reg0.lenses.map((l) => (l.id === 'brief' ? { ...l, approved } : l)) };
  let text = `${fm}${slides.join('\n\n---\n\n')}\n`;
  let ix = buildDeckIndex(text);
  const mid: number[] = [], top: number[] = [], elig: number[] = [];
  const key = (at: number, ch: string, out: number[]) => {
    text = text.slice(0, at) + ch + text.slice(at);
    const t = performance.now(); ix = updateDeckIndex(ix, text); out.push(performance.now() - t);
  };
  for (let k = 0; k < 220; k++) key(text.indexOf('\n', text.length >> 1), 'x', k < 20 ? [] : mid);
  for (let k = 0; k < 200; k++) key(text.indexOf('\n', ix.units[0].start + 1), 'y', top);
  for (let k = 0; k < 30; k++) { const t = performance.now(); lensEligibility(slides, reg, 'brief'); elig.push(performance.now() - t); }
  console.log(n, pct(mid, 0.95), pct(top, 0.95), pct(elig, 0.5), lensPairs(slides, reg, 'brief').length);
}
```
