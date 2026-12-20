studio: +1180
playground: +30

Each Studio tab now caches its own open deck's text in sessionStorage, so a reload of a tab whose deck
is not the last used paints its own text and ratio at once and replays a save the reload cut off
(followups.d/4344-p1, now deleted). The bytes are the slot's read, write and clear in the eager
studio-store, the `storage` listener that copies a big deck when another tab switches, the size
split that keeps a big deck's save at one storage write, and the hide-time write that keeps a frozen tab's
edit for a deck of any size. htmlRaw grows 495 bytes: the pre-paint
read takes the tab's slot first, checked against the deck index. The gate measures +691 against
main at ae1e17d's merge base (`_astro/studio-store` alone, measure-route-base.sh, 2026-12-20); it read +656
and then +684 on earlier mains; the gate's own `--measure` against this branch's base
(`8f33ba57`) gave +459 before the quality-gate split of `writeBootCache` into helpers (+529) and the hide-time
write (+656). No other route moves.

The deck-in-the-address change (2026-12-20, `2026-12-20-studio-deck-in-the-url.md`) adds the address read and write, the
boot order, the `popstate` re-assert and the size field in the list-title mirror to the eager studio-store, and imports
`slide-size` there (its own chunk now, out of `venue`). CI's docs-build measured studio **+1136** on `8307ef8`
(`_astro/studio-store` +986, `slide-size` +347, `venue` -252, the rest small) and playground **+16**
(`PlaygroundIsland`). The quality-gate refactor after it moved code without adding a feature. Declared: +1180 and +30,
the measured figures plus headroom for the CI-only drift `engineering/gotchas/ci.md` records (a local build against a
newer main read studio +442 on `8f7c279`, with `studio-store` +983, which agrees with CI's).

