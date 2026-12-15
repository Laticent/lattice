studio: +2225
Lente's Compose (the state machine note §3.4) resolves a view's derived addresses in approval v2's hash, and that hash's
module (`approve.ts`) also holds `lensMembers`, which the Studio's lens view reads at startup, so the resolver loads with
it: the Lente package chunk +1510 gzip bytes. The rest is the Studio shell's read-only preview of a view's file and the
frame it now shares with the chat's draft preview (StudioIsland +431), Fuoco's landing rule split out of the hub's
`update` (hub +191) and the deck outline's landing id (deck-outline +94), as CI measured them at e38d6feab against main.
Nothing was given back.
