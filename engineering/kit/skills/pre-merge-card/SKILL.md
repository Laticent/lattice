---
name: pre-merge-card
description: Use before asking a human to merge: build the confidence card (five axes, the lowest sets the level), have a checker grade it, raise it yourself for up to two rounds, then post it on the PR.
license: Apache-2.0
---

# The pre-merge card

"It's green, may I merge?" puts the decision on the human while the evidence stays in the agent's
head. Green CI confirms only what CI runs. The things that should block a merge (an unverified
surface, a claim resting on a proxy, a defect knowingly shipped) are exactly what it cannot see. The
card puts that evidence in front of the human, in a form they can compare across PRs in seconds.

**No card, no merge ask.** The card is a comment on the PR, not only a chat message: the PR is where
a reviewer, a phone, or the next session will look.

## The level is derived, not asserted

Four levels: `low`, `medium`, `high`, `very high`. **The lowest axis wins**: confidence is a chain,
so great tests plus one unverified load-bearing claim is `medium`, not "high with a caveat".

| Axis | Ask |
|---|---|
| **Evidence** | Does every load-bearing claim carry an artifact from the real surface, or does one rest on a proxy? |
| **Blast radius** | If this is wrong, what breaks, and how far past the diff? |
| **Reversibility** | Undone by a revert, or has something escaped: a release, a migration, sent data? |
| **Unknowns** | Does any caveat bear on the core claim rather than an adjacent surface? |
| **Independent eyes** | Did the review tier the change earned (see `verification-ladder`) actually run? |

- **very high**: reversible, contained, every load-bearing claim has a real-surface artifact, no
  caveat touches the core, the earned review ran.
- **high**: the same, but caveats touch only adjacent surfaces, or a reachable surface was not driven.
- **medium**: a load-bearing claim rests on a proxy, or real blast radius with no independent look,
  or a caveat touches the core.
- **low**: something material is unverified, it is costly to undo, or a known defect ships. Allowed,
  if it says plainly what the human is accepting.

**Grade the change, not the effort.** The drift to watch is everything becoming `high` because the
session felt thorough.

## Proof plan first: set the bar before the build

Before the code, write a proof plan in the PR body: one row per claim, the surface that must prove it
(unit, real browser, a real service, a review, a real device, after merge, a person), and the highest
level the session can reach alone. One checker at low effort reviews it. A claim only a device or a
person can prove gets the human's exact steps on the first card: open what, tap what, what they should
see, how to reply. No raise round aims at a ceiling the session cannot cross. Measured on one fleet:
when the bar was set after the build, 30 of 48 PRs spent 64 raise rounds, most on gaps a plan would
have named on day one.

## A checker reviews the code, then grades, never the maker

Spawn one `checker`. It reviews the code first; fix what it finds; then the same checker grades. Give
it the diff, the proof plan, the evidence plan and the artifacts, never your own grade. Put its level, `limited by` and `raise it` on the card unchanged, and record which
agent run graded it (its id or transcript link), not just a name. Grading the card does not count as
the code review: the review tier is its own axis.

## The raise loop: for what the plan did not foresee

The agent raises, not the human. Run it only when the first grade falls below the plan's ceiling for
a reason the plan missed, and add that gap to the plan:

1. Plan the surfaces from the diff (`verify-claims`) and drive every one you can reach.
2. Get the grade.
3. Do the `raise it` step: drive the surface, add the test, fix the gap. Regrade with **the same
   checker** (send it a message).
4. **Stop after two rounds**, or earlier when what remains is out of reach: a taste call, something
   irreversible, a surface nothing here can drive. Record the rounds: `2 rounds: MEDIUM to HIGH
   (drove Safari), HIGH stays (needs a real iPhone)`.

Below `very high` after the loop, add a **ceiling**: why it stops there, what it would take, and who
could do it (the human, or a named device).

## What the human is asked

**Merge or hold. Never "try it" or "check it works."** If a runner can reach the surface, that is the
agent's job. The only exceptions: a taste call on something visual (attach the images, both modes),
and a surface nothing can reach (marked UNVERIFIED). Approval covers the exact head commit the human
saw; a push after approval needs a new ask.

## The card

```text
🚦 Pre-merge — #N <title>
reply: merge | hold

BOTTOM LINE
  ask
    squash-merge #N?
  pick
    MERGE: <one reason>
  confidence
    HIGH · limited by: evidence
  graded by
    checker run <id or link>
  raise it
    drive the export on a real printer
  raised
    1 round: MEDIUM to HIGH
  head
    <first 7 characters of the head>
  ceiling why
    no printer here
  ceiling takes
    one print
  ceiling who
    human

PROOF
  verified
    <surface>: <artifact link>; ...
  tested by
    <suites and counts>
  unverified
    <surface>: <why>

RISK
  left behind
    <follow-ups with links, or none>
  fence
    <protected paths touched, and the
    human's approval line, or none>
```

Every tool reads this one format: a label on its own line, indented 2 spaces, its value on the lines
below, indented 4, no line wider than 38 columns. `scripts/card-format.mjs` writes and parses it.

`node <plugin>/scripts/card.mjs card.json` renders and validates this from a JSON file of the facts
(`pr`, `title`, `head`, `confidence`, `limited_by`, `graded_by`, `raise_it`, `raised`, `ceiling`, `verified`,
`tested_by`, `unverified`, `left_behind`, `fence_ask`). It refuses a missing head, an invented level, a self-grade, a
grader that is a bare name, `raised: none` below `very high` (unless the ceiling is a human's or a
device's), more than two rounds, a ceiling on a
`very high` card, and a protected path touched without an approval line.

## Calibration

Record each merged PR's level. Monthly (see `retro`), compare levels against reverts and post-merge
defects. If `very high` cards get reverted, the scale is lying; tighten it before anyone trusts it for
unattended merges.

`<plugin>` is this plugin's own folder: two levels up from this skill's base directory
(`skills/<name>/`), the path Claude Code shows when it loads the skill.
