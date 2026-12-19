---
"@laticent/lattice": patch
---

A hidden divider now opens no section in the Lente outline, the Studio's outline and `lattice facts`' `sections`, matching the engine, the agenda, the lint, Present's rail and the numbered dividers: the audience's view decides. Its slides belong to the section before. The Studio still shows the author the hidden divider, eye-off. The one section rule, `lib/core/section-boundary.mjs` `opensSection`, now takes the slide's hide fact. Rendered decks do not change. A lens that selects by section (`select: { sections: [...] }`) on a deck with a hidden divider now resolves to the sections the audience sees: the hidden divider's slides belong to the section before, a lens naming the hidden divider's title is empty, and such a lens's approval reads as changed until it is approved again.
