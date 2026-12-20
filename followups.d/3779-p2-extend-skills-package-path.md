---
origin: 3779
priority: P2
recorded: 2026-12-05
area: docs
severity: medium
deferred: large — each of the five skills needs a worked package build and an import check in the Studio; its own PR
swimlane: engineering/decisions/2026-12-02-design-kit.md
source: https://github.com/Laticent/lattice/pull/3779
---

# The five extending skills need a path that builds a portable package

```text
  P2 · [no ticket] teach component, chart-component, component-showcase, theme and finish to end in a package
       why now   — The owner (2026-12-03): these five ship in the `lattice` plugin too, and a
                   person using them outside this repository must be able to build a theme or a
                   component and bring it into Lattice. Today they assume the repo (lib/components/,
                   palettes/) and stop at a file in the tree.
       where     — design/skills/{component,chart-component,component-showcase,theme,finish}.md;
                   the package format in engineering/decisions/2026-09-23-portable-packages.md
       done when — each skill ends with the steps that build a portable package outside the repo,
                   and one theme built that way imports in the Studio Library and with
                   `lattice packages add`
       also      — the same pass fixes two things the #3779 publish review found in the lattice
                   plugin (both already true of Laticent/kits ai/): lattice-decks'
                   references/pick-a-layout.md cites ../authoring/rules.md, which is not inside
                   the plugin; and the deck skills name each other `deck`, `theme`, and cite
                   design/skills/*.md, where the plugin names them lattice-deck, lattice-theme
       evidence  — a Studio Library import screenshot; `lattice packages check <file>.zip` output
       verify    — tier 1 checker, because the skills are also the Studio chat's guides
```
