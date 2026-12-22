studio: +186

The deck switcher shows every deck as "N pages or more" from a page count stored beside its title in the list-title
mirror, written when the open deck saves and once for a deck saved before this. The store carries the count
(`withPages`, `deckMetaFor`), the shell hands the open deck's count to the save, and `deckChipLabels` returns it. Measured
by `measure-route-base.sh` on the merge base d28a1be and on this branch: studio eagerJsGz +186 B (studio-store +131,
StudioIsland +51, page-runs +4); engineJsGz moved +9 B on every route with no engine file changed. Every other route +0.
