---
name: verification-ladder
description: Use to decide how much independent review a change needs (none, one checker, or the adversarial trio) and to run it within budget. Also covers discovery lenses and fan-out cost limits.
license: Apache-2.0
---

# The verification ladder

The maker of a change is the worst judge of it: same blind spots, and a stake in it being right.
Independent review fixes that, but costs tokens and time. This skill sets how much each change earns.

## Two questions decide the tier

1. **Blast radius**: if this is wrong, does the damage reach past the diff? Shared infrastructure,
   hooks, CI, core libraries, public interfaces, data, security, a multi-file refactor: yes.
2. **Stakes**: is it irreversible, critical, or novel (no prior pattern in this project)?

| Blast radius | Stakes | Tier |
|---|---|---|
| no | any | **Tier 0: self-check.** Run the gates, verify claims (see `verify-claims`). |
| yes | no | **Tier 1: maker-checker.** One `checker` agent before commit. |
| yes | yes | **Tier 2: the adversarial trio** on what will actually ship. |

**Exploration is exempt.** Spikes, prototypes and throwaway branches skip review; review applies when
the work is about to land. Do not review a draft you will rewrite.

## Tier 1: maker-checker

Spawn one `checker`. Give it the diff, the claims and the artifacts, **not your conclusion**: a
reviewer handed your hypothesis tends to return it confirmed. It returns findings marked `CONFIRMED`
or `PLAUSIBLE`, plus what it verified and what it could not. Fix every confirmed finding; answer
every plausible one with evidence or a fix.

## Tier 2: the adversarial trio

Three lenses, run in parallel, each told not to do the others' jobs:

| Agent | Asks |
|---|---|
| `red-team` | How do I break it? Adversarial inputs, races, abuse, the invariant nobody wrote. |
| `inversion` | How would we guarantee it fails? Is this the wrong problem or the wrong frame? |
| `checker` | Are the load-bearing claims actually true? |

Add `security-reviewer` when the change touches a trust boundary, and `intent-checker` when the
request was large or ambiguous. Run the trio **on the winner only**: after a design is chosen, never on
every candidate.

## Discovery lenses (not verification)

Before arguing whether a system is good, find out what it is:

- `seam-census`: the joins, and what each produces that neither side does alone.
- `blast-radius`: delete one thing, what dies?
- `contradictions`: which forced tradeoffs the system refuses, how, and at what cost.

These produce claims; the trio audits claims. Do not use one where the other was wanted.

## Posture rules for every reviewer

- **Refute by default.** Uncertain is unverified, never "probably fine".
- **Demonstrated beats reasoned.** Every finding says `CONFIRMED` or `PLAUSIBLE`, honestly.
- **Covered and not covered**, both, in every report.
- **Never hand a reviewer your grade.** Hand it the evidence.

## Budget the fan-out

- **Estimate before launch**: agents × expected tokens each. Say the number.
- **Ask the human before a fan-out above ~10 agents in a session**, as options (speed, cost, risk),
  never a flat stop.
- **One checker per change.** A second round continues the same checker (send it a message) rather
  than spawning a fresh one: it already holds the diff.
- **Refine loops stop**: two rounds for raising a pre-merge card, about three for any other loop.
- **Effort is the cost lever**; the model is set per agent in its file. Do not use a weaker model for
  a verification lane to save money: that is where a miss costs most.

## When competing designs are worth it

A wide design space with a real cost of being wrong (an architecture, a core interaction model, a
schema) earns several independent design tracks, each with its own critic, then comparative judging
and a human pick. A bounded tweak never does. Harden only the winner, with the trio.
