studio: +18
home: +18

`single-slide-render.ts` now stamps `__latticeShownGen` on the live preview host: the render whose document the frame holds.
Two assignments, one at each frame write (#3644 E1, PR #3662). They let the startup probe (`docs/scripts/startup-probe.mjs`)
tell the newest render's slide from an older one still on screen, so the startup baseline cannot count a stale frame as
ready. Nothing else reads the field. There is nothing to give back: the stamp is the smallest form the check can take, and
the probe's oracle test fails without it (`test/integration/invariants/startup-probe.test.js`, "an older render still on
screen").
