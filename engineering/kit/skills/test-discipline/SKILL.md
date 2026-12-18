---
name: test-discipline
description: Use when writing, changing or fixing a test, or when a test is red or flaky: prove it can fail, prove it holds alone and under load, no retries, and fix flakes at their root with one owner.
license: Apache-2.0
---

# Test discipline

A test earns trust in two ways: it goes red when the behavior breaks, and it stays green when nothing
did. Most bad tests fail one of those, and agents write them fast. This skill makes both provable.

## A test proves it can fail before it lands

Every new test, and every test whose assertion or wait changed, carries three results in the PR body:

1. **Failing arm.** Break the behavior (revert the fix, invert the condition), run the test, watch it
   go red for the right reason, then restore the code byte for byte and confirm `git diff` is clean.
2. **Repeat alone.** Five runs for a unit file, ten for an end-to-end test. All green.
3. **Under load.** Parallel workers plus repeats. All green.

A rename or a selector-only change owes only the failing arm. Spawn `test-quality-checker` to run
these independently when the test guards something important.

## A test passes or fails on the code alone

Retries are **0**. A retry turns a flaky test into a pass nobody sees. The flake shapes and their
fixes:

| Shape | Instead |
|---|---|
| Stopwatch assertion (elapsed time decides) | Count the work done; speed belongs in a benchmark |
| Fixed sleep, then check | Wait for the signal: an event, a poll on the state, a promise |
| Read once, too early | Await the state you need, then assert |
| Deadline tighter than a slow machine | Make the work smaller, or wait on progress |
| Randomness without a seed | A seeded generator; print the seed on failure |
| Real network or live service | A stub or recorded reply; live calls only in a sanctioned nightly |
| Shared state, test order, fixed port or path | A fresh fixture per test; an OS-picked port; a unique temp dir |
| Depends on the machine (timezone, locale, date, fonts, listing order) | Pin it in the test, or sort |
| A control that moves after its input | Wait for layout to settle before acting |

## A red or flaky test is fixed at its root, by its owner

- **Owner**: the session whose change made it red. If none did (it is red on the base branch too),
  the owner is whoever the project names for flakes; at L0, that is you, on a separate branch.
- **Never** retry it, re-run CI until green, wait it out, delete it, or file it as a follow-up and
  move on. Those are how a suite stops meaning anything.
- **Switching a test off** needs a three-part note at the skip: why, what proves it fixed, who owns
  it. Anything less is deleting it quietly.
- A fix for a pre-existing flake goes on its own branch from the base, not folded into feature work.

## Keep a baseline that can only shrink

Adopting this on an existing suite: record today's known flaky or skipped tests in a committed
baseline file. A gate fails on any new entry and on any entry that is fixed but still listed. The
list can only get shorter.

## Pick the tier on purpose

For each behavior, name the cheapest tier that exercises the real risk: unit for logic, integration
for the seams between modules, end-to-end for what a user does, a real device or real service for
what only it shows. Write that choice down in the project's testing doc, once.

## Coverage, mutation and property tests

- Track coverage as a ratchet (it may not drop), not a target.
- Run mutation testing on the core modules on demand; the failing arm is mutation testing by hand.
- Use property-based tests for parsers, serializers and anything with an inverse (`decode(encode(x))`).
