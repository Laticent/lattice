studio: +210

The deck switcher shows every deck as "N pages or more" from a page count stored beside its title in the list-title
mirror, written when the open deck saves, kept when the vault hands a deck over at boot, and counted once for a deck
saved before this. The store carries the count (`withPages`, `deckMetaFor`, `heardEntry`), and the save reads it from
the hub's outline of the text it writes. Measured by `measure-route-base.sh` on main d14a10c and on this branch merged
with it: studio eagerJsGz +210 B (studio-store +182, StudioIsland +28), 25 B under the ceiling; the fingerprint
that makes the count exact (owner, event 91885979) is 26 of them, reusing the store's `fnv`. Given back first: the
save reads the hub the shell already passes it, in place of a ref the shell fed every render (StudioIsland +104 to +28).
Every other route +0.
