# Audit C — verification, review and quality (Lattice agentic process)

Scope read: `engineering/hard-rules.md` (#14 #18 #19 #23 #25 #27 #28 #32–#34 #36), `engineering/orchestration.md`,
`engineering/model-policy.md`, `engineering/testing.md`, `engineering/decisions/2026-11-06-flaky-tests.md`,
`engineering/quality-assessment.md`, `engineering/visual-review.md`, `engineering/decisions/2026-06-06-layout-audit/`,
all 12 `.claude/agents/*.md`, `.claude/workflows/design-competition.js`, `.claude/settings.json` + `.claude/hooks/`,
`lefthook.yml`, `.github/workflows/ci.yml`, `tools/check-ownership.js` (17,318 lines, 130 `check*` functions, 45
`SANCTIONED_*` allowlists), `tools/{card,agent-card,evidence-plan,affected-tests,count-check,plain-words,css-gate}.*`,
`engineering/workflow/pre-merge-card.md`, `engineering/gotchas/ci.md` (43 entries), decisions
`2026-07-05-orchestration-discipline`, `2026-07-28-model-tiering-retirement`, `2026-10-28-raise-before-ask`,
`2026-07-10-hard-rule-12-retirement`, `2026-11-04-ci-flake-audit`.

Evidence caveat: the clone is shallow (50 commits, back to 2026-12-07), so `git log` churn evidence is unavailable.
Value evidence below comes from the decision records (894 files, ~3M words) and the gates' own tests.
Strong signal: **211 decision files record a checker / trio / red team / inversion catching something** ("the
checker refuted", "the trio caught it", etc.). 213 decision files use an explicit UNVERIFIED mark.

---

## Part 1 — Practice-by-practice

### 1. Verification claim names its surface and carries an artifact (#23)
- **What:** "verified / works / done" is a claim about one running surface and needs an artifact from that surface.
  CI green, jsdom, emulation and harnesses confirm only what they exercise. "Not installed" is not unreachable: install
  it and run it.
- **Where:** `engineering/hard-rules.md` #23; restated as `engineering/testing.md` Part 1 (mission + "fidelity gap");
  enforced socially via `checker.md` §What to verify #3 and the card's Evidence axis.
- **Prevents:** the single most common agent failure: reporting green-by-proxy as success ("tests pass" for a UI
  that never rendered; "CI green" when CI never touched the surface).
- **Evidence:** pervasive. The Nacre decision (`2026-07-20-nacre-preview-loader.md`) marked its perf claim UNVERIFIED
  as "reasoning about compositing, not a device measurement"; three months later that exact claim proved false and
  stalled 4K desktops. The mark was honest and correctly scoped the risk. `visual-review.md` §export: "the
  black-chart export shipped exactly that way" (preview fine, artifact broken).
- **Cost:** low; discipline only, no gate. The real cost is the time to drive real surfaces, which is the point.
- **Verdict: GREAT.** The highest-leverage single rule in the repo and the core of what the owner loves.
- **Portability: GENERIC.**
- **Core:** Every "verified" names the surface (the real UI, the real export, the deployed endpoint, the device) and
  points at an artifact from it (screenshot, output file, log, trace). Unit tests, mocks, emulation and CI green verify
  only what they exercise; say which. A tool you can install is a reachable surface. What you cannot reach is marked
  UNVERIFIED, never "tested".
- **Deps:** none; strengthened by #2 (fidelity-gap vocabulary) and the card.

### 2. UNVERIFIED marking + "not traced is not false"
- **What:** a three-valued honesty vocabulary: verified-with-artifact / UNVERIFIED (unreachable) / NOT TRACED
  (didn't look). Echoed across agents: checker's "what I could not verify" section, fact-checker's `unverifiable`,
  the additive trio's `NOT TRACED`, inventory's "never silently truncate".
- **Prevents:** silent coverage loss; absence-of-evidence reported as evidence-of-absence (the seam-census pilot's
  "capacity never triggers a split" false kill, recorded in the agent prompts).
- **Verdict: GREAT. GENERIC.** Core: every report has a mandatory, never-silently-empty "covered / not covered / why"
  section; "I did not find X" is reported as NOT TRACED with the command that would settle it.

### 3. Fidelity-gap / mission-based test taxonomy
- `engineering/testing.md` Part 1: classify a test by the risk it reduces (unit / integration / system / experience /
  safety), and name each tier's substitutions ("jsdom has no layout", "no real browser timing").
- **Verdict: GOOD. GENERIC.** Short, teaches agents what a green test does NOT prove. Core: for each tier, list what
  it substitutes; a claim is limited by the gaps of the tier that backs it.

### 4. Maker-checker (tier 1) and the verification ladder (#25)
- **What:** tier 0 self-review + gates; tier 1 one independent `checker` on blast-radius diffs; tier 2 adversarial
  trio. Tier boundary is two ordered questions: (1) real blast radius? (2) irreversible, critical or novel? Plus the
  explicit carve-out: **exploration is tier 0; the ladder gates what ships, not what you try.**
- **Where:** `engineering/orchestration.md` §The verification ladder; `checker.md`.
- **Prevents:** both under-verifying risky work and over-verifying routine work (the 53-agent overspend).
- **Evidence:** dozens of decision records where the checker caught a real defect pre-merge (e.g.
  `2026-08-16-studio-toolbar-placement.md` "the checker caught a regression I introduced";
  `2026-10-16-player-as-library-audit.md` "the checker found the first cut of those tests could not fail").
- **Verdict: GREAT.** The two-question decision is crisp and the exploration carve-out protects velocity.
- **Portability: GENERIC-WITH-ADAPTER** — adapter = the project's list of what counts as "blast radius" and
  "irreversible" (Lattice: shared kernel, export bytes, hooks/CI, `OPEN_ROUTER_KEY`).
- **Core:** Default solo + machine gates. If a mistake could reach past the diff, one fresh-context checker reviews it
  before commit. If it is also irreversible, critical or novel, run three separate lenses (attack, invert, verify).
  Prototypes and spikes get none of this until they become depended-upon.

### 5. Adversarial trio: red-team / inversion / checker
- **What:** three separate fresh contexts with three different questions: break it; argue it is the wrong design /
  how would we guarantee failure; refute the load-bearing claims. Never collapsed into one "review" agent. Run on the
  winner only, after the pick.
- **Evidence:** `2026-08-23-changelog-is-a-release-record.md`: a first version built on `git tag` in a tagless shallow
  clone would have downgraded the next release 2.0.0→1.1.0 and deadlocked publish; "the adversarial trio caught it;
  nothing else would have." `2026-07-21-storage-accumulation-diagnostic.md`: "the inversion caught the sharpest class
  of bug — a diagnostic that reassures". `2026-11-12-gecko-srcdoc-rewrite-controller.md`: checker and red team each
  found distinct rows. Three decisions (`2026-10-08-library-trio-before-publish`, etc.) record trio passes that
  found little — honest negative results exist.
- **Cost:** 3 Opus agents at high effort per tier-2 item; bounded by "winner only".
- **Verdict: GREAT.** Inversion in particular is rare and valuable: it is the only lens that catches wrong-frame
  errors ("a flawless implementation of the wrong idea passes every test"). The orchestration doc's observation that
  a trio can harden a wrong thesis (the additive-trio motivation) is an honest limit.
- **Portability: GENERIC.**
- **Core:** For high-stakes work, buy three independent contexts asking three different questions — attack it
  (repro'd breaks), invert it (strongest case it is the wrong thing, then your honest verdict), verify it (refute by
  default). Harden only what will ship.

### 6. Refute-by-default checker posture + CONFIRMED/PLAUSIBLE labeling
- **What:** in `checker.md`: on uncertainty, verdict is refuted/unverified, never "probably fine"; each finding
  labeled CONFIRMED (demonstrated) vs PLAUSIBLE (reasoned); mandatory "verified and held" + "could not verify"
  sections; checker verifies the verification claim itself (#23).
- **Verdict: GREAT. GENERIC.** The "a checker that resolves uncertainty toward approval provides no independent
  signal" line is the whole justification in one sentence.

### 7. Fact-checker four-class verdicts (confirmed / refuted / forward-proposal / unverifiable)
- **What:** fact-checking of design docs, plans and agent outputs against the repo. `forward-proposal` keeps a
  checker from punishing new ideas as "false"; `refuted` reserved for fabrications about current reality; counts are
  verified by counting.
- **Where:** `.claude/agents/fact-checker.md`; duplicated inline in `design-competition.js` FACTCHECK_SCHEMA.
- **Evidence:** layout audit checkers overturned hallucinated values (`anatomyBlock:"quadrant"`), a "cover rescues
  itself" claim, etc. (`2026-06-06-layout-audit/README.md`).
- **Verdict: GREAT. GENERIC.** The `forward-proposal` class is a genuinely novel, transferable idea.

### 8. Pre-merge card: derived confidence, lowest-axis floor, ceiling, raise path (#28)
- **What:** 4 levels (low / medium / high / very high), five axes (Evidence, Blast radius, Reversibility, Unknowns,
  Independent eyes); **the lowest axis wins**; card names the ONE thing that would raise it; below VERY HIGH a
  `ceiling` says why and `who` (owner or a named device class) could raise it. Posted on the PR, not only in chat.
- **Where:** `engineering/workflow/pre-merge-card.md`; `tools/card.js`, `tools/agent-card.js` (schema + refusals).
- **Prevents:** "it's green, may I merge?" asks with the evidence in the agent's head; confidence inflation ("high
  with a caveat"). PR #1834 is the recorded incident (invented `medium-high`, three per-issue levels, no raise path,
  written from a one-line summary).
- **Verdict: GREAT** as a concept. The floor rule and "grade the change, not the effort" are the best parts.
  **MIXED** in its Lattice form: the doc is 2,600 words with owner-specific UI (phone-readable, `see:` blocks,
  device classes, actor signatures), and the gate admits it cannot tell a real checker run from a typed name.
- **Portability: GENERIC-WITH-ADAPTER** — adapter = where the card lives (PR comment), the merge authority, and the
  project's list of real surfaces.
- **Core:** Every merge request carries a confidence card graded on five axes; the level is the lowest axis, not an
  average. The card names the single action that would raise it and, if it stops below the top, why and who could
  raise it. It lives on the PR.

### 9. Checker grades, never the maker (`graded_by` refusal)
- `tools/agent-card.js:728` refuses `self|maker|me|this session|none`. The checker gets the diff, plan and artifacts,
  not the maker's grade (anti-anchoring). "When you disagree, raise the change rather than arguing the grade down."
- **Verdict: GREAT idea, weak gate.** The regex only blocks honest self-labeling; any string passes. **GENERIC.**

### 10. Raise loop (agent raises the card before asking; max 2 rounds)
- **What:** below VERY HIGH: plan surfaces (`npm run evidence`), get checker grade, do the `raise it` line, regrade
  with the SAME checker (warm `SendMessage`), stop at 2 rounds or when only owner-only items remain.
- **Prevents:** the owner hand-driving "what's the level? do X. now?" loops; settling.
- **Evidence:** `2026-10-28-raise-before-ask.md`: owner's words + 149 follow-ups filed in 14 days.
- **Verdict: GREAT. GENERIC.** Core: an agent below the confidence bar spends up to two rounds raising it before
  asking a human; the human is asked to decide, never to check by hand (except taste calls and true unreachables).

### 11. Evidence plan from the diff (`npm run evidence`)
- `tools/evidence-plan.js` (177 lines): maps changed paths → real surfaces owed + exact command, kinds `local` /
  `dispatch` / `owner` / `optional`. Reuses existing selectors (`affected-tests.js`, platform-suites plan).
- **Prevents:** "which surfaces to drive was the agent's memory". **Verdict: GREAT.**
- **Portability: GENERIC-WITH-ADAPTER** — adapter = a `SURFACES` table (path predicate → surface → command → why).
  This is the single most portable tool in the slice.

### 12. A test proves it can fail, repeat, and under load (#34)
- **What:** each new/changed test's PR shows: a failing arm (break product or revert fix, see red, restore byte for
  byte); repeat green alone (×10 e2e, ×5 unit); green under load (`--workers=4 --repeat-each=5`). Retries = 0 (gated
  by `checkPlaywrightRetries`). "When to stop": if it fails only above 4 workers and passes 50+ at 4, record and stop.
- **Evidence:** `gotchas/ci.md` "A Playwright test for a settling-round race passes on the broken code" — a real-
  browser test that passed identically on fix and pre-fix; "a test that cannot fail is worse than no test, because it
  reads in the PR as the strongest evidence in the diff." Player audit: checker found tests that "could not fail on
  the restore". 
- **Verdict: GREAT.** Failing arm is manual mutation testing at the point of authorship; cheap, decisive.
- **Portability: GENERIC** (numbers are adapter values). Core: before a test lands, show it red against a deliberate
  break and green after restore; show it green repeated alone and under parallel load; never enable retries.

### 13. Flaky-test taxonomy F1–F10 + ratcheting gate (#32)
- **What:** ten named shapes with fixes (stopwatch assert, fixed sleep, read-once, tight deadline, unseeded random,
  live network, shared state, machine-dependent, retries, control-moves-after-input). `checkFlakyTests` parses every
  test with TypeScript AST and holds per-file counts exactly to `tools/flaky-test-baseline.json` (563 hits/221 files
  on day one) so the backlog can only shrink; `// flaky-ok: <why>` is the reasoned escape.
- **Evidence:** born from PR 3041 ejected twice from the merge queue by a timing-ratio test; the gate caught three new
  instances on its own queue runs (`2026-11-06-flaky-tests.md` §How the rule is held). Shapes were added after
  incidents (offsetTop #3252, clock.resume #3250, tree-write #3238, scratch-git #3805).
- **Verdict: GREAT** (taxonomy + ratchet). The gate's implementation is Lattice/JS-specific and heavy.
- **Portability:** taxonomy GENERIC; gate GENERIC-WITH-ADAPTER (language parser; Playwright/node-test idioms).
- **Core:** A test passes or fails on the code alone: wait on signals not durations, assert on work done not
  milliseconds (speed goes to a benchmark), seed randomness and print the seed, stub the network, isolate state,
  pin clock/locale/timezone. Count known-bad patterns per file and ratchet the count down; never up.

### 14. Flake ownership (#33)
- **What:** red/flaky test fixed at root by its owner (the session that made it red, else a flake desk); never
  retried, re-run, timeout-bumped, deleted, or filed as follow-up; disabling needs a three-part `// disabled: tried …;
  evidence …; re-enable when …` note (gated at budget 0); `.only` never lands; "re-running a job the runner lost
  before any test reported is not a retry; re-running a red test is." Table of "you meet / not this / this".
- **Evidence:** `2026-11-04-ci-flake-audit.md` showed most macOS reds were "no runner" (infra), not tests —
  the distinction the rule encodes.
- **Verdict: GOOD → GREAT** for the rule text and the disabled-note gate. The "flake desk" is fleet machinery
  (Lattice-only). **GENERIC-WITH-ADAPTER** (who owns a flake you didn't cause).

### 15. Skip-reads-as-pass / fail-closed gates
- **What:** a family of hard-won CI lessons: `node --test` counts `{skip:true}` as pass (12 integration files silently
  green without Chromium → `skipWithoutChrome` fails in CI); GitHub treats a skipped required check as pass; a
  `cancelled` tier read green in the merge queue (11 of 39 queue runs merged with integration cut off). Fix: gates
  fail closed; `skipUnlessCI` skips on a laptop, fails in CI.
- **Where:** `engineering/gotchas/ci.md` (§"The `ci` check is green on a PR whose test tiers never ran", §"A required
  check that SKIPPED reads as passing", §"A Chromium-backed test file reads green…").
- **Verdict: GREAT** — and under-extracted: it is buried in a 101 KB gotchas file. **GENERIC.**
- **Core:** A skipped, cancelled or never-built check is not a pass. Required gates fail closed when their inputs are
  missing; environment-dependent skips are allowed locally and forbidden in CI.

### 16. Gate-wiring test ("run() actually invokes the gate")
- `test/unit/cli/check-ownership.test.js` ~line 1223: hides the agents dir and asserts `run()` surfaces the #27
  error. Plus an 11-case mutation table for `checkAgentModelPinning`. `css-gate.mjs`: "A no-op change must report
  0 differences: run it with `--base HEAD` to prove the gate reads 0."
- **Verdict: GREAT. GENERIC.** Core: every gate gets (a) a failing-arm test on a fixture, (b) a test that the gate is
  actually wired into the pipeline that claims to run it, (c) a null-run that must read zero.

### 17. Rules registry: stable numeric IDs, retired-in-place, full text + evasion envelope + gate line
- **What:** `engineering/hard-rules.md`, 36 numbered rules, never renumbered/reused (#12 RETIRED). Each ends with
  `*(gated — checkX)*`, `*(partly gated — …)*` or `*(discipline — no automated gate; the test is …)*`. Several carry
  an "evasion envelope" (e.g. #18: "'It only breaks on an authoring-error surface' … are not exits"; #25: "a
  shape-name coined on the fly is not an exemption"). CLAUDE.md is a one-line index pointing in.
- **Evidence:** IDs are cited across code, tests and 894 decisions — stable IDs make that cross-referencing work.
  Rule #12 was retired by empirically retesting its premise (`2026-07-10-hard-rule-12-retirement.md`), the model of
  how a rule should die.
- **Verdict: GREAT** (stable IDs + explicit enforcement status + evasion envelope + retire-by-retest). The
  per-rule length is the cost: hard-rules.md is 42 KB; #18 alone is ~450 words.
- **Portability: GENERIC.** Core: number every rule permanently; each states its operative core, the evasions it
  closes, and how it is enforced (gate name, partly, or discipline + the human test). Retire in place, and retire by
  re-testing the premise, not by vibes.

### 18. "Every rule is gated by code" — the gate monolith
- **Reality:** of ~27 tagged rules, ~11 fully gated, ~6 partly, ~8 discipline. Gating lives in one
  17,318-line `tools/check-ownership.js` (130 checks, 45 `SANCTIONED_*` allowlists, each entry with a justification),
  run by `build:check` in pre-push and CI; tests are a 4,509-line file.
- **Prevents:** rules rotting into prose. **Evidence:** many gates were added after a specific incident (Phase 3.5b
  broke 100% of canary pages → #26 `checkCascadeLayers`).
- **Verdict: MIXED.** The principle ("a rule says whether a machine holds it; sanctioned exceptions carry a written
  reason") is GREAT. The 17k-line single file is a maintenance and context-cost hazard and is LATTICE-ONLY. Most
  individual checks are domain CSS/token rules.
- **Portability:** principle GENERIC; implementation LATTICE-ONLY.

### 19. Ratchet baselines (flaky, dead-code, bench, quality, venue, lint-coverage)
- **What:** committed baseline JSON; a `:check` fails if a number gets worse; `:bless` rewrites deliberately with PR
  justification. Some are hooks (dead-code via knip on pre-push, ~5 s), most on-demand.
- **Evidence:** dead-code: "before the job existed the baseline said 0 while knip found 20 files, 16 packages and 40
  undeclared imports, because nothing ran it" — a baseline nobody runs is fiction.
- **Verdict: GREAT. GENERIC.** Core: adopt a known-bad census as a committed baseline that can only shrink; fail on
  growth and on an overstated count; re-bless only in a PR that says why. A ratchet only counts if something runs it.

### 20. Performance evidence (#19)
- Before/after via `npm run bench`, re-bless baseline (the diff is the record), bench scenario must cover the path.
  Explicitly NOT a blocking CI gate (wall-clock band would flake the merge train); speed never goes in pass/fail tests.
- **Verdict: GOOD. GENERIC-WITH-ADAPTER.** The "speed goes to a bench, never to a test" split is the transferable bit.

### 21. Refactor-equivalence gate (#36 / `tools/css-gate.mjs`)
- Builds base commit in a worktree, renders every deck with both, diffs every element's computed style (+ pseudo-
  elements, print, every palette); refactor must read 0 diffs; `--base HEAD` null-run must read 0.
- **Verdict: GREAT pattern, LATTICE-ONLY tool.** Generic core: a refactor is verified by a semantic snapshot diff
  against the base commit on the real corpus, and the diff tool is itself proven by a no-op run reading zero.

### 22. "Look at the rendered output" (QUALITY BAR) + maker-checker visual sweep
- **What:** rebuild and look (rasterize PDFs, screenshots at 1440/820/390); large sweeps split by whole content unit
  (deck/bucket/breakpoint), never tiling a slide; maker pass → independent checker pass (CONFIRM/REFUTE/REVISE)
  → lead re-renders the highest-severity claims first-hand ("pixels, not summaries").
- **Evidence:** 2026-06-06 layout audit (58 components, 11 makers + 11 checkers): checkers overturned several maker
  claims (hallucinated manifest values; a wrong DS-violation call; a false "rescues itself"). Also documents limits
  honestly: a still render can't show the room (`check:glance`) or jank (`check:jank`).
- **Verdict: GREAT** for the protocol (split by whole unit; checker re-renders; lead spot-verifies). **GENERIC-WITH-
  ADAPTER** (render/screenshot tooling).

### 23. 10/10 boardroom rubric (layout audit)
- Six/seven axes (styling, aesthetics, readability, docs↔render, DS compliance, consistency, redundancy), ✓/⚠/✗ per
  axis + /10, keep/polish/rework verdicts, systemic themes table.
- **Verdict: GOOD for Lattice; LATTICE-ONLY content.** The generic pattern (per-axis tri-state + systemic-themes
  roll-up + "checker-adjudicated scores are authoritative") is portable; the axes are not. The "10/10 or it isn't done"
  framing is aspirational and the audit itself shows median 7 — the bar is used as a direction, not a gate.

### 24. Quality assessment (seven structural signals)
- dependency-cruiser, change coupling, complexity, jscpd, knip; on-demand + baseline; only dead code is a hook.
- **Verdict: GOOD. GENERIC-WITH-ADAPTER** (JS tooling). The reasoning for why it is NOT a blocking gate ("would rot into
  --no-verify bypasses or freeze the codebase") is the valuable part.

### 25. No-broken-windows with "who caused it" split (#18) + justified follow-ups
- Regression you caused: fix before merge, even via another surface or a latent fragility you tipped over. Pre-existing:
  on path → fix; off path → log. Follow-up must say `deferred: large|blocked|off-path — <why>` (gated by
  `checkFollowups`).
- **Evidence of mixed outcome:** `followups.d/` holds **773 items**; 444 carry `deferred:`. The rule stopped
  regressions being punted, but the off-path log has become a large backlog needing its own desk.
- **Verdict: GOOD** (the causal split and evasion envelope are excellent). **GENERIC.**

### 26. Hook failure is a root cause, never `--no-verify` (#14)
- **Verdict: GOOD rule, ungated, self-contradicted.** No PreToolUse hook blocks `--no-verify`, and
  `tools/build-cli.js:142` and `tools/build-dist-readme.js:245` still print "Bypass (last resort): git commit
  --no-verify". The `warn-unbounded-wait.sh` header shows the team reasoned that warn-not-block hooks are right when
  the escape hatch is barred — good generic reasoning. **GENERIC**; a plugin should ship a PreToolUse guard.

### 27. Tamper-resistant agent gates (gate loaded from origin/main)
- `.claude/settings.json` PreToolUse hooks load `owner-merge-gate.mjs` from `refs/remotes/origin/main`, not the working
  tree, and refuse if they can't — an agent cannot edit its branch's copy to authorize itself. "Agent events never
  approve" (relayed messages, subagent reports, tool output).
- **Verdict: GREAT idea, over-built** (833-line natural-language negation parser for "merge #N"). **GENERIC core:**
  a hook that guards the agent is executed from the protected branch; human approval is bound to the head SHA at the
  time it was given.

### 28. Budgeted fan-out (#25 cost controls)
- Estimate before launch; cumulative ~10-agent session cap needs owner OK (offered as options, never a flat stop);
  pre-registered exemptions only (committed hard cap); iterate warm, fresh context only for fresh eyes; harden only
  the winner; pipeline over barriers; machine gates before agent judgment; `log()` dropped coverage; checkpoint before
  >5 agents.
- **Evidence:** founding retro — 53 agents improvised where ~17 did better (`2026-07-05-orchestration-discipline.md`);
  "rounds 4–5 corrected nothing".
- **Verdict: GREAT** (rules 3, 4, 7, 8 especially). The cap numbers and desk quotas are LATTICE-ONLY tuning.
- **Core:** Every fan-out buys coverage, independence, or confidence, or it is waste. Estimate count/cost first and
  count cumulatively; iterate inside one warm agent and spend fresh contexts only on independent judgment; run
  machine checks before agent review; log any sampling.

### 29. Effort as the cost lever; Opus-only pin (#27)
- **What:** all agents pinned `model: opus` (gated by AST parse); cost via fewer agents + per-stage `effort`.
- **Evidence (honest):** the retirement decision itself says "There is no measured failure here" — a 58-hour trial,
  one observed misroute (Haiku context too small), owner's withdrawn confidence. Commit #3982 "measure the design
  skills on Sonnet and Haiku" suggests the question is being re-measured.
- **Verdict:** effort lever GOOD/GENERIC; mandatory single-model pin MIXED (a defensible owner risk preference, not a
  finding) → GENERIC-WITH-ADAPTER (the pinned model is a config value). The *argument* ("a downshifted agent fails
  well-formed, confident, wrong, past every machine gate") is the transferable insight; it says WHERE cheap models are
  dangerous (verification lanes), not that they are always wrong.

### 30. Additive trio (seam-census / blast-radius / contradictions)
- Discovery, not verification; required kill list ("a pass that kills nothing has not looked"); NOT TRACED ≠ false;
  verify against source not prose. Evidence: pilot kill lists became tickets (#1854, #1578, #1867).
- **Verdict: GOOD, niche.** Not on the verification path; useful for system mapping/positioning. "Never mandatory".
  **GENERIC** prompts with light stripping. The terminology hazard ("the trio" ambiguity) is self-inflicted.

### 31. Design competition workflow
- N tracks (default 5) iterating internally, 1 fresh critic each, low-effort fold, 1 shared fact-checker (with
  forward-proposal), comparative judging in one context, degraded-competition warning, budget tail reserve, literal
  `maxAgents` with a staleness guard, trio on the winner only, downstream.
- **Verdict: GREAT. GENERIC** nearly verbatim (strip nothing but the HARD RULE references). Diverse default angles
  (simplest / risk-first / user-first / leverage-existing / clean-slate / operational / incremental / contrarian) are
  themselves reusable.

### 32. Card lint: plain words + counts add up
- `tools/plain-words.js` refuses jargon/unexplained codes on cards (measured: 19 of 23 cards used shorthand);
  `tools/count-check.js` refuses "143 + 45 = 162".
- **Verdict: GOOD, cheap (57 + 109 lines). GENERIC.** Arithmetic check on agent reports is a tiny, high-ratio idea.

### 33. Affected-tests pre-commit with safe fallback
- `tools/affected-tests.js`: staged paths → scoped test scripts; unknown path → full suite ("better slow than miss").
- **Verdict: GOOD. GENERIC-WITH-ADAPTER** (path→script map). Hand-maintained map is drift-prone.

### 34. Gotchas files with Symptom / Cause / Fix / Triggered by / Removable when
- 154 "Removable when" lines across `engineering/gotchas/`. The format is GREAT and GENERIC (the "Removable when"
  field made the #12 retirement possible). The volume (ci.md alone 101 KB) is the cost.

---

## Part 2 — Roster agents: reusable verbatim?

All share a Lattice "Finding your way" footer (grep `dist/engineering/codemap.md`) — strip everywhere; replace with
a generic "find the project's map/index first" line or a project adapter slot.

| Agent | Reusable? | Strip / adapt |
|---|---|---|
| `checker` | **Nearly verbatim. Best prompt in the roster.** | "for Lattice"; HARD RULE numbers (#23/#18/#25) → inline the principle; the CI example list ("touch input, iframe layout, export, rendered slide") → project's surfaces. |
| `red-team` | Nearly verbatim. | "#22 / #616 untrusted deck markdown" and "#1181 shared tokens/cascade" examples → project threat-model slot. |
| `inversion` | **Verbatim** except name. The "steelman, then say what you actually believe" honesty clause is excellent. | "for Lattice". |
| `fact-checker` | **Verbatim.** | Footer only. |
| `scout` | Mostly. | Step 1 (CLAUDE.md index, codemap, component buckets list) → generic "start from the project's index doc". |
| `inventory` | **Verbatim.** | Footer. |
| `ci-triage` | Mostly. Only roster agent with Edit/Write. | HARD RULE #14/#18/#2 numbers → principles; gate names (`build:check`, `npm run lint`) → adapter. "Never add to an allowlist / loosen a budget / skip a test" is generic gold. |
| `seam-census` / `blast-radius` / `contradictions` | Yes, with edits. | Lattice examples (transform→CSS, `lint:deck:all --strict` pilot story, `design/skills/lens.md`). Keep the two failure-mode sections, generalized. |
| `docs-auditor` | **No** as-is (1,427 words, ~60% Lattice inventory: components, themes, manifests, render paths). | Keep the two-sided model (sources of truth vs doc surfaces; build both, diff), "never settle", `[unverified]`. Replace the enumeration block with an adapter. |
| `prose-checker` | **Verbatim.** Fully generic AI-tell / read-aloud editor. | Nothing. |

Missing from the roster for a generic plugin: a **security reviewer**, a **spec/acceptance verifier** (does the change
do what the issue asked), and a **test-quality checker** (does each new test have a failing arm) — the last is
currently folded into `checker` implicitly.

---

## Part 3 — Blunt weaknesses, gaps, over-engineering

### Weaknesses
1. **The strongest verification gates are self-attested.** #23 is discipline; #28's `graded_by` accepts any string
   that isn't "self"; #34's failing-arm/repeat/load evidence is "discipline" — nothing checks the PR body carries it.
   The repo says so itself ("nothing in the tree can tell a real checker run or a real round from a typed one"). A
   portable plugin should record checker runs as artifacts (agent transcript id / hash on the card) and lint the PR
   body for #34's three rows when test files change.
2. **#14 is ungated and contradicted** by tools that print "Bypass (last resort): git commit --no-verify". No
   PreToolUse guard on `--no-verify`.
3. **Single-model mandate rests on preference, not measurement** (the decision says so). Fine for this owner; a
   generic plugin should make the model a config value and keep the warning about cheap models in verification lanes.
4. **Follow-up backlog of 773** shows #18's off-path log is a sink; the gate checks justification format, not that
   the backlog shrinks.
5. **Card grader ≠ code reviewer** is a subtle split (grader does not satisfy "independent eyes") that most users will
   collapse; the doc relies on agents reading 2,600 words to get it right (PR #1834 is the proof that they don't).
6. **Ratchets that run on-demand rot** (the dead-code baseline said 0 while knip found 20 files). Only a few ratchets
   are wired into hooks/CI; bench and quality are not.

### Gaps
- **Security review** is not a roster lens; it lives in a desk skill + CodeQL + sanitizer gates (#22). Red-team covers
  abuse paths only incidentally. A generic plugin needs a security lens (authn/z, injection, secrets, supply chain).
- **Spec / requirements verification**: nothing checks that the shipped change satisfies the issue's acceptance
  criteria or the user's original ask. Inversion ("wrong problem") is the nearest thing. Add an "intent checker".
- **Mutation testing**: the failing arm is manual, single-mutation. No automated mutation tool (Stryker etc.) even
  as an on-demand ratchet. **Property-based testing**: no fast-check; fuzzing appears ad hoc in decisions.
- **Coverage**: `test:coverage` exists but is not a ratchet or a card input.
- **Accessibility** is a desk skill, not a verification lens (Lattice-domain anyway).
- **Post-merge verification loop** (did the shipped thing work in production / nightly?) exists via nightly bless, but
  is not tied back into the card as a closed loop.

### Over-engineering / ceremony
- `tools/check-ownership.js`: 17,318 lines, 130 checks in one file. Powerful, but an anti-pattern to export.
- `owner-merge-gate.mjs`: 833 lines of natural-language negation parsing ("merge #N jk", "merger #N") to read the
  owner's chat. Replace with an explicit approval command / label in any generic version.
- Document mass: hard-rules.md 42 KB, testing.md 48 KB, gotchas/ci.md 101 KB, decisions 46 MB / ~3M words. CLAUDE.md
  itself warns ten docs it routes to are 14k+ tokens. Agents demonstrably fail to read the spec (PR #1834). Generic
  version must be terse with progressive disclosure.
- Pre-merge card bells: phone-reading plain-words list, actor signatures (`— John Luke Picard`), `see:` blocks, device
  class grammar, `afk` / `back` merge modes — owner-UX, not verification.
- Two trios with an explicit "ask which trio" disambiguation rule — a naming problem created by the process.
- Fleet/desk quotas (4/day per desk, 2 for command center, 2 concurrent sessions) are Lattice operating tuning.

### Top extractable kit (for the plugin)
1. #23 surface+artifact rule with UNVERIFIED / NOT TRACED vocabulary.
2. Verification ladder (two-question tiering) + exploration carve-out.
3. Roster: checker, red-team, inversion, fact-checker (4-class), inventory, prose-checker, ci-triage (stripped).
4. Pre-merge confidence card (5 axes, lowest-axis floor, raise path, ceiling) + raise loop (2 rounds) + "checker
   grades, never maker".
5. Evidence-plan table (diff path → real surface → command).
6. Test evidence triad (#34) + flaky taxonomy F1–F10 + no-retries + flake ownership + disabled-note format.
7. Fail-closed CI lessons (skip/cancel/unbuilt ≠ pass).
8. Gate hygiene: rules registry with stable IDs + enforcement status + evasion envelope; ratchet baselines; gate
   failing-arm + wiring + null-run tests; retire a rule by re-testing its premise.
9. Fan-out cost controls + design-competition workflow.
10. Tamper-resistant hooks loaded from the protected branch.
