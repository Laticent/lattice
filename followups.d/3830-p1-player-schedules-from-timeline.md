---
origin: 3830
priority: P1
recorded: 2026-12-05
area: engine
severity: high
swimlane: lib/export/player-core.mjs
deferred: off-path — #3830 writes the rule; this is the player
source: https://github.com/Laticent/lattice/pull/3830
---

# The narrated player drifts about 8 s behind its timeline

```text
  P1 · [no ticket] schedule narration from the timeline, not from the clip's ended event
       why now   — LTT 1.0 rule 3 (#3830, owner's call 2026-12-05) now says the timeline is the
                   clock. The player waits on each clip's `ended` event, which Chromium fires
                   90–110 ms late and WebKit 51–76 ms late, so an 87-sentence deck runs about
                   8 s behind (docs/src/lib/battuta/README.md, clip-end latency).
                   Also: LTT rule 7 now has a player re-time each cue once it knows the clip's
                   length, and a clip with no `lead` has a lead of 0; the player today may
                   measure the speech onset itself and shift the next cue, which the timeline
                   does not do.
       done when — a voiced HTML export ends within one frame of its timeline on Chromium and
                   WebKit, shown by a test that fails on today's player.
```
