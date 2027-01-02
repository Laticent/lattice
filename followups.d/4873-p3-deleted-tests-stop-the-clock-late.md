---
origin: 4873
priority: P3
recorded: 2026-12-31
area: website
severity: low
swimlane: engineering/decisions/2026-11-06-flaky-tests.md
deferred: off-path — another spec, green 50 of 50 under load on main; moving its clock call changes how nine tests wait, so it needs its own pass
source: https://github.com/Laticent/feybon/pull/4873
---
# The Deleted tests make their first clock call after the page has loaded

why now   — `stopClock` in studio-deleted.spec.ts installs Playwright's clock mid-test. That call can miss a frame that is
            loading, and the next clock step then throws "Cannot read properties of undefined (reading 'controller')"
            (engineering/testing.md, "a first clock call after load"). Not seen in this spec yet.
where     — docs/e2e/studio-deleted.spec.ts, `stopClock` and its callers
done when — the clock is installed before the first page loads, and every test that stops it steps it forward in small,
            counted steps (well under the 7 s Undo window) until Deleted has drawn its rows.
evidence  — with only the install moved, 29 of 50 desktop runs failed under load on #4873: Deleted never drew its rows while the
            clock stood still. Likely the app's own timers, which a late install leaves real; not traced.
verify    — "a deck in Deleted at once", 5 times each at 4 workers plus 4 CPU burners, on desktop, webkit-phone and gecko
