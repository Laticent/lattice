studio: +168

The open deck's save hands the deck's index to a lazy deck facts store (deck-facts-store.ts), which keeps each deck's
layouts, classes, panes and images beside its page count; only the hand-off is eager (StudioIsland +129, lente-host +26
from the chunk split, studio-store +12, video-overlay +4, page-runs -3, measured against main 81b7084). The store and
lib/core/deck-facts.mjs load after the first save, never at first paint: 36.3 KB gzip of chunks the eager graph does
not already hold. No ceiling is raised.
