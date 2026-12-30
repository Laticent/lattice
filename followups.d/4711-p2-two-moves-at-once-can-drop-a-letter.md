---
origin: 4711
priority: P2
recorded: 2026-12-30
area: website
severity: medium
swimlane: engineering/decisions/2026-11-28-slide-spine-on-segno.md
deferred: off-path — main does the same without this branch; closing it needs a real "move" in the shared text (slice M in #4759)
source: https://github.com/Laticent/feybon/issues/4711
---
# Two people who move slides at the same moment can drop a letter of a word

why now   — found by the random test of live/left-behind.test.ts at 100,000 sessions. A move is written as a delete and an insert
            that keep the letters both sides share, so a kept letter can be the end of someone's word ("w2w" keeps its last w).
            When another person deletes or moves that slide before hearing of it, the letter goes and the word reads "w2".
            About 1 in 6,000 random sessions of 14 actions with two people; not seen in the rounds where one or two edits cross.
where     — editOf in docs/src/components/studio/live/text-carry.ts, which trims what two texts share down to one letter
done when — no word loses a letter in 100,000 random sessions with moves, for two and three people.
evidence  — LEFT_BEHIND_RUNS=12500 on left-behind.test.ts, before and after: the words "is lost" names.
verify    — LEFT_BEHIND_RUNS=12500 npx vitest run src/components/studio/live/left-behind.test.ts --testTimeout 500000
