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
0. **P0 · The owner still sees rings in Present (2026-12-22, Firefox, Windows, preview 8ce06e5)**
   - why: the 2x2 ordered dither is erased by any half-pixel or scaling resample (model: mean flat run 75 px, same as CSS); random per-pixel dither survives (2-2.5 px)
   - where: lib/runtime/glow-bake.mjs bakeInkIndices; .scratch/../resample.mjs model
   - done when: owner confirms no rings and no visible shift when the bake lands
   - verify: a ring test that goes through the Present scaling path, on the owner's laptop
   - owner (2026-12-22): fine grain looks best, 2 px grain is decent; the post-render swap flickers and the audience notices
   - proposed (awaiting owner go): decide by device once; prepare one picture per finish+color mix at deck open; apply only before a slide's first paint, never swap a visible slide (else it keeps CSS); decode before use; prove with a frame recording across Present open and slide changes
   - grain dither landed as an option (`dither: 'grain'`), default still ordered
   - BUILT (owner said build it, 2026-12-22): lib/runtime/glow-apply.mjs (no change on a visible slide), fine grain default + 2 px fallback (chooseGrain), siblings from the stylesheet, predecode/prune, LRU store cap 24; checker third pass found 3 blockers (IO loop, eviction of live URLs, unbounded decodes), all fixed with failing arms
   - proof: docs/e2e/finish-glow-bake-present.spec.ts, Chromium + Firefox (@gecko), warm + cold, 12/12 under load; broken-rule arm fails in both
   - next: push, ci:run, card; owner checks the preview in Firefox Present + Stage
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
