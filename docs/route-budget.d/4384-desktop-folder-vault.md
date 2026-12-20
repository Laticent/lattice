studio: +357

Vault slice 10a (#4384): a deck whose file leaves the desktop Lattice folder keeps its history. The store's `awayDeck`,
`takeAwayDeck` and `purgeAwayDecks`, and the shell's handling of an away deck in the deck-list event, must run where a
deck delete runs today, in the eager Studio store and shell: without them a slow sync client would cost a deck its
checkpoints, chat and comments for good. The folder vault itself loads lazily, and only in the desktop app. Measured by
CI: studio eagerJsGz +357 B (studio-store +223, StudioIsland +135) at 20b9f55c against main at that time (+284 at
7ed7320b, +288 at b4353ad5: the same code, read against a moving main, since the shell chunk compresses with main's
own changes); every other route +0. Inside the #3581 plan's /studio/ allowance: 1,065 + 357 = 1,422 of 4,096 bytes.
