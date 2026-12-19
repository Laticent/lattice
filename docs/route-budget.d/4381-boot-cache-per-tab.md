studio: +656

Each Studio tab now caches its own open deck's text in sessionStorage, so a reload of a tab whose deck
is not the last used paints its own text and ratio at once and replays a save the reload cut off
(followups.d/4344-p1, now deleted). The bytes are the slot's read, write and clear in the eager
studio-store, the `storage` listener that copies a big deck when another tab switches, the size
split that keeps a big deck's save at one storage write, and the hide-time write that keeps a frozen tab's
edit for a deck of any size. htmlRaw grows 495 bytes: the pre-paint
read takes the tab's slot first, checked against the deck index. CI's docs-build measures +656 against
current main (`_astro/studio-store` alone); the gate's own `--measure` against this branch's base
(`8f33ba57`) gave +459 before the quality-gate split of `writeBootCache` into helpers (+529) and the hide-time
write (+656). No other route moves.
