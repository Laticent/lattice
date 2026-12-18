---
name: decision-card
description: Use when a decision is genuinely the human's: post one decision card with options, measured impact, a recommendation and a default if nobody answers, on the PR or issue, and keep working meanwhile.
license: Apache-2.0
---

# The decision card

A question buried in a long message gets missed. A question asked without options makes the human do
the analysis. A question that blocks all work wastes the hours until it is answered. The decision card
fixes all three.

## When to use it

Only for a decision the `operating-mode` filter says is the human's. Check the human's recorded
decisions (`learn-the-human`) first: never re-ask a settled point unless something changed, and then
say what changed.

## The card

```text
DECISION: <the question, in one line>
blocks:   <what waits on it> | CAN WAIT: <what I picked meanwhile, and how to undo it>
default:  <what happens if nobody answers by <time>, and why that is safe>

1. <option> (recommended)
   + <pro>   - <con>   impact: <measured number, or "not measured">
2. <option>
   + <pro>   - <con>   impact: ...
3. <option>

context:  <links to the evidence, the PR, the spec>
```

Rules:

- **Two to four options**, the recommended one first and labeled. "Something else" is always
  implied; do not list it.
- **Measured impact where you can measure it**: tokens, seconds, bytes, CI minutes, files touched,
  users affected. "Not measured" is honest; a guess dressed as a number is not.
- **A default if silent** when one is safe and reversible. Then the work goes ahead and the human
  can overrule later.
- **CAN WAIT** when the decision does not block: say what you picked meanwhile so the human sees it
  and can reverse it cheaply.
- **One card per decision; one round for all open cards.** Post them together.

## Where it goes

On the PR or issue it concerns, so the record outlives the chat, and in the chat as the question
itself. At L1 and above, workers do not ask the human directly: they post the card on the PR and send
the coordinator one line, `ask #N` (`command-center`).

## After the answer

Record the answer with its date and the human's words in the human's decision log
(`learn-the-human`) and in the PR or spec it affects. Apply it. If it changes a rule, update the rule
in the same change.
