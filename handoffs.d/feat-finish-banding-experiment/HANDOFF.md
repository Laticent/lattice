---
title: 🌫️ Banding experiment · smoother glows on laptops and big screens
owner: John Luke Picard · session_01DPMMjJ9v8fbns5tnbqQxKb
branch: feat/finish-banding-experiment
pr: 4437
role: worker
desk: none
tags: []
line: feat-finish-banding-experiment
state: working
updated: 2026-12-21T16:13:31Z
budget: 1 agent run (Opus, checker)
goal: find and fix why Nimbus glows show rings on a 1x laptop in Present, iPad look unchanged, nothing exported changes
waits_on: the owner's ring-test answer (strip numbers + screen ×)
unblocks: none
---

## Where it stands
Draft #4437 holds only the decision note engineering/decisions/2026-12-21-finish-banding.md: measurements, a census, what was tried. The screen-dither code was withdrawn after a checker review: a layer over an already-rounded 8-bit glow cannot move the band edges. The patch is in .scratch/banding/dither-experiment.patch (not committed). The ring-test page (https://claude.ai/artifact/D5sm1NLxpq1VuBQMTnnKgh, source .scratch/banding/ring-test.html) went to the owner via the command center.

## Open questions
None.

## Next steps, in order
1. **P1 · Read the owner's ring-test answer**
   - why: it names the cause, and the cause picks the fix
   - where: the command center's relay; the decoder is in the report sent to the command center
   - done when: the answer is mapped to B (pre-smoothed picture), C (drop) or a re-examination
   - evidence: the owner's strip numbers and screen ×
   - verify: get_event on the relayed owner turn

## Gotchas met
- Headless Chromium dithers gradients itself, so no sandbox render shows the bands.
- Engine CSS cannot select the page's <html>: the preview packer reads `:root` as the slide.
- A dither drawn as a layer cannot work: layers are blended into an 8-bit target one at a time.

## Do not
- Push to a branch another session holds (HARD RULE #31).
