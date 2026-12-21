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
updated: 2026-12-21T18:11:44Z
budget: 1 agent run (Opus, checker)
goal: no glow rings on 1x laptops
waits_on: the owner's pick of a fix (via the command center)
unblocks: none
---

## Where it stands
Owner's ring test (Windows 10, Firefox, 1920x1080 at 125%): version 3, the pre-smoothed glow, looks best in light and dark. The original rings were in Lattice Studio, Firefox, presenting with Stage, full screen. So Firefox does not smooth the CSS glow there, and a glow painted already smoothed fixes it. The plain-JS painter costs 250 ms per repaint at 1080p (too slow); a WebGL painter is estimated at a few ms. The owner's about:support (WebRender on NVIDIA via D3D11, sRGB identity profile, 8-bit SDR output) places the steps in Firefox's gradient drawing; recorded in the decision note on #4437. Chrome on the same laptop rings the same, so the fix keys on the screen, not the browser. GPU painter prototype: 45 ms/1080p, 137 ms/4K on SwiftShader (worst case). Exports ring too: CLI PDF 54 px, PPTX/ODP 24 px; a smoothed glow costs ~1.3 MB PNG per backdrop.

## Open questions
None.

## Next steps, in order
1. **P1 · Owner picks a fix**
   - why: a runtime glow painter is new engine work
   - where: the command center's question
   - done when: the owner picks one
   - evidence: the owner's relayed answer
   - verify: get_event on the owner turn

## Gotchas met
- Headless Chromium dithers gradients itself, so no sandbox render shows the bands.
- Engine CSS cannot select the page's <html>: the preview packer reads `:root` as the slide.
- A dither drawn as a layer cannot work: layers are blended into an 8-bit target one at a time.

## Do not
- Push to a branch another session holds (HARD RULE #31).
