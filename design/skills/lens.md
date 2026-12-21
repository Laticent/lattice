---
name: lens
description: "Use when defining a reader lens (Lente): an approved subset of a deck's slides, projected for another audience without editing it."
kind: make
studio: true
---

# Skill — Create a lens

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.

> Define a reader lens (Lente): a saved, author-approved *subset* of one deck's
> slides, projected at a chosen altitude (bottom-line / story / evidence / the-ask)
> without editing the source.

> **Two words, one feature — and which to use where.** The MACHINE register is
> `lens`: the front-matter `lenses:` block, `lens-default:`, the per-slide `lens`
> field of the slide's `@meta` record, and every name in `@laticent/lente`. The HUMAN register is **view**: every
> string a person reads says "reader view" (the panel is titled *Reader views*, not
> *Lenses*). Write prose in the human register; write keys and identifiers in the
> machine one. Neither migrates into the other. (Unrelated
> homonym, so a grep does not mislead you: the components-reference browser's
> `lens` is a catalog *facet*, nothing to do with readers.)
<!-- repo-only -->
> The register split is `engineering/decisions/2026-08-25-lens-view-defaults-and-depth.md` §2.
<!-- /repo-only -->

**Read this when** you are asked to create a reader view, an exec summary view, a
"show me just the ask" projection, or any saved subset of a deck. **You'll produce**
a `LensDef` in the deck's front-matter `lenses:` block, per-slide `lens` fields in each slide's `@meta` record, and
an approval hash — usually via the Studio Lenses panel.

---

## The 10/10 bar

A lens changes **which slides are shown**, never their look or content. A 10/10
lens:

- **Fails closed.** An unavailable lens (unknown / unapproved / drifted / empty /
  hidden) shows *nothing extra* — never a silent fall-through to the full deck. An
  unavailable lens means **nobody has vetted this projection**, and showing more
  than the reader asked for substitutes the tool's guess for the author's approval.
  (This is a UI-integrity guarantee, not confidentiality — see *What it is not*.)
- **Is content-bound.** Approval is a **content hash**, not a boolean. Any later
  edit, reorder, or retag changes the hash, so the lens de-approves itself for
  every consumer until re-approved. It detects **drift**, which is the useful
  property; it is not a forgery proof — see *What it is not*.
- **Stores membership as a diff from its base** — a slide carries a tag only where
  it *differs* from the lens's base, so the real deck stays clean.
- **Keeps the read path and the suggest path apart** — the projector never imports
  the suggester; the suggester only proposes and writes nothing; the only bridge is
  a human pressing Approve.

Bad looks like: `approved: true` (staleness-blind — it survives every later edit, so
it certifies content nobody looked at); falling open to the full deck when a lens is
unavailable (shows slides the author never approved for that view); renaming a lens
`id` in place (orphans every tag); a lens that guesses membership with low confidence
instead of emitting nothing.

### What it is not

<!-- repo-only -->
The withdrawal is recorded in `engineering/decisions/2026-07-13-lente-reader-lenses.md`
§ Correction and `docs/src/lib/lente/README.md`.
<!-- /repo-only -->
**Two claims about this feature were withdrawn on 2026-07-18 and must not come back**:

- **The content hash detects DRIFT, not FORGERY.** `approvalHash` is an *unkeyed*
  SHA-256, so anything that can write the deck source can recompute a matching
  digest. It de-approves a lens on any edit, reorder or retag — genuinely useful,
  and the reason to prefer it over a boolean — but it does not answer "did a human
  vet *this* deck?". The human-in-the-loop assurance is the **Approve gate itself**
  (a person looked and clicked), not a cryptographic property of the hash. A keyed
  HMAC or signature would be needed for a real forgery proof, and none is claimed.
- **Client-side projection HIDES, it does not WITHHOLD.** Filtering an array the
  client already holds is `display:none`, not redaction: a `brief` reader who views
  source sees every non-member slide's bytes. Real confidentiality needs the host to
  project server-side and never ship the non-member slides — outside this pure,
  no-network library.

Nothing about the *behavior* changes: still fail closed, still a content hash, still
never `approved: true`. Only the stated reason changes. Do not describe a lens as a
redaction, and do not describe the hash as resisting forgery.

---

## Mental model

A lens is a `LensDef` — a small record in front matter — plus tags on slides:

```ts
interface LensDef {
  id: string;        // stable machine id; every _lens tag references it — NEVER renamed in place
  label: string;     // reader-facing name; relabel freely
  base: 'none' | 'all';  // additive vs subtractive (see below)
  single?: boolean;  // render only the first member in author order (the "ask")
  hidden?: boolean;  // defined + suggestible but kept out of the reader's picker (staging)
  order?: number;    // picker position; default = registry order — NOT the ladder order
  kind?: 'rung' | 'cut'; // depth: a rung nests in a ladder, a cut stands alone. Absent = cut
  approved?: string; // a content hash "sha256:…" written on human Approve — the reader gate
}
```

**`base` is the core idea:**

- `base: 'none'` (**additive**) — a slide is OUT unless it opts IN with
  `<!-- @meta{lens=brief} -->`. Used by `brief`, `story`, `ask`.
- `base: 'all'` (**subtractive**) — every slide is IN unless it opts OUT with
  `<!-- @meta{lens="-evidence"} -->`. Used by `evidence`.
- `full` is neither — the implicit identity lens, always present, un-removable, and
  the fallback a reader lands on whenever the deck's landing view is unavailable
  (safe because it's the whole deck).

The **read path** (`project.ts`) computes a reader's view from approved tags +
registry via one predicate filter over the author-ordered slides. The **suggest
path** (`suggest.ts`) is a transparent, no-AI rule table over each slide's layout and class
that *proposes* membership and writes nothing. A human pressing **Approve** in
Studio is the only thing that writes tags and stamps the content hash.

The four built-in **archetypes**: `brief` (Bottom line, base none, **rung**),
`story` (The story, base none, cut), `evidence` (The evidence, base all, **rung**),
`ask` (The ask, base none, single, cut).

A workspace can define lenses every deck inherits. A deck opts out of all of them with
one top-level line, `lens-defaults: off`, and keeps only the lenses its own `lenses:`
block defines. To drop a single inherited lens instead, give it `drop: true` in the
deck's block (`evidence: { drop: true }`).

---

## The landing view — and the one thing it is not

`lens-default:` names the view a reader **starts** in. It is not a lock on what
they may see: the picker still offers every reader-eligible view, and a reader can
switch to the full deck at any time.

That is why it **fails soft.** If the landing view is unapproved, edited since
approval, staged, empty, or names nothing at all, Present opens the full deck
instead. That reveals nothing that was not already one click away — the picker
offered `full` anyway. Eligibility
is resolved *before* the view is selected, so an ineligible id never becomes the
active view and the fail-closed projection below is never asked to fall open.

**Do not confuse this with a pin.** A pinned handoff — "send the exec a link that
shows only the brief" — is a different lever with the opposite failure behavior: it
withholds the picker and must fail **closed**, because the sender chose that scope on
purpose and a fall-through would silently override them. It travels on the
share/export channel rather than in the deck, and it is **not built yet**. When it is,
remember what it can honestly claim: client-side projection **hides, it does not
withhold** — a reader who views source sees every non-member slide's bytes. A pin is a
scoping convenience, never a confidentiality control.

## Depth — rungs and cuts

Reader views are two different kinds of thing, and only one of them has a "deeper":

- **Rungs** are altitudes in a single containment-checked chain — each contains the
  one below, so going deeper is always *additive* and a reader never loses a slide
  they just read. Today `brief` ⊂ `evidence` ⊂ `full`.
- **Cuts** are arbitrary subsets with no order and no containment — `ask` (one
  slide) and `story` (a narrative slice that keeps the chapter dividers `evidence`
  drops). You land on a cut or you are handed one; you never escalate from one.

`kind: rung` on a `LensDef` is what declares an altitude. **Absent means `cut`** — a
view that never claimed to nest promises nothing, so a custom view, or one a deck
already wrote out for itself, is never enrolled in a ladder it was not designed for.
`full` is always the top rung whatever its record says; read the effective value
through `lensKind`, never off the field.

**That default does not mean "nothing changes for anyone."** The workspace starters
ship `kind: rung`, because `brief` and `evidence` are exactly the pair that provably
nests — so a deck inheriting the default reader views is in a ladder from the moment
this landed, and a rewrite writes `kind: rung` into its block. If its hand-tagged
membership happens to break the nesting, the panel now reports it where it was
silent before. That is the validator doing its job, not a regression — but it *is* a
real change for the default population, and an earlier draft of this page claimed
otherwise.

**Altitude is derived, not declared.** `ladderRungs` orders the rungs by what they
actually project — narrowest first, `full` last — because containment *is* the
order: a lower rung is a strict subset, so it is strictly smaller. `order:` is a
picker position and deliberately not this, so re-numbering the panel never re-orders
the depth chain, and a half-tagged rung sits low and rises as it fills instead of
being wrong until some separate number is updated.

**Containment is the invariant, and `validateLadder` enforces it.** Every rung must
contain the rung below it; a slide that escapes is an `error`-level
`ladder-containment` diagnostic naming that slide, because the fix is per slide (tag
it into the deeper view, or drop it from this one). The Reader views panel shows
these on the offending view. This is the same rule that neutralizes the finding
which deferred `includes:` — a cross-polarity include that balloons a low rung is
not a case to be restricted, it is a ladder violation the validator reports.

**A "go deeper" step is `deeperLens`, and it fails closed.** It walks up the ladder
and returns the first rung that is reader-eligible *and* strictly contains the
current view — so an unapproved or non-nesting middle rung is stepped over rather
than switching the affordance off, and a broken ladder makes the step go quiet
rather than lie. A cut, `full`, and an unknown id all return `undefined`. **The
affordance itself is not built yet** — `deeperLens` is the read-path primitive it
will be built on; nothing in Present offers a deeper step today.

Still specified but unbuilt: **`includes:`**, the delta-authoring form where a rung
declares its parent and tags only what it *adds*. Until it
ships, a rung is tagged in full like any other view.
<!-- repo-only -->
The spec is `engineering/decisions/2026-08-25-lens-view-defaults-and-depth.md` §4.2.
<!-- /repo-only -->

**The cost of a ladder, stated plainly.** Each rung is its own approval unit with
its own hash, and because a rung contains its parent, editing a slide in `brief`
de-approves `brief` *and every rung above it*. That is correct — the approved
content genuinely changed — and it is a real tax that argues for two or three rungs,
never five.

---

## Where it lives

<!-- repo-only -->
- **The library** (pure, framework-free, zero-dependency, no DOM):
  `docs/src/lib/lente/` — `types.ts` (the `LensDef`), `tags.ts` (tag tokens + `applyTag`, over an
  injected carrier; Lattice installs the `@meta` record one in `docs/src/lib/lente-host.ts`, which every Studio
  surface imports), `registry.ts` (parse/emit the `lenses:` block — Lente is
  the *sole* writer), `project.ts` (the read path + `lensEligibility` +
  `approvalHash` + the ladder: `lensKind` / `ladderRungs` / `lensEscapees` /
  `deeperLens`), `suggest.ts` (the 4 archetype rules), `validate.ts` (including
  `validateLadder`, the containment check), `hash.ts`, `materialize.ts` (one view out as its own deck, with
  `lensKeep`).
- **The export**: `lib/core/lente-cut.mjs` (Lattice's cut: carried settings, definitions, the front-matter
  allowlist; the Studio's view preview uses it too), `lib/export/lens-guard.js` (the position check), and
  `--lens` in `lattice.js`.
- **Studio integration**: `lens-archetypes.ts` (the archetype catalog),
  `workspace-lenses.ts`, `LensesPanel.tsx` (the human-in-the-loop UI),
  `lens-picker.tsx` / `PresentOverlay.tsx` (the reader switchers).
<!-- /repo-only -->
- **Engine touch**: `lens` is a record field — tags are **stripped** from
  exported HTML/PDF, so membership never leaks into output bytes.

---

## Recipe

**The normal path — via the Studio Lenses panel:**

1. **Add** a reader view from the archetype menu → it arrives empty + unapproved.
2. **Suggest** → the rule table proposes members (instant, no AI); accept all or
   toggle slides by hand.
3. **Preview** the reader's actual deck — this is the approval gate; Approve stays
   locked until you've previewed the *current* membership.
4. **Approve** → binds the content hash into the `lenses:` block. Only now is the
   view reader-eligible. Status flows Empty → Draft → Approved, flips to Edited on
   any change, Staged when hidden.

**By hand — defining a custom lens type:**

1. Add the block to front matter:
   `lenses:\n  myview: { label: "My view", base: none }`. Add `kind: rung` **only**
   if it is a genuine altitude — a strict superset of the rung below it — because
   `validateLadder` will hold you to that.
2. Tag member slides: `<!-- @meta{lens=myview} -->` (or `lens="-myview"` on a
   `base: all` lens), in the slide's one record beside its `layout`.
3. To ship a suggester for it, add an entry to `SUGGESTERS` in `suggest.ts` keyed
   by the id, and (for Studio) an archetype in `lens-archetypes.ts` — the id must
   match across both.
4. Approve through Studio so `approvalHash` stamps it — a guessed or copied digest
   will not match the projection it is supposed to bind, and the lens stays
   unavailable. This is ergonomics, not a barrier: the hash is unkeyed, so anything
   holding the source can compute the right one. What makes the stamp mean something
   is that a person pressed Approve, not that the digest was hard to produce.

---

## The contract / skeleton

Front matter — the registry block:

```yaml
---
title: Q3 Board Review
lens-default: brief          # the LANDING view — where a reader starts (default: full)
lenses:
  brief:    { label: "Bottom line",  base: none, kind: rung, approved: "sha256:…" }
  ask:      { label: "The ask",      base: none, single: true, hidden: true }
  evidence: { label: "Show the work", base: all, kind: rung, hidden: true }
---
```

`kind: rung` enrolls a view in the depth ladder; omit it and the view is a cut,
which is the right default for anything that is not a strict superset of the rung
below it.

Per-slide tags are the `lens` field of the slide's record (lowercase, space-separated tokens; the Studio quotes a value
that starts with `-`, and either form reads):

```markdown
<!-- @meta{kpi, lens="brief ask"} -->
## Revenue up 38% YoY
```

```markdown
<!-- @meta{table, lens="-evidence"} -->     ← opt this slide OUT of the base:all evidence lens
```

Never name one lens both ways on a slide (`lens="brief -brief"`): every reader leaves that slide out of `brief`, and
`lattice lint` warns (`tag-contradiction`).

Programmatic read (host code): `parseLensRegistry(fm)` →
`lensSlides(slides, reg, 'brief')` / `readerLenses(slides, reg)` /
`lensEligibility(...)`.

---

## What good looks like

- A `brief` lens of 5 slides — the two bookends, the headline metric, the ask —
  approved, and set as the deck's landing view via `lens-default: brief`.
- An `evidence` lens (`base: all`) that drops only the logistics and imagery slides
  via `-evidence` tags, so it stays clean as slides are added.
- Every reader consumer routed through `lensEligibility`, so a drifted lens shows an
  honest "unavailable" state rather than the wrong slides.

---

## What bad looks like

- `approved: true` — blind to staleness. It survives every later edit, so it keeps
  asserting a human vetted content that has since changed. Use the content hash.
- A reader landing on the full deck when their lens is unavailable — shows slides the
  author never approved for that view, on the one path where nobody vetted the result.
- Renaming `brief` → `summary` in place — orphans every `lens=brief` tag. Ship a
  migration instead.
- The suggester writing tags or reaching a reader directly.
- An `ask`/single lens guessing a member when confidence is low — it should emit
  nothing.
- Uppercase `_Lens` — the grammar is locked to lowercase; wrong case both leaks and
  drops membership.

---

## Sending one view as its own file

A reader view in the Studio or the player **hides** slides; the file still holds them. To send a view to someone
outside the room, export it on its own, and the other slides are **left out of the file**:

```sh
lattice deck.md board.pdf --lens brief
```

- **Only an approved, current view exports.** An unknown, staged, unapproved or empty view, or one whose slides
  changed since approval, refuses with its reason and writes nothing. Approve it again in the Reader views panel.
- **The preview is the file.** Previewing a view in the Studio shows the same deck the export writes, so what you
  approve is what ships.
- **Speaker notes and say lines stay home.** Add `--lens-notes` for the presenter's own copy.
- **What carries over:** a `carry` setting on a left-out slide still reaches the slides after it, and a link
  definition a kept slide uses is kept. The `lenses:` block, every slide's `lens` field, `author:` and any custom
  front-matter key are dropped.
- **A view can take whole sections, and a size of its own.** `select: { sections: ["Results"] }` takes every
  slide of the sections those divider titles open; `layout: { size: square, split: rule }` renders the view at
  that size. Both are written in the view's line under `lenses:`.
- **A view can make a slide the deck does not have.** `compose` puts two panes from any slides, hidden ones
  included, side by side on a new slide in the view, and in no other:
  `compose: [{ title: "Where we landed", panes: ["Q3 revenue › Revenue by line", "Churn by cohort › Retention by month"], at: { after: "Results" } }]`.
  Each pane is named by its titles, slide title then pane title, never by position. Write the section title first
  only when two slides share a title. `at` is `end` (the default) or `{ after: <slide title> }`. A pane's title
  is its `###`, or its record's `title=`. An address that names no pane, or two, makes the view **Broken**: it
  refuses to export until it names one again. Retitle a source slide in the Studio and the Reader views panel offers
  **Follow the retitle**, which writes the new address; then preview and re-approve. Preview on a view that composes
  also opens **the file a reader gets**, read-only, so you see the made-up slide before approving it. A view that composes is a cut,
  never a rung.
- **Approval binds what readers see.** Approve records a `sha256v2:` hash over the view's slides, the settings
  earlier slides pass into them, the deck's settings and every `<style>` block, the view's resolved size, and each
  composed slide's panes as they read now: edit a source pane and the view waits for a new approval. A
  plain slide added elsewhere keeps the view approved; a slide that carries a setting, or a new style, does not.
  A view approved before this reads "approved under the old rule" and offers Approve again.
- **One file, every view.** `lattice deck.md deck.html --player --lenses all` holds every approved view
  behind a View menu in the player's bar; each view is its own deck. The full deck goes only when named (`--lenses full,board`). The file holds them all, so send it only to people who may
  read every view in it.
- **Select a slide by a class, never by its position.** Dropping slides renumbers the rest, so
  `section:nth-of-type(3)` lands on a different slide in the file: a hidden sentence shows, a confidential mark
  vanishes. Put a class on the slide (`<!-- @meta{class=hushed} -->`) and select `section.hushed`. The export checks
  for this: it renders the full deck and the view in a browser and refuses when a kept slide looks different.
  It does not compare the text a pseudo-element draws when only a number in it changes, because page numbers do.

---

## Ship checklist

- [ ] `id` stable and referenced by every tag; only `label` edited over time.
- [ ] Membership stored as the shortest correct diff from `base`.
- [ ] Every reader consumer goes through `lensEligibility` (fail-closed).
- [ ] `approved` is a content hash written by Approve; re-checked at read.
- [ ] `lensPairs` stays a predicate filter over author order (keeps number-keyed
      captions correct under reorder).
- [ ] A custom lens's suggester id matches across `suggest.ts` + `lens-archetypes.ts`.
- [ ] `kind: rung` claimed only where containment actually holds — `validateLadder`
      silent on the deck.
- [ ] Co-located unit tests green (round-trip `parseLensRegistry(emitRegistry(x)) ≡ x`).

---

## Common mistakes

1. **`approved: true`** instead of a content hash.
2. **Falling open** to the full deck on an unavailable lens.
3. **Renaming a lens id in place.**
4. **Letting the suggester write** or reach a reader.
5. **Guessing** on low-confidence single/`ask` lenses.
6. **Uppercase tags.**
7. **Declaring a rung that does not nest** — a "deeper" that drops a slide the
   reader just read is the exact failure containment exists to prevent. If the two
   views merely overlap, they are cuts.
8. **Selecting a slide by position in deck CSS** (`section:nth-of-type(3)`): it moves to another slide once a
   view drops slides. Select by a class on the slide.
9. **Confusing a lens with a theme/finish/mode** — a lens changes *which slides*,
   never their look. (`tier:` short/standard/full is a separate, adjacent
   progressive-disclosure feature, not Lente.)

<!-- repo-only -->
---

## Canonical sources

- `docs/src/lib/lente/README.md` — the mental model + a 60-second programmatic
  example.
- `docs/src/lib/lente/types.ts` — the `LensDef` anatomy.
- `docs/src/lib/lente/project.ts` — the read path, eligibility, content hash (the
  safety core).
- `docs/src/lib/lente/tags.ts` — the tag tokens, the carrier and `applyTag`; `docs/src/lib/lente-host.ts` — Lattice's
  record carrier.
- `docs/src/lib/lente/suggest.ts` — the four archetype rules.
- `docs/src/components/studio/lens-archetypes.ts` — the archetype catalog (and each
  view's `kind`).
- `docs/src/components/studio/lens-containment.test.ts` — proves the rungs/cuts
  split against the real suggester and the real component catalog, and that the
  declared kinds match it.
- `engineering/decisions/2026-07-13-lente-reader-lenses.md` — the full design
  rationale (note: its "not started" status line is stale — the feature ships).
- `engineering/decisions/2026-08-25-lens-view-defaults-and-depth.md` — the register
  split, the landing view vs. a pin, and §4 the depth model.
<!-- /repo-only -->
