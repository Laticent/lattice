---
status: blocked
summary: The Studio could paint on 11 KB of its 52 KB stylesheet. Built and proven to look the same, then parked. On a first visit the slide is seen 0.2 s sooner on fast 4G but 2.9 s later on slow 4G, and a returning author on a phone waits 0.8 s longer for the app, because the blocking stylesheet also holds back the app's 177 files.
---

# Studio: an opening stylesheet

**Date:** 2026-12-27 · **Status:** PARKED on `perf/studio-opening-css`, not for merge · Follows
`2026-12-27-studio-first-visit-slide.md` (#4601)

## The idea

The Studio's first paint waits for the page's whole stylesheet, 52 KB gzipped. The opening screen uses 11 KB of it. The
build cuts that part out, the paint waits for it alone, and the whole sheet follows without blocking.

## What was measured

Emulated phone (390x844, 4x CPU) on one machine, builds alternated, #4601 in both arms. Paired medians, 95% range in brackets.
No real phone was used.

| Visit | First slide seen | App ready |
|---|---|---|
| First, fast 4G, 12 rounds | 1.05 → 0.85 s, **-0.21** (-0.24 to -0.17) | -0.11 (-0.41 to +0.11) |
| First, slow 4G, 10 rounds | 1.89 → 4.81 s, **+2.93** (+2.76 to +3.15) | -0.30 (-1.31 to +0.52) |
| Returning, reload, fast 4G, 14 rounds | 1.38 → 1.66 s, **+0.29** (+0.09 to +0.36) | 4.09 → 4.83 s, **+0.81** (+0.40 to +0.95) |
| First, desktop, 12 rounds | -0.02 (-0.12 to +0.04) | +0.01 (0 to +0.13) |

**Why slow 4G loses.** Nothing below a blocking stylesheet is requested until it arrives. With a small one, the browser
reaches the app's 177 preloads 0.6 s earlier, and they share the line with the slide's copy and its fonts.

**Holding the app's files until the copy shows** (a prototype, not on the branch) repairs that: slow 4G -0.13 s (-0.29 to
-0.11), fast 4G -0.19 s (-0.31 to -0.05). A returning author's app is still ready 0.84 s later (+0.68 to +1.49).
Why is not known.

## Decision

Parked. The desk's condition was that it be safe for every visitor, or be dropped. The safe form would split the sheet only
on a first visit and also hold the app's files, which needs #4601 on `main`, for under 0.2 s. Until then #4601's 0.94 s stands.

## Worth keeping

- **A smaller stylesheet can make the first slide later.** Anyone who shrinks or unblocks the Studio's sheet must time slow 4G.
- **A top-level `await` in the app's first module** made the bundler cut 276 more files and 120 more preloads. The wait
  belongs in the component (`StudioIsland.tsx`).
- **Firefox takes a repeated `@font-face` for a new font**, fetches it again and redraws text already on screen. The
  second sheet has to give its faces up before it is switched on.
- **Turning a stylesheet link off and on again reloads it later.** A check that did so compared a sheet with itself and
  passed. Switch `link.sheet.disabled`, and prove that a check can fail.
- **Tailwind reads test files.** Real utility names in a test shipped their rules to every page.

An earlier prototype that moved the whole sheet to the end of the body broke 5 of 10 loads. That was not explained.
