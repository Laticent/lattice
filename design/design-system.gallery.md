---
marp: true
palette: indaco
pagination: true
header: 'Lattice'
footer: 'Design system — function · form · substance · finish'
---

<!-- @meta{layout=title, header="", footer=""} -->



# Lattice Design System

`The component model · branch · claude/design-system-foundation-HJb5Z`

Function · Form · Substance · Finish. Authored in short names, organized in four layers.

---

<!-- @meta{layout=agenda} -->

## What this deck covers.

1. The four layers — Function · Form · Substance · Finish
2. The seven function families
3. Components stay short — why dotted names lost
4. Manifests as the single source of truth
5. Discovery via the scaffolder and VS Code snippets
6. What ships, what's deferred

---

<!-- @meta{layout=divider, header="", footer=""} -->



`Section 01`

## The four layers

---

<!-- @meta{layout=cards-grid, class=four} -->

## Each slide is a stack of four orthogonal decisions.

- Function.
  - What the slide does for the audience. Seven families: Anchor, Statement, Inventory, Comparison, Progression, Evidence, Imagery.
- Form.
  - The spatial composition that holds the content. Ten shapes: bookend, divider, canvas, grid, stack, ledger, panel, matrix, scatter, timeline, split.
- Substance.
  - What fills the form. Four sources: prose, structure, series, graph — the engine's only plugin point.
- Finish.
  - Palette tokens plus cross-cutting modifiers — dark, compact, mirror, accent, numbered, background flourishes.

---

<!-- @meta{layout=divider, header="", footer=""} -->



`Section 02`

## The seven functions

---

<!-- @meta{layout=list-tabular, class=compact} -->

## Pick by intent. Then by data shape.

1. Anchor
   - Orientation — title, divider, closing.
2. Statement
   - One claim — big-number, quote, split-panel.
3. Inventory
   - Parallel items — cards-grid, list-tabular.
4. Comparison
   - Contrast — compare-prose, verdict-grid.
5. Progression
   - Ordered movement — list-steps, roadmap.
6. Evidence
   - Data into picture — stats, kpi, quadrant, radar.
7. Imagery
   - Visual that carries meaning — image.

---

<!-- @meta{layout=divider, header="", footer=""} -->



`Section 03`

## Components stay short

---

<!-- @meta{layout=compare-prose, class=chosen} -->

## Why dotted names lost the rethink.

- Dotted (rejected).
  - `<!-- @meta{layout=inventory.grid.cards, class=compact} -->` spends 20 characters on the layout name. Authors learn ~70 path combinations instead of 35 names. Implementation surfaces leak into invocation — `evidence.canvas.chart.progress` for what used to be `progress`.
- Short (kept).
  - `<!-- @meta{layout=cards-grid, class=compact} -->` spends 10, and the name is what authors already know. Same pattern as shadcn, Chakra, Mantine, Lit, Slidev, Notion blocks. Discovery happens via tooling, not in the directive name.

---

<!-- @meta{layout=divider, header="", footer=""} -->



`Section 04`

## Manifests

---

<!-- @meta{layout=cards-stack} -->

## Each layout ships a manifest at `lib/components/<bucket>/<name>/<name>.manifest.json`.

- Single source of truth.
  - name, function, form, substance, purpose, variants, slots, skeleton. The pipeline is unchanged — manifests are metadata.
- Consumed everywhere.
  - Scaffolder reads `skeleton`. Snippets read `skeleton` + `name`. The catalog groups by `function`. Editor autocomplete reads `variants`. Docs link from `docs`.
- 80 components shipped.
  - Every component in the galleries has one; a validation gate keeps them well-formed.

---

<!-- @meta{layout=divider, header="", footer=""} -->



`Section 05`

## Discovery

---

<!-- @meta{layout=cards-stack, class=horizontal} -->

## Two paths from blank deck to a slide skeleton.

- CLI scaffolder
  - `npm run new:slide -- --list` prints the catalog grouped by function. `npm run new:slide -- cards-grid` emits the skeleton. Exit codes: 0 success, 1 unknown, 2 usage.
- VS Code snippets
  - Type `lattice-` in any .md file. Autocomplete shows all 80 components by name and description. Tab inserts the canonical skeleton. Generated from manifests; freshness enforced by `npm run snippets:check`.

---

<!-- @meta{layout=divider, header="", footer=""} -->



`Section 06`

## Status

---

<!-- @meta{layout=checklist} -->

## What ships on this branch.

- [x] Spec — `design/design-system.md` with the four-layer model and component contract.
- [x] Manifests — 80 components: 52 in `lib/components/<bucket>/<name>/<name>.manifest.json` and 28 chart kinds in `lib/plugins/chart-family/kinds/<name>/<name>.manifest.json`, schema validator, loader.
- [x] Scaffolder — `tools/new-slide.js` with `--list` and component-name modes.
- [x] VS Code snippets — `.vscode/lattice.code-snippets` generated and committed.
- [x] CLAUDE.md pointer — design-system.md at the top of "Read these first".
- [-] Templates.md reorganization by function family — deferred to a follow-up.
- [ ] Visual catalog page (`docs/catalog.html`) — deferred to a follow-up.

---

<!-- @meta{layout=closing, header="", footer=""} -->



## Authors keep their short names. Everyone else gets a map.

`design/design-system.md`
