studio: +16

The shelf's vault read (`hydrate`, lazy) must skip a deck staged for delete, or a read inside the Undo window lists the
deleted deck again (#4442, the studio-deleted.spec.ts flake). It learns the staged ids through `shelfInternals.stagedIds`
in the eager `studio-store`, the module that owns the staged list's storage key; reading the key from the lazy module
instead would copy that key into a second file. Measured by CI's `check-route-budget` on 37801f86.
