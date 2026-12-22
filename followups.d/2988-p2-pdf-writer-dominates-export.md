---
origin: 2988
priority: P2
recorded: 2026-11-17
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-22-pdf-export-profile.md §5
source: https://github.com/Laticent/lattice/pull/2988
deferred: large — part 2 of item 8 in the #4277 refactor plan; four fixes, one PR each, ranked in the profile note §5
---

# A large deck's PDF export is mostly fit grace and capture, not the writer

Re-measured 2026-12-22 (engineering/decisions/2026-12-22-pdf-export-profile.md). This item's first version
(2026-11-17) put 85% of the export in "the PDF writer". That was the whole compose step; writing the PDF bytes is
under 1 s.

```text
  P2 · make the CLI's vector PDF export faster on large decks
       why now   — Owner, 2026-11-17: "we want this to be performant". On lib/components/legal/legal.gallery.md
                   at --size square (125 pages from 40 slides) the export takes 174 s warm: 127 s is fit grace's
                   31 trial renders (each a fresh lattice.js and browser), 37.6 s is capture (the slide camera,
                   290 ms a slide), and writing the PDF is 0.46 s. examples/read-along-captions.md: 6.2 s, 3.3 s
                   of it capture.
       where     — lib/cli/fit-grace.js (fix A); lib/export/cli-camera.js and lib/core/canvas-encode.mjs (fix B);
                   lastra encodePng (fix C); lib/core/slide-camera.mjs (fix D). The note's §5 ranks them.
       done when — fix A landed 2026-12-22 (export 174.9 s to 57.8 s); fix B lands with before and
                   after timings, and the large deck exports in
                   about 50 s with the PDF bytes unchanged. C and D are then decided with the owner, because both
                   change bytes and need dark and light renders signed off.
       evidence  — node tools/pdf-profile.mjs on both decks before and after, and a large-deck row in
                   `npm run bench -- --cli`, blessed in the PR.
       verify    — tier 1 checker per fix; the trio for B, C and D (lib/core).
```
