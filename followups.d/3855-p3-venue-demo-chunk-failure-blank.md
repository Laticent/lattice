---
origin: 3855
priority: P3
recorded: 2026-12-06
area: website
severity: low
swimlane: engineering/decisions/2026-12-05-home-bake.md §3
deferred: off-path — a reader-facing fallback on the home page's live demos; the home-bake fix PR touches only the bake script and its local server
source: home-bake flake fix, forcing the venue chunk to fail (2026-12-06)
---

# The home page's venue demo goes blank when its code chunk does not load

why now   — `LiveDemos.tsx` loads `VenueDemo` (and `CloseScreens`) with `React.lazy` under a `Suspense` with no error
            boundary. When the chunk request fails (offline, a stale deploy after a release), the import rejects, the
            island throws, and the demo's space empties: no placeholder, no message, no retry. Measured by aborting the
            `/_astro/VenueDemo.*.js` request in headless Chrome: nothing on the page reads `aria-busy` afterwards, and the
            page logs "Failed to fetch dynamically imported module".
where     — `docs/src/components/landing/LiveDemos.tsx` `Deferred` / `VenueDemoLive` / `CloseScreensLive`.
done when — A failed chunk keeps the sized placeholder and says the demo did not load, with a Retry that imports again
            (a rejected `import()` is cached by the browser, so the retry asks for a new URL, as `load-engine.ts` does).
evidence  — abort the chunk request with Playwright `page.route('**/VenueDemo*.js', r => r.abort())` and load `/`.
verify    — Playwright on `/` with the chunk aborted, then allowed on Retry: the placeholder holds its space, the message
            shows, Retry draws the demo. Screenshots at 1440, 820 and 390 px.
