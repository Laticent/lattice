---
"@laticent/lattice": patch
---

A setext heading (a line of text over `===` or `---`) now counts as a slide's title, as the engine already renders it: the Lente outline, the Studio's rail and lenses, `lattice facts` and the `title-missing` lint all read it. A `---` under a blank line is still a slide break, never a title, and a line inside a quote, a list or an HTML block is never one either. Slide notes (`@note`, `@say`, `@alt`, `@handout`) now have one reader, `lib/core/slide-notes.mjs` `slideNotes`, which the Studio's notes panel, Present, narration, the agent, library refs and Lente's deck facts share. Rendered decks and note text do not change. `lattice facts` no longer counts a note shown inside indented code, which the engine reads as content.
