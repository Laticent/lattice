# Suono

**Give it audio bytes, get reliable playback — one owned context, an audio clock, a sequence scheduler.**

Suono plays audio *bytes* (a `Blob`, an `ArrayBuffer`, raw PCM off a worker) reliably on **one owned
`AudioContext`** — with the iOS unlock, the silent-switch fix, decode + buffer caching, and a
latency-compensated clock already handled. Give it an ordered **sequence** plus a `produce(item)` you
own, and it schedules synth-ahead, plays with tuned "breath" gaps, and hands back each clip's measured
onset. It **owns no network, no key, no model, and no DOM**: deciding *what to synthesize* — and
fetching it — is the caller's job.

Zero dependencies, framework-free, `node:`-and-relative imports only (an import-boundary gate enforces
it) — the third spin-off-able sibling beside [Cadenza](https://github.com/Laticent/feybon/blob/main/docs/src/lib/cadenza/) (caption timeline) and Vetrina
(walkthrough). Full design contract:
[`engineering/decisions/2026-07-12-suono-audio-library.md`](https://github.com/Laticent/feybon/blob/main/engineering/decisions/2026-07-12-suono-audio-library.md).

**Live levels.** `stage.meter(stream)` measures a live `MediaStream` (a call's microphone, a remote
voice) on the same owned context and returns `{ level(), stop() }`. It analyzes only and never routes
the stream to the speakers. The Studio's Live calls use it for the speaking ring.
`stage.amplify(stream, gain)` is the other direction: it plays a live stream through the context at a
gain (0–4, so a quiet voice can go past the `<audio>` element's 1.0) and returns `{ setGain(g), stop() }`.
The caller mutes its own element for that stream so it is not heard twice.
`stage.gainStream(stream, gain)` is the send side: it routes a live stream through a gain and returns a NEW
stream (`{ stream, setGain(g), stop() }`), so a call can turn its own microphone up or down before it is
sent. Null where Web Audio is missing; the caller then sends the original.
`gainStream(…).mix(other)` mixes another live stream into the sent one, past the gain, and returns the
way to take it out again. `stage.tapPlayback()` is a live copy of what the stage PLAYS, as a stream
(`{ stream, stop() }`): every clip played after it is taken also goes to the tap. Together they send a
narration on a call: tap the stage that speaks it, and mix the tap into the call's microphone send.

## Install

```sh
npm i @laticent/suono
```

## 60-second start

```ts
import { createStage } from '@laticent/suono';

const stage = createStage();          // owns ONE AudioContext, lazily

// In a click handler (iOS needs the unlock synchronous in the gesture):
button.onclick = () => {
  stage.unlock();
  seq.play();
};

const seq = stage.sequence({
  items: sentences,                            // your units of work (opaque to Suono)
  produce: (s, { signal }) => fetchTts(s, signal),   // YOUR byte source — TTS, a file, anything
  keyOf:   (s) => `${voice}:${s}`,             // cache/dedup identity
  gapMs:   (s) => (/[.!?]$/.test(s) ? 360 : 0),      // breath after a sentence
  onItemStart: ({ index, onsetMs, durationMs }) => reader.align(index, onsetMs, durationMs), // → Cadenza
});
```

### Or chain it — the `sequence()` front door

For house symmetry with the sibling libraries (vetrina `scene()`, cadenza `narration()`, lente
`lens()`), `sequence(stage)` lets you chain the same options instead of assembling the bag:

```ts
import { createStage, sequence } from '@laticent/suono';

const seq = sequence(createStage())
  .items(sentences)
  .produce((s, { signal }) => fetchTts(s, signal))
  .key((s) => `${voice}:${s}`)
  .gap((s) => (/[.!?]$/.test(s) ? 360 : 0))
  .onItemStart(({ index, onsetMs, durationMs }) => reader.align(index, onsetMs, durationMs))
  .play();   // or .build() to get the Sequence without starting it
```

This is a **thin** wrapper — Suono is a stateful runtime with no serializable model, so `.build()` is
exactly `stage.sequence(collectedOptions)` (a parity test guards it). It adds discoverability, not
capability; the options-object form above stays first-class.

Or drive one clip at the low level:

```ts
const clip = await stage.decode(mp3Bytes, cacheKey);
stage.play(clip, { onStart: ({ onsetMs }) => {}, signal });
stage.clockMs();   // the WebAudio clock a caption cursor rides
```

## The one idea — a clip is bytes; the clock is the library's

The mirror of Cadenza's *"the timeline is data; the clock is someone else's."* Suono owns the real
WebAudio clock (`clockMs()`) and emits each clip's measured onset (`onItemStart`) — exactly the anchor
[Cadenza](https://github.com/Laticent/feybon/blob/main/docs/src/lib/cadenza/)'s `reader.align(cueIndex, onsetMs, durationMs)` consumes. The two compose:
**Suono plays and times the voice; Cadenza times the highlight; the app wires them.**

## What Suono is NOT

- **Not a fetcher.** No URL, no network, no key — bytes in, sound out. (This is the security boundary:
  it never holds your speech provider's key, so none can leak through it, and there's no SSRF surface.)
- **Not a synthesizer / decider.** It doesn't know TTS, models, voices, or "sentences." `produce(item)`
  returns bytes; `keyOf(item)` names them.
- **Not effects / EQ / mixing / capture.** No tone-shaping (hence *suono*, not *timbro*), no mic, no
  mixer. **Batching** of multiple clips = the sequencer (sequential); **concurrency** (playing clips
  at once / layering) is a *scheduler policy*, not a core capability — the `stage` permits overlapping
  `play()` (each returns its own handle; `stopAll()` reaches them all), so a concurrent player would be
  a second scheduler over the same hardened stage, added when a real consumer needs it — never a mixer
  baked into the core.
- **Not a renderer.** No DOM, no highlight, no transport UI.
- **Not streaming.** Whole clips only in v1.

## What it captures for you (so no surface re-derives it)

- One owned context, never per-utterance, never closed. Decoded-buffer cache + byte cache + in-flight
  dedup. Bounded synth-ahead, **pause-gated** (a pause can't produce — or bill — the rest of the run).
- iOS/Safari: gesture-sync unlock, `audioSession = 'playback'` silent-switch fix (left at
  `'play-and-record'` when a page is recording, since any other type ends the microphone),
  callback-form decode, fresh-`ArrayBuffer` replay safety.
- Never rejects: a produce/decode failure degrades to silence and reports via `onState.error`.
  Barge-in via `AbortController`; a watchdog skips a hung producer.
- Latency-compensated clock so a caption tracks the ear, not the buffer.
- **Declick:** a few-ms gain ramp at each clip's head + tail so playback never steps from/to a
  non-zero sample — the click/pop at a clip boundary, worst on many-short-fragment slides (`fadeMs`).
- **Route keep-alive:** a sub-audible, LOW-FREQUENCY tone (~70 Hz) holds the OUTPUT route awake WHILE
  READING, so a Bluetooth / Apple CarPlay link never idles between per-sentence clips and wakes with a
  pop/stutter on the next one (the "choppy over CarPlay" report). A low tone, not broadband noise:
  noise put energy in the ear's most sensitive band and was audible HISS on-device; the same
  route-keeping energy at ~70 Hz — where hearing is ~40+ dB less sensitive — is inaudible. It's kept
  alive across barge-ins and the gaps between clips, then RELEASED by an idle timer once a read is
  genuinely done (so it never pins the link / iOS media session for an idle tab), and re-armed on the
  next play. Lives outside the clip graph and the play-clock, so it never touches caption sync; harmless
  on wired/speaker output. On by default (`keepAlive`; `keepAliveGain` / `keepAliveHz` device-tunable,
  `keepAliveIdleMs`).
- **Reliable pause/resume:** pausing a live clip fades it out, **stops** it, and remembers the
  offset; resuming plays a **fresh** source from that offset (fading back in). We do NOT lean on
  `AudioContext.suspend()/resume()` to freeze a mid-flight source — that drops audio on resume on
  iOS/Safari ("captions resume but the sound doesn't") and hard-stops with a pop. `PlayHandle`
  exposes `pause()`/`resume()`; the sequencer routes through them.

## API

| Export | What it does |
|---|---|
| `createStage(opts?)` | the owned context + playback. `unlock()`, `decode(bytes, key?)`, `play(clip, {onStart, signal, pan, offsetMs})` → a `PlayHandle` (`stop()`, `pause()`, `resume()`, `setPan(pan, glideMs?)`, `done`), `clockMs()`, `latencyMs()`, `state()`, `suspend()`/`resume()`, `stopAll()`, `sequence(opts)`, `dispose()`. |
| `stage.sequence(opts)` / `makeSequence(stage, opts)` | the scheduler: `play`/`pause`/`resume`/`stop`/`warm`. Opts: `items`, `produce`, `keyOf?`, `gapMs?`, `concurrency?`, `onItemStart?`, `onState?`. `warm(items)` **preloads** — prefetches bytes AND decodes them, so a later play skips both. |
| `encodeWav(samples, rate)` | Float32 PCM → WAV `BlobLike` (pure, node-safe). |
| `muxOggOpus({ packets, preSkip, length })` | Raw Opus packets (WebCodecs' `AudioEncoder` output) → a standard Ogg Opus file (RFC 7845) that every engine's `decodeAudioData` plays with no added lead-in. Each packet's length comes from its TOC byte; `length` trims the encoder's end padding. Pure, node-safe. `readOggPages`, `opusPacketSamples`, `preSkipFromDescription` read it back. |
| `wrapPcm(bytes, contentType)` | raw PCM response → WAV `BlobLike` (pure). |
| `createBoundedCache` / `createInflight` | the FIFO cache + in-flight dedup primitives (pure). |

**Stereo placement.** `pan` runs from -1 (left) through 0 (centre, the default) to 1 (right). `setPan` moves a live clip and glides there over `glideMs`; the lean survives pause and resume. It uses the Web Audio `StereoPannerNode`, so a mono clip (every TTS voice) moves cleanly. An engine without a panner plays the clip centred, never silent. Taps (`tapPlayback`) get the unpanned signal, so a call hears the voice centred.

Types: `Stage`, `Sequence`, `Clip`, `Bytes`, `BlobLike`, `Onset`, `SequenceOptions`, `PlayResult`, …

## Files

```
types.ts     the public contract
encode.ts    encodeWav + wrapPcm (Float32/raw PCM → WAV) — PURE, node-safe
ogg-opus.ts  muxOggOpus + readOggPages (Opus packets to and from Ogg Opus, RFC 7845) — PURE, node-safe
cache.ts     createBoundedCache (FIFO) + createInflight (dedup) — PURE, node-safe
stage.ts     createStage — owned AudioContext, decode+cache, play, unlock, clock (browser)
sequence.ts  makeSequence — the bounded, pause-gated, abortable scheduler over an injected stage
index.ts     the public surface
```

The pure kernels (`encode`, `cache`) and the scheduler (`sequence`, tested against a fake stage) are
Vitest-unit-tested with no browser. `stage.ts`'s real `AudioContext` path is browser-only and gets
real-surface verification when `voice-model.js` migrates onto it (see the ADR §8). The core stays
self-contained by a build gate (`checkSuonoBoundary` in `tools/check-ownership.js`): a non-relative,
non-`node:` import fails the build.

## License

Apache-2.0. The full text ships as `LICENSE` in the package, and the copyright notice as `NOTICE`.
Which part of Feybon is under which license: [`LICENSING.md`](https://github.com/Laticent/feybon/blob/main/LICENSING.md).
