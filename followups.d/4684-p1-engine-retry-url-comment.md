---
origin: 4684
priority: P1
recorded: 2026-12-28
area: website
severity: low
deferred: off-path — product code in docs/src/lib/load-engine.ts; #4684 changes only a test
swimlane: engineering/decisions/2026-10-14-engine-spine.md
source: https://github.com/Laticent/feybon/pull/4684
---

# load-engine's `?retry=N` comment claims a failed import is cached; Playwright 1.65's browsers fetch it again

```text
  P1 · [no ticket] re-measure whether a failed engine import is cached, then fix the comment
       why now   — load-engine.ts says a failed import() is cached for the page's life on Chromium,
                   WebKit and Gecko, so Retry must ask for `engine.js?retry=N`. On #4684 a build
                   with that URL removed (Retry re-imports the same URL) still passed all three
                   preview-engine-load-failure tests on gecko, desktop and webkit-phone: those
                   builds fetch a failed entry again. The URL may still matter on real Safari or
                   older builds; nobody has measured that.
       what      — measure on a real iPhone and in current Chrome, Firefox and Safari; keep the
                   `?retry=N` URL if any of them caches the failure, and correct the comment to
                   name which builds do.
       done when — the comment names the builds that cache a failed import, from a measurement.
       evidence  — the probe's output per browser.
       verify    — read the comment against the probe.
```
