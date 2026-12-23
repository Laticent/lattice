studio: +140

The open deck's save hands the deck's index to a lazy deck facts store (deck-facts-store.ts), which keeps each deck's
layouts, classes, panes and images beside its page count. Only the hand-off is eager: StudioIsland +99 (the save hook's
import and the deck's plugin admission the store reads), studio-store +18, lente-host +16 (the store installs deck-facts'
readers into it), deck-lint +3, page-runs -3, measured against the fork point 81b7084 (+133; +140 on this branch merged
with main 14c39f5). The store chunk loads after the first save, never at
first paint, and brings lib/core/deck-facts.mjs from the engine build (esm/deck-facts.js, about 29 KB gzip, plus a 35 KB
chunk shared with esm/lint.js). No ceiling is raised.
