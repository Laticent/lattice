---
---

In Studio, "jump to bottom" in Source or Compose no longer flicks the preview back a slide or two on its way to the last slide. A long deck opened moments earlier could show the preview go to slide 10, back to 8, then on to the last slide.

The cause: on a lazily measured editor, a jump re-aims once it lands, sometimes back up past slides it already crossed, and each slide on the way was read as the reader's. `watchReaderScroll` (`docs/src/lib/reader-intent.ts`) now holds reads for the jump's whole flight, while the pane carries `JUMP_ATTR` (`docs/src/lib/quick-scroll.ts`), and reads once where it lands. `followReader` (`docs/src/lib/reading-follow.ts`) takes that landing whichever way the last re-aim moved.
