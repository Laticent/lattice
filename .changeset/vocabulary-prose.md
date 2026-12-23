---
"@laticent/lattice": patch
---

The docs, the docs site, lint messages and agent files now use one vocabulary: a slide is four decisions, Purpose · Layout · Content · Theme. A layout is the per-slide pick, a theme is the whole look, a palette is the colors and a finish is the background treatment.

- **Words you will see.** Text that said "component" for a layout now says "layout", text that said "theme" for the colors now says "palette", and text that said "preset" for the deck look now says "theme". The site's concept map, its diagrams and the glossary teach the four decisions.
- **Generated docs.** Each layout's reference page heads its links "Related layouts", and the base reference names the first word of a slide's class a "layout".
- **The Marp bundle's README** heads its picking guide "Pick the right layout".
- **Lint.** A pane inside a host layout reports "is a host layout that holds panes".
- **The Studio Library and imports.** A saved palette shows as a palette: its badge, its card line, the Library's
  "Palettes" filter and the count at the foot of the list. An import says what it added as "palette(s)" and
  "layout(s)", and so do the README files inside an asset bundle and a workspace backup. Accent help text names the
  palette accent.
