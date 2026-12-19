---
status: shipped
summary: >
  The agenda's section rail has two forms, never both. By default a contents-style agenda lights one dot of each
  row's dotted rule, at that row's place along it. `with-rail` draws the full rail in a right-aligned column a gap
  left of the page number, or where the number would sit. `no-rail` draws neither. Page numbers stay on by default
  for a filled agenda; `no-pages` / `with-pages` are the agenda's own switch for them.
---

# The agenda's rail: a dot on the rule by default, the full rail on request

**Date:** 2026-12-19 · **Decided by:** the owner, through the command center (events 9f5877ec, 22e21509) and in this
session · **Code:** `lib/forms/tile/progress/progress.transform.js` (`agendaRailForm`, `withAgendaMarks`,
`withAgendaLegend`), `lib/components/inventory/agenda/agenda.styles.css`, `lib/forms/tile/progress/progress.css`,
`lib/core/agenda-autofill.js`, `lib/core/switches.mjs` · **Supersedes in part:** the agenda row of
`2026-11-06-section-rail-placement.md` § The policy

## What was wrong

The agenda legend sat right after each title (`Market position ━••`), so it zigzagged with title length, and the page
number floated alone at the far right. With page numbers off it still floated mid-row. The owner: "rails in agenda
slides look off".

## What we chose

| Form | When | What it draws |
|---|---|---|
| **The mark** (default) | The deck draws its rail, the agenda has one row per section, contents style | One dot of each row's dotted rule, in the rail's lit ink, at (k − ½)/n of the width. Same dot, same size, only darker. Read down the agenda it steps left to right. |
| **The legend** (`with-rail`) | Any deck with two or more sections, one row per section, any style | The rail as it looks in that section, in a right-aligned column a row-gap left of the page number; alone, it ends where the page number would. |
| Neither (`no-rail`) | Always | Nothing. |

Page numbers stay on by default on a filled agenda. `no-pages` drops them on one agenda; `with-pages` brings them back
over `agenda: no-pages`, or numbers an agenda the author wrote whose rows name the sections in order. The register
keeps stamping its own `agenda-pages` / `agenda-no-pages`, never the switch's words, for the reason
`2026-11-06-section-rail-placement.md` gives for `progress-track-on`.

## Why

- **Page number and rail answer different questions.** The number says where to find a section (the pre-read PDF);
  the rail teaches the footer marks. But the row number `02` and a full legend `•━•` both say "second of three", and
  the divider marker already teaches the marks, so a full legend on every agenda is a second teacher. Established
  contents-page practice is number, title, leader, page.
- **A dot on the rule costs nothing.** It adds no mark and no width; it reuses the rule the contents style already
  draws. The owner rejected a bold pill on the rule ("supposed to be subtle") and a full-width segment.
- **The legend is still there when wanted,** and now aligns: the rails form one column because every page number
  takes the widest one's width (`--ag-page-ch`, in `ch` of the label face, `--font-mono` by default).

## Mechanics worth knowing

- The transform writes the row's place as `--ag-at` on the `<li>`; the rule's `::after` paints one 12px band in
  `--_rail-on` under its dot mask. `round(down, …, 12px)` snaps the band to the dot tile, so exactly one dot lights. A
  renderer without `round()` draws no mark: a value with `var()` fails at computed time, so no fallback declaration
  can win, and none is written.
- `with-rail` beats the deck's `no-progress`, `silent` and `progress-track: off`, in every arm (the virtual filmstrip
  keeps the legend too), as `with-progress` brings the footer rail back.
- Both arms (HTML string, live DOM) write the same values; `progress-tile.test.js` holds them to it.
- Circles and checks draw no rule, so they get no mark; `with-rail` still gives them the legend.
- Lente answers "does this deck have sections" in well under a millisecond on an open doc (measured 0.25 ms to open
  and outline 20 slides, 6.2 ms for 1000); the render path does not need it, since the transform counts sections in
  the same pass.

## Not done

- No proportional marks (a section's share of the slides): equal steps, so the mark never reads as a duration.
- The Inspector does not yet say why an agenda shows or hides its rail (follow-up).
