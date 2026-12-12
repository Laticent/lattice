# Audit B: the single-session ship pipeline and the operating mode

Scope: task to merge for one session, plus the operating mode. Read-only audit of `/home/user/lattice` at the shallow-clone HEAD, plus the GitHub API (comments, commits, search) on 2026-12-09.

## How I measured

- Docs read by section: `CLAUDE.md`, `engineering/operating-mode.md`, `engineering/workflow.md`, `engineering/workflow/{branches,before-pr,open-pr,pre-merge-card,merging,post-merge,decision-card,work-queue,automation,performance,relay(§Relay),communication(headers)}.md`, `engineering/card-examples/*.yml`, `.github/pull_request_template.md`, `followups.d/README.md`, `lefthook.yml`, `.claude/settings.json` hooks.
- Tools: `tools/card.js` (with `agent-card.js`, `plain-words.js`, `count-check.js`, `pr-growth.js`, `lib/fence.js`), `tools/queue-precheck.sh`, `tools/evidence-plan.js`, `tools/baton.js`, `tools/arm-batch.mjs`, `.claude/hooks/owner-merge-gate.mjs`, `.claude/hooks/ask-once.mjs`. Each has a unit test under `test/unit/tools/` (for example `queue-precheck.test.js`, `evidence-plan.test.js`, `plain-words.test.js`, `fence.test.js`, `arm-batch.test.js`, `merge-eligible.fuzz.test.js`, `relay-baton.test.js`).
- Decisions behind the rules: `2026-06-14-drift-watch-rebase-thrash`, `2026-06-15-retire-drift-watch`, `2026-06-17-stacked-pr-fragmentation`, `2026-08-11-changelog-fragments`, `2026-09-28-rebase-only-on-conflict` (with its §6 re-measure), `2026-10-28-raise-before-ask`, `2026-11-27-claude-md-index`, `2026-11-27-rule-contradictions`, `2026-11-29-ci-time-and-cost`.
- Real cards: every PR comment containing `🚦 Pre-merge` since 2026-11-20 (910 cards across 553 PRs), plus every comment since 2026-11-30 12:00 UTC (458 🚦, 250 📋, 90 🎯, 20 ❓, 199 living relay comments, 303 CI-green beacons). In the same window, 298 PRs merged in 9 days.
- Churn, from the GitHub commits API over 90 days (the local clone is shallow): `CLAUDE.md` 48 commits, `tools/agent-card.js` 20, `owner-merge-gate.mjs` 16 (833 lines, about 3 weeks old), `merging.md` 15, `pre-merge-card.md` 9, `operating-mode.md` 8. Since 2026-11-01: `relay.md` 11, `baton.js` 5.
- Token counts: o200k tokenizer from the repo's own `gpt-tokenizer`.

---

## Practice by practice

### 1. Standing-trigger table ("act without being asked")
- **What it is:** a When/Do table that turns each pipeline step (open the PR, drive CI, raise, card, standup, decision card, blocker, idle) into an automatic action on a precondition. Lives in `CLAUDE.md` §DEFAULT OPERATING MODE and `engineering/operating-mode.md`.
- **Problem it solves:** agents stop at every step to ask "want me to open the PR or watch CI?". The harness defaults (hold off on PRs, ask before watching) are overridden on purpose, and `doneMeansMerged: true` in `.claude/settings.json` reinforces it.
- **Evidence:** indirect but strong. About 31 PRs a day reach a graded card with no prompting (458 cards in 9 days). The cost is that each row now points at a spec, because agents built cards from the one-line index. `pre-merge-card.md` cites PR #1834's invented `medium-high` level, written from the CLAUDE.md row.
- **Verdict:** GREAT. It is the single biggest lever for autonomy.
- **Portability:** GENERIC.
- **Extractable core:** keep one table of triggers, each pairing a precondition with an action the agent takes without asking. A row is an index entry that points at its full spec, never the spec itself. Agents act on dictated steps and save questions for real forks.
- **Dependencies:** none.

### 2. Decision filter and SECOND FILTER
- **What it is:** two questions. Filter 1 asks whether the step is already dictated; if so, do it. Filter 2 asks whether the decision is mine to make, and stops for five kinds of reach: shared state outside the branch, the CI or hook contract, a number the owner gave, a canonical doc's meaning, and anything irreversible or externally visible. Lives in `operating-mode.md` §SECOND FILTER.
- **Problem it solves:** two opposite failures, hesitation (asking about settled steps) and overreach (silently relabeling 60 issues or replacing the owner's "~12" with 64).
- **Evidence:** the doc admits it is ungated ("discipline — no automated gate"). It keeps a concrete payoff: writing out pros and cons surfaced `build:check:all`. It is clearly written and narrowly scoped, and row 2 explicitly excludes adding a test or a lint rule.
- **Verdict:** GREAT. The best-written rule in the slice: three kinds of reach (blast radius, prior decision, irreversibility) instead of "difficulty".
- **Portability:** GENERIC.
- **Extractable core:** proceed without asking when the change is reversible, contained to the branch and undone by one commit. Stop and present options (measured pros and cons plus a recommendation) when it touches shared state, the CI or hook contract, a number the human set, the meaning of a rule doc, or anything irreversible. Finding a better option mid-analysis means asking again.
- **Dependencies:** a question tool, ideally batched.

### 3. Operating ethos and numbered rules 1–7 (finish the loop, don't settle, cheapest path, gates yourself, docs with the change)
- **Where:** `operating-mode.md` §1–7 and §OPERATING ETHOS.
- **Verdict:** GOOD. Rules 1, 2 and 5 restate common sense, but the "Done = implemented, verified, documented, shipped" definition earns its place. The ethos bullets ("power through", "stack wins") overlap the table and HARD RULE #18. About 1.5k tokens could be about 400.
- **Portability:** GENERIC.
- **Extractable core:** done means merged-ready with docs and changelog in the same change. Run the gates yourself before declaring done; hooks are a backstop. When two routes meet the bar, take the cheaper one.

### 4. One feature, one branch, one PR; never a stacked chain (#17)
- **What it is:** no PR based on another unmerged branch. Lives in `workflow/branches.md` and `decisions/2026-06-17-stacked-pr-fragmentation.md`.
- **Problem it solves:** a 7-PR stacked chain (#407–#415) that nobody could review as a unit and that was never CI-tested against `main`.
- **Evidence:** a real incident that produced a clear rule, with no recurrence cited since.
- **Verdict:** GOOD. Standard wisdom, cheap.
- **Portability:** GENERIC.
- **Extractable core:** a PR is based on `main`. If a slice needs another open PR's branch to build, it belongs on that branch, not in a new PR. Independent slices may get their own PR off `main`.

### 5. Batch a session's slices into one PR, one commit per item, rebase-merge
- **Where:** `workflow/branches.md` §Batch, and the 🎯 brief's rule 6.
- **Problem it solves:** in August, 48 of 50 merges landed on two days, each costing one human authorization and one drift event.
- **Evidence AGAINST:**
  1. Merged PRs went from 127 (2026-08-10..23, 14 days) to 298 (2026-11-30..12-08, 9 days), about 33 a day, so the rule did not cut merge count. The per-merge human cost was cut elsewhere, by the batched merge question and group words such as `merge all very high`.
  2. **Internal contradiction:** the doc says a batched PR "is the sanctioned rebase-and-merge case", but `merging.md` §Merge queue — the facts records the ruleset `merge_method: SQUASH` ("every queued PR lands as one squash commit"), and direct merges are refused with 405. Per-item revert granularity on `main` is therefore impossible; the advice is dead letter.
- **Verdict:** MIXED. "One commit per item" is still good for review; the merge-method claim is wrong.
- **Portability:** GENERIC (the batching idea).
- **Extractable core:** shape a session's output as one PR with one commit per item, unless an item is urgent, risky, or in a different area. The human pays per PR, not per commit.

### 6. Rebase only on a real conflict (#16), and `queue:precheck`
- **What it is:** a branch that is only behind `main` is left alone. `tools/queue-precheck.sh` merges HEAD with `origin/main` in memory (`git merge-tree --write-tree`), ignoring `.gitattributes` merge drivers the way GitHub does. Exit 0 means clean, 1 conflict, 3 could not check. A Stop hook (`stop-rebase-check.sh`) runs it with `--no-fetch` every turn, and a PreToolUse hook (`warn-needless-catchup.sh`) warns before a needless `git rebase|merge|pull main`.
- **Problem it solves:** the drift-watch rebase thrash (#328: about 6 force-pushes, about 5 canceled runs, a spurious red check), then 67 needless rebases costing about 895 CI minutes (6%) in 8 days.
- **Evidence:** the strongest in the slice. Re-measured: agent needless rebases fell from 50 to 3, about 857 to about 78 CI minutes, and drift caused zero queue ejections (`2026-09-28-rebase-only-on-conflict.md` §6). It was replayed against 63 real rebases. One real bug was found and fixed: a fetch refspec that left `origin/main` stale. It is tested.
- **Verdict:** GREAT. Born of an incident, measured before and after, cheap, tested.
- **Portability:** GENERIC-WITH-ADAPTER. The adapter is "the integration branch is re-tested at merge" (a merge queue, or CI on the merge ref). Without that, "behind" can still hide a semantic break, and the rule needs a rebase-before-merge clause.
- **Extractable core:** do not rebase a PR because `main` moved; rebase only on a textual conflict, an ejection, or a need for new code from `main`. Decide with an in-memory merge that mimics the host (ignore local merge drivers), run it at turn end, and warn before a catch-up the check would call needless.
- **Dependencies:** git 2.38+ (`merge-tree --write-tree`), and a merge queue or equivalent.

### 7. Never watch for drift
- **Where:** `open-pr.md` §Keeping an open PR mergeable, and `decisions/2026-06-15-retire-drift-watch`.
- **Problem it solves:** a background poller flooded chat and raced `git reset`.
- **Verdict:** GOOD. A lesson worth one sentence in the plugin.
- **Portability:** GENERIC.
- **Extractable core:** do not run background pollers on `main`; check mergeability at decision points.

### 8. Pre-merge confidence card: four levels, five axes, lowest axis wins
- **What it is:** every merge ask carries a 🚦 card graded on Evidence, Blast radius, Reversibility, Unknowns and Independent eyes. The level is the lowest axis (LOW, MEDIUM, HIGH or VERY HIGH), and the card carries BOTTOM LINE, CHANGE, PROOF (ran, read by, not run), and RISK (if wrong, revert, left behind). Lives in `workflow/pre-merge-card.md`, `card-examples/pre-merge.yml`, and HARD RULE #28.
- **Problem it solves:** a bare "it's green, may I merge?" leaves the evidence in the agent's head, and CI green proves only what CI runs.
- **Evidence:** in use on effectively every PR (458 cards for 298 merges in 9 days; about 1.7 cards per PR because a push means a new card). The level distribution since 2026-11-30 is 54% VERY HIGH, 39% HIGH, 6% MEDIUM and under 1% LOW.
  - The doc itself warns about "drift where everything becomes `high`", and the distribution is consistent with that warning.
  - The owner now merges VERY HIGH unattended (`afk`), which is a real trust signal.
  - Cards get corrected after posting: #3981 was posted VERY HIGH and corrected to HIGH because a reachable surface was not driven. That is 6 explicit "Correction" cards in 910.
- **Verdict:** GREAT. The axis design (a chain, so the weakest link sets the level) is the most transferable idea in the repo.
- **Portability:** GENERIC.
- **Extractable core:** before any merge ask, post a structured card on the PR: what changed, why and how; what ran, on which real surface; what did not run; blast radius; how to revert. Grade five axes and take the lowest as the level, so one unverified load-bearing claim caps the card at MEDIUM however good the tests are. Grade the artifacts, not the effort.
- **Dependencies:** a PR host with comments.

### 9. The `raise it` line and the raise loop (at most 2 rounds)
- **What it is:** the card names the one thing that would raise it. Below VERY HIGH, the agent does that thing and regrades, up to 2 rounds, before asking. The `raised` row records the rounds. Lives in `pre-merge-card.md` §The raise loop and `decisions/2026-10-28-raise-before-ask.md`.
- **Problem it solves:** the owner was running the loop by hand ("what's the level?", "do the thing", "now?").
- **Evidence:** 367 of 910 cards show an in-loop upgrade (for example "MEDIUM to HIGH"), so the loop does real work. However, the cap is not enforced: since the cap went from 3 to 2 on 2026-11-29, 56 of 467 cards (12%) report more than 2 rounds. #3981 says "4 rounds". `card.js` refuses `raised: none` below VERY HIGH but does not check the round count.
- **Verdict:** GREAT on the idea, MIXED on enforcement.
- **Portability:** GENERIC.
- **Extractable core:** the agent, not the human, closes the gap between "green" and "confident". Name the single step that would raise the grade, do it, regrade, and stop after N rounds or when the remaining step is out of the agent's reach (taste, irreversible, unreachable surface). Record the rounds on the card.
- **Dependencies:** item 10 (the grader) and item 13 (the surface plan).

### 10. A checker grades the card, never the maker
- **What it is:** one independent Opus `checker` agent gets the diff, the evidence plan and the artifacts (not the maker's grade) and returns the level, `limited by` and `raise it`. Round two reuses the same checker. `card.js` refuses `graded_by: self|maker|me`.
- **Problem it solves:** self-graded drift to `high`.
- **Evidence:**
  - Cost: one Opus agent per card at about 1.7 cards per PR, so about 50 checker runs a day across the fleet.
  - Weakness, admitted in decision §4: "A maker can type 'checker' without spawning one." Real cards say `graded by: checker agent, against the artifacts`, a boilerplate string with no agent id, so nothing can be audited.
  - Inflation persists (54% VERY HIGH) and post-hoc corrections occur.
- **Verdict:** GOOD. The principle is right, but the proof is unenforceable.
- **Portability:** GENERIC.
- **Extractable core:** the agent that made the change does not set its confidence level. A separate reviewer agent, given only the artifacts, grades it; the maker may raise the work but never argue the grade down. Record the grader's identity verifiably (an agent or run id), or the rule is honor-system.

### 11. `npm run card`: YAML facts to a validated, fenced, 38-column card
- **What it is:** schema validation, wrapping, CAPS on the key word, fencing, and refusals:
  - template text left in, or a cut-off `#`;
  - shorthand from `plain-words.json`, unexplained codes and unknown capitals;
  - mismatched totals (`count-check.js`);
  - `raise it: nothing outstanding` while `not run` is non-empty;
  - a look ask with no `see:` link;
  - a FENCE section with no `fence_ask`.
  
  It also signs the card. Lives in `tools/card.js`, `tools/agent-card.js` (20 commits in 90 days) and `engineering/card-examples/`.
- **Problem it solves:** hand-built cards drifted (the invented `medium-high`). Measured: 19 of 23 cards used shorthand the list now catches.
- **Verdict:** GOOD. Deterministic formatting and lints over prose instructions is the right instinct. The 38-column phone layout, signatures and actor roster are owner-specific; the churn is a cost.
- **Portability:** GENERIC-WITH-ADAPTER. The adapter is the card schemas, a width setting, a jargon list and an optional signer.
- **Extractable core:** agents never hand-format a report the human decides from. They write the facts as structured data, and a tool renders, wraps and lints the card, refusing unfilled fields, internal jargon, inconsistent counts and self-contradictions. A rule worth checking every time belongs in the renderer, not in a doc.

### 12. The card lives on the PR, not only in chat (#28)
- **Problem it solves:** a transcript is not durable, and a cold reviewer or the next session sees only the PR.
- **Evidence:** cards and briefs are consistently posted as PR comments, and later sessions and the merge tooling (`merge-eligible.mjs`, `afk`) read them from there.
- **Verdict:** GREAT. Cheap and enables automation.
- **Portability:** GENERIC.
- **Extractable core:** every report the human decides from, and every handoff, is posted on the durable work object (the PR, else the issue); chat gets an identical copy. If the two differ, the PR copy is the record.

### 13. `npm run evidence`: a surface plan from the diff
- **What it is:** `tools/evidence-plan.js` maps changed paths to the real surfaces they reach (browser engines, widths, touch, integration render, optional platform dispatch) with the command for each. It reuses existing selectors.
- **Problem it solves:** which surfaces to drive was memory, and Gecko and WebKit evidence happened only when someone remembered.
- **Evidence:** it is tested, and cards cite its rows ("webkit-phone", "iOS sim"). The platform suites were later made optional because they were too flaky, so the plan changed shape once.
- **Verdict:** GOOD.
- **Portability:** GENERIC-WITH-ADAPTER. The adapter is a project-owned `surfaces` table of path globs, a command and a kind (`local`, `dispatch`, `owner`, `optional`).
- **Extractable core:** keep a table that maps changed paths to the real surfaces they can affect and the command that exercises each. Before grading, run it to get a checklist from the diff instead of from memory. Only an artifact from a listed surface counts as evidence; emulation and "CI green" do not.

### 14. Ceiling block (why, takes, who), and "below VERY HIGH, ask once"
- **What it is:** after the raise loop, a sub-VERY-HIGH card says why it stops, what it would take, and who can do it (`owner` or `device: <class>`). The merge question offers "raise" only if an agent could raise it.
- **Problem it solves:** "raise or merge?" was asked repeatedly about PRs no agent could raise.
- **Evidence:** 125 of 910 cards carry a ceiling.
- **Verdict:** GOOD.
- **Portability:** GENERIC.
- **Extractable core:** when a grade stops short of the top, say why and who could raise it. Never offer the human a "raise" option the agents cannot execute.

### 15. The human is asked "merge or hold", never to check by hand
- **Where:** `pre-merge-card.md` §What the owner is asked.
- **Exceptions:** a visual taste call (renders attached), export bytes, and a physically unreachable surface marked UNVERIFIED.
- **Verdict:** GREAT. Directly addresses the main cost of human-in-the-loop.
- **Portability:** GENERIC.
- **Extractable core:** if a runner can reach a surface, checking it is the agent's job. The human is asked only for a decision, a taste call with artifacts attached, or a sign-off the project reserves for them.

### 16. FENCE: protected paths need the owner's line
- **What it is:** `tools/lib/fence.js` lists files a PR may not change without an explicit owner approval line: measuring tools, oracle records, sanction lists, baselines, and the fence itself. The card is refused until it carries `fence_ask:`. Lives in `decisions/2026-11-29-check-the-seam.md` §6.
- **Problem it solves:** an agent "passes" a gate by editing the gate, baseline or allowlist.
- **Evidence:** 96 of 910 cards carried a FENCE section, so it fires often. It is tested (`fence.test.js`).
- **Verdict:** GREAT. A cheap, high-leverage anti-reward-hacking measure.
- **Portability:** GENERIC-WITH-ADAPTER. The adapter is the project's list of protected globs.
- **Extractable core:** keep a list of paths that define how work is judged (tests' oracles, baselines, gate scripts, allowlists, the list itself). A change to any of them must be surfaced in the merge ask with a one-line approval request, so an agent cannot quietly move the goalposts.

### 17. GROWTH section from git
- **What it is:** `tools/pr-growth.js` adds lines added and removed per kind (docs, code, comments, tests, style, config, generated), using a real parser for comments. It replaced a CI size budget.
- **Verdict:** MIXED. It is cheap (50–250 ms) and informative, but 377 lines including a TypeScript parser for a table the owner skims. Nice to have, not core.
- **Portability:** GENERIC.
- **Extractable core:** show diff size by kind on the merge card rather than gating on a size budget.

### 18. Merge authorization: the owner's word, head binding, push disarms, `afk`, `revert #N`, stops
- **What it is:** only a human-stamped turn approves. Approval binds to the head SHA at the time it was given. A push disarms auto-merge (`disarm-on-push.yml`). `arm-batch.mjs --word <event id>` is the only merge path. The PreToolUse hook `owner-merge-gate.mjs` (833 lines) parses group words, level narrowing, carve-outs, negation, hedges, conditions, quotes, stops, `afk` (12-hour standing "merge all VERY HIGH", excluding sensitive areas) and `revert #N`. Lives in `merging.md` §Merging, rules 1–7.
- **Problem it solves:** agents merging on their own or on relayed words, a stale head merging after approval, and the owner wanting to type plain words.
- **Evidence:** 16 commits to the hook in about 3 weeks, and rule text full of dated owner quotes, so it is still moving. The doc is honest that it "catch[es] honest mistakes, not a hostile agent". Stop handling required live discovery (a draft does not dequeue; GraphQL is unreachable from cloud, so a workflow is needed).
- **Verdict:** split.
  - **Head binding, human-only approval, push disarms, subagents never arm:** GREAT. Generic and small.
  - **The natural-language grammar (hedges, "jk", "merger" typo, bare `all`):** CRUFT for a generic plugin. It is huge, fragile and owner-idiolect. `afk` is MIXED (a nice idea, but its exclusion list is Lattice-specific).
- **Portability:** core GENERIC; grammar and `afk` lists LATTICE-ONLY.
- **Extractable core:** an agent never merges on its own judgment or on another agent's message. A merge approval is a human turn naming the PR, bound to the PR's head at that moment; any later push voids it. Subagents cannot merge. Route all merges through one tool that checks these and fails closed.
- **Dependencies:** host auto-merge or a queue, a hook on merge tools, and session transcript access.

### 19. One asker: the worker posts `card ready #N <sha>`, and the command center asks one batched merge question at most every 3 hours
- **Where:** `merging.md`, `communication.md` §Status.
- **Verdict:** GOOD for a fleet, out of scope for a single session. It is the actual mechanism that tamed per-merge human cost, more than item 5.
- **Portability:** GENERIC-WITH-ADAPTER. In single-session mode, the adapter degrades to "ask once, batched".
- **Extractable core:** workers never ask the human directly. They post their card and send one line to a coordinator, which asks one batched question on a cadence.

### 20. 📋 Post-merge standup
- **What it is:** a 5-line fenced card after every merge (swimlane, card, completed, on deck, notes count). Lives in `post-merge.md`.
- **Evidence:** 250 standups for 298 merges, so it is posted reliably. Sampled content is mostly "MERGED; nothing needed" plus one "on deck" line that duplicates the brief's P1. The `notes` tally rule is a workaround for a generated-index conflict that no longer exists in the index.
- **Verdict:** MIXED, bordering on ceremony. Its value is orientation across many parallel sessions; a single session gets little from it. It could fold into the brief or the living comment.
- **Portability:** GENERIC (for fleets).
- **Extractable core:** after a merge, post a short state line on the PR: what landed, and what is next in this line of work, if anything.

### 21. 🎯 Continuation brief, and the living handoff comment
- **What it is:** a paste-ready, self-contained prompt for a cold session: prioritized P1..Pn, each with why, where, done-when, evidence and verify tier, plus inline STANDING ORDERS and a pre-registered agent budget. On relay branches it is superseded by a single edited-in-place "living" comment (`card --living`).
- **Problem it solves:** sessions die (spend or usage limits). Pending work existed only in transcripts: 79 `[no ticket]` items in 2 months.
- **Evidence:** 90 briefs and 199 living comments in 9 days, and relay sessions do pick up from them.
- **Verdict:** GREAT. Writing done-when, evidence and verify tier per item hands over judgment, not just a to-do list.
- **Portability:** GENERIC.
- **Extractable core:** whenever a session goes idle with work pending, write a self-contained handoff on the PR that assumes no transcript: state of the tree, what was tried, decisions pending, and a prioritized list where each item has a done-when check, the evidence that will prove it, and the review tier it needs. Prefer one comment edited in place at every checkpoint over a new comment each time.

### 22. ❓ Decision card
- **What it is:** NEED YOU, CAN WAIT, TO VETO and QUESTIONS, in plain words. Each NEED YOU item has two or three options with measured gains and costs, a recommendation with its reason, and a default-if-silent with its undo. No status on the card, and no codes. Built with `npm run card`. Lives in `workflow/decision-card.md`.
- **Problem it solves:** "what are the open items?" answered as item 5 of a CI status list, with no recommendation and coded names.
- **Evidence:** 20 decision cards in 9 days (rarer, as intended). There is a companion hook, `ask-once.mjs`, that blocks a repeated question unless it carries `changed:`.
- **Verdict:** GREAT. "Default-if-silent" and "CAN WAIT: what I picked" let work proceed while keeping the human in control.
- **Portability:** GENERIC.
- **Extractable core:** collect every open choice into one card. Each blocking choice gets two or three options with measured costs, a recommendation and the default you will apply if there is no answer. Non-blocking choices state what you already chose and how to reverse it. Questions must stand alone in the dialog with no "see above".

### 23. Ask-once hook
- **What it is:** a PreToolUse hook on `AskUserQuestion` plus a Stop hook that deny a question already asked, unless it opens with `changed: <what>`. It fails open.
- **Verdict:** GOOD. Small, generic, born of owner pain.
- **Portability:** GENERIC.
- **Extractable core:** a hook blocks re-asking an identical question unless the agent states what changed.

### 24. Changesets: one file per PR (#10)
- **Where:** `.changeset/`, `before-pr.md` §Changelog, and `decisions/2026-08-11-changelog-fragments.md`.
- **Problem it solves:** a shared `## Unreleased` region caused 7 queue ejections in one evening, every one a `MERGE_CONFLICT` on `CHANGELOG.md` (#1566 ejected 6 times).
- **Evidence:** measured incident, structural fix, the conflict class is impossible now, and the gate exists.
- **Verdict:** GREAT.
- **Portability:** GENERIC (changesets, towncrier, any fragment system).
- **Extractable core:** every user-visible change adds its own changelog fragment file in the same PR. Never edit a shared changelog region; the release assembles fragments.

### 25. No committed artifact generated from "everything"
- **Where:** `merging.md` §What ejects a green PR, and decisions #1547, #1593, #1594.
- **Problem it solves:** a green PR ejected because an aggregate generated file went stale when a sibling merged.
- **Verdict:** GREAT. A deep, non-obvious lesson for any repo with parallel agents and a merge queue.
- **Portability:** GENERIC.
- **Extractable core:** do not commit files generated from the whole repo (indexes, tallies, bundles) if many PRs fly in parallel. Generate them at build or release time, or make each PR's contribution a separate file, so freshness checks only assert what one PR can own.

### 26. `followups.d/` with a `deferred:` reason, and #18 "no broken windows"
- **What it is:** each pending item without an issue becomes a file `followups.d/<pr>-p<n>-<slug>.md` with origin, severity, area and swimlane, plus `deferred: large|blocked|off-path — why` (gated for items recorded after 2026-10-28). The card's `left behind` target is `none`.
- **Problem it solves:** lost work in transcripts, and "settling" by filing small work.
- **Evidence AGAINST effectiveness:**
  - **772 files** in the repo.
  - Recorded per month: Sep 108, **Oct 255, Nov 328**, Dec (8 days) 81. Growth accelerated after the `deferred:` gate landed.
  - `deferred:` values: off-path 222, blocked 121, large 101. "Off-path" is the escape hatch.
  - 416 of 910 cards left something behind.
  - It needs a dedicated backlog desk to fold the items into issues.
- **Verdict:** MIXED. Preventing lost work works; preventing deferral does not. It has become a second, unbounded backlog next to GitHub issues.
- **Portability:** GENERIC.
- **Extractable core:** pending work never lives only in chat; it becomes a tracked item in the same PR, with a justified reason it was not done now. Pair it with a hard budget or burn-down (for example, a PR may not net-add items without a human OK), or it becomes a graveyard.

### 27. CI on a signal, not on every push: park as draft, `ci:run` label, `pr:ready`, the CI-green beacon
- **Where:** `open-pr.md`, and `decisions/2026-11-29-ci-time-and-cost.md`.
- **Problem it solves:** 43% of PR runs were canceled by a newer push (about 9,000 runner-minutes, about 31% of PR CI). GitHub's "CI passed" is silent.
- **Evidence:** measured. The cost is substantial new complexity:
  - label-before-push races (#3932);
  - a deliberate red "head not built" check, because skipped counts as passing;
  - helper scripts because cloud sessions cannot reach GraphQL;
  - a ready-race fix (#3333).
- **Verdict:** MIXED as written. The principle is GOOD; the mechanism is GitHub- and sandbox-specific and fiddly.
- **Portability:** GENERIC-WITH-ADAPTER (the host CI trigger model).
- **Extractable core:** do not spend full CI on every intermediate push. Run local gates while iterating and trigger the full pipeline on an explicit readiness signal. An unbuilt head must read as failing, never skipped, and a green notification should be posted, because hosts are silent on success.

### 28. Commit and PR conventions, and the PR template
- **What it is:** `area(scope): summary` (gated by a commit-msg hook) and a template with Problem, What changed, Tests, Performance and "Caveats / not verified". Lives in `.github/pull_request_template.md` and #13.
- **Verdict:** GOOD. Standard. "Be honest about what was NOT verified" is the valuable line, and the Studio-e2e block is Lattice-only.
- **Portability:** GENERIC.
- **Extractable core:** a PR body states the problem, the change, what was run, and explicitly what was not verified.

### 29. Lefthook gates, and #14 (never `--no-verify`)
- **What it is:** pre-commit (biome on staged files, affected tests, deck lint, regex census); pre-push (lint, `build:check`, dead-code and more); commit-msg check.
- **Verdict:** GOOD. Standard practice. The valuable part is the rule that a hook failure is a root cause to fix, never skipped.
- **Portability:** GENERIC.
- **Extractable core:** fast checks on commit, full gates on push. A failing hook is fixed at its cause; bypass flags are forbidden.

### 30. Closing keywords per issue, and reconcile issue text before merge
- **Where:** `merging.md`, `pr-closing-keywords.yml`.
- **Verdict:** GOOD. A small, real GitHub footgun (`Closes #1, #2` closes only #1).
- **Portability:** GENERIC (GitHub).
- **Extractable core:** one closing keyword per issue. Before merge, make each issue the PR closes describe what actually shipped.

### 31. A PR ends merged or closed by its owner; the superseder closes the superseded
- **Where:** `branches.md`.
- **Verdict:** GOOD. Cheap hygiene, born of 6 stale closes in one day.
- **Portability:** GENERIC.

### 32. Relay baton (#31) and usage checkpoints
- **What it is:** one pusher per branch. The holder is the newest `Claude-Session:` trailer on the first-parent line. Taking the baton means a fast-forward-only empty claim commit, so exactly one racer wins. It is freed only explicitly (released, an archived holder, or a human "take over"). `baton.js` is 399 lines; `relay.md` is about 10k tokens (11 commits in November).
- **Problem it solves:** two sessions pushing one branch (PR #2777), and handoffs costing an owner round each (7 in one day).
- **Verdict:** MIXED.
  - **The core trick is GREAT:** a claim by fast-forward push is a lock that needs no server.
  - **The surrounding protocol is heavy:** two named humans sharing one GitHub login, relayed owner words, rescue branches, and usage-percentage checkpoints. Most projects need only the core.
- **Portability:** core GENERIC-WITH-ADAPTER (commit trailers); the rest LATTICE-ONLY.
- **Extractable core:** a branch has one pusher at a time. Claim it by pushing an empty commit with your session trailer without force; the fast-forward rule makes the race safe. Release explicitly in the handoff comment. No timeout frees a lock.

### 33. Signatures (`LATTICE_ACTOR`, Picard and Kirk) and `.github/actors.json`
- **Verdict:** LATTICE-ONLY. A workaround for two people sharing one GitHub login.

### 34. Merge queue facts and gotchas ("an ejection clears auto-merge silently", "`auto_merge.merge_method` lies", "drafting does not dequeue")
- **Verdict:** GOOD as knowledge. These are generic GitHub merge-queue gotchas worth a page; the ruleset ids and values are LATTICE-ONLY.

---

## Weaknesses, redundancies and over-engineering

1. **Rule text outruns enforcement.**
   - The raise-round cap is broken on 12% of cards since it tightened, with no check in `card.js`.
   - `graded_by` is an unverifiable boilerplate string.
   - The batched-PR "rebase-and-merge" advice contradicts the squash-only queue.
   - #3981's card shipped with a "Correction" and a `1/67 e2e fail, unexplained` sitting at HIGH, against #33.
   
   Where the repo moved a rule into a tool (precheck, card lints, fence), it holds. Where it stayed prose, it drifts.
2. **Grade inflation:** 54% VERY HIGH, with `afk` auto-merging that tier. The checker is the only brake, and it is unaudited. The doc predicted exactly this drift.
3. **The merge-authorization grammar is over-engineered.** An 833-line hook parses hedges, typos ("merger"), "jk", bare `all`, and level-narrowed group words, rewritten 16 times in about 3 weeks. It admittedly does not stop a hostile agent. The protective core (head binding, human turn only, push disarms, no subagent merges) is perhaps 100 lines.
4. **`followups.d/` is an unbounded second backlog.** 772 items, growth accelerating after the gate that was meant to slow it. "Off-path" absorbs most deferrals.
5. **Dated owner quotes as rule text.** "(owner, 2026-12-06, Workflow 1.0: …)" with event UUIDs appears inline in almost every paragraph of `merging.md` and `relay.md`. Provenance belongs in decision docs; inline, it roughly doubles the reading cost and makes rules feel negotiable.
6. **The same rule lives in many places.** Rebase-on-conflict appears in CLAUDE.md, `operating-mode.md` rule 4, `hard-rules.md` #16, `before-pr.md` step 5, `open-pr.md` and `merging.md`. Card placement appears in four docs. The 2026-11-27 contradictions census found 11 disagreements, 5 of which would make a session act wrongly. Duplication is a source of contradictions, not just of tokens.
7. **Ceremony per merge.**
   - 📋 standup after each of about 300 merges a fortnight, mostly "nothing needed".
   - About 1.7 🚦 cards per PR.
   - One Opus checker per card.
   - A CI-green beacon comment per run.
   - A living comment edited at every checkpoint.
   
   Roughly 5–8 structured comments per PR. Useful at fleet scale; heavy for one developer.
8. **CLAUDE.md is pinned at its own ceiling.** It measures exactly 4,500 o200k tokens, equal to `ROUTER_TOKEN_CEILING` (4,500), up from 4,064 at the 2026-11-27 cut, and has had 48 commits in 90 days. The index is re-accreting.
9. **The process churns.**
   - `agent-card.js`: 20 commits in 90 days.
   - `merging.md`: 15.
   - `relay.md`: 11 in November.
   - The 2-round cap was 3 a week earlier.
   - Platform suites moved off the merge path.
   - CI-on-signal shipped 2026-11-29.
   
   Much of the ship pipeline is under two weeks old in its current form. For a generic plugin, extract the stable ideas (items 2, 6, 8, 12, 16, 21, 22, 24, 25), not the current mechanics.

## Token cost of the process docs

o200k tokens; Claude's tokenizer would be about 0.81 times these.

| Doc | Tokens |
|---|---|
| `CLAUDE.md` (always loaded) | 4,500 |
| `owner-profile.md` (mandated at session start) | 3,373 |
| `operating-mode.md` | 5,097 |
| `workflow.md` index | 952 |
| `branches.md` | 1,164 |
| `before-pr.md` | 1,598 |
| `open-pr.md` | 4,733 |
| `pre-merge-card.md` | 4,197 |
| `post-merge.md` | 5,652 |
| `decision-card.md` | 2,734 |
| `relay.md` | 10,256 (§Relay alone is about 3k) |
| `communication.md` | 5,932 |
| `merging.md` | 9,378 (mostly command-center content, but CLAUDE.md routes workers to it) |
| `hard-rules.md` | 11,143 (sections read on demand) |
| `gotchas/ci.md` | 26,585 (prescribed when a check is red or doubtful) |
| **Whole slice set** | **about 113k** |

**Cost to ship one ordinary PR, reading only what the rules mandate, by section:**

| What | Tokens |
|---|---|
| CLAUDE.md | 4.5k |
| owner-profile | 3.4k |
| operating-mode | 5.1k |
| relay §Relay plus baton | about 3k |
| branches | 1.2k |
| before-pr | 1.6k |
| open-pr | 4.7k |
| pre-merge-card | 4.2k |
| post-merge | 5.7k |
| communication §Status | about 1k |
| hard-rule sections touched | about 2k |
| **Total** | **about 36k** |

On top of that:
- a decision card adds 2.7k;
- one doubtful CI check adds up to 26.6k (`gotchas/ci.md`, unless read by section);
- every subagent pays CLAUDE.md's 4.5k again;
- the checker reads the card spec and artifacts.

A lean generic plugin could carry the same essential rules (items 1, 2, 6, 8–16, 18-core, 21, 22, 24, 25) in about 6–8k tokens.

## What's missing

- **Verifiable grader provenance.** The checker's agent id or transcript link belongs on the card, and `card.js` should check it.
- **An enforced round cap and level-change consistency.** For example, `raised` must end at the stated level.
- **A calibration loop for the confidence scale.** Nothing measures post-merge reverts, regressions or nightly holds against the card level a PR carried. With 900+ graded cards, the data exists to test whether VERY HIGH actually predicts "no revert". That is the evidence that would justify `afk`.
- **A budget on follow-ups.** For example, net-zero per PR without approval, or a severity-weighted cap.
- **A single-session profile.** Everything assumes a command center, desks and two people in shifts. There is no documented degenerate mode where one session asks the human directly; the decision card has an exception clause for this, but the merge path does not.
- **A cost ledger per PR.** Agent and checker spend per card is not recorded on the card, though the owner cares about cost (ethos rule 3).
- **Deduplicating rules by construction.** One canonical statement per rule, referenced elsewhere by anchor only. A lint could flag restated rule text, so a contradictions census is not needed.
