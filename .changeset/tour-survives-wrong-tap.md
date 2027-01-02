---
---

A wrong tap no longer ends a tour or a lesson: it pauses with a Continue button, and your deck stays as it was. The tour's
bar moves to the other edge of the screen when it would cover what the tour points at, and the first-run notes wait until the tour is over. Starting one on a slow connection says "Starting the tour…" at once, with a Stop button. Pause, Continue and Stop look like the Studio’s own buttons, in light and dark.

In the Vetrina library, `run()` takes `takeover.onStray: 'pause' | 'ignore' | 'end'`, default `'pause'`. Pass `'end'` for the old behavior, where
the first press ends the run and lands on the app; a caller that handles the `'takeover'` reason needs it. `awaitUser` gains
`from`, `target`, `hint`, `allow`, `alive` and `keep`, the context gains `handOver`, and the run handle gains `pause`,
`resume` and `paused`. Narrators can start part way into a line (`fromMs`), and Suono's `play` takes `offsetMs`. New `--vt-*` tokens style the font, the bar’s
edge and the buttons.
