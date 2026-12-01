---
---

The first slide change after the Studio opens is fast again: on desktop, pressing Next slide a moment after the Studio loads showed the next slide in about 177 ms (110–193 ms over five runs), and now does so in about 94 ms (94–110 ms).

The live preview's render loop waits a short window (120 ms) after a full rewrite of the preview frame, so a burst of heavy changes cannot strobe. That window used to start when the next change arrived, so a change made seconds after the startup's own full rewrite still waited all of it. It now runs from when the rewrite finished: a burst right after it still waits, a change after a pause paints on the next frame (`docs/src/lib/frame-scheduler.ts`, #3644).
