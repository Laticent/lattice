---
title: 🌫️ Banding experiment · smoother glows on laptops and big screens
owner: John Luke Picard · session_01DPMMjJ9v8fbns5tnbqQxKb
branch: feat/finish-banding-experiment
pr: 4437
role: worker
desk: none
tags: []
line: banding
state: working
updated: 2026-12-21T21:47:09Z
budget: 1 agent run (Opus, checker)
goal: no glow rings on 1x laptops
waits_on: none
unblocks: none
---

## Where it stands
Owner's ring test settled the cause (Firefox and Chrome on a 1.25x Windows laptop draw faint fades in steps; a pre-smoothed glow is smooth). Committed: lastra encodeIndexedPng + lib/core/glow-bake.mjs (the glow as one ink at a 2x2-dithered opacity, ~57 KB + ~19 KB vignette per background) + --fin-bake from the finish generator. Not wired yet. Owner asked for a leaner plan: 1 session, 2 PRs (decision note §8, PR comment). The CLI wiring prototype is in .scratch (cli-wiring.patch): the PDF writer re-photographs the backdrop, so PR 2 must embed the baked picture once per deck.

## Open questions
None.

## Next steps, in order
1. **P1 · Wire the bake into live surfaces**
   - why: PR 1 fixes the owner's screen
   - where: lib/runtime/index.js, Stage, player
   - done when: radial-glow finishes bake live
   - evidence: before/after renders, sizes
   - verify: Studio probe at 1x and 2x

## Gotchas met
- Headless Chromium dithers gradients itself, so no sandbox render shows the bands.
- Engine CSS cannot select the page's <html>: the preview packer reads `:root` as the slide.
- A dither drawn as a layer cannot work: layers are blended into an 8-bit target one at a time.

## Do not
- Push to a branch another session holds (HARD RULE #31).
