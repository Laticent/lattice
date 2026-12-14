---
title: 🧪 Flake Desk
owner: John Luke Picard · session_01DPMMjEDWKtuqbqDfKxkin2
branch: desk/flaky
pr: none yet
role: desk
desk: flaky
tags:
  - desk:flaky
  - ui:pinned
  - area:ci
  - origin:command-center
line: desk-flaky
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T02:09:51Z
budget: 0 agent runs (Opus)
goal: main's red and flaky tests each have one owner and a root-cause fix (#33,
waits_on: owner —
unblocks: every PR's CI and the merge queue
---

## Where it stands
Restored 2026-12-13 from the handoff guide. Census on main bac932c bisected the guide's 6 docs e2e reds; nightly 49153481563 (first on #4130) read in full, all 20 reds placed.

Merged: #4145 (#4082 narration), #4156 (#4130 ☰ menu, 8 reds + phone crash-report fix), #4160 (#4064 compose-first:129), #4157 (export hang), #4166 (route-worker:78).

Open fix sessions (each holds its claim:test tags):
- #4150 HIGH, title field in the layout menu + #4071's 4 reds — session_01DPMMjEvRgdLLZL6gqE1uxC. Owner: merge or 30-s iPhone check.
- #4173 MEDIUM, watchdog false kill (disk-read waits use no CPU) — session_01DPMMjGdT2Y41f1mMtH9ddU. Owner chose "wait for the raise" (real-runner job). It blocks #4162, #4170, #4168 (ejected). Same session then does spawn-progress-chromium:62 (#4147's ejection; browser escapes runNode's tree walk) as its own PR.
- #4168 VERY HIGH, docs-test EnvironmentTeardownError — session_01DPMMjFaUBAjNe9Ha3ML1ev. Ejected by the false kill; after #4173 lands it merges main, re-cards. Then its vitest.setup.ts afterAll drain PR (owner said yes).
- #4169 draft, iPad ☰ menu closes on redraw — session_01DPMMjEcMFHqYfEWkA9H1c7. Waiting on the iPad-sim probe (macOS harness). Must also remove #4153 probe's 4× menu retry.
- #4172, mermaid C4 stale assertion (#4083 var tokens) — session_01DPMMjG91znV5btR1UjXRTF. CI then card.
- StudioShell.test.tsx:750 — session_01DPMMjHsyvkRJssZkugm8PX. Root is cost (4 tests at 13–17 s vs 20 s). Ruled: ship the pickDeck cut as a perf PR; try seeding state instead of UI clicks in the 4 slow tests; a timeout raise only to the owner with data, after that.
- Gallery drift (#4071; check moved into npm test) + 3349-p2 browser install, two PRs — session_01DPMMjG8mcTWXAQWvXXzvUR. npm-plugin-export-check:338 closed (reporter's harness, not a red).
- site-csp.spec.ts:429 + :265 [gecko] — session_01DPMMjG1aXjVvWVKNWMyiVu.

Watch: model-spine.spec.ts:177 [webkit-tablet] (one CI timeout). completion.test.js stays with "Flake fix: stale-note reds" (other account).

Followups triaged 12-13: 3340-p1, 3340-p2 (30-day clocks close ~12-20), 3457-p1 (delete after 3 green nightlies on #4085+), 3452-p1 (compose specs act before cs-slide-active; fix session after #4150 merges).

## Open questions
None of the desk's own. Owner items are in waits_on.

## Next steps, in order
1. **P1 · Land #4173, then unblock #4168, #4162, #4170**
   - why: the false kill ejects queued PRs
   - where: #4173, then tell sessions 01DPMMjFaUBAjNe9Ha3ML1ev, desk:storage (#4162), 📚 docs (#4170)
   - done when: #4173 on main; each blocked PR's session told
   - evidence: commit on origin/main
   - verify: git log origin/main
2. **P1 · Read each Studio E2E nightly on main (workflow 305985064); place every red**
   - why: the PR gate does not run the Studio e2e suite
   - where: gh api actions runs; bisect new reds
   - done when: every red has an owner or a verdict
   - evidence: run URL + bisect
   - verify: claim:test tags
3. **P2 · Start the 3452-p1 fix session once #4150 merges**
   - why: compose specs race cs-slide-active
   - where: followups.d/3452-p1-compose-specs-wait-for-active-slide.md
   - done when: a shared helper used by the five specs, note deleted
   - evidence: #34 runs
   - verify: grep caretInto docs/e2e

## Gotchas met
- Old commits need `npm i --no-save fuse.js@^7.5.0` in docs to bisect (MiniSearch replaced Fuse in #4133); uninstall after.
- create_session can be refused by this session's auto-mode check; the command center starts the session from the brief instead.
- Session tag limit is 16: prune item: tags.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Start a fix for a test whose claim:test tag another session holds.
- Accept a retry, skip or longer timeout as a fix (#33).
