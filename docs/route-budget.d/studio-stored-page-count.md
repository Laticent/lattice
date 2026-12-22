studio: +646

The Studio names every deck's exact page count, with no hedge (owner, 2026-12-22, events a4895bb3 and bad7dac7). The
store keeps each count a render measured under its text's fingerprint (`deckPages`, `slideRendered`, `deckRendered`), ships
the built-in decks' counts measured by the PDF render (builtin-pages.json), stores each deck's count with its list entry
(`withPages`, `deckMetaFor`, `heardEntry`), and the shell reads one count for the chip, the switcher row and the status
strip, recounting when a render measures a slide. Measured by `measure-route-base.sh` on main 56a3b1a and on this
branch (0 commits behind main): studio eagerJsGz +646 B (studio-store +507, StudioIsland +227, page-runs -89). Given back
first: the chip's two labels became one (page-runs -89), and the save reads the hub the shell already passes it. This
lands about 410 B past the route's ceiling: those bytes come from the owner's +2 KB held by #4403 (told the command
center); no ceiling is raised here. Every other route +0.
