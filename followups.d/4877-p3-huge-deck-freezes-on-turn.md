---
origin: 4877
priority: P3
recorded: 2027-01-01
area: website
severity: low
swimlane: engineering/decisions/2026-10-06-studio-live-collaboration.md
source: https://github.com/Laticent/feybon/pull/4877
deferred: off-path — already on `main`, with or without a live session; found while rehearsing the phone check for #4877
---

# With a 16 MB deck in the Source editor, turning a phone freezes the page for over a minute

```text
  P3 · [no ticket] a phone with a 16 MB deck in Source stops answering when it is turned
       why now   — Playwright's WebKit at iPhone 15 Pro size, 2027-01-01: a deck of 159,000 lines of
                   99 letters in the Source editor, then the page goes from 393 x 659 to 852 x 393.
                   The page did not answer for 60 s, 2 of 2 on main and 2 of 2 on #4877, with the
                   Live panel open or closed. One web process used 1.4 cores and 2.1 GB. Not tried in
                   Chromium or on a real phone. No usual deck is this big.
       where     — not traced. The first guess is the Source editor or the preview laying out the
                   whole text again when the width changes.
       done when — the same turn answers within a few seconds, or the limit is written down.
       evidence  — the steps above, and the time until the page answers, before and after.
       verify    — tier 1 checker.
```
