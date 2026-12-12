studio: +45
playground: +45
home: +45
components: +45
getting-started: +45

`Tip` (`docs/src/components/ui/tooltip.tsx`), on every route that loads it: a press on a tooltip's trigger
now closes the hint with no fade, so a fading hint can no longer stay the topmost Radix layer over the
sheet its trigger opened and take that sheet's first Escape (Version history on the iPad Simulator,
#4079). The 45 gzip bytes are the whole fix: one state, a capture click handler, its reset on the next
open, and the `data-[state=closed]:animate-none!` class. A narrower version found nothing to give back.
