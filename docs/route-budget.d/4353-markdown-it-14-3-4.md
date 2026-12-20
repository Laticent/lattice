studio: +525
playground: +525

markdown-it 14.3.4 (#4353): markdown-it's own new safety limits (a document-wide table cell budget and a reference
budget) grow its chunk +161 B, and the deck model's port of them, rule for rule, grows the slide-boundaries chunk
+298 B, and the helpers that keep its functions simple +44 B. The raise round's walk counter (`deckModelStats.cellVisits`, #34's counted test for the linear parse) adds 22 B more: CI measured studio and playground eagerJsGz +525 B each at 1025bf59 (slide-boundaries +364, markdown-it +161); every other route +0 eager.
