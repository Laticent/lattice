---
origin: 4907
priority: P1
recorded: 2027-01-02
area: website
severity: medium
swimlane: engineering/decisions/2026-07-05-vetrina-walkthrough-library.md
deferred: large — a new cue with its own pictures for the owner, in its own PR right after this one
source: https://github.com/Laticent/feybon/pull/4907
---

# A tour that waits for its voice says nothing about it

why now   — on a slow connection a line waits for its recording in silence, and nothing on screen says so. The owner asked for
            a cue: "waiting is fine but not without any cue something is happening and is being waited on".
where     — an optional `onWait(waiting)` in `docs/src/lib/vetrina/narrate.ts`, drawn by the bar in `dock.ts`.
done when — after half a second without the line's sound the bar shows a moving line and "Loading the voice…", and Pause hides it.
            Silent tours and the exported Guide never show it.
evidence  — pictures in light and dark, and a browser test with a held-back recording.
verify    — the test fails without the cue.
