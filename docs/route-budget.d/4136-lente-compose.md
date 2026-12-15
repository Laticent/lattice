studio: +2350
Lente's Compose (the state machine note §3.4) resolves a view's derived addresses in approval v2's hash, and that hash's
module (`approve.ts`) also holds `lensMembers`, which the Studio's lens view reads at startup, so the resolver loads with
it: the Lente package chunk +1585 gzip bytes, 75 of them the review fix that binds what reaches a composed slide
(`composedBound`). The rest is the Studio shell's read-only preview of a view's file and the frame it now shares with the
chat's draft preview (StudioIsland +445), Fuoco's landing rule split out of the hub's `update` (hub +191) and the deck
outline's landing id (deck-outline +89): +2309 as CI measured them at caa9b3d7a against main. The line declares 41 bytes
more than that, because these shares moved by up to 30 bytes between measurements as main moved under them. Nothing was
given back.
