---
name: gates
description: Use when adding or changing a check, hook, lint rule, CI job, baseline or allowlist, or when one blocks you: gates fail closed, prove they can fail, never get skipped, and their goalposts are fenced.
license: Apache-2.0
---

# Gates

A rule written in prose holds until an agent is busy. A rule in a gate holds every time. But a gate
that never runs, or quietly passes when it cannot run, is worse than none: everyone believes it.

## A gate failure is a root cause to fix

Never `--no-verify`, never skip a hook, never disable a check, never add an allowlist entry or loosen
a budget to get green. If the gate is wrong, say so and stop: changing it is a human's decision. A
tool that prints "bypass with --no-verify" in its error is itself a defect; remove the hint.

## A gate fails closed

- A required check that was **skipped or cancelled is a failure** until you know why.
- A check that **could not read its input** reports "not read", never "none found".
- A missing tool is an error, not a pass.
- A gate with zero findings on a run that should have had some is suspect: run it on a known-bad
  fixture.

## A gate proves itself

Every gate ships with three tests:

1. **Failing arm**: a fixture that breaks the rule, and the gate goes red naming it.
2. **Wiring**: the gate is actually invoked by the hook or CI job that claims to run it. Gates that
   exist but are never called are common.
3. **Null run**: on a clean tree the gate reports zero, so a pass means something.

Error messages name the rule, the file and the fix, so the person who hits it can act without reading
the gate's source.

## Ratchet baselines

To adopt a rule on a codebase that already breaks it: commit today's violations as a baseline. The
gate fails on any new violation, and on any baseline entry that no longer occurs (so the file
shrinks). A baseline that can grow is an allowlist; an allowlist entry carries its justification on
the same line.

## Fence the goalposts

Some files measure the work: test expectations, golden files, baselines, budgets, allowlists, the
gates themselves, the rules file. An agent under pressure edits these to get green. So:

- List them in `.agentic/project.json` → `protected`.
- A change that touches one needs the human's explicit line on the pre-merge card saying what they
  approve ("approve 12 new baseline entries for the legacy parser").
- Load agent-facing hook code from the protected branch, not the working tree, so a session cannot
  edit its own gate by accident.

## Warn or block

Block when the harm is real and the check is reliable. Warn (coach) when the check has false
positives or the behavior is a habit to build. Decide fail-open or fail-closed per hook and write the
reason beside it. A hook that blocks on a false positive teaches everyone to bypass hooks.

## Rules move toward gates

Every rule in the project's rules file states its enforcement: `gated` (name the check), `partly
gated`, or `discipline`. When a discipline rule is broken twice, promote it toward a gate (see
`rule-registry` and `retro`).
