---
title: 🔗 Link colors · per-theme tokens
owner: James Tiberius Kirk · session_015KSkL4mcSBBmck79BEAJWA
branch: claude/link-color-token
pr: 4345
role: worker
desk: none
tags:
  - line:link-colors
  - area:themes
line: link-color-token
state: working
checkpoint: 50% (kirk)
updated: 2026-12-18T22:29:56Z
budget: 1 agent run (Opus)
goal: every palette carries hand-picked, on-brand --link and --link-visited, light and dark, signed off by the owner
waits_on: owner sign-off on the renders page
unblocks: "#4338 (pane reference links), harden's PDF sign-off"
---

## Where it stands
- #4345 (draft) at 4740db90:
  - `--link` and `--link-visited` are curated for 14 palettes plus a11y-base (violet), with print-band ink and island rebinding.
  - The Office `hlink`/`folHlink` slots follow the link tokens.
  - The unit gate `test/unit/palette/link-ink-aa.test.js` has 5 tests.
- Renders page: https://claude.ai/artifact/BC3CRtfAU9drA4ywmAhkvQ (v3). It has the four states × 14 palettes + 5 a11y palettes, print, and the PowerPoint before/after.
- Owner rule (events 5541a69c, b94172bb): each link within ±15° of the brand hue, ΔE (OKLab) ≥ 0.045 from pass, warn, fail, info and mute, plus the underline.
- Owner (event 6c19ff34): hand-pick each palette, on brand. The status distance is a floor, not the goal.

## Open questions
None. The owner answered the tuning question with 6c19ff34: hand-pick every palette.

## Next steps, in order
1. **P1 · Hand-pick the links per palette**
   - why: owner event 6c19ff34. The current values came out of a search, not a choice.
   - where: themes/*/*.css (`--link`, `--link-visited`)
   - done when: each palette's links are chosen by eye against its accent and status colors, and they pass the rule
   - evidence: the renders page in context
   - verify: `node --test test/unit/palette/link-ink-aa.test.js`
2. **P1 · Gate exactly the owner's rule**
   - why: the gate must check mute and the ±15° hue band
   - where: test/unit/palette/link-ink-aa.test.js
   - done when: the gate fails when a link is put outside the rule
   - evidence: the failing arm
   - verify: the same test
3. **P1 · Renders page v4**
   - why: the owner wants to judge "on brand" by eye
   - where: the scratchpad linkstates page
   - done when: each palette's links sit in context (body text, a list, a table cell) beside the accent and status swatches, with the hue offset, ΔE per status color and contrast listed
   - evidence: the artifact
   - verify: look at 1440, 820 and 390 px
4. **P2 · After sign-off**
   - why: ready to merge
   - where: #4345
   - done when: css-gate is run, the PR is marked ready, CI is green, and the card is posted
   - evidence: the card
   - verify: `npm run queue:precheck`

## Gotchas met
- Headless Chromium never paints `:visited`, so the renders emulate it.
- `:visited` inside `:where()` never matches; it must be written bare.
- Slice-equivalence sweep: reference links at the end of a deck read as unclassified until #4338 lands, so demo decks use inline links.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Derive a link from the accent by formula: the owner asked for hand-picked colors.
