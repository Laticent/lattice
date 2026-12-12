---
status: in-progress
summary: Audit of Lattice's agentic engineering process (command center, ship pipeline, verification, knowledge) and the plan to publish its best parts as a project-agnostic Claude Code plugin, Cabina, published from Laticent/cabina, tiered solo to fleet and measured on real models.
---

# The agentic process kit: audit and plan

**Status:** in-progress (2026-12-09; plan approved the same day). The owner asked for Lattice's workflow (the command center, the
ship flow, the verification process) as one comprehensive skill plugin that works on any project.
The test the owner set: "if I were to start Lattice from scratch, would I have all the skills I need
to ensure an excellent outcome?" This note is the audit that answers "what is genuinely good", and
the plan that answers the owner's test.

Evidence: four independent audits, one per area, in
[`2026-12-09-agentic-process-kit/`](./2026-12-09-agentic-process-kit/). Each grades every practice
GREAT / GOOD / MIXED / CRUFT with evidence (incidents, 910 real 🚦 cards, decision notes, measured
token counts) and rates its portability. The clone was shallow, so churn evidence comes from the
GitHub API and the decision notes, not `git log`.

## The verdict in one paragraph

The process's best ideas are small, generic and proven by incident: a verification claim names its
surface and carries an artifact; the weakest axis sets a change's confidence; a checker grades and the
maker never does; a test proves it can fail before it lands; a fast-forward push is a lock that needs
no server; the record lives on the PR and messages are one-line pointers; code prints the answer the
model pastes. Its main weakness is shape, not substance: about 113k tokens of prose (36k to ship one
PR), rules restated in 4 to 6 places, a 17k-line gate file, 773 follow-ups, and rules that only
grow. The strongest verification steps (#23, #34, `graded_by`) are self-attested. Everything assumes a
fleet of 25 sessions; nothing says what one person with one session needs. The plugin keeps the ideas,
drops the prose mass, gates what is now self-attested, and adds the missing layers.

## What is GREAT (keep, generalize)

| Area | Practice | Why it earns its cost |
|---|---|---|
| Verification | A claim names its surface and carries an artifact; UNVERIFIED and NOT TRACED are honest labels (#23) | The core of what the owner loves; fully generic |
| Verification | Pre-merge card: five axes, the lowest sets the level, a checker grades, a raise loop of at most 2 rounds | 367 of 910 cards rose inside the loop |
| Verification | Adversarial trio (red-team, inversion, checker), run on the winner only; refute-by-default checker | 211 decision notes record a real defect it caught |
| Verification | `fact-checker`'s four classes, with `forward-proposal` so new ideas are not marked false | Novel; transferable verbatim |
| Verification | A test proves it can fail: failing arm, repeat, under load, retries 0 (#34); flaky taxonomy F1 to F10; ratchet baselines that only shrink | Manual mutation testing at the point of authorship |
| Verification | Gate hygiene: a gate has a failing-arm test, a wiring test and a null run; skip or cancel reads as fail | Buried in a 101 KB gotchas file today |
| Verification | FENCE: an edit to an oracle, baseline, gate or allowlist needs the human's line | Cheap anti-goalpost-moving; fired on 96 of 910 cards |
| Verification | Evidence plan from the diff: changed path → real surface → command | Removes "which surface" from the agent's memory |
| Ship flow | Trigger table ("act without being asked") and the decision filter + SECOND FILTER | The biggest lever for autonomy; reach, not difficulty, decides who decides |
| Ship flow | Rebase only on a real conflict, decided by a precheck (#16) | Needless rebases 50 → 3; about 857 → 78 CI minutes |
| Ship flow | ❓ decision card with measured options, a recommendation and a default if silent | Work continues while the human stays in control |
| Ship flow | One changelog file per PR; never commit an artifact generated from "everything" | Ended a conflict class that ejected 7 PRs in one evening |
| Ship flow | The human is asked "merge or hold", never to check by hand; approval binds to the head SHA; a push disarms | Spends human attention only on judgment |
| Coordination | One human-facing session (command center); workers send it only gate lines; the record lives on the PR | Built after a 400k-token command center posted one summary four times |
| Coordination | Baton: the newest session trailer holds the branch; take = an empty fast-forward push; no clock frees it; rescue refs | Proven in two real races; removed 7 "take over?" asks a day |
| Coordination | Living handoff comment, checkpoint before and after any wait on the human, read-back, `done-check` | A handoff written at the end fails exactly when needed |
| Coordination | Another session's word is a request; only a typed human turn authorizes | Stops permission laundering between agents |
| Coordination | Code prints the answer: snapshot → pure tested function → paste; side effects listed, dry-run, then `go`; unreadable reads "not read", never "none" | Same snapshot, same answer, every time |
| Coordination | Plan gate, pre-edit overlap check, claims, collisions settled by measurement | Kept the measured fix (608 MB) over the first-opened one (748 MB) |
| Coordination | Rotate a session at cost break-even | One command center spent $223 of $304 re-reading its own context |
| Knowledge | CLAUDE.md as an index with a CI token ceiling | 16.4k → 4k tokens, paid by every session and subagent |
| Knowledge | Rule registry: stable IDs, operative core, evasion envelope, enforcement tag, retire in place | The best device in the repo for rule-following |
| Knowledge | Gotchas by symptom with "Removable when"; indexes generated from one file per item, never committed | Workarounds become tracked debt; no merge collisions |
| Knowledge | Corrections become dated rules quoting the human, promoted profile → doc → skill → lint → hook; ask-once hook | The seed of self-improvement |
| Knowledge | Skills built from one source and measured on real models (design kit: Haiku 74% → 95%, Sonnet 77% → 100%) | The template for this plugin |

## What is MIXED or CRUFT (fix in the kit, do not export)

- **Self-attested verification.** #23, #34 and the raise-round cap have no gate; `graded_by` accepts
  any name but "self"; 12% of cards break the 2-round cap. The kit records the checker's run id on the
  card and lints for it.
- **Prose mass and restatement.** One canonical statement per rule, referenced by anchor elsewhere;
  every skill under a token budget, checked by the build.
- **Owner-idiolect machinery.** The 833-line merge hook that parses phrasing ("jk", "merger") becomes
  an explicit approval command. The plain-words list, actor signatures and `afk` become options.
- **Over-built fleet.** 16 standing desks (most never ran), six ways to archive, 11 near-identical
  shortcut skills. The kit ships one dispatch skill and desks as an optional pattern.
- **Ledgers that only grow.** 773 follow-ups, 492 shipped decisions never absorbed, 36 rules with one
  retired. The kit adds budgets, aging and a retro that retires.
- **Uncalibrated confidence.** 54% of cards are VERY HIGH and nothing checks that VERY HIGH predicts
  "no revert". The kit adds the calibration loop before any unattended merge mode.

## What is missing (the from-scratch test fails here)

| Gap | Severity |
|---|---|
| A day-0 bootstrap: index, rules, decisions, gotchas, hooks, PR template, changesets, in the right order | High |
| Spec before code: problem, acceptance criteria, non-goals, done-when; an intent checker that the change does what was asked | High |
| An adoption ladder: solo, small team, fleet; the fleet machinery opt-in | High |
| A self-improvement loop: rule telemetry, retirement, knowledge GC, process token budget, card calibration | High |
| A security lens: threat model, secrets, injection, supply chain, new-dependency policy | High for networked work |
| Architecture boundaries declared on day 1 and gated | Medium |
| A generic testing strategy: tier map, coverage and mutation as ratchets, property tests | Medium |
| Observability and product incident response: sev levels, rollback, postmortem | Medium |
| A per-task cost estimate and an actual-vs-estimate log | Medium |
| A one-page onboarding path and a glossary of process terms | Medium |

## The owner's answers (2026-12-09)

- **Plan:** approved as written below.
  *Amended 2026-12-09, owner's word "5 commits in PR #4013":* the five approved PRs ship as five
  slices, one commit each, in PR #4013.
- **Source:** in Lattice, published to Laticent/skills by CI, like the design kit.
  *Superseded 2026-12-12 (owner, menu answer on #4013, "Retarget to own repo"):* published to its own
  repository, Laticent/cabina, labeled "measured inside Lattice only". See §Publishing as Cabina.
- **Name:** `command-center`, installed as `command-center@laticent`.
  *Superseded 2026-12-12 (owner):* the plugin is **Cabina**, installed as `cabina@cabina`. Inside
  Lattice the role keeps its name, command center, and so does the `command-center` skill.
- **Evals:** run here, as subagents on Haiku, Sonnet and Opus; no OpenRouter spend. This is the
  owner's explicit exception to the Opus-only rule (#27), and it holds for these evals only: measuring
  the skills across model tiers is the point.

## The plugin

One plugin, `command-center`, published beside `design` in Laticent/skills. *(Superseded 2026-12-12: the
plugin is Cabina, in Laticent/cabina; see §Publishing as Cabina.)* Every skill is small, rule-dense,
self-contained (no Lattice paths, no rule numbers) and names its adoption level. A project uses one
skill or all of them.

**Adoption ladder.** **L0 solo:** one human, one session; the session asks the human directly.
**L1 team:** 2 to 5 sessions; adds a coordinator, gate-only messages, the baton and claims.
**L2 fleet:** adds desks, the board, the plan gate and budgets. Every L1/L2 control degrades to its L0
form when its platform tool (session API, merge queue) is missing.

| Layer | Skills (working names) | Level |
|---|---|---|
| Foundation | `bootstrap` (lays down the rest in order) · `agent-index` · `rule-registry` · `decision-notes` · `gotchas` · `learn-the-human` · `context-budget` | L0 |
| Work loop | `operating-mode` (triggers, decision filter) · `spec-first` (new) · `branch-and-pr` · `decision-card` · `handoff` | L0 |
| Verification | `verify-claims` (surface + artifact, evidence plan) · `verification-ladder` (maker-checker, trios, fan-out budget) · `test-discipline` · `gates` (hygiene, ratchets, fail-closed, FENCE, tamper-resistant hooks) · `pre-merge-card` (+ raise loop, calibration) · `security-review` (new) | L0 |
| Coordination | `relay` (baton, rescue) · `command-center` (one asker, gate lines, the human's word) · `fleet` (plan gate, claims, collisions, board, desks) · `shortcuts` (code prints the answer) | L1 / L2 |
| Improvement | `retro` (new: rule telemetry, retire, GC, calibration, eval the skills) | all |

**Agents** (shipped in the plugin, stripped of Lattice footers): `checker`, `red-team`, `inversion`,
`fact-checker`, `scout`, `inventory`, `ci-triage`, `prose-checker`, `seam-census`, `blast-radius`,
`contradictions`, a generalized `docs-auditor`, and three new ones: `security-reviewer`,
`intent-checker`, `test-quality-checker`. The model is a config value, not a pin.

**Tools** (small Node scripts with tests, since Claude Code already needs Node): card render and
validate, evidence plan, rebase precheck, baton, done-check, the shortcut core. A project adapter,
`.agentic/project.json`, names its commands (test, lint, build), its surfaces map, its forge and which
platform tools it has.

## How it is verified

1. **Build gate.** `tools/build-command-center-kit.mjs`, modeled on `tools/build-design-kit.mjs`,
   validates `engineering/kit/` in `build:check` and writes `dist/command-center-kit/`. It fails on a
   Lattice name, path, script, rule number or product word in any kit file, a link that leaves the plugin
   or resolves to nothing, a skill or agent description over 200 characters, a SKILL.md over 3,000
   tokens, a manifest that disagrees with the folders, or a CR or BOM.
Evals 2 and 3 run as subagents on Haiku, Sonnet and Opus, each scored by code from its saved reply.

2. **Route eval.** Given the skill descriptions and a task, does a model load the right skill?
3. **Replay eval.** Lattice's incident history is the test corpus: for each recorded incident (the
   quadruple merge summary, the drift rebases, the self-graded card), does a model with the skill avoid
   it where a model without it does not? Scored by code where possible.
4. **From-scratch proof.** Run `bootstrap` on an empty throwaway repo and ship one feature through
   L0 end to end; the artifacts (PR, card, checker run) are the evidence.
5. **Tool tests.** Every script ships a failing arm, a wiring test and a null run, as the kit itself
   demands.

## Plan (one line of work, five slices, one session at a time)

The slices land as commits in one PR (this session may push only its own branch, and the house rule is
one PR per line of work, one commit per item), not as five PRs.

1. This note and the audit. **Done.**
2. The kit's source, `engineering/kit/`: 23 skills (L0 to L2 and `retro`), 15 agents, templates, the
   adapter. **Done.**
3. Six scripts with tests on scratch repositories: `evidence-plan`, `precheck`, `done-check`, `card`,
   `baton`, `shortcut`. **Done.**
4. Build and publish pipeline: `engineering/kit/` → `dist/command-center-kit/` →
   `plugins/command-center` in Laticent/skills, held back by `COMMAND_CENTER_PUBLISHED` *(superseded
   2026-12-12: `plugins/cabina` in Laticent/cabina, held back by `CABINA_PUBLISHED`)*; extends
   `publish-kits.yml` and `tools/build-kit-repos.mjs` (a CI change: owner's word, given 2026-12-09 with
   the plan). **Done.**
5. Evals as subagents on three model tiers (route and replay, scored by code), and the from-scratch
   proof on an empty repository; then publish. **Done.** *(Superseded 2026-12-12: the publish to
   Laticent/skills never reached `main`; the kit now waits, held back, as Cabina.)*
   - *Route eval, 2026-12-09:* 50 cases (2 per skill, 4 that need none), subagents on Haiku, Sonnet
     and Opus. First run 50/50 on all three, but the cases sat in menu order, so position gave the
     answer away; the prompt now shows them seeded-shuffled under neutral ids. Shuffled: 49/50 on all
     three, the same miss everywhere: a plain bug fix routed to no skill (or `branch-and-pr`), not
     `operating-mode`. A description defect, not a model one; the description now names ordinary
     coding tasks. Rerun: 50/50 on all three.
   - *Replay eval, 2026-12-09:* 8 incidents as four-way choices (right option never the longest),
     without and with the skills, on all three models. Without: 8/8 on all three. With: Sonnet and
     Opus 8/8; Haiku 7/8, choosing a "lazy import" option that my rewrite had left legitimate (a case
     defect, fixed: the option now plainly dodges the gate); rerun 8/8. **Finding: the format is
     saturated.** Spelled-out options let any capable model pick the right move, so it cannot show
     what a skill adds; it stays as a guard against a skill that makes a model worse. The value test
     is the from-scratch proof, where no one hands the model the options.
   - *From-scratch proof, 2026-12-09 (owner's scope: Sonnet, with and without the kit):* a seed
     library, a feature spec, a hidden acceptance test, scored by `evals/scratch/score.mjs`. Both runs
     scored 6/6 on outcomes (pushed and clean, tests green, hidden acceptance, failing arm, a hook that
     blocks a failing test, a short index). The kit won only its own conventions (PR evidence with an
     UNVERIFIED line, the adapter: 2/2 against 0/2), at 116k tokens and 3 minutes against 75k and 44
     seconds, and 34 files (+1,049 lines) of setup. **Findings, fixed:** bootstrap's L0 list had ten
     items and the agent built all ten around ten lines of code; L0 is now five pieces, the rest added
     when its first case arrives. It also pushed the setup straight to `main`; bootstrap now lands
     setup through a PR. The index template pointed at files L0 no longer makes; it now lists only
     what exists. Scorer fairness fixes found on the way: run hooks instead of reading them, accept a
     pre-push guard, revert only the feature's own code for the arm, count CLAUDE.md and AGENTS.md
     together. **What this does not show:** the kit's claim is over many sessions and months
     (handoffs, relay, verification honesty under pressure); a one-shot small task cannot measure
     that. UNVERIFIED: the skills loaded through Claude Code's plugin loader (the run read them by
     path).
   - *Rerun with the fixed kit, 2026-12-09 (owner's word: "Rerun, then publish"):* setup on its own
     branch (13 files, +244 lines, against 34 and +1,049), the change cut from `main`, `main`
     untouched; 90k tokens and 72 seconds. Scored on the end state the human gets (setup merged,
     then the change): 6/6 outcomes, 2/2 kit. One gap: both branches edited the README, the merge
     conflicted, and the PR named the merge order but not the overlap; bootstrap now says to run the
     conflict check against the open setup branch and name any overlap.
   - *Card checker, 2026-12-09 (MEDIUM), raised:* every model reply and scorer output is now in
     [`evals/`](2026-12-09-agentic-process-kit/evals/) and re-scores by code (`scores.txt` in each
     folder; the first, unshuffled routing run is not kept: its ids no longer map). The plugin
     install is verified, not assumed: `claude plugin validate`, marketplace add, install and a live
     Haiku session that loaded the handoff skill and ran its script through `<plugin>`
     ([`evals/install.txt`](2026-12-09-agentic-process-kit/evals/install.txt)). `<plugin>` is now
     defined in each skill that uses it. `evals/scratch/` (the answer key) no longer ships in the
     plugin; both proof runs had `evals/` removed from their copy of the kit, so neither could read
     it. The "nothing unverified" loophole in the PR check is closed. Corrected: the run without the
     kit changed 13 files (+174), about the size of the fixed kit's 13 (+244); the first kit run's 34
     files (+1,049) was the outlier. Declined: a `version` in `plugin.json`, which the validator
     suggests: a pinned version freezes installed copies (`kit-repos.test.js` keeps it out for every
     plugin).

## Publishing as Cabina (2026-12-12)

The owner chose to publish the kit as its own product rather than beside `design` in Laticent/skills,
and to say plainly where it was measured. Laticent/cabina exists (private, empty) and the kit-repos
GitHub App can write to it; no new secret.

- **Shape.** `tools/build-kit-repos.mjs` writes `dist/kit-repos/cabina/`: a one-plugin marketplace
  named `cabina` (`.claude-plugin/marketplace.json`), the plugin at `plugins/cabina/`, and a README that
  leads with its description and carries the "Measured inside Lattice only" label. The description is
  interim (owner, 2026-12-12, choice D3 on #4058): "Run a fleet of AI coding sessions without babysitting
  them: one place to steer them, a separate checker grading every change, and no work lost when a session
  dies." The afk-window and "checked by code" claims return once the cabina-core plan (K2, K5) makes them
  true in the shipped core.
  Laticent/skills goes back to `design` alone. The kit builder names the plugin `cabina`, and its leak
  check now allows only `Laticent/cabina`: the old `Laticent/skills` coordinates would be a leak.
- **The switch.** `CABINA_PUBLISHED`, **off**. While it is off, the assembler writes no `cabina/`
  folder, and `publish-kits.yml` asks the App for a token to, and pushes to, only the folders the
  assembler wrote. Turning it on is a one-line change that merges on the owner's word.
- **Verified 2026-12-12:** on a generated copy, `claude plugin validate` lists all 23 skills and 15
  agents as `cabina:*`, and `marketplace add` and `install cabina@cabina` install and enable the plugin
  through Claude Code's own plugin manager; no live session used a `cabina:*` skill ([`evals/install-cabina.txt`](2026-12-09-agentic-process-kit/evals/install-cabina.txt)).
  The earlier [`install.txt`](2026-12-09-agentic-process-kit/evals/install.txt) is the same check
  under the old name.
- **Before the switch goes on,** every claim in the README and the repository description must hold
  in the generated kit, each checked against the files that ship: one place to steer the sessions; a
  separate checker grading every change; no work lost when a session dies. A claim that does not hold
  is cut or fixed first, and a returning claim (the afk window, "checked by code") is checked the same
  way when it comes back.

Later and separate: Lattice adopts the kit for itself, with its own rules as the Lattice adapter, which
would cut its own process prose by most of the 113k tokens.
