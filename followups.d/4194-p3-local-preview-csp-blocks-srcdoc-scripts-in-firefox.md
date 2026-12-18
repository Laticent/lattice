---
origin: 4194
priority: P3
recorded: 2026-12-14
area: website
severity: low
swimlane: engineering/gotchas/studio-playground.md
deferred: off-path — local test server only; production and the pages.dev preview are clean, and the e2e suite blocks service workers
source: https://github.com/Laticent/lattice/pull/4194
---
# Firefox blocks the preview frame's scripts on a return visit to the local build

why now   — found while capturing Firefox consoles for #4194; it breaks the local Studio preview whenever the service
            worker is on, which hides real console output during local debugging.
where     — `npm run preview:e2e` (http://localhost:4321/studio/), Firefox, a second visit on the same profile (the page
            is service-worker controlled, so `writeSrcdoc` detaches and re-inserts the preview frame).
done when — a controlled return visit to the local build in Firefox logs no "Content-Security-Policy: The page's
            settings blocked a script (script-src-elem)" line for `lattice-runtime.js` or `lattice-frame-agents.js`.
evidence  — measured in Firefox 159 (Playwright) and Firefox 162 (Marionette console listener):
            - The violated directive is the PARENT page's `script-src 'self' https://lattice.style … 'sha256-…'`,
              inherited by the `srcdoc` frame, not the frame's own nonce policy.
            - First visit: clean. Every controlled return visit: 2 blocks plus 2 "Loading failed for the <script>".
            - Same result with the frame's sheet and font gate moved back to <head>, and with the host source put back
              in the frame's `script-src`, so #4194 does not cause it.
            - lattice.style and the pages.dev preview, same sequence, three visits each: 0 blocks.
            - Likely: the re-inserted frame's inherited policy loses `'self'`, so only a host named outright matches.
              Production's policy names `https://lattice.style` and the preview's names `https://*.lattice-docs-5ji.pages.dev`;
              the local build's names neither localhost nor its port (docs/scripts/csp.mjs). Not yet confirmed in Gecko's source.
