---
name: typography
description: "Use when choosing or checking type on a deck or a layout: the 12 size roles, a typography: set, venue, measure, and the concepts (hierarchy, tension, contrast) with their numbers."
kind: operate
studio: true
---

# Skill — Set and check type

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.

> Give every run of text the size of its role, the face of a curated set and a line length a
> reader can hold, then prove the page reads in the right order.

**Read this when** an author asks for "better type", a different font, bigger or smaller text, a
deck for a big room, or when a slide's text looks crowded, flat or the wrong size. Also read it
before you write CSS that sets a `font-size`, a `font-family` or a `max-width` on text.
**You'll produce** front-matter choices (`typography:`, `venue:`), slide edits, or layout CSS
bound to `--fs-*` tokens, plus a render you have looked at.

<!-- repo-only -->
The model in one screen is `design/typography.md`. The ideas and their numbers are
`design/type-concepts.md`. The binding contract is `engineering/typography.md`. Open those by section
when this file isn't enough.
<!-- /repo-only -->

---

## The 10/10 bar

A 10/10 page of type:

- **Has one reading size.** Rows, cells and card bodies all read at `--fs-body`.
- **Reads in order.** Blur it, and the title, then the body, then the labels still rank. Each ranked
  pair is at least 1.1× apart in prominence.
<!-- repo-only -->
  The rule is `design/type-concepts.md` §Hierarchy.
<!-- /repo-only -->
- **Keeps its steps.** Levels a reader compares (chrome to body, body to heading) sit at least 1.25×
  apart in x-height, not in px.
- **Keeps content out of the frame.** Content and chrome that share a slide differ on at least two
  of face, size, weight, case and ink.
- **Holds lines a reader can follow.** Headings run 20–35 characters, prose 45–75.
- **Uses sentence case.** Titles, headings and labels capitalize the first word and names, nothing
  else. All capitals are for small labels, three words at most, and CSS makes them.
<!-- repo-only -->
  The rule is `design/type-concepts.md` §Case.
<!-- /repo-only -->
- **Passes AA contrast** on every role's worst background.
- **Never shrinks to fit.** A slide that is too full gets cut or split.

## Recipe: an author asks for different type

1. **Find out what they mean.** "Bigger" usually means a bigger room: set `venue:`. "A different
   feel" means a different set: set `typography:`. Neither one means picking a size.
2. **Pick the set from the audience.**

   | Set | Heading over body | For |
   |---|---|---|
   | `classic` (default, omit the key) | Playfair Display over Outfit | corporate, team |
   | `editorial` | Newsreader over Inter | reports, government, academic |
   | `condensed` | Barlow Condensed over Inter | launches, sales, brand |
   | `festival` | Fraunces over Inter | culture, nonprofit, donor decks |

   A `theme:` may already carry a set (`editorial` carries `editorial`, `brand` carries `condensed`).
   Full reference: `lattice layouts docs registers` § `typography:`.
3. **Pick the venue from the room**, not the screen:

   | `venue:` | Who is watching | Type step |
   |---|---|---|
   | `laptop` (default on 16:9) | one reader, a PDF or a handout | 1× |
   | `huddle` | 4–6 people around a TV | 1.15× |
   | `conference` | 10–30 people, a large TV or projector | 1.3× |
   | `hall` | 50 or more people, a stage screen | 1.5× |
   | `phone` · `tablet` | a handheld screen (the default on square and portrait) | set by shape |

   Every role scales together. A bigger venue fits fewer rows, and `lattice lint` reports the overflow.
4. **Render and look.** `lattice deck.md deck.png` (one PNG per slide), then open the images and look.
   Lint with `lattice lint <file>`.

Example front matter and slide:

```md
---
palette: indaco
typography: editorial
venue: conference
---

<!-- @meta{content} -->
`Finance`
## Revenue doubled in two quarters

- Enterprise renewals carried most of the growth
- Churn fell for the third quarter running
```

The eyebrow (`` `Finance` ``) speaks the heading face's italic. The `##` gets `--fs-h2`. The rows get
`--fs-body`. You chose none of these sizes.

## Recipe: a slide looks wrong

| Symptom | Concept | Fix |
|---|---|---|
| Text overflows | — | Cut or split the slide. Never use `--fs-meta` or `--fs-body-compact` to fit prose. |
| Two sizes of reading text on one deck | Role | Every row and cell reads at `--fs-body`. |
| A label reads as part of the footer | Collision | Content near chrome must change face, case or ink. The eyebrow already does. |
| The title doesn't pull | Tension | Check the heading-to-body step in x-height (target 1.8×). A larger set heading (`condensed`) opens it. |
| A label floats between two things | Proximity | Keep the label-to-heading gap at most a quarter of the gap above it. |
| Lines run the whole slide width | Measure | Prose holds 45–75 characters. Shorten the text, or use a layout with a narrower column. |
| Numbers in a column don't line up | Voice | Data text needs tabular figures. Chart text already uses `tabular-nums lining-nums`. |
| Symbols render in a system font | — | The symbols fallback covers arrows and math. CJK falls back to the system font, and the lint warns about it. |

<!-- repo-only -->
For two sizes of reading text, `npm run audit:reading-size` lists each layout's role.
<!-- /repo-only -->

## Recipe: writing layout CSS

1. **Bind every `font-size` to a role token.** Reading text uses `var(--fs-body)`.
<!-- repo-only -->
   A raw `cqi` font size fails `test/unit/tokens/fs-cqi-guard.test.js`. The exceptions are a floored `cqi`
   (`max()` or `clamp()`) or an entry in that test's `SANCTIONED` list, each with its reason
   (`engineering/typography.md` §4).
<!-- /repo-only -->
2. **Take faces from tokens:** `var(--font-display)`, `var(--font-body)`, and for chart text
   `var(--chart-text-face)` and `var(--chart-figure-face)`. Never name a family. The set re-points them.
3. **Write a measure in `em`.** Never cap a line in `cqi`. Use
   `text-wrap: balance` on any heading that can wrap.
<!-- repo-only -->
   The measure rule is `engineering/typography.md` §8.
<!-- /repo-only -->
4. **Don't style chrome.** The header, footer and page number belong to the frame. A layout never
   restyles them.
<!-- repo-only -->
5. **Check it.** `node tools/type-voice-audit.mjs --palette <p> --mode <m> --typography <set>` prints
   every role's face, size and contrast, and every collision. Run it in both modes. Then run
   `npm test`.

## Gates you will meet

| Gate | What fails it |
|---|---|
| `test/unit/tokens/fs-cqi-guard.test.js` | a raw `cqi` font size outside the documented exceptions |
| `npm run build:check` (`SANCTIONED_READING_ROLE`) | a new `--fs-message` or `--fs-body-compact` use in engine CSS without a sanctioned reason |
| `test/integration/type-voices/typography-sets.test.js` (nightly) | a zero-axis content/chrome pair, an inverted ink order, or an AA miss, on any palette, set or mode |
| `test/unit/palette/contrast.test.js` | a palette's chrome under AA on its dark bookend panel |
| `tools/check-fonts.js` | a font loaded from a CDN. Every face is self-hosted. |

`npm run audit:reading-size` lists every layout's reading role at every venue. It is an audit and
never fails.
<!-- /repo-only -->

## Finish

Render it and look, at the deck's real venue, in light and dark. The gates check the numbers. They
don't check whether the page reads well, so look before you call it done.
