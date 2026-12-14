---
title: 🧪 Flake Desk
owner: John Luke Picard · session_01DPMMjEDWKtuqbqDfKxkin2
branch: desk/flaky
pr: 4178
role: desk
desk: flaky
tags:
  - desk:flaky
  - ui:pinned
  - area:ci
  - origin:command-center
line: desk-flaky
state: handed off
reason: rotate
checkpoint: 25% (picard)
updated: 2026-12-14T12:41:59Z
budget: 0 agent runs (Opus)
goal: every red test on main has one owner and a root fix
waits_on: owner, merge words for PR 4168 and PR 4150
unblocks: every PR's CI and the merge queue
---

## Where it stands
Restored 2026-12-13. Rotating 2026-12-14 at the owner's word ("rotate fat sessions", context ~517k). The successor starts at effort low.

Merged on main (claims released): #4145, #4156, #4160, #4157, #4166, #4172, #4182, #4185, #4189, #4190, #4192, #4186, #4174, #4196 (Compose popovers in every browser, a prosemirror-view 1.44.2 regression from #4140), #4173 (023e4c9, the watchdog counts disk reads; it unblocked 9 PRs), #4169 (iPad ☰ menu ships with the Studio).

Open, with owners (each holds its claim:test tags):
- PR 4168 VERY HIGH at 913174a, docs-test EnvironmentTeardownError. Session 01DPMMjFaUBAjNe9Ha3ML1ev. Needs the owner's fresh merge word. Next: the vitest.setup.ts afterAll drain PR (owner said yes).
- PR 4150 HIGH, the title field in the layout menu plus #4071's reds (compose-empty-deck:159, first-pane:168, pane-lint:47, plugin-admission:253). Session 01DPMMjEvRgdLLZL6gqE1uxC. Owner: merge, or the 30-s iPhone check.
- PR 4181, spawn-progress-chromium:62 diagnostics plus the orphan-reap gap; root NOT found, so the :62 claim stays open after merge. Session 01DPMMjGdT2Y41f1mMtH9ddU, regrading after taking main in. #4147 waits on it. The same session re-cards PR 4184.
- Per-PR Studio guard subset (the owner's CI-gap word, 12:21Z). Session 01DPMMjDupSa4gsFnx5xKgsy, just started. Brief: add the specs that caught #4140 and #4130 to per-PR CI in at most ~3 min, keep studio-smoke under its 20-min cap, failing arm = revert #4196. Any cap raise goes to the owner.

Watch (no owner until a second red): model-spine.spec.ts:177 [webkit-tablet], stroke-options.spec.ts:14 [gecko].
Other account: completion.test.js stays with "Flake fix: stale-note reds".
Follow-ups: 3340-p1 and 3340-p2 (30-day clocks close ~12-20); 3457-p1 (delete after 3 green nightlies on #4085+); 3452-p1 (compose specs act before cs-slide-active; start a fix session once #4150 merges).

## Open questions
None of the desk's own.

## Next steps, in order
1. **P1 · Read the 12-14 Studio E2E nightly on main and place every red**
   - why: the PR gate runs only a smoke subset
   - where: workflow 305985064; bisect new reds
   - done when: every red has an owner or a verdict
   - evidence: run URL and bisect
   - verify: claim:test tags
2. **P1 · Relay cards for PR 4168, PR 4181, PR 4184 and the guard subset**
   - why: each needs the owner's merge word
   - where: the command center (send card ready)
   - done when: each merged or answered
   - evidence: commit on origin/main
   - verify: git log origin/main
3. **P2 · Start the 3452-p1 fix session once PR 4150 merges**
   - why: compose specs race cs-slide-active
   - where: followups.d/3452-p1-compose-specs-wait-for-active-slide.md
   - done when: one shared helper in the five specs, note deleted
   - evidence: the #34 runs
   - verify: grep caretInto docs/e2e

## Gotchas met
- create_session from this desk is refused: the desk-guard rejects a desk:flaky tag on a child, and the auto-mode check refused it without one. Send the brief to the command center; it starts the session. Children carry origin:desk-flaky, never desk:flaky.
- To bisect an old commit, run `npm i --no-save fuse.js@^7.5.0` in docs (MiniSearch replaced Fuse in #4133), and uninstall it after.
- A stale local install fakes reds (harfbuzzjs 0.10 vs 1.6.4): run `npm ci` in root and docs before a local census.
- A `#` in a HANDOFF.md front-matter value starts a comment and truncates the field.
- The session tag limit is 16: prune item: tags.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Start a fix for a test whose claim:test tag another session holds.
- Accept a retry, skip or longer timeout as a fix (#33).
