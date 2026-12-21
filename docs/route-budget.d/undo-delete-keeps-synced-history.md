studio: +64

Undo of a deck delete brings the deck's vault files back from the Trash when another device's delete removed them while
the Undo was up (the #4203 review's P2), and the Studio's deferred switch after deleting the open deck now also checks
which deck the editor belongs to (a data-loss fix on main). The store's Undo (`restoreDeckDelete`) hands a vault deck to
the lazy shelf with one call; the restore, the write-back and the notice load lazily in deck-shelf-io. Measured by CI's
docs-build at d0905d8 against main: studio eagerJsGz +52 B (StudioIsland +29, studio-store +23), rounded up; every other
route +0. Inside the #3581 plan's /studio/ allowance: 1,065 + 64 = 1,129 of 4,096 bytes.
