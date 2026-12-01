playground: +298
components: +298

PR 3645 moves the two search helpers the Studio's settings search shares with the slide gallery
(americanize, withinDistance) and the stemmer into a small shared chunk, so the Studio's boot graph
no longer carries the gallery's search: Studio eager JS -2.6 KB. Playground and components load both
halves, and the split costs them 298 B of chunk overhead each (measured against 231c668). The owner
allowed it as this plan's byte allowance (2026-11-29, relayed by the command center: "Allow it").
