---
origin: 3830
priority: P3
recorded: 2026-12-05
area: engine
severity: low
swimlane: lib/export/video-cli.mjs
deferred: off-path — #3830 writes the rule; this is a new export
source: https://github.com/Laticent/lattice/pull/3830
---

# Video export of a tour

```text
  P3 · [no ticket] let a user export a Vetrina tour to video
       why now   — owner, 2026-12-05 on #3830: video is a user's choice, like the player export.
                   LTT 1.0 G5 now allows a deck or a tour; `lattice video` takes a deck or an
                   HTML export only (lib/export/video-cli.mjs:112).
       done when — a tour exports to video with G5's guarantees, with a test.
```
