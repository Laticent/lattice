---
name: rule-registry
description: Use when adding, changing, citing or retiring a project rule: stable IDs never reused, each with its core, the excuses it closes, its enforcement status and the incident behind it.
license: Apache-2.0
---

# The rule registry

Agents follow rules that are short, specific, checkable and hard to argue around. They rationalize
past rules that are long, vague or buried. The registry gives every rule the same shape.

## One file, numbered entries

`docs/rules.md` (or wherever the index points). Each rule:

```markdown
### R7 — Rebase an open PR only when it conflicts with the base

- **Core:** One sentence an agent can act on. Never rebase on drift; rebase on a real conflict only.
- **Closes:** The excuses it rules out. "It's only a quick rebase." "CI might pass faster on fresh
  main." "I was waiting anyway." None of these is a conflict.
- **Enforced:** gated (`precheck` in the pre-push hook) | partly gated (what is and is not) |
  discipline.
- **Born:** 2026-03-02, 50 needless rebases in a week cost 857 CI minutes (link).
- **Review:** what evidence would show this rule is no longer needed.
```

## The fields that make it work

- **Stable IDs.** `R1`, `R2`, ... Never renumber, never reuse a number. Other docs, commits and
  reviews cite `R7`; a renumber silently points them at the wrong rule. Use a letter prefix, not a
  hash and a bare number: forges turn that into a link to an issue.
- **Closes (the evasion envelope).** The specific rationalizations an agent will reach for, named and
  refused in advance. This is what makes a rule hold under pressure.
- **Enforced.** Honest status. A rule marked `discipline` is a candidate for a gate (`gates`); a
  gated rule names its check so a failure message can cite the rule.
- **Born.** The date and the incident. A rule nobody can justify cannot be safely removed, and one
  with provenance can be retired when its cause is gone.
- **Review.** The condition under which it should be retired.

## Retire in place

A rule that no longer earns its cost is **retired, not deleted**: keep the heading and number, mark
it `RETIRED (date): why`, and keep the one line of history. The number is never reused. Before
retiring, re-test the premise: does the failure it prevented still happen without it?

## Promotion ladder

A recurring correction climbs: the human's decision log → a doc → a skill → a lint → a gate → a hook.
A rule broken twice under discipline moves up a rung (`retro`).

## Keep it small

Each rule's core fits one line in the agent index (`agent-index`). Split two ideas into two rules.
When the registry passes about 30 active rules, run `retro` to merge and retire before adding more.

## Citing rules

Cite by ID in reviews, commit messages and gate errors: "violates R7". A gate checks that every
cited ID exists and is not retired.
