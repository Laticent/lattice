studio: +78
A new deck opens empty with the caret in Compose (#3782 A1, the owner's D1 answer): `newDeck` creates a blank deck,
switches a phone to its edit pane, and a one-shot effect places the caret once Compose reports the empty doc
(StudioIsland +64); `createDeck` takes `{ blank }` (studio-store +14). Nothing smaller does the job: the caret
has to wait for Compose, which may still be loading when the deck is made.
