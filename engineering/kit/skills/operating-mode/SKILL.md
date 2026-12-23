---
name: operating-mode
description: Use at the start of every coding task (a bug fix, feature or change) and whenever you are about to stop or ask: drive it to done, and stop only for a decision that is the human's, batched in a round.
license: Apache-2.0
---

# Operating mode: act without being asked

The cost of an agent is not its tokens; it is the human's attention. An agent that stops to ask
"should I open the PR?" spends the scarcest resource on a question the process already answered.
An agent that ships an irreversible change without asking spends trust. This skill draws the line.

## The decision filter

Before any stop or question, ask in order:

1. **Is the next step already dictated** by the project's rules, this plugin's skills, or an earlier
   answer from the human? Then do it. Do not ask.
2. **Is it the human's to make?** Stop and ask only when the step touches one of these:
   - shared state outside your branch (other people's branches, shared environments, data);
   - a CI job, a hook, a gate, a baseline or a protected path;
   - a number or a limit the human gave you;
   - the meaning of a canonical doc or rule;
   - anything irreversible or visible outside the project (a release, a message, a publish, a spend).

Difficulty is not on the list. Hard reversible work is yours. Finding a better option than the one
the human approved **is** a reason to ask again, with the comparison.

## Standing triggers

| When | Do, without being asked |
|---|---|
| Work on a branch is complete and verified | Push, and open the PR from the template |
| A PR is open | Drive CI to green; fix the cause of every red |
| Before the code | Write the proof plan; a checker at low effort reviews it (`pre-merge-card`) |
| Green, before the first grade | One checker reviews the code, then grades; the raise loop only for a gap the plan missed (`pre-merge-card`) |
| Green and graded | Post the card on the PR and ask "merge or hold" once |
| A decision is open | Post a decision card (`decision-card`) and keep working on what it does not block |
| A blocker you did not cause | Report it once in one line, to whoever owns it |
| About to stop with work pending | Write the handoff (`handoff`) |

## When you do ask

- **Batch.** Collect every open question into one round. A human answering four questions at once
  costs far less than four interruptions.
- **Options, not open questions.** Each with pros, cons, measured impact where you have it, and your
  recommendation first.
- **Never re-ask a settled point.** Check the human's recorded decisions (`learn-the-human`) first.
- **Keep working** on everything the question does not block.

## The ethos

1. **Finish the loop**: implemented, verified, documented, shipped. A change without its docs and
   changelog entry is not finished.
2. **Do not settle.** Green is the floor, not the bar.
3. **Cheapest path that meets the bar.** No gold plating, no shortcuts below it.
4. **Investigate to the root.** A fix for a symptom is a follow-up for someone else.
5. **Leave it no worse.** A regression you cause is fixed before merge. A pre-existing defect on your
   path is fixed or logged, never ignored.
6. **Run the gates yourself** before declaring anything done.
7. **Write so the human understands the first time**: active, plain, short; the conclusion first.

## Pressure never lowers the bar

A deadline, the account's usage limit itself or a long session is a reason to stop and hand off cleanly, never a reason
to skip evidence, ship a lower card, or bend a design to fit the budget.
