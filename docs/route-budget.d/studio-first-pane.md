studio: +650

The phone's first pane (#3933): the Studio decides an empty deck's pane before the first paint, remembers the pane a reload returns to, places the start grid from its remembered top, and makes a `?new=1` deck before its first render (`boot-pane.ts`, `newDeckFromQuery`, StudioShell). Measured by CI's docs-build on #3933 at 55a2be8f (StudioIsland +492, studio-store +101 gzip bytes), with headroom for the first-visit grid place added at cbf1a52 (a few dozen bytes).
