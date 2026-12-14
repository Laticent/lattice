studio: +243

S6c, the sync recovery point (#4203): the Studio shell hears the deck-list event, so a deck sync brings or another
device deletes shows in an open Studio with no reload, and the open-deck delete now shows the next deck's own text
(StudioIsland +206); the store's delete takes `files: false` for a deck sync already removed (studio-store +37).
Everything else S6c adds loads lazily (the shelf, the engine, the presence module). Inside the #3581 plan's /studio/
allowance: 795 + 243 = 1,038 of 4,096 bytes. Measured by CI's docs-build on #4203 at 77b31f3.
