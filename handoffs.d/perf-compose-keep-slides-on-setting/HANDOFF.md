---
title: "⚡ Perf 13 · editing a deck: add, move, restyle, and the odd things people do"
owner: John Luke Picard · session_01DPMMjEPQdjursHx5Bo8AdC
branch: perf/compose-keep-slides-on-setting
pr: 4637
role: worker
desk: none
tags: []
line: perf-editing-journeys
state: working
updated: 2026-12-27T23:00:51Z
budget: 1 agent run (Opus)
goal: Common deck edits in the Studio answer quickly, with the same result
waits_on: owner
unblocks: none
---

## Where it stands
- #4637 (this branch): built, tested and reviewed twice. The reviewer's last finding, a test that did not test a first setting, is fixed. It is a draft and full CI has not run.
- #4632 (lost keyboard focus): reviewed at 1d1681dc, a draft. The owner was asked whether it may leave draft and has not answered.
- Issues logged: #4633 (the deck switcher closes at once) and #4640 (undoing a finish throws the editor to slide 1).
- The ranked table of what is left, and notes on the freeze that remains, are in the Perf 13 comment on #4591.
- The optimization desk paused this session to save usage.

## Open questions
- May #4632 leave draft for full CI? Asked in the session's chat.
- Does #4637 go into 1.0.0? The desk will ask the owner.

## Next steps, in order
1. **P1 · Full CI and the card for #4632**
   - why: it fixes a keyboard user losing their place
   - where: `fix/slide-menu-keyboard-focus`
   - done when: the owner says yes, CI is green and the card is on the PR
   - evidence: the CI run on the PR's head
   - verify: `npm run queue:precheck`
2. **P2 · #4637, once the owner picks its release**
   - why: input delay falls by about 40% at 40 slides and 60% at 120
   - where: this branch
   - done when: it leaves draft on the owner's word and CI is green
   - evidence: the timing table in the PR
   - verify: `ComposeView.root-attrs.test.tsx`
3. **P3 · What is left, after 1.0.0**
   - why: opening the gallery and switching decks still freeze for about 800 ms
   - where: the ranked table on #4591: switch deck, the gallery (agree with Perf 10 first), then duplicate, move, hide, delete and undo
   - done when: each has a traced cause and a measured fix
   - evidence: ten alternated rounds each
   - verify: the same journeys on `main` and the fix

## Gotchas met
- `serve-h2.mjs` keeps serving the old page after a rebuild: restart it.
- Long tasks miss style and layout work in the preview frame, so report the worst gap between frames too.
- Builds and browser tests beside a timing run skew it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge, or take either PR out of draft, without the owner's word.
