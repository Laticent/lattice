# team-profile

Each slide opens with its record, `@meta{layout=NAME}`, written inside an HTML comment.

> A roster of named people, each under a portrait, with the role they own.

**Function** inventory · **Form** grid · **Substance** structure

**Tags** `org-chart` · `onboarding` · `kickoff` · `pitch`

Use for the people slide — 'meet the leaders', 'your account team', the QBR roll-call. Each person is a portrait, a name, a role and one line. Anyone with no photo gets a monogram of their initials instead, so a half-photographed roster still reads as one designed wall rather than a set of holes: the monogram stays quiet beside real faces, and takes a categorical hue only when nobody in the roster has a photo.

## Agent contract

**Capacity** ~6 items (over 12 overflows) — past that, actors / list-tabular / split across slides. Twelve is the ceiling and only `bench` reaches it — the ceiling is PER COMPOSITION, and every number here is measured on a real render rather than inferred from the layout. On a 16:9 stage: `bench` holds twelve; the default three-up holds eight, reflowing to four columns at a seventh; `lead` holds nine, its ranked band widening a column per extra person so it stays ONE row; `sides` holds six a side; `bio` holds six, and that is a floor rather than a tuning gap — at six its rows are already down to 72px with the portrait at 49px, so the only cut left is the sentence `bio` exists to give each person. A coda takes 121px out of the stage (512px to 391px); a footer takes nothing. Every composition absorbs the coda at those counts EXCEPT `bio`, which drops to five. `lead`'s nine assume the shape `commonMistakes` advises — the hero carries the note, the reports carry name and role; give all nine a note and the band's narrow cells wrap them until the cards run taller than the hero.

**Density** aim ~12 words per item; past ~14 it reads as a wall of text — one clause on what this person owns, not a paragraph — and the count includes the name and the image reference beside it, so about four of the allowance is fixed cost before a word of prose.

**By venue** (`venue:`, ~12 words each) it holds laptop ~6 · huddle ~3 · conference ~3 · hall ~3 items. At ~6 words each: 8 · 6 · 6 · 3. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lint:deck` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `eyebrow` | a line of `inline code` | no | Optional kicker above the headline — a short label in backticks, e.g. `Your account team`. |
| `title` | a `## ` heading | no | Optional headline above the roster. A claim earns its place ('Six people own this program end to end'); a bare label ('The team') does not. |
| `people` | a list | yes | One top-level bullet per person, and the bullet IS their name. Everything about them nests under it. |
| `portrait` | an image (`![alt](src)`) | no | The person's photo, nested under their name as `- ![](photo.jpg)`. Leave the alt empty — the name beside it is the accessible label. Omit it entirely and the engine draws a monogram from the initials instead. To try the layout before you have the photos, use Lattice's sample portraits: `![](sample:portrait-ada.svg)` (the full set is in `lib/samples/README.md`), or draw one with the avatars plugin: `` `!{Ada Okafor, hair=coily}` `` on that line is the portrait, its face chosen by the name and the traits written (`lib/plugins/avatars/avatars.docs.md`). |
| `role` | a list nested 1 level under an item | no | The one backticked nested line is the role, set as a small tracked label under the name — `` `Head of Delivery` ``. Deliberately not a pill: a boxed chip under every one of twelve faces competes with the portraits it is meant to caption. |
| `note` | a list nested 1 level under an item | no | Any remaining plain nested line is the note: one short line on what this person owns. |
| `side` | a `### ` heading | no | `sides` only. Two `### ` subheadings, each followed by its own list, label the two rosters ('Your team' / 'Our team'). |

### Variant decision rule

- **default (no modifier).** Three to six people who each need a face, a role and one line — the workhorse 'meet the team' roster.
- **`lead`.** One person is accountable and the rest report into the work: the hero cell and the rule beneath it say so without a sentence.
- **`bench`.** The roster runs past eight and the notes matter less than the breadth — six up, face and role only.
- **`sides`.** Two teams meet: the QBR roll-call, a joint steering group, a vendor and a client side that need labelling.
- **`bio`.** Four or fewer leaders who each need a real line, and the roles read better scanned down a column than centered under a face.

### Common mistakes

- **Leading with the portrait instead of the name.** The top-level bullet is the person's NAME (`- Ada Okafor`); the portrait, role and note all nest under it. Writing `- ![](ada.jpg)` at the top level makes the photo the person and leaves the card with no name.
- **Writing the role as plain nested text instead of backticks.** The one backticked nested line is the role, set as the label under the name. Written plain it becomes a second note line, so the card shows two body lines and no role.
- **Filling the alt text on the portrait.** Write `![](photo.jpg)` with an empty alt. The name is set right beside the face and IS the accessible label, so alt text only makes a screen reader say it twice — the engine drops it either way.
- **Adding a KEY INSIGHT or a closing note to a full `bio` roster.** A coda takes 121px out of the stage, and `bio` is the one composition that cannot absorb it: its rows are already at their floor, so a sixth person clips. Every other composition reflows and is fine — the default turns its cards on their side, `lead` tightens its band, `sides` closes its gap. So keep a `bio` roster to five when the slide carries a coda or a footer, or move the line into the headline.
- **Expecting a `lead` hero to hold a long note when the roster is also long.** The hero's note is the one that earns the room, and the ranked band widens a column per extra person to stay one row — so nine people fit, but each ranked cell is narrower than the last. Past six, give the note to the hero and leave the rest at name and role, the way the sample does; past nine the notes are what stop being readable and that is `bench`.
- **Numbering the roster with an ordered list (`1. Ada Okafor`).** The roster is rebuilt as an unordered list either way, so the numbers are dropped and nothing warns you. If the order is just the order you thought of them in, write `- Ada Okafor` and lose nothing. If the numbers meant RANK, that is what `lead` is for — it gives the first person the hero cell and says the same thing so the reader never has to count.

## Authoring

```markdown
<!-- @meta{layout=team-profile} -->

`Your account team`

## The claim the roster backs up.

- First person
  - ![](sample:portrait-ada.svg)
  - `Their role`
  - One line on what they own.
- Second person
  - ![](sample:portrait-marcus.svg)
  - `Their role`
  - One line on what they own.
- Third person
  - `Their role`
  - One line on what they own.
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  YOUR ACCOUNT TEAM                      │
│  Six people own this program.           │
│                                         │
│      ( o )       ( o )       ( o )      │
│       Ada        Marcus      Priya      │
│    (Sponsor)   (Director)  (Delivery)   │
│      Clears     Runs the     Staffs     │
│    blockers.    cadence.   the pods.    │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `lead` — lead

The first person takes a hero cell; the rest rank beneath.

```markdown
<!-- @meta{layout=team-profile, class=lead} -->

`team-profile lead`

## lead gives the first person the hero cell and ranks the rest beneath.

- Ada Okafor
  - ![](sample:portrait-ada.svg)
  - `Executive Sponsor`
  - Signs the scope and owns the outcome.
- Marcus Vale
  - ![](sample:portrait-marcus.svg)
  - `Program Director`
- Priya Raman
  - ![](sample:portrait-priya.svg)
  - `Head of Delivery`
- Tomas Lindqvist
  - ![](sample:portrait-tomas.svg)
  - `Solutions Architect`
- Nia Bello
  - ![](sample:portrait-nia.svg)
  - `Data Lead`
```

### `bench` — bench

The long roster, packed to a face, a name and a role.

```markdown
<!-- @meta{layout=team-profile, class=bench} -->

`team-profile bench`

## bench packs the long roster down to a face, a name, and a role.

- Ada Okafor
  - ![](sample:portrait-ada.svg)
  - `Executive Sponsor`
- Marcus Vale
  - ![](sample:portrait-marcus.svg)
  - `Program Director`
- Hana Suzuki
  - `Field Engineer`
- Priya Raman
  - ![](sample:portrait-priya.svg)
  - `Head of Delivery`
- Tomas Lindqvist
  - ![](sample:portrait-tomas.svg)
  - `Solutions Architect`
- Owen Adeyemi
  - `Revenue Ops`
- Nia Bello
  - ![](sample:portrait-nia.svg)
  - `Data Lead`
- Jonah Reyes
  - ![](sample:portrait-jonah.svg)
  - `Customer Success`
- Clara Nunes
  - `Quality Lead`
- Sofia Marchetti
  - ![](sample:portrait-sofia.svg)
  - `Security Lead`
- Kenji Sato
  - ![](sample:portrait-kenji.svg)
  - `Support Manager`
- Idris Khan
  - `Release Manager`
```

### `sides` — sides

Two labeled rosters facing each other across the slide.

```markdown
<!-- @meta{layout=team-profile, class=sides} -->

`team-profile sides`

## sides faces two rosters across the table, each under its own label.

### Your team

- Ada Okafor
  - `VP Operations`
- Priya Raman
  - `Head of Delivery`
- Nia Bello
  - `Data Lead`

### Our team

- Marcus Vale
  - `Account Director`
- Tomas Lindqvist
  - `Solutions Architect`
- Jonah Reyes
  - `Customer Success`
```

### `bio` — bio

One person per row, with room for a real sentence.

```markdown
<!-- @meta{layout=team-profile, class=bio} -->

`team-profile bio`

## bio turns the grid on its side and gives the note a line of its own.

- Ada Okafor
  - ![](sample:portrait-ada.svg)
  - `Executive Sponsor`
  - Fifteen years running operations across forty sites.
- Marcus Vale
  - ![](sample:portrait-marcus.svg)
  - `Program Director`
  - Landed this migration twice under a regulator.
- Priya Raman
  - ![](sample:portrait-priya.svg)
  - `Head of Delivery`
  - Owns the pods and the board date.
- Tomas Lindqvist
  - ![](sample:portrait-tomas.svg)
  - `Solutions Architect`
  - Wrote the spec the plan hangs from.
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

## Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/inventory/team-profile>
