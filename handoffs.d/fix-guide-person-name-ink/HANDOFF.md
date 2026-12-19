---
title: "Flake fix: Guide handle ink + keepalive probe"
owner: James Tiberius Kirk · session_015KSkL6quiWfN24UBT5pwcj
branch: fix/guide-person-name-ink
pr: 4368
role: worker
desk: none
tags:
  - flaky-test
line: fix-guide-person-name-ink
state: handed off
reason: usage
updated: 2026-12-19T14:19:42Z
budget: 2 agent runs (Opus)
goal: a declared Guide handle keeps its mark on its own token (present-guide-handles.spec.ts green)
waits_on: the owner's look at the flowchart key tap, then the merge word
unblocks: Player Guide (#4324)
---

## Where it stands
#4368 is open, CI green on e18388d, and the owner signed off on the team-profile export renders.
A 🚦 card (HIGH, limited by evidence) is posted on the PR, and `card ready #4368 e18388d` was sent.
The owner then asked for one more raise round (`raise 4368`): the guide sweep on the 95 decks that
use a declared-handle component, run once at head and once with the fix reverted.

What the sweep found (data: scratchpad `parts-head.jsonl`, `parts-main.jsonl`; not committed):
- 109 part cues drawn as a ring, box or tap grow on main and do not at head: team-profile (14
  slides, the intended fix), journey (14 cues on 5 slides), flowchart key items (27 cues on 21
  slides; the tap grew 31px left to take in the key's line swatch, and now hugs the label).
- Journey in Present: identical taps before and after, light and dark (scene path, not
  guideCueIn), so the journey change does not reach the screen.
- Flowchart key: NOT rendered on a real surface. Present's narration of the decision-flow slide
  in examples/flowchart.md never names the key.

The checker regraded at e18388d: HIGH, and the owner must see the flowchart key change before the merge ask (an export change outside the team-profile sign-off). The earlier `card ready #4368` was withdrawn with the command center. #4369 (the
keepalive probe and early Play) merged at f5000bd6. Brief #2 (undo-switch-race) was already fixed
on main by #4361, so it got no PR.

## Open questions
- Does the flowchart key's tap on its label alone (no swatch) need the owner's eyes before the
  merge ask? Likely yes: it is an export change the owner has not seen.

## Next steps, in order
1. **P1 · Update the card on #4368 with the regrade**
   - why: the regrade is HIGH with ceiling `owner` (the flowchart key look); the raise rounds are used up
   - where: PR #4368; the regrade comes back to this session
   - done when: the card on the PR names the sweep as claim 9 and the regrade's level
   - evidence: the regrade text; parts-*.jsonl counts above
   - verify: `npm run card -- --base origin/main <card.yml>` exits 0
2. **P1 · Show the owner a flowchart key mark, before and after, if the regrade asks**
   - why: 21 slides of key taps change shape in exports; the owner saw only team-profile
   - where: a flowchart slide whose narration names a key item ("Main path." comes from an
     unlabeled `=>` key); render in Present with the fix and reverted, light and dark
   - done when: renders on https://claude.ai/artifact/Gdz762rtnRDE8NRsoKWMhT, an `ask #4368` to
     the command center, and the owner's answer
   - evidence: the renders; the probe JSON
   - verify: the key's tap boxes differ by the 31px swatch between the arms
3. **P2 · Send `card ready #4368 <sha>` once the card is current**

## Gotchas met
- A push does not run CI here: add the `ci:run` label after each completed item.
- The guide sweep over the whole corpus takes over 50 minutes; the 95 handle decks take about 15.
  Its JSON holds tallies only, so per-cue role and kind need a scratch copy (never committed).
- A worktree with symlinked node_modules fails the pre-push structure check; push from the main
  checkout.
- Present only inks every block with `delivery: expressive` in the deck's front matter.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge, or treat "#N merged at <sha>" as a merge word.
- Push to #4368's head while it is armed or approved.
