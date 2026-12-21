---
"@laticent/lattice": patch
---

The Studio's slide list, lint, Coach and chat now read one cut of the deck, Lente's written slides, so they always number the same slides. Three shapes the chat's slide edits got wrong now work: a deck that starts with two `---` rules (the chat used to overwrite the first rule), a deck body that opens with a `---` (slide 1 used to include that rule), and a deck that opens with a link definition (the chat now numbers it as slide 1, as the slide list does). A replaced slide also keeps the blank lines and final newline around it.
