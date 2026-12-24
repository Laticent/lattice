# Type concepts — the ideas behind every rule

Lattice's type rules come from a small set of ideas. Each one has a name, a plain definition and a
number we measure it by. None of them is specific to slides. The same ideas hold for a web page, an
app screen, a report or a poster. This page states each idea once, shows how Lattice applies it,
and says how to use it anywhere else.

Where the numbers come from: `engineering/decisions/2026-11-09-type-hierarchy-study.md` (§1 the
words, §4 the nine rules, §8 the scores), measured with `tools/type-voice-audit.mjs` on real renders
in Chromium. The binding contract is `engineering/typography.md`. This page explains it and never
overrides it.

**Gate or target.** Each number below is labeled. A **gate** fails a check when it is missed. A
**rule** is a rule every curated choice keeps, checked by an audit. A **target** is what we aim
for and score against, and missing it is not a failure.

| Concept | One line | The number |
|---|---|---|
| [Role](#role) | A job a run of text does | 12 roles, one size each |
| [Hierarchy](#hierarchy) | The order a reader takes a page in | each ranked pair ≥ 1.1× in prominence |
| [Tension](#tension) | The pull between two levels | compared levels ≥ 1.25× in x-height |
| [Axes](#axes) | The ways two roles can differ | face · size ≥ 1.2× · weight ≥ 200 · case · ink ≥ 1.5:1 |
| [Collision](#collision-and-isolation) | Two roles a reader cannot tell apart | content and chrome differ on ≥ 2 axes (gated at ≥ 1) |
| [Isolation](#collision-and-isolation) | What lets one element stand alone | 0 collisions |
| [Proximity](#proximity) | Space says what belongs together | label-to-heading gap ≤ ¼ of the gap above |
| [Contrast](#contrast) | Ink against its ground | 4.5:1, or 3:1 for large text |
| [Case](#case) | Which words take a capital | sentence case; all capitals ≤ 3 words |
| [Voice](#voice) | Who is speaking: content, frame or data | the frame's face is reserved |
| [Measure](#measure) | Characters per line | 20–35 heading, 45–75 reading |
| [Scale](#scale) | How big the whole ladder is | one multiplier for every role |

---

## Role

**A role is a job a run of text does**: a slide title, reading text, a chart tick, a page number.
The role decides the size, not the layout that draws the text and not the author's eye.

**In Lattice.** Twelve `--fs-*` tokens, one per role (`engineering/typography.md` §1). Reading text
has exactly one size, `--fs-body`, in every layout. *Gate:* a raw `cqi` font size fails
`test/unit/tokens/fs-cqi-guard.test.js`, and a new `--fs-message` or `--fs-body-compact` use in
engine CSS fails `npm run build:check` unless it is sanctioned. `npm run audit:reading-size` lists
each layout's reading role at every venue (an audit, not a gate).

**Good vs weak.** Good: every table cell, card body and list row on a deck reads at 16 pt. Weak: one
slide sets its rows at 21 pt and the next sets its cells at 13.5 pt. The reader now sees three
reading sizes and wonders which matters more (the #2361 talk did this).

**Outside Lattice.** Name your roles before you pick a single size: title, section head, body,
label, caption, data. Give each role one size and never set a size by hand. A design-token file or
a CSS custom property per role is enough.

## Hierarchy

**Hierarchy is the order a reader takes a page in.** Size, weight, face, ink and position set it.
A reader should know what to read first, second and last without effort.

**How we measure it.** *Prominence* is the lowercase height a reader sees, nudged by weight:

```
prominence = font size (px) × the face's x-height × (weight ÷ 400) ^ 0.25
```

We check ten pairs that must rank in order: heading over body, heading over eyebrow, body over
header, eyebrow over header, body over chart key, data label over category, category over tick,
title over subtitle, title over its eyebrow, hero figure over its caption. *Target:* each pair's
prominence ratio is at least 1.1. A pair between 1.0 and 1.1 is too close to call, and a pair under
1.0 is inverted.

**In Lattice.** The `--fs-*` ladder sets the content hierarchy, and the study found it healthy:
chrome 15 px, then body 21.4 px (1.43×), then heading 37.3 px (1.74×). The shipped default scores
9.5 out of 10.

**Outside Lattice.** Squint at the page, or blur a screenshot. The order you can still see is the
real hierarchy. If two levels blur into one, they need more distance on some axis.

## Tension

**Tension is the contrast between two levels.** A 64 px serif heading over a 21 px sans body pulls
hard. Two weights of one sans at one size barely pull at all. Too little tension and the page reads
flat. Tension is what makes a heading feel like a heading.

**Measure it in x-height, not in px.** Two faces at the same font size can stand at different
heights. JetBrains Mono's lowercase is 0.55 of its size, and Outfit's is 0.48. At 15 px the mono
chrome stands 8.3 px tall against a body that stands 10.3 px. So the body is only 1.25× the chrome,
where the font sizes (15 against 21.4) suggest 1.43×. A step you measure in px can be a step that
isn't there.

**The numbers.**

- *Rule:* the levels a reader compares on one slide (chrome to body, body to heading) stay at least
  **1.25× apart in x-height**. That is today's chrome-to-body step, the tightest one we accept
  (study §4, rule 5). Levels that never meet as neighbors, such as `--fs-h2` and `--fs-h3` (1.22×),
  are not held to it. Code is told apart from body by face, not by step.
- *Targets,* from the study's tension score (§8): heading ÷ body **1.8**, body ÷ chrome **1.35**,
  eyebrow ÷ chrome **1.15**. Pairing two face classes (a serif with a sans) adds tension that one
  family cannot.

**In Lattice.** When a type set swaps in a face with a different x-height, the face carries a
`size-adjust` factor that holds the reader's x-height where it was: Inter 87%, Fraunces 92%, Barlow
Condensed 110% (`engineering/typography.md` § Type sets). That is why `editorial` scores lowest of the
serif sets: Newsreader's small x-height (0.45) leaves its heading only 1.58× the body, under the 1.8
target.

**Good vs weak.** Good: `condensed` sets its condensed heading 1.1× larger, which opens the
heading-to-body step without costing width. The study's 1.2× measured 2.28 but clipped a split cover
at `hall`, so 1.1× ships. Weak: a heading one weight heavier than the body at the same size.

**Outside Lattice.** Compare x-heights, not font sizes, whenever two faces share a page. CSS
`font-size-adjust` does this on the web. Where it isn't available, as in office documents and PDFs,
bake the factor into the size.

## Axes

**An axis is one way two roles can differ.** There are five, each with a threshold below which a
reader does not see the difference at a glance:

| Axis | Counts as different when… |
|---|---|
| **Face** | a different family, or italic against roman |
| **Size** | at least 1.2× apart |
| **Weight** | at least 200 apart (400 against 600) |
| **Case** | capitals against as written |
| **Ink** | at least 1.5:1 apart in luminance, or at least 0.1 apart in OKLab, so a change of hue counts |

Letter spacing (tracking) is not an axis. Readers don't see it as a difference of kind.

**Outside Lattice.** When two pieces of text must read as different things, count the axes they
differ on. One axis is a whisper. Two is a clear difference.

## Collision and isolation

**A collision is two roles on one page that differ on zero or one axis.** A reader cannot tell them
apart at a glance. **Isolation** is the opposite: what lets one element stand alone, through space
around it or a difference no neighbor shares.

**The numbers.**

- *Rule:* every content role and every chrome role that share a slide differ on **at least two
  axes** (study §4, rule 1).
- *Gate:* `test/integration/type-voices/typography-sets.test.js` (nightly) fails on a zero-axis
  content/chrome pair, on every palette, every set and both modes. It does not fail a one-axis
  pair. Every set still has a few (chart text and the quote credit against the footer and page
  number, apart by face alone), so rule 1 is a rule the audit prints, not yet a gate.
- *Score:* isolation starts at 10 and loses 1.5 per content/chrome pair with no axis apart, and 0.25
  per pair with one.

**Isolation decides.** Of the four scores, hierarchy and tension barely moved across the 54
combinations the study measured, because the ladder sets them. Isolation moved by ten points. Before
the study, five small roles (header, meta line, footer, page number, eyebrow) shared one face, one
size and nearly one ink. The old look scored **1.8** on isolation. The study's recommended default,
`classic-AA`, which is what ships, scored **8.4** (8.6 with the quote credit in capitals, which also
shipped), and the overall mean rose from 7.2 to 9.2. These scores come from the study's renders on
`indaco`.

**Good vs weak.** Weak: an eyebrow in mono capitals at chrome size, sitting on the same row as the
header. It reads as part of the frame
(`engineering/decisions/2026-11-09-type-hierarchy-study/corner-eyebrow-vs-chrome.jpg`). Good: the
same eyebrow in the heading face's italic. It now belongs to its heading.

**Outside Lattice.** List every small text role on a screen: nav, breadcrumbs, labels, captions,
timestamps, footers. Most collisions hide at the bottom of the ladder, where many roles crowd into a
few pixels. Give the frame one voice, and keep content out of it.

## Proximity

**Space says what belongs together.** A label close to its heading reads as part of it. A label
equally far from two things belongs to neither.

**The number.** *Rule:* the eyebrow-to-heading gap stays at most **a quarter** of the
header-to-eyebrow gap. Today it is 8 px against 53 px (study §4, rule 6). A larger eyebrow face must
not close that ratio.

**Outside Lattice.** Space inside a group should be clearly smaller than space between groups. A
quarter or less is a safe default.

## Contrast

**Contrast is ink against its ground.** It is the one concept here that is also an accessibility
requirement.

**The numbers.** *Gate:* WCAG AA. Text needs **4.5:1**, or **3:1** at 24 px and over, or bold at
18.66 px and over. The nightly type-set test holds every role to it on every palette in light
and dark mode, and `test/unit/palette/contrast.test.js` holds each palette's chrome on its dark bookend
panel.

**In Lattice.** Contrast belongs to the palette, not to type (`design/theming.md`). Type uses ink as an
axis. The eyebrow can take the accent to stand out or the heading ink to belong, but never an ink
that fails AA.

**Outside Lattice.** Check every role on its worst background, not its usual one. A footer that
passes on white can fail on a dark title panel. That happened once on `indaco` and is now gated.

## Case

**Case is which letters are capitals.** Lattice uses **sentence case** everywhere: only the first
word and names take a capital. That covers slide titles, headings, buttons, menus, tabs, settings
and labels.

**The rules** (the owner's call, 2026-12-24,
`engineering/decisions/2026-10-27-slide-structure-strip.md` §5.1):

- **Sentence case is the default.** Hide slide, not Hide Slide. Progress track, not Progress Track.
- **A name keeps its owner's spelling:** GitHub, PowerPoint, JetBrains Mono. A part of the product
  with its own name is a name too: the Library, Compose, the Stage. So "Open Library" is correct.
- **An acronym stays in capitals:** PDF, AI, LFM version.
- **All capitals are for small labels only**, such as a slide's header line or a section label in a
  panel. Three words at most. Write the words normally and let CSS make the capitals, so a screen
  reader gets the real words.
- **Title case is only for quoting a published title** that uses it.

Why sentence case: a capital then always marks a name, and nobody has to settle whether it is "Save
As" or "Save as".

**Good vs weak.** Good: "Move before", "Open in PowerPoint". Weak: "Move Before", "Open In
Powerpoint".

**Outside Lattice.** Pick one case for every heading and control, write it down, and apply it to
menus too. That is where a second style usually creeps in.

## Voice

**A voice is who is speaking.** Every page has at least two: the **content**, which is what the page
says, and the **chrome**, which is the frame around it (page number, header, footer). Data has a
third, the **chart** voice.

**The rules** (study §4, rules 2, 3, 8, 9):

- **The chrome face is reserved.** No content role at or below `--fs-body-compact` (chart ticks,
  keys, categories, the quote attribution, a caption) may speak in the chrome's face and case. A caption or chart tick in mono capitals would read as the frame.
- **The eyebrow changes face.** It never shares the chrome's face. Ink alone is not enough: it
  failed in 10 of 28 palette and mode pairs, where the accent sat too close to the muted gray.
- **Figures align.** A face sets a data label or a tick only if it has tabular figures. A display
  face without them hands data labels to the body face.
- **A chart has one voice and its own order:** data label over category over tick, and the key never
  outranks the body.

**In Lattice.** Chrome is mono at one size in every set: the header and meta line in capitals, the
footer and page number as written. The eyebrow is the heading face's
italic. Chart text is the body face with `tabular-nums lining-nums`
(`engineering/decisions/2026-11-09-type-voices.md`).

**Outside Lattice.** Decide what your frame sounds like, give it one face, one size, one weight and
one ink, and never lend that voice to content. Use tabular figures wherever numbers stack in a column.

## Measure

**Measure is how many characters fit on a line.** Size is how tall a letter is. They are separate
choices, and confusing them causes bugs.

**The numbers.** *Targets:* a heading runs **20–35 characters**, short enough to take in as one
shape. Reading prose runs **45–75 characters**, and past about 75 the eye loses the line return.
*Rule:* write a measure in `em`, never in a unit tied to the page width
(`engineering/typography.md` §8).

**In Lattice.** The bookend headings cap at `16em` (about 33 characters) and their ledes at `26em`
(about 56). The content stage's prose cap is `36em` (about 80 characters). It sits above the band on
purpose, because narrower clips shipped decks
(`engineering/decisions/2026-08-04-measure-body-floor.md`).

**Good vs weak.** Weak: a cap of `62.5cqi` allowed 22 characters on a landscape slide and 12 on a
portrait one, because the type grows while the frame narrows. Good: `16em` allows about 33 on both.

**Outside Lattice.** Set `max-width` on text blocks in `em` or `ch`, never in `%` or `vw`. Pair it
with balanced line breaks (`text-wrap: balance`) for headings. Balance moves where a line breaks.
Measure decides how wide the block is.

## Scale

**Scale is how big the whole ladder is**, set for where the page will be seen. A room of fifty
people needs bigger type than a laptop, but the proportions between roles must hold.

**The number.** One multiplier, `--fs-scale`, moves every role in step. `venue:` names the room and
picks it: `laptop` 1×, `huddle` 1.15×, `conference` 1.3×, `hall` 1.5×. The smallest roles get a
small extra lift at the larger venues so they stay legible at the back row
(`engineering/typography.md` §7).

**Outside Lattice.** Scale the ladder, never one role. If the body needs to grow, everything above it
grows with it, or the tension you designed collapses. Pick the scale from the reader's distance, not
from the screen's pixel count.

---

## Using these outside Lattice: a checklist

1. Name the roles. Give each one size, from a token, never by hand.
2. Rank the roles. Blur the page and check that the order survives.
3. Measure each step between levels a reader compares in x-height. Keep it at 1.25× or more.
4. Give the frame (navigation, chrome, footers) one voice. Keep content out of it.
5. Make every pair of roles that share a page differ on two axes or more.
6. Check contrast on each role's worst background.
7. Cap reading lines at 45–75 characters, in `em` or `ch`.
8. Scale the whole ladder for the room, never one role.
9. Use one case for every title, button and menu. Keep all capitals for small labels.
