# Audit D — Knowledge/memory system + from-scratch gap analysis

Repo: /home/user/lattice at HEAD (shallow clone: 50 commits; history mined from decisions, gotchas, PR search via REST).
Read-only. All token counts are o200k_base, measured now with the repo's own tokenizer.

## Measured state (2026-12-09)

| Surface | Size | Note |
|---|---:|---|
| CLAUDE.md | **4,500 tok** | exactly at `ROUTER_TOKEN_CEILING = 4500` (tools/check-ownership.js:4544). The ratchet is pinned: the next added line fails the gate. |
| AGENTS.md | 2,750 | product-facing (deck authoring), not process |
| engineering/hard-rules.md | 11,143 | 36 IDs, #12 retired in place |
| engineering/operating-mode.md | 5,097 | |
| engineering/owner-profile.md | 3,373 | dated owner decisions |
| dist/engineering/decisions.md (generated) | **56,699** | was cut to ~26k on 2026-08-17 (context-index-tiering); has regrown 2.2x. Per-row cap holds; total does not. |
| dist/engineering/gotchas.md (generated) | 18,000 | 347 entries in 14 topic files |
| dist/engineering/capabilities.md (generated) | 35,080 | grep-only by design |
| dist/engineering/codemap.md (generated) | 6,288 | |
| engineering/decisions/ | 894 files | status: 492 shipped, 189 in-progress, 148 proposed, 25 superseded, 4 blocked |
| followups.d/ | 773 items | |
| .changeset/ | 236 pending | |
| tools/check-ownership.js | 17,318 lines, 130 `check*` gates | single-file gate monolith |

---

## Part 1 — Practices (knowledge / memory system)

### 1. CLAUDE.md as a token-budgeted index ("router")
- **What:** CLAUDE.md is ~4.5k tokens: operating mode table, one-line anchor per HARD RULE, a "Working on X → read doc Y" routing table. Full text lives in pointed-to docs and "the pointed-to text is binding." Reads are by section (`grep -n '^## '` then `sed -n`).
- **Where:** CLAUDE.md; engineering/decisions/2026-11-27-claude-md-index.md; 2026-08-30-router-size-budget.md; gate `checkRouterBudget`.
- **Failure prevented:** every session and every subagent pays CLAUDE.md unconditionally (measured 13.4k of an 86.8k baseline; 44% of a subagent's 30k baseline). Cut saved ~12.8k tokens per session and per subagent.
- **Evidence:** cut from 16,444 → 4,064 tokens, line-by-line verbatim move checked ("0 lines missing"); checker put back six prohibitions it judged must stay resident (#6, #22, #23, #25, #31, #33).
- **Verdict:** GREAT (the design). MIXED (the current state: at 4,500/4,500, prose is dense and still lattice-heavy; the index carries policy detail like merge vocabulary that belongs behind a pointer).
- **Portability:** GENERIC.
- **Generic core:** The root agent file is an index, not a manual: one operative line per rule plus a pointer to the binding text, and a "working on X → read Y" table. It has a token ceiling enforced in CI, measured with a real tokenizer. Resident text is reserved for prohibitions an agent would violate before it thought to look something up. Docs are read by section, never whole.
- **Deps:** a tokenizer lib; a check runner; section-structured docs.

### 2. Stable-ID rule registry with "operative core + full text + evasion envelope + gate"
- **What:** HARD RULES numbered #1–#36, never renumbered or reused (#12 "RETIRED (2026-07-10)" with a pointer to the retest). Split invariants vs conventions. Each rule's full text names its gate (`*(gated — checkX)*`, `*(partly gated)*`, `*(discipline — no automated gate; the test is …)*`) and pre-empts excuses ("evasion envelope": e.g. #18 lists "it only breaks on an authoring-error surface" as not an exit).
- **Where:** engineering/hard-rules.md.
- **Failure prevented:** rule drift; agents rationalizing around a rule; dangling references when rules are renumbered; unknown enforcement status.
- **Evidence:** rules referenced by ID across code, tests, hooks, decisions; contradictions census 2026-11-27-rule-contradictions.md found 11 doc-vs-doc disagreements and resolved via owner cards.
- **Verdict:** GREAT. The "evasion envelope" and "how is this enforced" tag are the best ideas in the repo for agent rule-following.
- **Portability:** GENERIC.
- **Generic core:** Number rules permanently; retire in place with date and reason. Every rule states its operative core in one sentence, then the loopholes it closes, then its enforcement (gate name, or "discipline: the test a reviewer applies"). Promote discipline rules to gates when they are broken twice.
- **Deps:** none beyond a docs convention; ideally a gate that every `#N` reference resolves.

### 3. Decision notes (ADR-like) with machine-read front matter and a generated index
- **What:** `engineering/decisions/YYYY-MM-DD-topic.md`, front matter `status` (closed vocab: proposed|in-progress|blocked|shipped|superseded) + `summary` + `superseded-by`. Lead with symptom → cause → fix. Index generated to dist/, not committed; per-row cost cap (ROW_CAP 285, GIST_CAP 140) gated by `decisions:index:check`.
- **Where:** engineering/decisions/README.md; tools/build-decisions-index.js.
- **Failure prevented:** lost rationale; hand-maintained index drift; merge-queue collisions on a shared index file.
- **Evidence:** 894 notes; summaries routinely carry measured numbers and the owner's verbatim answer + event id (e.g. 2026-11-27-claude-md-index.md records "D3 A" with event uuid). Sample of 5 (claude-md-index, generated-indexes-uncommitted, raise-before-ask, flaky-tests, design-kit): all lead with the answer, carry numbers, name the files they change.
- **Verdict:** GOOD in shape; MIXED in lifecycle. README says "shipped: absorb into canon, then delete. This folder is not an archive" — but 492 shipped notes remain and 337 sit in proposed/in-progress with no staleness check. The index has regrown to 56.7k tokens (2.2x its tiering target). Per-row caps don't bound the total.
- **Portability:** GENERIC.
- **Generic core:** One decision per dated file with a closed-vocabulary status and a one-line summary in front matter; a generated, uncommitted index grepped rather than read. Record the human's verbatim answer and the measured evidence. Add what Lattice lacks: an aging gate (proposed/in-progress older than N days must be re-dated or closed) and an absorb-then-delete sweep so the index stays bounded.
- **Deps:** index generator; gate.

### 4. Generated, uncommitted indexes from one-file-per-item sources (`*.d/` pattern)
- **What:** capabilities, decisions, gotchas, codemap, conformance — built from per-item sources into dist/engineering/ by `npm install` (prepare), SessionStart and `npm run build`; never committed; `--check` validates SOURCES (every tool has a header description; every folder has a purpose line). Same one-file-per-item principle for `.changeset/`, `followups.d/`, `changelog.d/`.
- **Where:** tools/build-capabilities.js, build-codemap.js, build-gotchas-index.js, build-decisions-index.js; tools/build.js lines 306–337 (`uncommitted`+`validates`); decisions/2026-10-09-generated-indexes-uncommitted.md.
- **Failure prevented:** merge conflicts on shared index files (23 of 50 commits to 2026-10-09 rewrote a committed index; CHANGELOG.md edits ejected seven PRs from the merge queue in one evening, #1593); "capabilities rediscovered" (sessions rebuilt a bench harness that existed); index drift.
- **Evidence:** cited above; capabilities gate makes an undescribed script/tool fail `build:check`.
- **Clever detail:** `.ignore` re-includes only `dist/engineering/codemap.md` so ripgrep/Grep finds it despite .gitignore.
- **Verdict:** GREAT.
- **Portability:** GENERIC (pattern), GENERIC-WITH-ADAPTER (generators per stack).
- **Generic core:** Anything parallel agents append to is a folder of one-file-per-item, never a shared file. Indexes are generated, not committed, and the gate validates the sources (mandatory descriptions) rather than diffing output. Generate on install and session start so agents always have them; make them findable by search tools.
- **Deps:** a build step, SessionStart hook, search-tool ignore file.

### 5. Gotchas: symptom-indexed topic files
- **What:** one topic per file (14 files, 347 entries); each entry `##` heading = a scannable SYMPTOM; body = Symptom / Cause / Mitigation (file:line) / Triggered by / Removable when / Commits. Generated symptom index. Two entry modes documented: symptom → index; API name → `grep -rn term engineering/gotchas/`. "Add the entry before committing the fix so the commit can link it."
- **Where:** engineering/gotchas.md, engineering/gotchas/*.md, tools/build-gotchas-index.js.
- **Failure prevented:** re-bisecting the same quirk; a workaround deleted because its reason lived only in a commit message.
- **Evidence:** 2026-08-17-context-index-tiering: gotchas.md had grown to 75k tokens; split to one-line-per-item index (~7k then, 18k now).
- **Verdict:** GREAT. "Removable when" is the single best field — it turns workarounds into tracked debt.
- **Portability:** GENERIC.
- **Generic core:** Record every surprising behavior as a symptom-headed entry with cause, mitigation, trigger, removal condition and commits, in topic files. Index headings only; grep bodies for names. Write the entry before the fix commit.
- **Deps:** generator + heading-length gate.

### 6. Capabilities index + "don't reinvent" rule (#15)
- **What:** generated catalog of every npm script (tools/script-docs/ one file each) and every tools/* header; rule #15 "grep capabilities.md first".
- **Verdict:** GREAT (mechanism); size 35k means grep-only, which CLAUDE.md says.
- **Portability:** GENERIC-WITH-ADAPTER (script source differs per stack: package.json, Makefile, justfile, pyproject).
- **Generic core:** Every runnable script and tool must self-describe (header line or sidecar doc) or CI fails; a generated catalog lists them; agents grep it before writing a new tool.

### 7. Codemap (generated "where X lives")
- **What:** every folder/part with layer and purpose; sourced from `tools/structure.js` PARTS (the structure gate fails a file belonging to no part) + plugin manifests + package descriptions.
- **Verdict:** GOOD. Replaced a hand map that drifted to 21 of 29 folders.
- **Portability:** GENERIC-WITH-ADAPTER.
- **Generic core:** A generated code map whose rows come from the architecture-boundary config, so a new folder cannot exist without a one-line purpose.

### 8. Owner profile + "learn taste" loop (corrections → rules)
- **What:** engineering/owner-profile.md: values, how to talk to the owner, how they chose when asked — each entry dated with the owner's verbatim words / event id. "The session that records a new owner decision updates this file in the same PR." Generalized already as design-kit skill `review-learn-taste` (design/kit/src/review-learn-taste.md): notice correction → find general rule → write with date + verbatim quote → apply now and to siblings → **promote on repeat into a skill, lint or test**.
- **Failure prevented:** owner repeating the same correction; agents asking settled questions (paired with `ask-once` hook that denies a repeated AskUserQuestion).
- **Verdict:** GREAT (the loop and the promotion ladder). MIXED execution: profile is append-only prose with no conflict check, no "promoted to → gate X" back-link, and no measure of whether a promoted rule stopped recurrences.
- **Portability:** GENERIC (already written generically).
- **Generic core:** Corrections become dated rules quoting the human, in one profile file read at session start. A rule that recurs is promoted up a ladder: profile → doc rule → skill → lint/gate → hook. Each rung records where it came from.
- **Deps:** none; ask-once hook optional.

### 9. Context-cost discipline as measured doctrine
- **What:** development.md §Context cost: measured that charge ≈ 0.7 × (new + output tokens), cache reads ≈ free; table of measured costs (session baseline 86.8k, subagent 30k, `npm test` TAP 657,806 → dot reporter 1,182). Rules: read sections, delegate reads >10k to subagents, batch tool calls, don't idle past cache TTL, `effort` over thinking caps. SessionStart hook runs all setup through `quiet()` so only failures print (saved 3,763 tokens per session). Gates: router budget, index row caps.
- **Verdict:** GREAT. The quiet-on-success wrapper and "verbose tool is a purchase you did not choose" are universally applicable.
- **Portability:** GENERIC.
- **Generic core:** Measure what enters context. Keep the resident prompt small and gated; make every tool quiet on success and loud on failure; delegate big reads to subagents; read docs by section; generated indexes have per-row caps. Re-measure with a real tokenizer and quote the commit.
- **Deps:** tokenizer; transcript access for measurement.

### 10. SessionStart hook: make-it-runnable + fail-loud banner
- **What:** .claude/hooks/session-start.sh: remote-only; installs deps, builds, installs system deps, exports CHROME_PATH via CLAUDE_ENV_FILE, builds generated indexes; on install/build failure prints "CANNOT BE BUILT — say this to the owner FIRST; report no numbers" (exit 0 so the message reaches context); diagnoses likely cause (npm ping). One-line "ready" pointer on success.
- **Verdict:** GREAT.
- **Portability:** GENERIC-WITH-ADAPTER.
- **Generic core:** A SessionStart hook makes a fresh container able to run every gate, prints nothing on success but one pointer, and on failure prints a banner instructing the agent to stop and report before doing anything. Exit 0 so the banner reaches context.

### 11. Docs-freshness gates (build:check family)
- **What:** `build:check` = stale-output gate for committed generated files + `validates` on uncommitted indexes; `checkSkillFreshness` asserts counts stated in skills against their source (fail closed when the source count cannot be derived); skill-index regenerates `.claude/skills/*` from design/skills front matter; `docs-auditor` agent and 📚 docs desk for what gates can't check; contradictions census.
- **Verdict:** GOOD. Strong for generated/countable facts; prose truth still relies on periodic audits.
- **Portability:** GENERIC (pattern).
- **Generic core:** Any number or list a doc states that the code can derive is either generated or asserted by a gate that fails closed. Everything else gets a scheduled adversarial doc audit that reports, never edits.

### 12. Changesets (one file per PR) + never edit CHANGELOG
- **Verdict:** GOOD. Standard (changesets) plus a gate on format and publish set. **Portability:** GENERIC. **Core:** user-visible changes recorded per-PR as fragment files, release tool assembles; gate format.

### 13. followups.d/ — the in-repo ledger of deferred work
- **What:** one file per item, front matter origin PR, priority, area, severity, `deferred: large|blocked|off-path — <why>` (gated by `checkFollowups`); backlog desk folds them into issues.
- **Failure prevented:** pending items lost in PR comments/chat when sessions archive (79 items in 2 months; 4 issues filed).
- **Evidence:** 773 items now. That is the cost: the ledger grows faster than it drains.
- **Verdict:** MIXED. The "deferral must justify itself" gate is GREAT; the ledger itself duplicates an issue tracker and is ballooning.
- **Portability:** GENERIC.
- **Generic core:** Nothing pending lives only in chat. Deferral requires a reason from a closed set (large / blocked / off-path) and is never allowed for a regression you caused. Prefer the issue tracker as the ledger; use a folder only when the agent cannot file issues, with a drain owner and an aging report.

### 14. House style (#21, #30) + prose-checker
- **What:** four rules (one dialect, active voice with named actor, plain words + define terms of art, lead with the answer), per-surface contracts, checklist, "what is enforced".
- **Verdict:** GOOD. **Portability:** GENERIC. **Core:** one short writing contract for everything written ABOUT the work, an auditor agent, gates where checkable.

### 15. Skills from a single source, eval'd on real models, published as a plugin (design kit)
- **What:** design/kit/src/*.md with `kit:include path#heading` directives that inline canonical doc sections verbatim; tools/build-design-kit.mjs resolves, fails on unresolved directive / missing file / undefined token / description >200 chars; writes committed SKILL.md + dist/ plugin; publish-kits.yml pushes to Laticent/skills via an org GitHub App, one commit per publish, no force-push, no `version` in plugin.json (Claude Code caches on it). tools/design-kit-eval.mjs: **route** arm (does the model pick the right skill from descriptions; includes non-design negatives) and **apply** arm (paired without/with skills, same model+seed, scored by code not by a model), capped spend, `--rescore` without new calls.
- **Evidence:** Haiku 74%→95%, Sonnet 77%→100% across 8 apply tasks; route 48/48 fitting picks, 18/18 clean NONE on off-domain.
- **Verdict:** GREAT. This is the template for the new plugin.
- **Portability:** GENERIC (the build/publish/eval pipeline is project-agnostic once the source dir is parameterized).
- **Generic core:** Author skills once in source files that include canonical doc sections by reference; a build resolves them and gates description length and broken references; CI publishes to a marketplace repo. Every skill has a route eval (picked when relevant, not when not) and, where code can score it, a paired with/without apply eval under a spend cap.
- **Deps:** OpenRouter or Anthropic API key (opt-in), GitHub App for cross-repo push.
- **Caveat for the new plugin:** process skills (workflow, review, orchestration) are mostly not code-scorable; route-eval them, and build apply-evals from transcript replays (e.g., "given this diff + rule set, does the agent flag the violation").

### 16. Science map (engineering/science.md)
- **Verdict:** GOOD for this product; LATTICE-ONLY content. Generic idea: a "what algorithms we ship and what we deliberately don't" page. Low priority for the plugin.

### 17. design/skills/README.md — skill index with read-cost per row, "skill is the floor, taste is the last mile, render and look"
- **Verdict:** GOOD. **Portability:** GENERIC (the "each row lists read cost" + "every recipe ends at verify on the real surface" pattern).

### 18. Hooks as behavior coaches (warn, not block) and hard owner gates
- **What:** warn-unbounded-wait, warn-needless-catchup (warn, because two blocking designs were refuted by the adversarial trio), ask-once (deny repeated question, fails open), owner-merge-gate (loaded from origin/main so a branch cannot weaken it; fails closed).
- **Verdict:** GREAT — especially "load the gate from the protected branch" and the explicit warn-vs-block / fail-open-vs-fail-closed reasoning. Covered by other audits presumably; flagged here because it is the enforcement end of the knowledge loop.
- **Portability:** GENERIC.

### CRUFT / risks in the knowledge system
- **check-ownership.js: 17,318 lines, 130 gates in one file.** Gates are the memory system's teeth, but this is a monolith; a generic plugin should ship a gate *framework* (one file per gate, registry, budget/baseline ratchet helper), not this.
- **Decisions folder as archive** against its own rule; 337 stale-able active notes; 56.7k-token index.
- **Router at exactly its ceiling** — the ceiling now forces trades but no process says which line leaves.
- **Proliferation of process surfaces** (CLAUDE.md, operating-mode, hard-rules, workflow/16 files, owner-profile, orchestration, fleet pattern, roles/) — each well-made, but a new agent needs ~5 docs before it can act. Contradictions census found 11 disagreements; that will recur without a gate.

---

## Part 2 — Lessons learned the hard way (mined)

(Shallow clone; mined from decisions with incident language — 647 of 894 notes — gotchas, and PR search.)

| Lesson | Source | Became |
|---|---|---|
| Shared files collide in the merge queue; ejection silently clears auto-merge | #1593; 2026-10-09 | one-file-per-item everywhere; uncommitted indexes |
| Indexes bloat until the cheapest question costs more than the work | 2026-08-17-context-index-tiering (gotchas 75k, decisions 96k) | row caps; generated indexes |
| Tools get reinvented when uncatalogued | build-capabilities.js header | mandatory self-description gate |
| Pending work vanishes with archived sessions | followups.d/README (79 items, 4 issues) | followups.d + deferral gate |
| Agents over-file follow-ups for small work | 2026-10-28-raise-before-ask (149 in 14 days) | `deferred:` reason gate, raise loop |
| A maker grading its own confidence invents levels | #1834 | checker sets card level (#28) |
| Coordinator "word" overrode a better fix; "first" beat "better" | fleet-command-pattern §4 (608 vs 748 MB) | another session's word is never authorization; compare by measurement |
| Agents read "sounds good" as merge approval | fleet-command-pattern §4 | owner-merge-gate hook reading only exact typed turns, loaded from main |
| Flaky tests (563 hits/221 files) | 2026-11-06-flaky-tests | #32–34, ratcheting baseline gate, retries 0 |
| Needless rebases re-run CI (7 of 26 catch-ups clean) | 2026-10-06-conflict-reduction | #16 + warn hook |
| Unmeasured optimization shipped | PR #1386 "revert an unmeasured optimization" | #19 perf with evidence |
| Half-written capture published a wrong number (477 vs 1,182) | development.md §Re-measuring (#2298) | "count after exit" |
| Plugin `version` pinned → `/plugin update` kept stale files | design-kit decision | omit version |
| "Couldn't test" reported as "tested" | #23 | UNVERIFIED marking |
| Overlapping sessions on one line of work | owner-profile 2026-11-29 | plan-and-divide gate, baton |

**Meta-lesson:** almost every rule here was born from an incident and records it. That provenance-in-the-rule habit is itself the most transferable practice.

---

## Part 3 — Gap analysis: starting a project from scratch

Severity: **H** = would materially hurt outcomes; **M** = noticeable; **L** = nice to have.

| # | Gap | Sev | Lattice partial material |
|---|---|---|---|
| G1 | **Bootstrap / day-0 kit.** No "start a repo" skill: skeleton CLAUDE.md index with budget gate, hard-rules.md template, decisions/ + gotchas/ + followups scaffolds with generators, SessionStart hook template, lefthook/CI skeleton, PR template, changesets. Everything here was accreted over ~7 months; a new project must rediscover the order. | **H** | CLAUDE.md, hard-rules.md, decisions/README.md, gotchas.md, session-start.sh, tools/build-*index*.js, .changeset/README.md |
| G2 | **Requirements / spec before code.** Design-before-code exists only for "rethink X" (design-competition) and decisions with status `proposed`. No generic spec template (problem, users, acceptance criteria, non-goals, measurable done), no "Definition of Ready" in the process docs (issue #2213 is a stub), no acceptance-criteria-to-test traceability. | **H** | .claude/workflows/design-competition.js; decisions "proposed" status; 2026-11-27-specs-1-0.md, 2026-10-08-spec-audit.md (product specs); continuation-brief fields "done when / evidence / verify" (followups.d) are a good acceptance seed |
| G3 | **Architecture boundaries as a starting asset.** Lattice has strong boundary gates (`check*Boundary`, tools/structure.js PARTS, #1 one source of truth) but they were retrofitted. A from-scratch project needs a "declare layers/parts on day 1, gate imports" step. | M | tools/structure.js, engineering/architecture.md, check*Boundary gates, 2026-09-13-plugin-architecture.md |
| G4 | **Testing strategy template.** testing.md's "five missions mapped to tiers" + #32–34 are excellent but Lattice-specific in places. Need a generic tier map, flake rules, ratchet baseline, coverage policy. | M | engineering/testing.md, 2026-11-06-flaky-tests.md, checkFlakyTests baseline ratchet |
| G5 | **Security baseline.** Lattice has #22 sanitizer sinks, #24 key handling, CodeQL gate, security desk, but no SECURITY.md, no threat-model template, no secrets-in-repo policy beyond one key, no dependency-provenance/supply-chain step (lockfile review, install-script policy). | **H** for anything networked | 2026-11-03-security-findings-spine.md, 2026-08-17-codeql-merge-gate.md, desk-security skill, checkKeyShapedLiterals |
| G6 | **Observability / production feedback.** Product is a library + desktop app; there is no telemetry, error reporting, logging conventions, or SLO concept. A generic process needs a "how do we know it's broken in the field" step. | M (H for services) | desk-feedback (user reports), nightly perf watch, perf bench |
| G7 | **Incident response for the product.** Fleet incidents are handled (fleet-command-pattern §6), but there's no product incident runbook (sev levels, rollback, comms, postmortem template). | M | `revert #N` verb, RELEASE.md, fleet-command-pattern "incident command" borrowed pattern |
| G8 | **Retrospectives / process self-improvement loop.** Lessons are captured per-incident into rules (good), but there is no scheduled retro, no metric of rule effectiveness (did promoted rule X stop recurrence?), no rule-pruning cadence, no cap on process-doc growth beyond CLAUDE.md. Hard rules only ever grow (36; one retired). | **H** for the owner's stated goal | owner-profile "keep it current", review-learn-taste promotion ladder, contradictions census, orchestration.md "53-agent retro", meter skill (spend), desk-optimize (agent spend) |
| G9 | **Knowledge garbage collection.** Decisions "absorb then delete" unenforced (492 shipped kept); 337 active-status notes with no aging; followups 773; changesets 236 pending. No "knowledge debt" metric. | M | decisions README lifecycle table, desk-backlog, desk-docs |
| G10 | **Onboarding a new agent/human in one read.** CLAUDE.md is an index, but there's no 1-page "your first hour" path; a newcomer needs operating-mode + hard-rules + workflow + owner-profile + role doc. No glossary of process terms (baton, desk, card, raise loop, command center). | M | CLAUDE.md, engineering/roles/command-center.md, design/concepts.md (product glossary only) |
| G11 | **Release/versioning generic contract.** Lattice uses changesets + release desk; good, but semver policy, deprecation policy, and "what counts as breaking" are product-specific. | L–M | RELEASE.md, .changeset/README.md, 2026-10-07-first-npm-release.md, desk-release |
| G12 | **Dependency management policy.** Dependabot + deps desk exist; no policy on adding a new dependency (license, size, maintenance, "can we reuse instead"). #15 covers internal reuse only. | M | desk-deps-nightly, checkLockfileOptionalPeers, science.md §What comes from libraries |
| G13 | **Accessibility & UX review as generic gates.** a11y desk and review-a11y skill exist; generic UX heuristics review exists in design kit (review-screen, review-break-it, review-jank). Well covered; just needs inclusion. | L | design/kit/src/review-*.md, desk-a11y |
| G14 | **Agent cost control as a first-class budget.** Strong (context-cost doctrine, #25 fan-out caps, meter). Missing: a per-task budget estimate before starting and a post-task actual-vs-estimate log (which would feed G8). | M | development.md §Context cost, orchestration.md §Cost controls, meter skill, #25 |
| G15 | **Single-human vs fleet scaling.** The process assumes a command center + desks + many sessions. A from-scratch project starts with one human and one session; the plugin needs a "level 0 / level 1 / level 2" adoption ladder so the fleet machinery is opt-in. | **H** (adoption) | fleet-command-pattern.md (the patterns), workflow/fleet.md |
| G16 | **Gate framework.** 130 gates in one 17k-line file; no reusable gate SDK (registry, budget/baseline ratchet helper, sanctioned-allowlist-with-justification, "names your entry" error format). The ratchet pattern (baseline JSON that can only shrink) is great and should be a primitive. | M | tools/check-ownership.js, tools/flaky-test-baseline.json, SANCTIONED_* allowlists |
| G17 | **Data/schema migration & backward compat.** Rename "the master's way" exists (owner-profile); no generic migration/deprecation process. | L–M | owner-profile 2026-12-02 rename entry, lint --fix codemods |

---

## Part 4 — How the process should improve itself

**Existing mechanisms (and their generic shape):**
1. **Correction → dated rule** (owner-profile.md, review-learn-taste). Generic: a profile file of the human's dated, quoted decisions, read at session start.
2. **Promotion ladder** (review-learn-taste step 5): profile → doc → skill → lint/gate → hook. Generic and already written.
3. **Incident → rule with provenance** (every HARD RULE and fleet §4 table "the failure each rule answers"). Generic.
4. **Ask-once hook** — prevents re-asking settled questions, i.e. enforces that the profile is consulted.
5. **Ratchet baselines** (flaky-test-baseline.json, router ceiling, row caps): debt can only shrink.
6. **Adversarial audits on cadence** (docs-auditor, contradictions census, red-team/inversion/checker trio).
7. **Retire in place** (#12) with a retest decision.
8. **Measured eval of skills** (design-kit-eval) — the only place a process artifact's *effect* is measured.

**What's missing, and the proposal for the generic plugin:**
- **A `process-retro` skill** run per line of work (or weekly): inputs = merged PRs, reverts, red CI, owner corrections (from profile diffs), re-asked questions (ask-once denials), agent spend vs estimate. Output = (a) new/edited rules with provenance, (b) rules to retire (no violation and no hit in N weeks, or superseded by a gate), (c) docs to merge/delete. Capped by a process-docs token budget so the process cannot grow without shedding.
- **Rule telemetry:** each rule ID gets a counter of times cited by a gate failure, hook warning, or review finding (grep CI logs / review comments for `#N`). Rules with zero hits for a long window are candidates to retire or demote; rules with repeated discipline-only violations are candidates to promote to a gate.
- **Profile hygiene gate:** owner-profile entries must carry a date and source; a newer entry on the same topic must mark the older one superseded (Lattice says "never keep two rules that disagree" but doesn't check).
- **Knowledge-GC gate:** decisions with status proposed/in-progress older than N days fail an aging report; shipped notes older than N days are flagged for absorb-and-delete; total-size budgets on generated indexes, not only per-row caps.
- **Evaluate the process skills themselves** with the design-kit-eval harness: route evals (does the agent load `pre-merge-card` when it should), and replay evals (given a transcript slice where a known incident happened, does an agent with the skill avoid it). This closes the loop from "rule written" to "rule works."

---

## Part 5 — Recommended extraction (knowledge slice)

Ship as skills + templates + a small tools package:
1. `agent-index` — CLAUDE.md-as-index template, routing table, token-ceiling gate.
2. `rule-registry` — stable-ID rules with operative core / evasion envelope / gate tag / retire-in-place; resolver gate for `#N` references.
3. `decision-notes` — template, closed status vocab, generated index, aging + GC.
4. `gotchas` — symptom-headed entries with "Removable when", generated index, grep guidance.
5. `capabilities-and-codemap` — self-describing scripts/tools gate + generated catalog + search-tool re-include trick.
6. `one-file-per-item` — the anti-collision pattern for changelog, followups, indexes.
7. `learn-taste` (owner profile + promotion ladder + ask-once hook).
8. `context-budget` — measured doctrine, quiet-on-success wrapper, section reads, delegation threshold.
9. `session-start` — hook template with fail-loud banner.
10. `process-retro` (NEW) + rule telemetry (NEW).
11. `bootstrap` (NEW) — lays down 1–9 in an empty repo in order, at adoption level 0.
12. Publish/eval pipeline cloned from tools/build-design-kit.mjs + tools/design-kit-eval.mjs + publish-kits.yml.

Key paths:
- /home/user/lattice/CLAUDE.md
- /home/user/lattice/engineering/hard-rules.md
- /home/user/lattice/engineering/decisions/README.md
- /home/user/lattice/engineering/gotchas.md
- /home/user/lattice/engineering/owner-profile.md
- /home/user/lattice/engineering/development.md (§Context cost, line 1146)
- /home/user/lattice/.claude/hooks/session-start.sh, ask-once.mjs, owner-merge-gate.mjs
- /home/user/lattice/tools/build-capabilities.js, build-codemap.js, build-decisions-index.js, build-gotchas-index.js, build.js (306–337)
- /home/user/lattice/tools/check-ownership.js (checkRouterBudget ~4544, checkFollowups, checkSkillFreshness ~13889)
- /home/user/lattice/followups.d/README.md, /home/user/lattice/.changeset/README.md
- /home/user/lattice/design/kit/src/review-learn-taste.md
- /home/user/lattice/engineering/decisions/2026-12-02-design-kit.md, tools/build-design-kit.mjs, tools/design-kit-eval.mjs
- /home/user/lattice/engineering/decisions/2026-11-21-fleet-command-pattern.md (§4–6)
- /home/user/lattice/.ignore
