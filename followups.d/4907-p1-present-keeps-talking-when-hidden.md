---
origin: 4907
priority: P1
recorded: 2027-01-02
area: website
severity: medium
swimlane: engineering/decisions/2026-11-20-present-keeps-playing.md
deferred: blocked — it waits for #4843, which changes the same file
source: https://github.com/Laticent/feybon/pull/4907
---

# Present stops reading after one slide when another tab is in front

why now   — the owner asked that the sound goes on with other tabs open. In Present the voice finishes its slide and then stands still,
            because the loop that turns the slide runs on animation frames, which a hidden tab does not get.
where     — `tick` in `docs/src/components/studio/read-aloud.ts`. `docs/src/lib/suono` stays as it is.
done when — a deck read aloud goes on to its last slide with another tab in front, no slide twice and none skipped.
evidence  — sound recorded in Chrome, Firefox and WebKit, on `main` and with the fix.
verify    — the same test stops after one slide on `main`.
