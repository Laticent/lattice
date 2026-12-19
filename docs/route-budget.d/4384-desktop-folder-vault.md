studio: +288

Vault slice 10a (#4384): a deck whose file leaves the desktop Lattice folder keeps its history. The store's `awayDeck`,
`takeAwayDeck` and `purgeAwayDecks`, and the shell's handling of an away deck in the deck-list event, must run where a
deck delete runs today, in the eager Studio store and shell: without them a slow sync client would cost a deck its
checkpoints, chat and comments for good. The folder vault itself loads lazily, and only in the desktop app. Measured by
CI: studio eagerJsGz +288 B (studio-store +223, StudioIsland +65) at b4353ad5 against main at that time (+284 at
7ed7320b; the figure moves a few bytes as main moves); every other route +0. Inside the #3581 plan's /studio/
allowance: 1,065 + 288 = 1,353 of 4,096 bytes.
