studio: +184

The deck switcher shows every deck as "N pages or more" from a page count stored beside its title in the list-title
mirror, written when the open deck saves, kept when the vault hands a deck over at boot, and counted once for a deck
saved before this. The store carries the count (`withPages`, `deckMetaFor`, `heardEntry`), and the save reads it from
the hub's outline of the text it writes. Measured by `measure-route-base.sh` on main 3968591 and on this branch merged
with it: studio eagerJsGz +184 B (studio-store +156, StudioIsland +28), 51 B under the ceiling. Given back first: the
save reads the hub the shell already passes it, in place of a ref the shell fed every render (StudioIsland +104 to +28).
Every other route +0.
