---
"@laticent/battuta": minor
"@laticent/cadenza": minor
"@laticent/lattice": minor
---

Timing tracks now use LTT 1.0's field names and can name their time unit, so a track can be timed in milliseconds, microseconds or nanoseconds.

Every time field drops its `Ms` suffix, as the ratified spec names them: `start`, `end`, `duration`, `hold`, `tail`, `waited`, `lead` and `measured`. A file names its unit in `unit` (`"ms"`, `"us"` or `"ns"`; `"ms"` when absent), and every time is a whole number in it. `validateLtt` refuses an unknown unit, a fraction (a clip's `lead` included, which the deck export used to write to a tenth of a millisecond) and a pre-1.0 `startMs`, through the closed core. The timing functions answer in the file's unit and take it as `positionAt`'s fourth argument; their own results lose the suffix too (`trackTime`, `wait`, `length`; `timeline()` returns `duration` and each entry's `start` and `length`). The 300 ms and 900 ms silent-cue floors keep their length in any unit. Cadenza's `CaptionTrack` is the LTT core, so its cues and words carry `start` and `end`, and the track its `duration`.

The narrated HTML export writes `unit: "ms"` and the new names. `lattice video` refuses a narrated export written before this change, with a message to export the deck again: that file's own player reads the old names, so it can be neither renamed nor timed (#3878).
