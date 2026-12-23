studio: +176
playground: +6

The open deck's save hands the deck's index to a lazy deck facts store (deck-facts-store.ts), which keeps each deck's
layouts, classes, panes and images beside its page count; only the hand-off is eager (StudioIsland +137, lente-host +26
from the chunk split, studio-store +12, video-overlay +4, page-runs -3, measured by CI against main 14c39f5). The
playground's +6 is the same shared video-overlay chunk (+4) and its island's import of it (+2). The store and
lib/core/deck-facts.mjs load after the first save, never at first paint: 36.3 KB gzip of chunks the eager graph does
not already hold. No ceiling is raised.
