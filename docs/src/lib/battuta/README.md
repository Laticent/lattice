# Battuta

**The reference implementation of LTT, the Lattice Timing Track: one JSON shape for when each word of a narration is spoken, in a deck or a tour.**

`@laticent/battuta` is the format and the functions that read it: the types, a JSON Schema generated
from them, a validator, the two encodings (canonical for tools, packed for the HTML export), the
word cursor (`makeCursor`), and the timing functions (`positionAt`, `timeline`). It has no
engine (that is [Cadenza](https://github.com/Laticent/lattice/blob/main/docs/src/lib/cadenza/)), no audio ([Suono](https://github.com/Laticent/lattice/blob/main/docs/src/lib/suono/)) and no DOM, and it imports
nothing outside this folder, not even a `node:` built-in. A boundary gate enforces that.

- **Spec:** [LTT 1.0](https://lattice.style/spec/ltt/) (source: `spec/LTT-1.0.md` in the repo), including its owner, the
  transport rules and what video export guarantees.
- **Why:** [`engineering/decisions/2026-09-24-lattice-timing-track.md`](https://github.com/Laticent/lattice/blob/main/engineering/decisions/2026-09-24-lattice-timing-track.md).

```ts
import { buildTrack } from '@laticent/cadenza';
import { type Ltt, pack, positionAt, timeline, unpack, validateLtt } from '@laticent/battuta';

const ltt: Ltt = {
  format: 'ltt', version: '1.0', unit: 'ms',
  source: { kind: 'deck', id: 'board.md' },
  inputs: { engine: 'sha256:…', pace: 'moderate' },
  seekable: true,
  segments: [{ id: 'd1', kind: 'slide', at: { slide: 1 }, hash: 'sha256:…', basis: 'estimate',
               hold: 0, track: buildTrack('Revenue grew 18% to $4.2M.'), tail: 400 }],
};

validateLtt(ltt);            // [] when valid; plain sentences otherwise. Never throws.
const small = pack(ltt);     // tuples, for embedding; lossless
unpack(small);               // back to canonical

positionAt(ltt.segments[0], 1200);  // { phase: 'cue', cueIndex, wordIndex, trackTime, onsets, length, due }
timeline(ltt);                       // { duration, segments: [{ id, start, length }] }
```

Every time is a whole number in the file's `unit`: `ms`, `us` or `ns`, and `ms` when a file names none.
The timing functions answer in that unit too. Pass it to `positionAt` as its fourth argument; `timeline`
reads it from the file. The two floors below are given in milliseconds and keep their length in any unit.

`positionAt` lays a segment out the way the transport plays it: the hold or wait, each cue for its
measured speech or its estimate (with a 300 ms floor for a cue with no clip), and the breath after
each. `conformance/*.json` pins that arithmetic; the same fixtures run against the source, the
inlined copy the exported player ships, and that copy minified. The exported player inlines
`unpackTrack`, `makeCursor` and `positionAt` as source text, so each stays self-contained — see
the header of `position.ts`.

`Word`, `Cue` and `CaptionTrack` are defined here, and Cadenza re-exports them, so code that
imports them from Cadenza keeps working.

**Editing the types:** `types.ts` is the schema's source. Run `npm run ltt-schema:build` and
commit `ltt.schema.json`; `npm run build:check` fails when you forget.

## The API beside the spec

The [LTT spec](https://lattice.style/spec/ltt/) states the format and what a reader does with it.
These are this package's names for those rules:

| Spec rule | Here |
|---|---|
| the types, one definition of each | `types.ts`. `Word`, `Cue` and `CaptionTrack` are defined here; Cadenza re-exports them |
| the JSON Schema | `ltt.schema.json`, generated from the types by `tools/build-ltt-schema.js` |
| §What only a validator checks | `validateLtt(ltt)`: `[]` when valid, plain sentences otherwise; never throws. `normalizeMatch` is §Layers' word normalization |
| §Encodings | `pack` / `unpack` (`encode.ts`). `encode.test.ts` builds its round-trip file from the schema, with every field the schema defines, so a field added to the types but not to `packTrack` fails (G1). It also pins the packed form at least 2.5x smaller gzipped |
| §Staleness, the hash input | `segmentHashInput(text, inputs, emphasis?)` and `canonicalJson` (`hash.ts`). The package builds the string and no digest, because it imports nothing: each runtime digests with its own SHA-256 (`node:crypto` in Node, `crypto.subtle` in a browser). `test/unit/tools/ltt-schema.test.js` pins the spec's golden vector |
| §Staleness, marking | `isStale(ltt, current)`: each segment id mapped to its source's hash now; returns `{ id, reason: 'changed' \| 'gone', keep }`, where `keep` is true when the segment holds measured data. It never edits the file |
| §The timing functions, the layout and where a player is | `positionAt(segment, time, cursor?, unit?)` (`position.ts`). It also returns the layout it computed (`wait`, and each cue's `onsets`, `played` and `gaps`), and the exported player arms every timer from it. A caller holding a cursor it has already re-timed passes it, and `positionAt` uses it as it stands |
| §The timing functions, re-timing and the word lookup | `makeCursor(track)` (`cursor.ts`): `at(time)` and `align(cue, onset, duration)`. Cadenza re-exports it |
| §The timing functions, the timeline | `timeline(ltt, { greeting, bookends })`: `{ duration, segments, greeting?, closing? }`. `greeting` picks the variant (default `neutral`); `bookends: false` lays out the slides alone. It throws on a file that is not seekable |
| §Versions | `LTT_VERSION`, the version this package writes |
| the conformance fixtures | `conformance/*.json` (timing) and `conformance/validate/*.json` (versions and the closed core) |

**Inlining.** The exported player's script is CSP-hashed and cannot import, so it carries
`unpackTrack`, `makeCursor` and `positionAt` as source text. Each is self-contained.
`positionAt`'s one module-scope reference is in the branch that builds its own cursor, which is why
the player always passes one. Four checks hold `positionAt` and the player to the fixtures:

| Check | What it runs |
|---|---|
| `position.test.ts` | the fixtures, against the source |
| `test/unit/export/ltt-conformance.test.js` | the fixtures, against the inlined copy the player ships, plain and after an esbuild minify |
| `inlined.test.ts` | the fixtures, after rolldown (Vite 8's bundler) minifies the package on its own. Not the whole app bundle, which only the Studio e2e reaches |
| `test/unit/export/ltt-player-transport.test.js` | the real exported player, in jsdom on a fake clock: every slide must arrive when `timeline()` says, to the millisecond, narration must stop when the last segment ends, and render mode must follow `timeline()` |

A real-browser run (`tools/verify-narrated-player.mjs`, on demand) plays exports with clips,
including clips 1.3x and 0.7x their estimate, and checks arrivals against `timeline()` with the real
lengths filled in.

## How Lattice produces and plays LTT

- **The engine hash.** `inputs.engine` is `ENGINE_HASH` in `docs/src/lib/cadenza/engine-hash.ts`,
  written by `tools/lib/timing-engine-hash.js` (`npm run engine-hash:build`; a unit test fails when it
  is stale). It hashes the SOURCE the estimate is computed from: Cadenza's `track.ts` (`buildTrack`)
  and every file it reaches through relative imports, in name order, each preceded by its path. The
  import graph picks the files, so an edit to the cursor, the validator or a comment elsewhere does
  not mark every measured segment stale. Source rather than the bundle, because the Studio runs
  Cadenza from source, and a bundler upgrade that reprints the same code should not mark every
  measured segment stale.
- **The deck producer** is `deckLtt` in `lib/core/ltt-deck.mjs`, called by the HTML export
  (`narrationPayload` in `lib/export/player-core.mjs`). The Studio's bake hands each slide the
  emphasis spans `buildTrack` timed it with, `narrationPayload` carries them, and `deckLtt` hashes a
  slide as one line (`test/unit/export/ltt-deck-emphasis.test.js`). It does not decode clips, so its
  file is `basis: "estimate"` throughout.
- **The tour producer** is Vetrina's recorder, which writes a seekable tour LTT; `staleStretches` in
  `docs/src/lib/vetrina/recorder.ts` is `isStale`'s first caller. A stretch's hash text is
  `JSON.stringify({ lines, steps })` over the storyboard steps it spans. Not built: a reference tour
  player.
- **The player** is `lib/export/player-core.mjs`. It reads both signals a decode failure sends, the
  element's `error` event and a `play()` rejection that is not `NotAllowedError`, and falls back
  once; only `NotAllowedError` stops narration. It anchors on `durationchange` when a clip's length
  arrives late: WebKit can report `loadedmetadata` before it knows an MP3's length, and a seek then
  ends the clip at once (measured on WebKitGTK 2.52).
- **Clip-end latency** (rule 3). Headless Chromium 131 fires `ended` 90–110 ms after the audio
  stops, so a voiced HTML export runs late of the timeline by about that much per clip: roughly 8 s
  over an 87-sentence deck. WebKitGTK 2.52 measured 51–76 ms per clip on the same deck. Firefox's
  figure is not measured: the sandbox's only audio device is a PulseAudio null sink, which plays
  about 1.6x slow.
- **Lead trim** (rule 7). The Studio's bake (`compressClip` in `lib/core/narration-encode.mjs`, which
  the CLI's `--narrate` shares) records `lead` as the MP3 encoder's delay (46 ms at 24 kHz) plus
  the voice's own silence before its first word: the first sample above 2% of full scale, less a
  10 ms pre-roll (`speechOnsetMs`, `lib/core/speech-pcm.mjs`). Kokoro leaves 290–390 ms of it before
  every sentence; a lead that counted only the encoder lit each caption about 0.3 s early.
  **Present** plays the store's uncompressed clips, which carry no `lead`, so it measures the same
  onset on each decoded clip as it starts (`read-aloud.ts`, `onItemStart`).
- **Video export** (G5) is `lib/export/video.mjs`, run by `lattice video`
  ([`engineering/pipeline.md`](https://github.com/Laticent/lattice/blob/main/engineering/pipeline.md)
  §6). Render mode (`window.__lpRender`, set only by the capture) is the player's one hook for it.

## Install

```sh
npm i @laticent/battuta
```

## License

Apache-2.0. The full text ships as `LICENSE` in the package, and the copyright notice as `NOTICE`. The LTT
specification this package implements, `spec/LTT-1.0.md`, is licensed separately under CC-BY-4.0. Which part of
Lattice is under which license: [`LICENSING.md`](https://github.com/Laticent/lattice/blob/main/LICENSING.md).
