---
origin: 4727
priority: P1
recorded: 2026-12-29
area: website
severity: high
swimlane: engineering/decisions/2026-10-06-live-collaboration-roadmap.md
deferred: off-path — main loses the same letters without either PR; found while measuring #4743, and the cause is not traced yet
source: https://github.com/Laticent/feybon/pull/4743
---

# In a live session, letters typed in Source disappear when both computers are overloaded

why now   — words are lost in a shared deck. On main 38006357, 6 of 40 runs lost between 8 and 120
            of the 240 letters two people typed into one line. On #4743 it was 6 of 40 too. At half
            the load, main lost none in 48 runs.
where     — docs/src/components/studio/live/live-controller.ts (`write`, `push`), the editor's binding to
            the shared text (y-codemirror), and what the guest does when its page answers late. Every
            key and every input event reached the editor. In 7 of the 12 losing runs, letters already
            in the guest's editor were removed 2 to 7 seconds after the last key; the host's editor
            never shrank. What removes them is not known.
done when — the writer of that removal is named, fixed, and 40 runs under the same load lose nothing
evidence  — a run that logs the origin of each Yjs change that removes text, before and after the fix
verify    — two Studio windows in Source, both typing 120 letters in one line at a key every 60 ms,
            100 ms of delay on each data channel, Chromium at a quarter of its speed, four such pairs
            at once on a 4-core machine; compare the letters kept with the letters typed
