---
origin: 4189
priority: P1
recorded: 2026-12-14
area: website
severity: low
swimlane: engineering/decisions/2026-11-06-flaky-tests.md
deferred: large — moving the Coach's state out of the 10,000-line StudioShell is a refactor across the shell, not a fix to a deck pick
source: https://github.com/Laticent/lattice/pull/4189
---
# The Coach's results re-render the whole Studio shell

why now   — the 🧪 flake desk's profile of `StudioShell.test.tsx:750` (#4185, #4189): after a deck pick, the Coach's
            async results (`findings`, `scorecard`, `assessing`, `fixStates`, `coachCard`) land as 1-2 more renders of
            the whole shell, about 110-125 ms each in jsdom's dev build. Eleven deck-change resets also run in effects
            (comments, strip note, web scan, checkpoints, chat draft and more), which costs one more shell render per
            switch. Every StudioShell test pays for these renders, and so does a real user.
how       — move the Coach's state and its effects into a component under the shell, so a result re-renders only the <!-- rename-vocabulary: keep (a React component) -->
            Coach. Separately, move the deck-change resets from effects into the switch paths (`loadDeck`, `newDeck`,
            delete, import).
done when — a deck pick's shell render count (a `React.Profiler` around StudioShell, as #4189's test counts) stops
            growing when the Coach's results arrive.
