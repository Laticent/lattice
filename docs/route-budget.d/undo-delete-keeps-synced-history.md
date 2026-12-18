studio: +32

Undo of a deck delete brings the deck's vault files back from the Trash when another device's delete removed them while
the Undo was up (the #4203 review's P2). The store's Undo (`restoreDeckDelete`) hands a vault deck to the lazy shelf with
one call; everything else (the restore, the write-back when the Trash no longer holds the files, the notice) loads lazily
in deck-shelf-io. Measured locally: studio eagerJsGz +23 B, all studio-store, against main at 5c6dcc8
(`measure-route-base.sh`, the script CI runs), rounded up for CI's own measure; every other route +0. Inside the #3581
plan's /studio/ allowance: 1,065 + 32 = 1,097 of 4,096 bytes.
