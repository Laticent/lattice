studio: +220
playground: +220
home: +190
components: +190
getting-started: +190

Three ready signals the e2e suite waits on instead of pressing until something lands (#4115, the F3-F9 flaky-test
sweep's S2). Most of it is `ui/sheet.tsx` (the overlay chunk on every route): an open sheet now marks itself
`data-settled` once its slide-in has finished, through one MutationObserver and `getAnimations()`. The rest is
`chart-interact.js` marking its stage `data-chart-detail="ready"` (the frame-scheduler chunk). Nothing a person sees
changes.
