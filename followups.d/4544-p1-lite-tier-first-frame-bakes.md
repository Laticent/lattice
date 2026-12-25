---
origin: 4544
priority: P1
recorded: 2026-12-25
area: website
severity: low
swimlane: engineering/decisions/2026-12-21-finish-banding.md §9
deferred: off-path — the device tier's first frame, not the saved slide this PR fixes
source: https://github.com/Laticent/lattice/pull/4544
---

# A lite device's first preview frame can still bake its finish glow

why now   — The lite tier forbids the glow bake (`data-lattice-live-media="still"`, docs/src/lib/live-media-attr.ts), and the e2e suite pins every context to lite (docs/playwright.config.ts `storagePin()`). Yet in Studio E2E nightly 51780046921 (shard 6, `studio-saved-slide.spec.ts:34` on webkit-tablet) the live frame carried `data-glow-baked` with `data-lattice-live-media=""` while the page root already read `data-device-tier: lite`. The first frame is written before the tier is applied: the pre-paint script reads only the saved `lattice-device-tier`, not the `-override` pin (docs/src/pages/studio.astro, about line 630). So a real lite device may bake on its first visit. Found by the checker's review of #4544, from the trace; not reproduced on a device.
where     — docs/src/pages/studio.astro (the pre-paint tier read); docs/src/lib/live-media-attr.ts; lib/runtime/glow-first-paint.mjs `glowBakeAllowed`.
done when — the first frame's live-media attribute follows the tier the page will use, override included, and an e2e on a lite-pinned context sees no `data-glow-baked` on the first frame (failing before the fix).
evidence  — the shard-6 trace of run 51780046921; the same e2e before and after.
verify    — `npx playwright test` the new spec on desktop and webkit-tablet.
