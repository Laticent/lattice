---
name: bootstrap
description: Use when starting a new project or adopting this process: pick the adoption level, lay down the index, rules, adapter, templates, hooks and gates in order, then ship one change to prove it.
license: Apache-2.0
---

# Bootstrap

Adopting a whole process at once fails: too many new rules, none of them enforced. This skill lays it
down in order, each step useful on its own, and stops at the level the project needs.

## 1. Pick the level

Ask the human once:

- **L0 solo**: one human, one session. Most projects start and stay here.
- **L1 team**: two to five sessions at a time. Adds the coordinator and the relay.
- **L2 fleet**: many sessions. Adds the plan gate, claims, the board and desks.

## 2. Lay down L0, in this order

Copy each from this plugin's `templates/` folder and fill it in with the human:

1. **`.agentic/project.json`** from [the adapter template](../../templates/project.json): the test,
   lint, build and full-gate commands; the map from path patterns to surfaces; the protected paths.
   Every other skill reads it.
2. **`CLAUDE.md`** from [the index template](../../templates/CLAUDE.md), under 4,000 tokens
   (`agent-index`).
3. **`docs/rules.md`** from [the rules template](../../templates/rules.md): start with five to eight
   rules, each with its enforcement status (`rule-registry`). Do not import all of them; add a rule
   when an incident earns it.
4. **`docs/owner-profile.md`**, empty with its format (`learn-the-human`).
5. **`docs/decisions/`** and **`docs/gotchas/`**, each with a README stating the format
   (`decision-notes`, `gotchas`).
6. **The PR template** from [the PR template](../../templates/pull_request_template.md): problem,
   what changed, tests, not verified.
7. **A changelog folder** for one file per PR (`branch-and-pr`).
8. **`SECURITY.md`**: the one-page threat model (`security-review`).
9. **Hooks**: a pre-commit hook running the fast checks, a pre-push hook running the precheck, and a
   session-start hook that makes the environment ready and prints one line.
10. **Gates in CI**: the agent-index ceiling, the rules-file ID check, the leak of secrets, and the
    project's own test and lint. Each with a failing-arm test (`gates`).

## 3. Prove it with one change

Ship one small, real change through the whole L0 loop: a spec line, a branch, the change with a
failing-arm test, verified surfaces, a checker-graded card on the PR, and the human's merge. The PR is
the evidence the process works here. Fix whatever got in the way before adding more.

## 4. Add L1 or L2 only when needed

L1 when you run a second session in parallel: `relay`, `command-center`, `shortcuts`. L2 when
coordination itself becomes the bottleneck: `fleet`. Each falls back to L0 when a platform tool it
needs (a session API, a merge queue) is missing.

## 5. Schedule the retro

Put the first `retro` on the calendar for a month out. It is how the rules you added get tested.

## Evals for your own skills

When you write a project skill, measure it the way this plugin's skills are measured:

- **Route**: give a model the list of skill descriptions and a task; does it pick the right skill,
  and pick none for unrelated work?
- **Replay**: take a real past incident as a task; does a model with the skill avoid it where a model
  without it does not? Score by code wherever you can.

Run both on a small and a large model. A skill that does not change behavior is context spent for
nothing.
