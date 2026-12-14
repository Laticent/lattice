---
origin: 4157
priority: P3
recorded: 2026-12-13
area: engine
severity: low
swimlane: lattice.js closeChrome
deferred: off-path — `lattice video` is a different command from the `.html` export this PR fixes, and moving closeChrome into a shared module needs its own frozen-Chrome repro on the video encoder
source: https://github.com/Laticent/lattice/pull/4157
---
# `lattice video` closes its Chrome with a bare `browser.close()`

why now   — the export path now closes every Chrome through `closeChrome` (lattice.js): a 15 s guarded close,
            then a SIGKILL of the process group. `lib/export/video.mjs` (the `finally` near line 668) still calls
            `await browser.close()`, which on a frozen Chrome waits Puppeteer's 180 s protocol timeout, and its
            renderers can keep the process alive after that. `lib/core/code-sandbox.js` launches Chrome too; where
            it closes is not traced.
how       — move `closeChrome` into a shared CommonJS module beside `lib/engine/render-guard.js`, use it from
            lattice.js and video.mjs, and trace the code sandbox's close.
done when — freezing the video Chrome's process group (SIGSTOP) mid-encode ends `lattice video` within the watchdog
            plus 15 s, with no Chrome left running.
