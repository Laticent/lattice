studio: +754

The Studio names every deck's exact page count, with no hedge (owner, 2026-12-22, events a4895bb3 and bad7dac7). The
store keeps each count a render measured under its text's fingerprint (`deckPages`, `slideRendered`, `deckRendered`), ships
the built-in decks' counts measured by the PDF render (builtin-pages.json), stores each deck's count with its list entry
(`withPages`, `deckMetaFor`, `heardEntry`), and the shell reads one count for the chip, the switcher row and the status
strip, recounting when a render measures a slide. Measured by CI's route budget against main d2bc551 at 776fe81: studio eagerJsGz +754 B (studio-store +614, page-runs +78,
StudioIsland +62, ThemePicker +1, panel-shells -1), the checker's fixes and the shell's `useDeckPages` hook included (a render Lente already counts writes nothing; the switcher row takes a later count). Given back
first: the chip's two labels became one, and the save reads the hub the shell already passes it. This
lands 0.5 KB past the route's ceiling: those bytes come from the owner's +2 KB held by #4403 (told the command
center); no ceiling is raised here. Every other route +0.
