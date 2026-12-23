# Concepts — the one map

**Purpose · Layout · Content · Theme, and the Frame / Cell / Tile a layout
resolves into.** This is the top-of-stack map: it names *every* concept Lattice
ships, on *both* levels, and the relationships between them — the lattice they
form. Read it first; then drop into the canonical doc that owns each piece in
depth.

It joins the two levels rather than re-deriving them. `design/design-system.md`
owns the four decisions (Purpose · Layout · Content · Theme) and the layout
catalog. `design/forms.md` owns the structural nouns (Frame · Cell · Tile) and
the composition model. A reader meets the decisions in one doc and the nouns in the
other and never sees that they are one system at two scales — that is the gap
this doc closes. It owns only the *relationships*; every definition below is a
one-line restatement that links down.

---

## 1. The whole system in two sentences

> **A slide is four independent decisions — Purpose, Layout, Content,
> Theme.** **Layout** is the structural decision, and it resolves into a tree:
> *the layout's Frame divides a box into Cells; each Cell holds a Tile* (the content
> Cell hosts the author's content).

Everything else is which concept owns which decision, and how the two sentences
connect. The connector is the **layout** itself: a layout *serves* one Purpose, it
*selects* a Frame (its `frame:` value), it *binds* Content into the Cells that
Frame produces, and it *receives* the Theme.

---

## 2. The lattice

```mermaid
graph TD
  subgraph DECISIONS["The four decisions — every slide is a stack of four independent choices"]
    PURP["Purpose<br/>what's the point?"]
    LAY(["Layout<br/>how is it composed?<br/>the per-slide pick"])
    CONT["Content<br/>what fills it?"]
    THM["Theme<br/>what should it feel like?<br/>palette · typography · finish"]
  end

  subgraph STRUCT["A layout resolves into structure — the Composite tree"]
    FRAME["Frame<br/>a slicer — carves a box"]
    CELL["Cell<br/>a typed slot — sized, positioned"]
    TILE["Tile<br/>a filler — leaf content"]
  end

  BUCKET["Bucket — disk grouping of layouts"]

  LAY -->|"resolves into"| FRAME
  FRAME -->|"produces (1:N)"| CELL
  CELL -->|"holds"| TILE
  TILE -.->|"fits / accepts (dual contract)"| CELL

  LAY -->|"is-a"| PURP
  LAY -->|"binds into Cells"| CONT
  LAY -->|"receives"| THM
  LAY -->|"grouped by"| BUCKET

  PURP -.->|independent| LAY
  LAY -.->|independent| CONT
  CONT -.->|independent| THM
```

Solid edges are containment / selection (the structural spine); dashed edges are
the independence of the decisions and the `accepts` / `fits` containment contract.
A Cell holds a Tile; the content Cell's Tile hosts the author's content. (A Cell
holding *another Frame* — making the tree recurse without limit — was considered
and **rejected**: cool but useless for a slide. See `design/forms.md` §1 and
`engineering/decisions/2026-06-18-frame-recursion-cells.md`.)

---

## 3. Level 1 — the four decisions

Four independent, swappable decisions: swap one and the others hold
— change the palette and the shape is untouched; change the shape and the data
is untouched. Each decision is owned by a different audience and enforced in a
different place, so each audience owns exactly one decision without reaching into
another's.

| Decision | The question | Manifest field | Owned by |
|---|---|---|---|
| **Purpose** | what's the point of this slide? | `purpose` | deck authors |
| **Layout** | how is it composed? | `frame` | layout designers |
| **Content** | what fills it? | `content` | engine maintainers |
| **Theme** | what should it feel like? | — (deck front matter) | theme designers |

The **Theme** decision is the whole look. A deck picks it with `theme:`, which sets
a default for every part, and each part can be overridden by its own key:
`palette:` (the colors), `typography:` (the fonts), `drawing:` (the rendering
*mode* — the typographic hand: `clean` / `sketch`), and `finish:` (the background
treatment: `finish: <name> <strength> <mask>`). *"Mode" is the human word for that
rendering-hand register specifically.* (The key is `drawing:`, not `style:` — Marp
already owns `style:` for inline-CSS injection.)

**The one word we legislate against is "look"** — it collides between *Layout*
(the composition) and the *Theme* (the feel). Resolve "make it look different" into
one or the other before acting.

---

## 4. Level 2 — the Layout decision's three nouns

Layout is the only decision that decomposes — because it is the only one whose
answer is itself a **composed structure**: a Frame carves the slide into Cells, and
each Cell holds a Tile (the content Cell's Tile hosts the author's content, laid out
by the layout). Purpose only classifies, Content *fills* the Cells, and the Theme
styles the whole — none of those has a structure of its own, so none needs a noun set
(their "level 2" is a flat vocabulary — the content sources, the theme's parts).
The three nouns answer a question only Layout asks.

It resolves into a **Composite** tree — slicers that make boxes (Frames), fillers
that fill them (Tiles), and the typed slot between (Cells). There are three nouns,
not two, because each changes for an independent reason.

| Noun | Is | Changes when… |
|---|---|---|
| **Frame** | a **slicer** — carves a box into sub-boxes; the root *and* every nested division | a new composition pattern is added |
| **Cell** | a **typed slot** — an empty, sized, positioned, resolution-blind box | the geometry changes (a slot moves) |
| **Tile** | a **filler** — leaf content sized to fill one Cell, bound to a source | a data source changes |

The connective tissue is a **typed contract**: a Cell declares which kinds it
*accepts*; a Tile declares which Cells it *fits*. That dual is what
keeps a footer out of a masthead. Each Cell is also **resolution-blind**: it
resolves to a deterministic box independent of its content, and clips rather than
bleeds.

---

## 5. The join — Layout and Bucket

A **layout is the join of the decisions**, not a parallel system. Its `frame`
value is a Frame type, its slots are Cells, and the author's markdown fills them
the way a Tile fills a Cell. It **has-a** Frame and binds Content into the Cells
that Frame produces; it also serves one Purpose and receives the Theme — the four
decisions and the three nouns meeting on one slide.

A **Bucket** is the orthogonal, purely-organizational concept: the grouping
layouts are filed under. Most buckets match the Purpose families one-to-one; a
few (chart, diagram, math, code, legal) diverge to keep related layouts
together. A layout's Purpose is unchanged by its bucket — the bucket just says
where it is filed.

**Watch the word "chart."** Two buckets are named after kinds of visualization,
so their names read like classifications when they are only folders. What
actually separates a chart from a diagram is **Content** — `series` (a table of
numbers) versus `graph` (a network) — and neither of those tells you what the
thing is *drawn with*. That last fact is its own per-layout field, `render`
(`svg` · `hybrid` · `html`), which exists because motion, mark detail, and SVG
export all depend on it. Four readings of one word, separated once and for all in
`design/design-system.md` §5.5–5.6.

---

## 6. Abstract vs. concrete — the three rungs

The same concept shows up at three levels of concreteness, and the jumps are the
whole pipeline: a slide is built by realizing abstract *types* as catalog *data*,
then interpreting that data into *pixels*.

| Rung | What it is | Example |
|---|---|---|
| **1 — abstract** | a type / decision / kind — the vocabulary | the *Layout* decision; the *Frame* kind; the frame values |
| **2 — concrete-as-data** | a named entry the engine reads | the `split-panel` frame; the `cards-grid` layout; a palette |
| **3 — concrete-at-render** | the realized instance — pixels on the slide | this slide's carved boxes, resolved Cells, populated Tiles |

The four decisions all live at **rung 1** — they are dimensions of choice, not
things. Layout is no exception there; what makes it special is that its *values*
form a tree, which is why only its nouns descend into rungs 2 and 3. The catch is
that **rung 2 only looks concrete** — the data is inert until render; the only
rung that is truly *instantiated* is the slide itself.

---

## 7. The relationships, named

The edges of §2's diagram, named — each is a relationship this map exists to make
explicit.

| From → To | Relationship |
|---|---|
| Purpose ⟂ Layout ⟂ Content ⟂ Theme | **independent** — swappable one at a time |
| Layout → Frame / Cell / Tile | **resolves into** (Composite) |
| Frame → Cell | **produces** (one to many) |
| Cell → Tile | **holds** |
| Tile → Cell | **fits / occupies** |
| Layout → Purpose | **is-a** (serves one) |
| Layout → Frame | **selects** |
| Layout → Content | **binds** into Cells |
| Layout → Theme | **receives** |
| Layout → Bucket | **grouped by** |

---

## 8. What the lattice answers

Because the concepts and their edges are cataloged, an author or agent can
*navigate* the model instead of scrolling a gallery:

- **"What layout fits this Purpose?"** → filter by Purpose.
- **"Which Frame should I pick?"** → choose one of the Frame types; a layout declares it.
- **"Which Cells does this Frame produce?"** → the Frame names them.
- **"Can this Tile dock here?"** → the *accepts* / *fits* pair answers it.
- **"What Content does this need?"** → the Content fixes the renderer.
- **"Which Theme applies?"** → the deck's `theme:` and the parts it overrides.

How each of these is *encoded and enforced in code* — the field, catalog, and
drift gate behind every concept and relationship — is the engine's concern, and
lives in `engineering/architecture.md` (*The concept model in code*).

---

## See also

- `design/design-system.md` — the four decisions in depth: the purposes, frames,
  content kinds, the theme's parts, and the layout catalog. **Owns the decisions.**
- `design/forms.md` — the composition model in depth: Frame / Cell / Tile,
  the Composite pattern, the resolution-blind Cell contract, the manifest.
  **Owns the structural nouns.**
- `design/theming.md` — the palette's role-based tokens.
- `engineering/architecture.md` — **The concept model in code**: how every decision,
  noun, and relationship on this map is encoded and enforced (the field, catalog,
  and drift gate behind each), plus where each construct lives and the three
  render paths. **Owns the implementation view.**
- `dist/docs/concepts.json` — the machine-readable encoding of *this* map (nodes
  + typed edges), generated from `lib/concepts/concepts.json` and drift-gated
  against the catalogs below.
- `dist/docs/layouts.json`, `dist/docs/forms.json` — the machine catalogs the
  lattice is navigated through.
