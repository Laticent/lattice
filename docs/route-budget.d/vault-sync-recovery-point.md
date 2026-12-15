studio: +270

S6c, the sync recovery point (#4203): the Studio shell hears the deck-list event, so a deck sync brings or another
device deletes shows in an open Studio with no reload, and a deck deleted while open moves to the next deck's own text;
the store's delete takes `files: false` for a deck sync already removed. Everything else S6c adds loads lazily (the
shelf, the engine, the presence module). Measured locally: studio eagerJsGz +270 B at 7468ff5b8 against main at 5eab79e09
(`measure-route-base.sh`, the script CI runs); every other route +0 (the +10 B engineJsGz on every route is the
playground-asset noise, followups.d/2718). Inside the #3581 plan's /studio/ allowance: 795 + 270 = 1,065 of 4,096 bytes.
