---
origin: 4033
priority: P3
recorded: 2026-12-11
area: engine
severity: low
swimlane: engineering/decisions/2026-07-07-html-lattice-player.md
deferred: off-path — #4033 changes which anime.js the player embeds, not the scene control's stacking; same on main
source: https://github.com/Laticent/lattice/pull/4033
---

# The exported player's live SVG covers a scene's Replay button

```text
  P3 · [no ticket] put the scene control above the live SVG in the exported player
       seen      — exported examples/anima-scene.md with --player, slide 4 (svg stroke reveal), in
                   Chromium. document.elementFromPoint at the center of .scene-control returns the
                   <svg> inside .scene-live, not the button; Playwright's click on "Replay the
                   animation" times out with "svg from <div class=scene-live> intercepts pointer
                   events". Same on main's 4.5.0 bundle, so it predates #4033.
       not seen  — whether a real mouse or touch hits the button (the SVG may be pointer-events
                   transparent in some other path); keyboard focus + Enter not tried.
       next      — reproduce in the player by hand, then fix the stacking (z-plane token, not a
                   literal z-index) or pointer-events on .scene-live svg.
```

done when — in an exported `--player` deck, `document.elementFromPoint` at the center of a scene's `.scene-control` returns the button, and a Playwright click on "Replay the animation" restarts the scene.
