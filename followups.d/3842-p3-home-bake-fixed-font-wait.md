---
origin: 3842
priority: P3
recorded: 2026-12-06
area: website
severity: low
swimlane: engineering/decisions/2026-11-06-flaky-tests.md §What a flaky test is (F2)
deferred: off-path — the fix needs a signal from `lib/runtime/index.js`, which changes exported bytes and needs the owner's sign-off; the home-bake fix PR touches only the docs scripts
source: home-bake flake fix (#3847's studio-smoke red, #3817 and #3848's preview red), 2026-12-06
---

# The home bake still sleeps 1.5 s for the watcher's font re-measure

why now   — After every frame's `fonts.ready`, `docs/scripts/bake-home-slides.mjs` waits a fixed 1500 ms "for the watcher's
            re-measure after them" before it reads the alarms and keeps the documents. That is an F2 fixed sleep: on a
            slow runner the re-measure can land after it, and the bake keeps a slide measured on fallback metrics.
where     — `docs/scripts/bake-home-slides.mjs` `captureLive` (the `setTimeout(r, 1500)` after `fonts.ready`);
            `lib/runtime/index.js` the font-settle re-measure (`settleDocumentFonts(2000).then(() => { invalidate(); sweep(); … })`).
done when — The runtime stamps the document when its font-settle sweep has run (an attribute, as `data-lattice-runtime`
            does for boot), and the bake waits on that stamp in every frame instead of the sleep.
evidence  — `grep -n 'setTimeout(r, 1500)' docs/scripts/bake-home-slides.mjs`; the runtime sets no attribute after that
            sweep (`grep -n "setAttribute('data-lattice" lib/runtime/index.js`).
verify    — The bake run with one frame's fonts held back by request interception: the old bake keeps the slide before
            the re-measure, the new one waits for it. Dark and light renders of a demo deck to the owner first, since the
            stamp changes exported bytes.
