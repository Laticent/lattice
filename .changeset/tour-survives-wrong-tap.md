---
---

A wrong tap no longer ends a tour or a lesson: it pauses with a Play button, and your deck stays as it was. The tour's
bar moves to the other edge of the screen when it would cover what the tour points at, and the first-run notes wait until the tour is over. Starting one on a slow connection says "Starting the tour…" at once, with a Stop button. Pause, Play and Stop are icon buttons in the Studio’s own style, in light and dark, and they stay in
place from line to line. Switch to another tab or app and the tour pauses; come back and it goes on by itself.
A press on Stop always counts, also when the phone leaves out its click. If a recording does not load, the tour says so, and Play tries again. It used to go silent without a word.
The tour's bar stands clear of the Studio's own buttons at every width. A webpage exported with the Guide is about 5 KB smaller, since it no longer carries that bar.

In the Vetrina library, `run()` takes `takeover.onStray: 'pause' | 'ignore' | 'end'`, default `'pause'`. Pass `'end'` for the old behavior, where
the first press ends the run and lands on the app; a caller that handles the `'takeover'` reason needs it. `awaitUser` gains
`from`, `target`, `hint`, `allow`, `alive` and `keep`, the context gains `handOver`, and the run handle gains `pause`,
`resume` and `paused`. Narrators can start part way into a line (`fromMs`), and Suono's `play` takes `offsetMs`. A narrator can
answer `canSpeak()`, so a tour that was hidden knows if it may go on with its voice,
and call `onUnheard()` when a recording did not load. `theme.keepClear` names controls of yours the bar should not cover. New `--vt-*` tokens style the font, the bar’s
edge and the buttons.
