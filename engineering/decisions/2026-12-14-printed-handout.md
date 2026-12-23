---
status: in-progress
summary: The printed handout prints @handout notes and nothing else, set on one 12-column print grid in the deck's own faces and palette colors, so a printout reads as Lattice without a name or a logo. 1-up in both orientations ships in #4180; 2-up and 4-up with notes follow in their own PR, 4-up in portrait only.
---

# The printed handout (#4180)

**Date:** 2026-12-14 · **Status:** IN PROGRESS · Line: studio-desktop-release (#4024)

## The owner's words

- "who has concern about notes in print? we officially have a @handout and that should be the only source for the
  notes in print."
- "i want the best outcome. i also want to make sure we design this thing to be aesthetically pleasing. the handout
  note should be readable and the alignment, padding and styling of it to feel designed"
- "people should know the printout came from lattice without us having to mention lattice or use a logo. the print
  layout and design hints at lattice."

## Decided

1. **One source.** A handout prints `@handout` only, read through the notes kernel (`lib/authoring/notes-core.js`,
   `engineering/decisions/2026-11-20-four-notes.md`). `@note`, `@say` and `@alt` never print. A slide with no
   `@handout` prints alone: no band, no placeholder.
2. **One grid** (signed off 2026-12-14 on [the design page](https://claude.ai/artifact/684Hu7jHtELvgHZKkqC2ST)):
   36 pt margins, 12 columns, 24 pt gutters, every gap a step of the 8 px scale.
   - Portrait: the slide spans the width; under it the header (label, title, hairline) runs the full width and
     the notes sit beneath it, as one block. A short note is one column at the
     reading measure; a note longer than 12 lines in one column is set in two balanced columns of about 50
     characters, and continues in two columns (owner, 2026-12-14: "if the text is long two columns, if it is not
     one column"). The first cut put the header in a 5-column rail beside the notes; the owner found the title
     stranded over empty space, and the rail went.
   - Landscape reads the same way (owner, 2026-12-14, after seeing 60% and 66%): the slide is centered on top at
     60% of the content height, and the notes block beneath it lines up with the slide's edges, so two columns
     come to about 55 characters each. The first cut set the notes in a column beside a 7-column slide; the owner
     asked for one system across both orientations. 66% gave the biggest slide but only about 7 lines of notes
     before a page turn; 60% gives about 12.
   - Running head: the deck title in the body face, "Page 2 of 4" in mono caps, over a hairline. No footer.
3. **Type on the `--fs-*` ratios at a 10 pt reading size.** Notes 10/15 in the deck's body face, never smaller;
   labels 7 pt (the meta ratio); note titles 13/18 in the heading face (the h4 ratio); the running head 8.5 pt.
4. **One measure.** Notes are capped at 30 em, about 55 to 68 characters a line in every layout, on sheets and
   continued pages alike.
5. **The signature, with no name.** Mono caps labels like the slide eyebrows ("Slide 02" in the accent), hairline
   rules, the heading face over the body face, one accent, all from the deck's own light-mode palette tokens.
6. **Long notes continue.** Words that do not fit go to a "Slide 02 · continued" page, marked "Continued after this
   page". The sheet ends on a full line, and a break keeps at least 2 lines on each side. Nothing is cut.
7. **4-up with notes is portrait only** (owner, 2026-12-14): in landscape the notes column would hold about 28
   characters. A long note in 2-up landscape keeps its own continued page rather than spill into the next cell.
8. **The export's switch, "Include handout notes", starts on** for a deck with handout notes (owner, 2026-12-14).

## Where it lives

- `docs/src/components/studio/export/handout-layout.mjs`: the grid, line breaking and flow, pure and in points, so
  the PDF writer and the Print drawer's preview draw the same pages. Tests: `test/unit/tools/handout-layout.test.js`.
- The design prototype the layout reproduces: HTML printed by Chromium at Letter size, checked by an independent
  checker over two rounds (HIGH, its last points applied).

## Still to do

- 2-up and 4-up with notes, in their own PR after #4180.
- A CLI handout with notes: `followups.d/4180-p3-cli-notes-handout.md`.
