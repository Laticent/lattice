# Slides 2 to 6 at once on an early tap (parked prototype)

Parked on 2026-12-27, to be built with the early controls (Perf 9), not before. The visible startup change needs the owner's
yes. This branch starts from `feat/studio-first-visit-slide` (#4601), whose bake it reuses. No PR.

One shared file per mode holds all five slides: 43.9 KB gzipped, 0 pixels off in light and dark. Times below are from the tap to the right slide being visible. Emulated phone, 4x CPU slowdown, 12 alternated rounds, tap sent as soon as the app's own Next button works. Medians, 95% interval in brackets.

| | Fast 4G | Slow 4G (1.6 Mbit/s) |
|---|---|---|
| Today | 2.39 s (2.33 to 2.44) | 4.61 s (4.52 to 4.70) |
| File fetched on the tap | 1.25 s (1.23 to 1.35) | 5.02 s (4.89 to 5.11): the file never won, 0 of 12 |
| File fetched at low priority once the app has mounted | 1.19 s (1.16 to 1.22) | 2.86 s (2.76 to 2.93), won 11 of 12 |
| Cost of the low-priority fetch to a visitor who never taps | none measured (−0.11 to +0.11 s) | live slide 0.06 s later (0.02 to 0.11) |

- 0.3 s is out of reach once the app is mounting: on Fast 4G the tap itself waits 0.5 s for the busy main thread.
- On slow 4G the file takes 2.5 s, because it shares the link with the engine.
- On slow 4G the live slide 1 appears after the tap, before live slide 2, in every arm, with or without the prototype. A real version must keep the copy up until the live slide is the one asked for.

## Still to test

- The file fails to load: the tap must reach the app and the live slide must still arrive.
- Fast repeated taps: only the last slide asked for may be painted. The code cancels older ones; no test proves it.
- The file fetched earlier, right after slide 1's copy shows, with a tap before the app mounts, and what that costs the app's load.
- Dark mode timing, WebKit, Firefox and a real phone.
