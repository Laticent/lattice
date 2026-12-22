studio: +214

The deck switcher shows every deck as "N pages or more" from a page count stored beside its title in the list-title
mirror, written when the open deck saves, kept when the vault hands a deck over at boot, and counted once for a deck
saved before this. The store carries the count (`withPages`, `deckMetaFor`, `heardEntry`), and the shell hands the open
deck's count to the save. Measured by `measure-route-base.sh` on the merge base d28a1be and on this branch at e521d8e:
studio eagerJsGz +214 B (studio-store +161, StudioIsland +53). Every other route +0.
