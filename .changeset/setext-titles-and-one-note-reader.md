---
"@laticent/lattice": patch
---

A setext heading (a line of text over `===` or `---`) now counts as a slide's title, as the engine already renders it: the Lente outline, the Studio's rail and lenses, `lattice facts` and the `title-missing` lint all read it. A `---` under a blank line is still a slide break, never a title. Slide notes (`@note`, `@say`, `@alt`, `@handout`) now have one reader, `lib/core/slide-notes.mjs` `slideNotes`, which the Studio's notes panel, Present, narration, the agent, library refs and Lente's deck facts share. Rendered decks, note text and facts output do not change.
