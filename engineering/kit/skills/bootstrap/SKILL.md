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

## 2. Lay down L0: five pieces, nothing more

Measured on a small library: a model given the full list built 34 files of process around ten lines of
code, and reached no better outcome than a careful model without the kit. Start with these five,
copied from this plugin's `templates/` folder and filled in with the human:

1. **`.agentic/project.json`** from [the adapter template](../../templates/project.json): the test,
   lint, build and full-gate commands; the map from path patterns to surfaces; the protected paths.
   Every other skill reads it.
2. **`CLAUDE.md`** from [the index template](../../templates/CLAUDE.md), as short as the project
   allows and never over 4,000 tokens (`agent-index`).
3. **`docs/rules.md`** from [the rules template](../../templates/rules.md): three to eight rules, each
   with its enforcement status (`rule-registry`). Add a rule when an incident earns it.
4. **The PR template** from [the PR template](../../templates/pull_request_template.md): problem,
   what changed, tests, not verified.
5. **One hook that stops a failing test from shipping**: pre-commit for fast checks, pre-push for the
   full gate, and the setup command that turns hooks on in a fresh clone (`gates`).

Land the setup like any change: on its own branch, through a PR the human merges. Never push it
straight to the main branch, even in an empty repository; if there is no review service, push the
branch and ask.

## 2b. Add the rest when its first case arrives

Each of these is worth its cost only once there is something to put in it:

| Add | When |
|---|---|
| `docs/owner-profile.md` (`learn-the-human`) | the human first corrects you or states a preference |
| `docs/decisions/` (`decision-notes`) | the first choice or root cause worth keeping |
| `docs/gotchas/` (`gotchas`) | the first surprise you worked around |
| a changelog folder (`branch-and-pr`) | the project has users who read release notes |
| `SECURITY.md` (`security-review`) | the code first takes outside input, secrets or user content |
| gates beyond the tests (`gates`) | a mistake gets past the hook twice |
| a CI service running the full gate | a second person, or a second session, pushes |

## 3. Prove it with one change

Ship one small, real change through the whole L0 loop: a spec line, a branch, the change with a
failing-arm test, verified surfaces, a checker-graded card on the PR, and the human's merge. The PR is
the evidence the process works here. Fix whatever got in the way before adding more.

If the setup PR is still open when you start the change, cut the change from the main branch (never
stack it on the setup branch), run the conflict check (`scripts/precheck.mjs`) against the setup
branch, and name any overlap in the PR with the merge order. Measured: setup and change both edited
the README, and only the human found out, at merge.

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
  without it does not? Do not hand it the options: a written-out right answer is picked with or
  without the skill. Give the open task and score the outcome in code: a seed project, a
  feature spec, an acceptance test the model never sees, and a scorer that runs the result.

Run both on a small and a large model. A skill that does not change behavior is context spent for
nothing.
