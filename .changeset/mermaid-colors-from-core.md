---
"@laticent/lattice": major
---

Mermaid diagrams now draw from the theme's core colors, and a theme declares no Mermaid color.

- **Breaking for a theme outside the repo:** the 17 theme tokens `--diagram-stroke`, `--diagram-line`, `--diagram-accent-warm`, `--diagram-active`, `--diagram-done`, `--diagram-critical` (each with its `-mark`), `--diagram-today`, `--diagram-note` and the six `--c-container` … `--c-on-subcontainer` tokens are gone. The Mermaid plugin declares `--mermaid-*` aliases of core roles instead (`lib/plugins/mermaid/mermaid.global.css`). A theme that wants to tune its diagrams declares a `--mermaid-*` token; nothing else changes for it. `--diagram-accent-warm` had no reader and is dropped. `spec/THEME-1.0.md` §4.1 no longer requires any of them, and the Studio's generated themes no longer carry them.
- **What a diagram looks like now:** box outlines are the theme's `--muted-mark` (before: a hand-picked brand stroke, green in carbone, rose in magnolia), lines are `--text-heading`, grouping boxes are a 5% wash of the heading ink over what is under them (so a nested box always steps one further from the page, in every theme), edged in `--muted-mark` and, one level in, `--text-secondary`; a kanban ticket is a page-colored card (`--mermaid-ticket`); gantt states are the theme's status solids (`--warn-mark`, `--mute-mark`, `--fail-mark`) with `--on-mark` text (a critical bar's label was the pale-bar ink before), the today line `--warn`, and sequence notes `--bg-alt`.
- **Mind map branch lines** are each category's edge color, `--cat-N-mark`, instead of a lightness-only mix of its fill. Flowchart nodes fill with the theme's `--accent-soft` instead of a 14% accent mix, and in the hand-drawn look their hatch lines are a 30% see-through wash of `--accent`, and the parse-error box is a `--fail-bg` wash over `--bg-alt`.
- The native flowchart and state chart outline with `--muted-mark` and draw lines in `--text-heading`. Print mode re-points every `--mermaid-*` alias to the gray print band (`--print-mermaid-*`).

Design: `engineering/decisions/2026-11-27-token-system-1-0.md` §9.11.
