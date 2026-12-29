---
origin: 4733
priority: P3
recorded: 2026-12-28
area: website
severity: low
swimlane: engineering/decisions/2026-12-04-home-story-plan.md
deferred: off-path — #4733 changes neither the venue demo nor the close; each needs its own failure line, a design for it and a browser test
source: https://github.com/Laticent/feybon/pull/4733
---

# When its script does not load, the home page's venue demo and close shrink to nothing, with no word

why now   — a tab left open across a deploy, or a failing connection, leaves an island without its
            code. React then empties it. The Thursday scene now says "The slide has not loaded. Reload
            the page to see it." (#4733); the other two demos close up and the page jumps.
where     — `docs/src/pages/index.astro` (the two islands), `docs/src/components/landing/LiveDemos.tsx`,
            `docs/src/styles/landing.css` (the pattern to copy: `.ds-failed`, shown by
            `astro-island:empty`, no script).
done when — with either script blocked, its box keeps its height and says what happened, and nothing
            below it moves.
evidence  — both builds, Chromium at 1440, the demos' scripts blocked: the venue demo's box goes from
            459 to 0 px, the close's stage from 349 to 56 px, and the page loses 751 px. `main` and
            #4733 do the same.
verify    — tier 0 gates and a browser test with a failing arm, because it is one page's CSS and markup.
