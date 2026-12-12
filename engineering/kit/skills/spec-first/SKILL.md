---
name: spec-first
description: Use before building anything bigger than a small fix: write the problem, acceptance criteria, non-goals and how each criterion will be shown done, and confirm it in one round before writing code.
license: Apache-2.0
---

# Spec first

The most expensive agent failure is a perfect implementation of the wrong thing. It passes every test,
because the tests were written to the same misreading. A short spec, confirmed once, prevents it.

## When to write one

- Anything that takes more than one sitting, touches more than one module, or changes what a user
  sees or does.
- Any request with a word that could mean two things ("faster", "cleaner", "support X").
- Any "rethink X" request: there, the spec is a design model, confirmed before any code.

Skip it for a small, unambiguous fix. Write the acceptance criterion into the PR body instead.

## The spec (one page)

```markdown
# <feature>

## Problem
Who hits it, when, and what it costs them today. Quote the request.

## Acceptance criteria
1. <observable behavior> — done when: <the check> — evidence: <surface + artifact>
2. ...

## Non-goals
What this will not do, so nobody builds it.

## Approach
The design in a paragraph; the alternatives considered and why not.

## Risks and unknowns
What could make this wrong; what you will measure first.

## Slices
The order of independently shippable pieces, if more than one.
```

**Each criterion is observable and names its evidence.** "Users can export to PDF" is a wish.
"Exporting the sample document produces a PDF whose text matches the source; evidence: the file and
a text diff" is a criterion.

## Confirm it once

Show the spec to the human in one round with your recommendation and the open questions as options.
Record the answers in the spec. Do not re-ask what they answered.

## Hold the change to it

- The PR links the spec and maps each criterion to its evidence.
- Before the merge ask, spawn `intent-checker` with the spec and the diff for anything beyond a
  small change. A criterion `missing` or `misread` blocks the card.
- Anything the change does that the spec did not ask for is listed in the PR as an extra.

## When the spec turns out wrong

Stop, update the spec, and re-confirm the changed part. A spec quietly drifting from the code is the
problem this skill exists to prevent.

## Large decisions

For a choice with a wide solution space and a real cost of being wrong (an architecture, a data
model, a core interaction), write a decision note (`decision-notes`) with the options and their
measured tradeoffs, and consider independent competing designs (`verification-ladder`).
