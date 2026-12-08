---
origin: 3978
priority: P3
recorded: 2026-12-07
area: website
severity: low
swimlane: docs/src/components/studio/SlideRail.tsx
deferred: off-path — the Studio's slide strip (a product defect met while fixing a test)
---

# A tap on the slide strip is lost when it straddles a whole-deck swap

why now   — when a whole new deck replaces the old one (a paste over the source; a deck switch has the same shape), the strip keeps drawing the old deck until the shell's `source` state catches up, then redraws. One press that straddles that redraw is lost. Measured on the live Studio at 1440, Chromium with the CPU throttled 6x: the strip redraws 7 pills to 1 at 366 ms; the pointerdown lands at 369 ms on an icon of the old strip (focus goes to `<main>`); the pointerup lands on the NEW ⋯ at 383 ms, so the browser dispatches no click and the menu never opens (3 of 3). Controls: the same tap with no paste opens the menu (3 of 3); a tap after the strip has redrawn opens it (3 of 3). Unthrottled, the strip redraws 43 to 83 ms after the paste (median 72 ms, 8 trials, 1440), so a real person hits it only when one press overlaps that swap.
where     — the strip's index is derived during render from the shell's `source` (`StudioShell.tsx`, `deckIndex`), which trails the editor by a React transition while the focus hub already holds the new text. The pills are keyed by unit id (`SlideRail.tsx`, the `<li key>`), and a new deck renews every id, so every pill node is replaced.
done when — a press on the strip during a whole-deck swap opens the menu or picks the slide it was aimed at. Two directions: the strip reads the hub's outline directly, so it never shows a stale deck; or it marks itself stale and inert until it redraws. Either way, keep pill identity across the swap where a slide survives it. Watch the typing cost: `SlideRail.tsx`'s header records that per-keystroke work on this component was too costly before.
evidence  — the event timeline and controls above, from a Playwright probe on a local `build:e2e` (the probe sits in the session scratchpad of #3978, not in the repo).
verify    — paste a whole new deck over a 7-slide one, tap the first ⋯ within the swap (throttle the CPU 6x to widen it), and see the menu open; repeat 10 times; then type a long paragraph and see no slower keystrokes than on main (`npm run bench` if a scenario covers typing).
