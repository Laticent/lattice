---
status: shipped
summary: >
  Why a repeat Studio launch was slow with every file already on the device: Chromium compiled most of the startup code
  again each time. `//# allFunctionsCalledOnLoad` at the top of the 178 startup files has it compiled whole and saved whole.
  Launches 2 to 5 reach the live slide 5.8% (full) and 7.0% (lite) sooner on the phone profile, 2.9% on desktop. A direct route
  past the service worker was slower than the hint alone on two launches of four on lite, and was dropped.
---

# Repeat Studio launches: compile the startup scripts once (2026-12-27)

**Symptom.** Opening feybon.studio a third or fourth time still took about 4 s on the phone profile, although a repeat launch
downloads only the page (65 KB) and takes every script from the device.

**Cause.** Chromium compiles a function when it first runs, and saves a script's compiled code soon after the script's top level
has run. React calls most of the Studio's functions later than that. They were never in the saved copy, so every launch compiled
them again.

**Fix.** `docs/src/plugins/vite-eager-compile-hint.mjs` writes `//# allFunctionsCalledOnLoad` as the first line of every file the
Studio loads at startup. Chrome 136 and later compile such a file whole and save all of it. Safari and Firefox read a comment.

## Numbers

Same commit (`09ae589c`) with and without the hint, taking turns, five launches of one saved browser profile with the browser
closed between them. "Phone" is Chromium at phone size, 4x processor slowdown, 80 ms and 6 Mbit/s, on one Linux machine. All 340
launches completed. **No real phone was measured.** Seconds to the live slide, medians; in brackets the median round's change and
the rounds that were faster, of 12 (desktop: of 10).

| Launch | Phone, full | Phone, lite | Desktop, full |
|---|---|---|---|
| 1 | 5.00 → 4.62 (−8.4%, 10) | 4.86 → 4.64 (−5.7%, 7) | 1.22 → 1.20 (−0.8%, 5) |
| 2 | 4.29 → 4.01 (−4.4%, 12) | 4.18 → 3.93 (−5.9%, 11) | 1.31 → 1.31 (−0.7%, 5) |
| 3 | 3.91 → 3.77 (−0.7%, 9) | 3.88 → 3.67 (−5.2%, 11) | 1.07 → 1.07 (−1.5%, 6) |
| 4 | 3.66 → 3.40 (−7.3%, 12) | 3.65 → 3.35 (−7.5%, 12) | 0.99 → 0.95 (−4.6%, 7) |
| 5 | 3.72 → 3.43 (−8.3%, 11) | 3.61 → 3.32 (−8.2%, 12) | 1.01 → 0.97 (−4.2%, 9) |

Launches 2 to 5 together: −5.8% (11 of 12 rounds) on phone full, −7.0% (12 of 12) on phone lite, −2.9% (8 of 10) on desktop, where
launches 1 to 3 show no clear gain.

The runs are in [`2026-12-27-studio-repeat-launches/`](2026-12-27-studio-repeat-launches/):

- `phone-*` and `desktop-full` are the table above, recorded by `docs/scripts/startup-bench.mjs` with `CACHE=visits VISITS=5
  SETTLE=3000 INPUT=0`, `TIER` pinned and `RUNS=12` (desktop 10).
- `direct-route-*` compare no hint, the hint, and the hint with the direct route: `VISITS=4 RUNS=10`, from an earlier commit
  (`ee39a63f`).
- `freezes`, `memory-and-storage` and `other-pages` come from throwaway scripts. `base` is the build without the hint.

## What it costs

- **The painted copy of the slide**, shown before the live one, comes up to 0.1 s later on launches 2 and 3, and sooner from launch 4
  on a phone. Medians, without → with the hint: phone full 1.49 → 1.38 and 1.28 → 1.37 s; phone lite 1.27 → 1.34 and 1.25 → 1.34 s;
  desktop 0.63 → 0.70 and 0.49 → 0.57 s.
- **Download:** 4.1 KB more on a first Studio visit, about 23 bytes for each file. Docs pages that share some of the files carry
  0.6 to 1.1 KB more; the home page and a layout page load as fast as before (10 rounds each).
- **Memory, phone profile, launch 5, medians of 3:** script memory +2.2 MiB (33.9 → 36.1 full, 31.6 → 33.9 lite): code is compiled that
  a launch may never call. The whole page process is no larger (346 → 333 MiB full, 248 → 222 lite; runs differ by up to 40).
- **Storage after five launches:** the worker's store grows by 3.5 MiB (25.3 → 28.7 full, 17.7 → 21.3 lite), all of it compiled code.
  After one launch it is the same as before.

The first launch does not freeze longer: the longest task after the slide shows changed by +0.9% (full) and −4.9% (lite) in the median
of 10 rounds. One trace of each build, not kept, shows the fix at work: on launch 4 the main thread compiled 984 functions one by one,
against 2,928 without the hint.

## Tried and dropped

- **A direct route.** Chromium can read a file from the worker's store without waking the worker (`event.addRoutes`). On top of the
  hint, over 10 rounds, it was about 0.3 s faster on launch 3 (9 of 10 rounds on full, 7 of 10 on lite). On launches 2 and 4 it was
  no faster on full, and on lite 0.28 and 0.19 s slower (8 of 10 rounds each).
- **Racing the network against the store.** On desktop, slower than reading the store alone in 15 of 15 pairs on launches 2 to 4. On
  the phone profile it won launch 2 in 5 of 5 pairs, then lost launch 3 in 5 of 5 and launch 4 in 4 of 5. Its runs are not kept.

## What limits it now

The main thread, not the caches: long tasks take about 1.7 s of a 3.4 s repeat launch on the phone profile. The biggest single gap
is about 0.8 s between the slide's fonts being ready and the slide being visible.
