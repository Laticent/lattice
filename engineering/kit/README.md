# command-center

A complete agentic engineering process as Claude Code skills and agents. It covers writing a spec,
shipping a change, verifying it with independent checkers and real evidence, handing work between
sessions, coordinating many sessions under one human, and improving the process itself.

Every rule here was paid for by a real incident on a production codebase built almost entirely by
agents, then measured. Each skill is small and stands alone: take one, take a layer, or take all of it.

```text
/plugin marketplace add Laticent/skills
/plugin install command-center@laticent
```

## Start here

- **New project:** run the `bootstrap` skill. It asks your adoption level, lays down the files in
  order, and writes `.agentic/project.json`, the one file that tells every skill your commands.
- **Existing project:** start with `verify-claims` and `pre-merge-card`. They pay off on the first
  pull request with nothing else installed.

## Adoption levels

| Level | Who | What you add |
|---|---|---|
| **L0 solo** | One human, one session | Foundation, work loop and verification. The session asks the human directly. |
| **L1 team** | 2 to 5 sessions | A coordinator session (`command-center`), the branch baton (`relay`), one-line status messages, shortcuts. |
| **L2 fleet** | Many sessions | Standing roles (desks), the plan gate, claims, the board and budgets (`fleet`). |

Each L1 and L2 control falls back to its L0 form when the platform tool it needs (a session API, a
merge queue) is missing. Nothing here requires the higher levels.

## The ideas that carry the most weight

1. **A claim names its surface and carries an artifact from it.** "Tested" means nothing until it
   says where and shows the output. What was not reached is marked UNVERIFIED, never implied.
2. **The weakest axis sets the confidence.** Evidence, blast radius, reversibility, unknowns and
   independent eyes; the lowest one is the level.
3. **The maker never grades.** An independent checker, prompted to refute, grades every change.
4. **A test proves it can fail** before it lands: a failing arm, repeat runs, runs under load.
5. **The human decides; the agent does the checking.** The human is asked "merge or hold", never to
   try it by hand, and approval binds to the exact commit they saw.
6. **The record lives on the pull request.** Messages between sessions are one-line pointers.
7. **Rules have IDs, provenance and an enforcement status**, and the process retires rules as
   deliberately as it adds them.

## Skills

<!-- kit:skills -->

## Agents

The skills spawn these. Each one reports and never edits, except `ci-triage`. Each runs on the
session's model (`model: inherit`); set one to a stronger model in your copy if you need to.

<!-- kit:agents -->

## The project adapter

The skills never assume a language, a test runner or a forge. They read `.agentic/project.json`
(template: [`templates/project.json`](templates/project.json)): your commands for test, lint, build
and the full gate, the map from changed paths to the surfaces that prove them, your protected paths,
and which platform tools you have.

## How this kit is verified

The kit is built and checked from one source. The build refuses any skill that leaks project
specifics, goes over its token budget, links to a missing file, or is missing from the manifest. Its
skills are measured on three model tiers. One test checks that a model picks the right skill for a
task: `node scripts/eval-route.mjs prompt` prints the prompt (cases in `evals/route.json`, shown in a
seeded order under neutral ids), and `node scripts/eval-route.mjs score answers.json` scores the
reply in code. Run it on each model your team uses after you change a description.

The other, `scripts/eval-replay.mjs` with `evals/replay.json`, replays past incidents as choices,
once without the skills and once with them. It guards against a skill that makes a model worse. It
does not show what a skill adds: when the right move is written out as an option, capable models pick
it without help. What a skill adds shows up when nobody hands the model the options, so the kit is
also proved end to end, by bootstrapping an empty project and shipping a change through it.

## License

Apache-2.0: see `LICENSE` and `NOTICE`.
