studio: +8

The Studio shell passes Compose a side-effect-free read of the slide it is on (`focusSlide={composeFocusSlide}`,
one `useCallback` around `hub.get().unitIndex`). Compose holds that slide in place through a width change
(lib/width-anchor.ts, which loads with Compose's own chunk, not the shell). The only other read, `focusAtMount`,
writes the shell's caret-chunk ref, so reusing it on every scroll was the checker's nit on #4305. Measured by the
gate on this branch against main 27021f0: `_astro/StudioIsland` +8 gzip bytes.
