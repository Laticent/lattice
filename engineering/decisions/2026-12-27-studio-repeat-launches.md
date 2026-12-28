---
status: shipped
summary: >
  Why a repeat Studio launch was slow with every file already on the device: Chromium compiled most of the startup code
  again each time. `//# allFunctionsCalledOnLoad` at the top of the 178 startup files has it compiled whole and saved whole.
  Launches 2 to 5 reach the live slide 5.8% (full) and 7.0% (lite) sooner on the phone profile. A direct route past the
  service worker added about 0.3 s on one launch in four and was dropped.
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

Every run: [`2026-12-27-studio-repeat-launches/`](2026-12-27-studio-repeat-launches/), recorded with `CACHE=visits VISITS=5` in
`docs/scripts/startup-bench.mjs`, whose header says how to read or repeat it.

## What it costs

- **The painted copy of the slide**, shown before the live one, comes later on launch 3: about 0.1 s on the phone profile and
  0.07 s on desktop. From launch 4 it comes sooner (0.15 s on the phone profile).
- **Download:** 4.1 KB more on a first Studio visit, about 23 bytes for each file. Docs pages that share some of the files carry
  0.6 to 1.1 KB more; the home page and a layout page load as fast as before (10 rounds each).
- **Memory, phone profile, launch 5, medians of 3:** script memory +2.2 MiB (33.9 → 36.1 full, 31.6 → 33.9 lite): code is compiled that
  a launch may never call. The whole page process is no larger (346 → 333 MiB full, 248 → 222 lite; runs differ by up to 40).
- **Storage after five launches:** the worker's store grows by 3.5 MiB (25.3 → 28.7 full, 17.7 → 21.3 lite), all of it compiled code.
  After one launch it is the same as before.

The first launch does not freeze longer: the longest task after the slide shows changed by +0.9% (full) and −4.9% (lite) in the median
of 10 rounds. A trace shows the fix at work: on launch 4 the main thread compiled 984 functions one by one, against 2,928 without the
hint.

## Tried and dropped

- **A direct route.** Chromium can read a file from the worker's store without waking the worker (`event.addRoutes`). On top of the
  hint it saved about 0.3 s on launch 3 and nothing clear on launches 2 and 4. One launch does not pay for a second mechanism.
- **Racing the network against the store.** Slower than reading the store alone in 15 of 15 desktop pairs.

## What limits it now

The main thread, not the caches: long tasks take about 1.7 s of a 3.4 s repeat launch on the phone profile. The biggest single gap
is about 0.8 s between the slide's fonts being ready and the slide being visible.
