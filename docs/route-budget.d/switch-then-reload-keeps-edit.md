studio: +84

The switch-then-reload fix (#4230): when the boot cache moves to another deck, the store hands the deck it left to the
shelf, which keeps its copy if a save of it is still in flight (studio-store `writeBootCache`), and hands over the deck the cache now names with its text, so this tab's own copy of it takes that text or goes (+84 together). The rest of the fix
loads lazily with the shelf (deck-shelf-io.ts); it was 235 bytes in the eager store before it moved. Measured by CI's
docs-build on #4230 at 79979d5.
