---
status: shipped
summary: >
  The bar for a 🚦 card used to be set after the build, by the grader, and the raise loop chased it round by round: of 48
  PRs with a card from 2026-12-17 to 2026-12-18, 8 reached VERY HIGH on one card with no raise round, and 30 spent 64
  rounds. Now the session writes a proof plan before the code (each claim, its surface, the ceiling it can reach alone),
  a checker at low effort reviews it, a claim only a device or a person can prove puts the owner's steps on the first
  card, and one checker reviews the code and then grades. The raise loop stays for what the plan missed. `npm run card`
  holds the card to the plan; `/confidence` tracks first grades, rounds and misses.
---

# Proof plan first

**Asked** (owner, 2026-12-18, event `37f91d8c-d206-8434-9d5f-ee6ac20287c8`): "there is something fundamentally broken with
our workflow. We burn tokens in raising things instead of getting things right the first time. ... medium stuff should be
rare, high that can't be raised should be rare. i shouldn't have to ask for things to be raised constantly." The owner
picked all four changes the command center proposed (event `2451f10d-bca3-4c6e-8ec0-bfb1f76f8a8c`).

## What was measured

Every 🚦 card comment on the PRs updated from 2026-12-17 (`gh api`, `cardField` and `readCard` from
`tools/cabina/core/card-format.mjs`): 48 PRs had a card.

| | PRs |
|---|---|
| VERY HIGH on one card, no raise round | 8 |
| spent at least one raise round | 30 (64 rounds in all) |
| first posted card: VERY HIGH · HIGH · MEDIUM · LOW | 27 · 13 · 7 · 1 |

Where the rounds went:

- **A real iPhone or iPad**, knowable at the start, after 2 to 4 rounds of emulation: #4302, #4303, #4305, #4308, #4317,
  #4301, #4292, #4016.
- **A check that runs only after merge or needs a person** (a workflow, the queue, a label): #4333, #4294, #4232, #4299.
- **Proof decided late**, round by round: #4282 (4 rounds), #4318 (3), #4300.
- **Bugs a review found only in a raise round**: #4303, #4301 (6 fixes), #4298 (a test that could not fail), #4318.

The root cause is one: the bar was set after the build, by the grader, not before it, by a plan.

**The longer view.** The 1,114 PRs carded from 2026-10-28 to 2026-12-18, split into halves by first-card date (the
dataset in `2026-12-19-verification-profiles/`, `cards.jsonl`). Right first time: the first card was VERY HIGH, it was
the only card, and it named no raise round. Rounds are the count the last card names.

| | 2026-10-28 to 2026-11-28 | 2026-11-29 to 2026-12-18 |
|---|---|---|
| PRs | 557 | 557 |
| Right first time | 63 (11%) | 65 (12%) |
| Raise rounds | 1,091 (2.0 per PR) | 892 (1.6 per PR) |
| More than one card | 183 | 203 |

The raise loop got cheaper per PR, but right first time barely moved: the bar was still set after the build.

## What changed

1. **A proof plan before the code**, in the PR body (`## Proof plan`: claim, surface, ceiling), reviewed by one checker at
   low effort. `npm run card` reads it and refuses a card that skips a claim (`tools/lib/proof-plan.js`).
2. **The owner's steps on the first card** for a device, person or post-merge claim; `raised: none` stands below VERY HIGH
   when the ceiling is the owner's or a device's, so no round aims at a ceiling the session cannot cross.
3. **One code review before the first grade**, by the checker that then grades (one checker, continued). The raise loop,
   still at most 2 rounds, runs only for a gap the plan missed.
4. **Tracking**: `/confidence` prints each PR's first level, first grade, rounds, cards and misses, and a tally line. A
   miss is a later card that rose above one whose ceiling a session could have crossed.

The target: MEDIUM first cards rare, misses 0, and every HIGH that stays HIGH named in its plan.

## What it costs

Per PR: one low-effort checker turn on the plan, and one checker for review plus grade, where the old flow spent a
grader plus up to two regrade turns, and a separate maker-checker on blast-radius work. A PR opened before 2026-12-19
with no plan gets a warning, not a refusal.

The canonical text: `engineering/workflow/pre-merge-card.md` §Proof plan first.
