---
"@laticent/lattice": minor
---

A slide can now name its layout with one word: `<!-- @meta{title} -->` is short for `<!-- @meta{layout=title} -->`, and `<!-- @meta{title, class=dark} -->` for `<!-- @meta{layout=title, class=dark} -->`.

- In a slide record, a bare word that names a registered layout is the slide's layout. Every other bare word keeps its meaning (`build`, `hide`, `carry`, `stress-slide`), and a `name=value` item is always a field, never the layout: `title="Q3"` names the `title` field, not the `title` layout. The long form reads as before, and both render byte for byte the same slide.
- A record that names its layout twice (`@meta{title, closing}`, or `@meta{title, layout=closing}`) is a lint error, `meta-record` with `meta-layout-twice`; the last one still wins, as for any repeated field.
- Every Lattice writer now emits the short form: the Studio's "This slide" drawer, its layout completion and chat figures, `lattice lint --fix`, `lattice migrate meta`, the fit-grace rewrite, the component skeletons, the agent kits, the skills and the docs.
- Layout names and record field names stay disjoint from now on: the build fails when a new layout shares a field's name, or the reverse. Eight front-matter keys predate the rule (`agenda`, `closing`, `code`, `glossary`, `image`, `math`, `title`, `video`); as a bare word on a slide, the layout wins.
- LFM 1.0 §2.3 states the rule, with the shared case `spec/conformance/lfm/layout-shorthand.json`.
