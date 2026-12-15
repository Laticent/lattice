studio: +1851
Lente's Compose (the state machine note §3.4) resolves a view's derived addresses in approval v2's hash, and that hash's
module (`approve.ts`) also holds `lensMembers`, which the Studio's lens view reads at startup, so the resolver loads with
it: the Lente package chunk +1494 gzip bytes. The rest is the Studio shell's read-only preview of a view's file
(StudioIsland +176), the deck outline's landing id (deck-outline +94) and Fuoco's landing rule (hub +88), as CI measured
them at 4e2696395 against main. Nothing was given back.
