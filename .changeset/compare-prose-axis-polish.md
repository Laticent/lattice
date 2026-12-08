---
"@laticent/lattice": minor
---

**`compare-prose axis` cards line up and fit at every venue.** Each card is a numeral, a title and a body, and the two cards share those three rows, so the numerals, the titles and the first body line sit at the same height whatever either card holds. The numeral steps down a size (`--fs-h2`), the lede and the card pair span the full width instead of a 72cqi column, and the spacing tightens as a venue raises the type, so a 16:9 slide that clipped at conference and hall now fits.

The variant's slots are now a lede above and two cards, with no paragraph below. A new lint rule, `axis-budget`, warns when an `axis` slide carries a paragraph under its cards, a lede over 24 words, a card title over 4 words or a card body over 24 words. On a 16:9 deck at `hall` it also warns past what fits there: an 18-word body under a lede of 16 words or fewer, 12 under a longer one. Every shipped deck that uses `axis` was trimmed to fit, from laptop to hall.

A bold word in a split cover's lede or subtitle now keeps the cover's ink. It used to print in the dark heading color, which all but vanished on the accent flood (any split layout, on square, portrait and story decks).
