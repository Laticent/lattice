studio: +459

Each Studio tab now caches its own open deck's text in sessionStorage, so a reload of a tab whose deck
is not the last used paints its own text and ratio at once and replays a save the reload cut off
(followups.d/4344-p1, now deleted). The bytes are the slot's read, write and clear in the eager
studio-store, the `storage` listener that copies a big deck when another tab switches, and the size
split that keeps a big deck's save at one storage write. htmlRaw grows 495 bytes: the pre-paint
read takes the tab's slot first, checked against the deck index. Measured with the gate's own
`--measure` on a full build of this branch against its base (`8f33ba57`); no other route moves.
