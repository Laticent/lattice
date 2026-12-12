studio: +50
playground: +50
home: +50
components: +50
getting-started: +50

`Tip` (`docs/src/components/ui/tooltip.tsx`), on every route that loads it: a press on a tooltip's trigger
now closes the hint with no fade, so a fading hint can no longer stay the topmost Radix layer over the
sheet its trigger opened and take that sheet's first Escape (Version history on the iPad Simulator,
#4079). The 50 gzip bytes are the whole fix: one state, capture pointerdown and click handlers, its reset on the next
open, and the `data-[state=closed]:animate-none!` class; each is needed for the fix.
