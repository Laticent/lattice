---
name: retro
description: Use after a line of work ships, monthly, or when the process feels heavy: measure what rules and gates caught, retire dead rules, promote broken ones, prune knowledge, check calibration.
license: Apache-2.0
---

# Retro: the process improves itself

Processes built from incidents only grow. Each incident adds a rule; nothing removes one. After a few
months the rules cost more to read than the incidents they prevent, and agents skim past the one that
mattered. The retro is the removal path, run on evidence.

## When

- After each line of work merges (a short one: fifteen minutes).
- Monthly (the full pass below).
- Whenever a human says the process is slow, noisy or confusing: that is data.

## Inputs (gather, do not remember)

- Merged PRs and their card levels; reverts and post-merge defects since the last retro.
- Red CI runs and their causes; flaky tests found.
- The human's corrections (new entries in the decision log) and re-asked questions.
- Gate and hook hits per rule ID: grep CI logs, hook output and review comments for `R<n>`.
- Agent spend: tokens per merged PR, per review, per session, against any estimates.
- Size of the always-read files: the agent index, skill descriptions, the rules file.

## The passes

1. **Rule telemetry.** For each rule: hits since the last retro, and whether it is gated. Then:
   - zero hits for three months and a gate holds the behavior anyway → **retire** (`rule-registry`);
   - broken twice while `discipline` → **promote** toward a gate (`gates`);
   - two rules that say the same thing → **merge** into one, retire the other.
2. **Card calibration.** Of the PRs merged at each card level, how many were reverted or caused a
   defect? If the top level is not reliably safe, tighten the axes before trusting it further, and
   never allow unattended merges on an uncalibrated scale.
3. **Knowledge GC.** Decision notes `proposed` or `in-progress` for over a month; `shipped` notes not
   yet absorbed into the docs; gotchas whose "removable when" now holds; follow-ups older than their
   stated reason. Close, absorb, delete.
4. **Process budget.** Total tokens an agent must read to ship one PR. If it grew, cut before adding.
   Set a ceiling and keep it: a new rule in means an old one out or shortened.
5. **Friction.** Every re-asked question, every correction given twice, every time a session skipped
   a doc and got it wrong. Each is a defect in the process, with a fix: a clearer line, a skill, a
   hook.
6. **Skill evals.** When a skill changes, rerun its evals: does a model pick it for the right tasks,
   and does it avoid the incident it was written for (`bootstrap` has the eval layout)?

## Output

A dated retro note (`decision-notes`) with: the numbers, each rule retired, promoted or merged (with
evidence), the knowledge pruned, and the process-budget figure. Put each change in its own PR; ask
the human once, with options, for anything that changes a gate, a rule's meaning or a number they
set.

## The bar

The process should get shorter and stronger over time. If a retro adds more than it removes three
times in a row, the retro itself is the defect.
