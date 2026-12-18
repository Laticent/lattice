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
updated: 2026-12-18T22:47:09Z
budget: 1 agent run (Opus)
goal: hand-picked, on-brand link colors in every palette
waits_on: owner sign-off on renders v4
unblocks: "#4338 (pane reference links), harden's PDF sign-off"
---

## Where it stands
- #4345 (draft) at af40807c:
  - Every palette's links are hand-picked, light and dark. Visited is the link's own hue, deeper and quieter.
  - The gate checks the owner's rule: ±15° of the brand hue in each mode, and ΔE ≥ 0.045 from all five status colors.
  - The Office `hlink`/`folHlink` slots follow the link tokens.
- Renders page v4: https://claude.ai/artifact/BC3CRtfAU9drA4ywmAhkvQ
- Owner rule: events 5541a69c and b94172bb. Hand-picked: event 6c19ff34.

## Open questions
- The a11y palettes have no brand hue. Keep the violet link, or switch to ink links? This is the owner's call, asked through the command center.

## Next steps, in order
1. **P1 · Owner sign-off on renders v4**
   - why: the change touches exported bytes
   - where: the renders page
   - done when: the owner signs off, plus the a11y answer
   - evidence: an event id recorded on #4063
   - verify: read #4063
2. **P2 · Ship #4345**
   - why: ready to merge
   - where: #4345
   - done when: css-gate, CI green, card posted
   - evidence: the card
   - verify: `npm run queue:precheck`

## Gotchas met
- Headless Chromium never paints `:visited`, so the renders emulate it.
- `:visited` inside `:where()` never matches; it must be written bare.
- Slice-equivalence sweep: reference links at the end of a deck read as unclassified until #4338 lands, so demo decks use inline links.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Derive a link from the accent by formula: the owner asked for hand-picked colors.
