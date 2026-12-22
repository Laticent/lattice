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
updated: 2026-12-22T04:15:42Z
budget: 1 agent run (Opus, checker)
goal: no glow rings on 1x laptops
waits_on: none
unblocks: none
---

## Where it stands
PR 1 (#4437) is built and committed (4ffd9f92d): the runtime bakes radial-glow finishes (nimbus, halo, gallery, atrium, loom) on live screens under 2x, not lite; a screen-only CSS rule swaps the pictures in, so print and exports keep the CSS glow (PDF/PNG byte-identical, PPTX only its timestamp). CI's quality gate then flagged duplication and two complex functions; fixed in 14ac25a62 (baseline only lowered). A checker found a runtime loop, cache poisoning and an unrun test; all fixed and confirmed by the same checker on re-review. Next: the pre-merge card (checker grade), then PR 2 (PDF, PPTX/ODP, player embed the picture once per deck; the CLI prunes the swap rule, so PR 2 must keep it).

## Open questions
None.

## Next steps, in order
1. **P1 · Pre-merge card for PR 1**
   - why: the owner merges from the card
   - where: #4437, workflow/pre-merge-card.md
   - done when: card posted, `card ready` sent
   - evidence: checker grade, probes, byte compares
   - verify: npm run queue:precheck exits 0

## Gotchas met
- The Studio's first load (eagerJsGz) sits 0.3 KB under its ceiling; finish-generate.js ships in it, so the bake numbers live in lib/finishes/finish-bake-spec.js (build-time only). Studio-built custom finishes do not bake yet (PR 2).
- The studio route budget counts the preview runtime; the bake loads on demand (`lattice-glow-bake.js`) to stay under the engine ceiling.
- Headless Chromium dithers gradients itself, so no sandbox render shows the bands.
- Engine CSS cannot select the page's <html>: the preview packer reads `:root` as the slide.
- A dither drawn as a layer cannot work: layers are blended into an 8-bit target one at a time.

## Do not
- Push to a branch another session holds (HARD RULE #31).
