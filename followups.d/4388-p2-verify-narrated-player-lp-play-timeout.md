---
origin: 4388
priority: P2
recorded: 2026-12-19
area: infra
severity: medium
source: https://github.com/Laticent/lattice/pull/4388
swimlane: engineering/decisions/2026-11-04-ci-flake-audit.md
deferred: off-path — a pre-existing player failure on main, outside #4388 (dev tools) and #4394 (title kernel)
---

# `verify-narrated-player` times out on the demo deck's player page, on main

```text
  P2 · [no ticket] tools/verify-narrated-player.mjs never reaches its demo-deck checks
       seen      — `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium node tools/verify-narrated-player.mjs`:
                   19 PASS, then `waitForSelector('#lp-play')` times out on .scratch/out/ltt-timing-track-light.html
                   (line 290 on main b809d23e; line 289 on #4388's head). Main's copy fails the same way on the
                   same machine, so it is not #4388's.
       why now   — the demo block holds the sign-off renders and the "plays end to end" check; neither runs.
       where     — the buildPlayerHtml call for the demo deck (examples/ltt-timing-track.md) and the
                   player's #lp-play control; also the docs Playwright wants a headless-shell build the
                   sandbox lacks, hence PLAYWRIGHT_CHROMIUM_PATH.
       done when — the script runs to its last check on main.
       evidence  — the full PASS list, ending at the demo deck's end-to-end check.
       verify    — tier 1: run the script once in the sandbox.
```
