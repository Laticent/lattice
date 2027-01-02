// The Drawing Board — the VoiceModel adapter (the read-aloud voice ladder).
//
// Twin of mastro-model.js: one interface, rungs behind capability/connection
// detection. This adapter is a BYTE SOURCE — it synthesizes audio BYTES and never
// branches on the rung for the caller; every public call always resolves (falling
// through to a silent/null floor), so a missing voice degrades to "no audio"
// rather than breaking the surface. Playback belongs to the caller (the Suono
// library) — this module no longer owns a WebAudio context or plays anything. The
// voice never owns correctness; it only produces bytes for text the caller has.
//
//   openrouter-tts (hosted, BYO key)  →  kokoro (in-browser WASM/WebGPU, shipped)
//     →  speechSynthesis (DEV/TEST ONLY)  →  silent (the floor)
//
// `speechSynthesis` is the per-device lottery we explicitly ban in production —
// it is reachable only behind a dev flag (or an explicit `allowBrowserVoice`
// opt-in a demo surface passes), for prototyping the UX and for the /cadenza
// reference page's keyless fallback. See
// engineering/decisions/2026-06-14-read-aloud-kokoro.md.
//
// Sibling render-path note: this is docs-only (the Drawing Board); it does not
// touch the three engine render paths.
//
// Node-loadable by DESIGN: test/unit/playground/voice-model.test.js imports this
// module under plain `node --test` (no Vite alias, no TS resolution), so this file
// must not use the `@/…` alias or import a TypeScript module.

import { wavBlob } from '../../../lib/core/speech-pcm.mjs';
import { isLiteDevice } from '../lib/device-lite.js';
import { healTarget } from '../lib/model-family.js';
// CDN entrypoint for the in-browser engine (no npm dep; loaded on demand the
// first time the user summons the local voice). Mirrors mastro-model.js.
// The two on-device tiers this module writes through to. Both are plain, node-safe JS
// with the same no-alias/no-TS constraint as this file (see the header) — the import
// graph stays loadable under `node --test`, and both degrade to no-ops without a DOM.
import { isConfigRetired, MODELS } from '../lib/models-config.js';
import { noteOpenRouterStatus } from '../lib/openrouter-key.js';
import { classifyProviderError } from '../lib/provider-errors.js';
import { CURATED, curatedDefault } from '../lib/provider-registry.js';
import { recordLatency } from './narration-latency.js';
import { cheapestVoiceEnabled, narrationCacheEnabled, onNarrationPrefsChange, parallelPref } from './narration-prefs.js';
import { getClip, putClip, replaceClip } from './narration-store.js';
import { isGeminiTtsModel, pickCheapestTtsModel } from './tts-cost.js';
import { pcmToWavBuffer } from './voice-decode.js';
import { decodeGeminiSpeechOffThread } from './voice-decode-pool.js';
import { autoParallelFor, parallelCapFor } from './voice-engine-profile.js';
import { createVoiceScheduler } from './voice-scheduler.js';

// Pinned: the page's policy admits exactly the package paths it was measured to load
// (docs/scripts/csp.mjs IMPORTED_RUNTIMES, keyed by this URL; a bump re-measures them).
const KOKORO_URL = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm';
const KOKORO_MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
// The two builds the on-device rung can load: full-precision on a usable GPU (~330 MB),
// else 8-bit on wasm (~80 MB of weights; ~97 MB transferred with the voices, measured).
const WEBGPU_FP32 = { dtype: 'fp32', device: 'webgpu' };
const WASM_Q8 = { dtype: 'q8', device: 'wasm' };
// Cloud voice = OpenRouter's dedicated TTS endpoint (/api/v1/audio/speech), the
// OpenAI-compatible speech route. It takes { model, input, voice, response_format }
// and returns a RAW audio byte stream (mp3) — NOT a chat message with base64 deltas.
// (An earlier version wrongly went through chat-completions with a non-TTS model, so
// no audio ever came back.) CORS-enabled for the browser, authenticated with the SAME
// key the Mastro model already holds.
// Docs: https://openrouter.ai/docs/guides/overview/multimodal/tts
// TTS models: https://openrouter.ai/api/v1/models?output_modalities=speech
const OR_SPEECH_URL = 'https://openrouter.ai/api/v1/audio/speech';

// Voices are MODEL-specific (OpenAI-style alloy/nova only work with an OpenAI TTS
// model; Kokoro uses its own af_*/am_* ids). The default is hosted Kokoro — by far
// the cheapest OpenRouter speech model (billed ~$0.62/M chars, measured 2026-09-27;
// gemini-3.8-flash-tts lists $0.50/M but bills ~$18.50/M once its audio-output tokens
// are counted — see tts-cost.js) and, unlike the on-device Kokoro rung, it needs no
// 80 MB download so it works on mobile. On desktop the on-device rung is preferred
// over it (see pickRung).
// `af_heart` is the same Kokoro voice the on-device rung defaults to. Both overridable
// via the localStorage prefs below.
const DEFAULT_OR_TTS_MODEL = MODELS.defaults.voice.openrouter;
const DEFAULT_OR_VOICE = 'af_heart';
const DEFAULT_KOKORO_VOICE = 'af_heart';

/**
 * A BCP-47 tag reduced to its base language subtag — `en-GB` → `en`, `es-419` → `es`.
 *
 * Every synthesis surface wants the short form: the OpenAI-compatible speech route takes
 * `language: "es"`, kokoro-js keys its phonemizer on a single language, and a regional
 * variant is meaningless to both. Returns '' for anything that is not a plausible tag, so a
 * caller's `? :` omits the field entirely rather than sending junk — and so untrusted deck
 * front matter (HARD RULE #22) cannot inject a value into a request body or an attribute.
 */
function langSubtag(tag) {
  const m = /^([A-Za-z]{2,3})(?:[-_]|$)/.exec(String(tag ?? '').trim());
  return m ? m[1].toLowerCase() : '';
}

// The fixed sample line every "Play sample" preview speaks — pulled out as a
// constant so previewVoice's cache key and its synth call can't drift apart.
const PREVIEW_TEXT = 'This is how your slides will sound.';

// OpenRouter pricing strings are per-character (TTS) USD; convert to per-MILLION,
// same convention + edge cases as mastro-model.js's orPricePerM twin (kept as a
// tiny local copy, not an import — this file must stay plain-Node-loadable with no
// dependency on mastro-model.js's larger, browser-leaning import graph. See the
// Node-loadable-by-design note at the top of this file).
function orPricePerM(raw) {
  if (raw == null || (typeof raw === 'string' && raw.trim() === '')) return null;
  const n = Number(raw) * 1e6;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// The OpenRouter TTS-capable model catalog — public + unauthenticated, same shape
// contract as mastro-model.js's chat-model listModels(): id/name/pricing, PLUS
// `voices` — the model's published `supported_voices` array straight off the live
// catalog response. This is the single source of truth for every voice dropdown
// (docs/src/components/studio/tts-voice-catalog.ts derives from it) — no more
// hand-curated, doc-scraped rosters that can silently drift from what the model
// actually supports (the "zoe" lesson: a hand-typed list can include a voice that
// doesn't work; a live-sourced one can't include one OpenRouter doesn't publish).
// Memoized for the session (a settings-panel open shouldn't refetch); never throws
// — an empty array on any failure, same degrade-gracefully contract as every other
// catalog fetch in this codebase.
const OR_TTS_CATALOG_URL = 'https://openrouter.ai/api/v1/models?output_modalities=speech';
let ttsCatalogPromise = null;

// REACHABILITY IS DECIDED HERE, because here is the only place that knows.
//
// Every failure below — a rejected fetch (offline, DNS, a blocked CORS preflight), a non-OK
// status (503, rate limit), a malformed body — used to collapse into a bare `[]`, which is
// also exactly what a live catalog listing no speech models returns. Downstream cannot undo
// that: a caller holding `[]` cannot tell "we never got an answer" from "the answer was
// nothing", and one that guesses will confidently explain the wrong one. The export panel did
// precisely that, telling authors their model had published no voices and no price when the
// truth was that their laptop had no network.
//
// So the catch records WHY, and the array-only export below stays exactly as it was for
// callers with nothing to explain.
function fetchTtsCatalog() {
  if (!ttsCatalogPromise) {
    ttsCatalogPromise = (async () => {
      try {
        const res = await fetch(OR_TTS_CATALOG_URL);
        if (!res.ok) return { models: [], reachable: false };
        const j = await res.json();
        return {
          models: (j.data || []).map((m) => ({
            id: m.id,
            name: m.name || m.id,
            promptPerM: m.pricing ? orPricePerM(m.pricing.prompt) : null,
            completionPerM: m.pricing ? orPricePerM(m.pricing.completion) : null,
            voices: Array.isArray(m.supported_voices) ? m.supported_voices : [],
          })),
          // We heard back. An empty roster now means OpenRouter genuinely lists nothing.
          reachable: true,
        };
      } catch {
        return { models: [], reachable: false };
      }
    })();
  }
  return ttsCatalogPromise;
}

/** The catalog plus whether we actually heard back. `{models: [], reachable: false}` is
 *  silence; `{models: [], reachable: true}` is a real answer that listed nothing. */
export function listOpenRouterVoiceCatalog() {
  return fetchTtsCatalog();
}

/** The roster alone — unchanged contract: never throws, `[]` on any failure. */
export async function listOpenRouterVoiceModels() {
  return (await fetchTtsCatalog()).models;
}

// localStorage prefs — namespaced by `keyPrefix` (default 'db', the Drawing
// Board's original namespace) so the Studio can pass 'studio' and get its OWN
// voice prefs instead of silently sharing the Drawing Board's. See
// engineering/decisions/2026-07-09-studio-cloud-ondevice-config-split.md.
const voiceKeys = (prefix) => ({
  RUNG: `feybon-${prefix}-voice-rung`, // 'auto' | 'openrouter' | 'kokoro' | 'off'
  OR_VOICE: `feybon-${prefix}-voice-or`,
  OR_TTS_MODEL: `feybon-${prefix}-voice-or-model`,
  KOKORO_VOICE: `feybon-${prefix}-voice-kokoro`,
  DEV_SPEECH: `feybon-${prefix}-voice-dev-speech`, // '1' opts into the banned rung
  SPEED: `feybon-${prefix}-voice-speed`, // a multiplier, e.g. '1.25'; unset = 1
});

const hasWindow = typeof window !== 'undefined';

function readLS(k) { try { return localStorage.getItem(k); } catch { return null; } }
function writeLS(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} }

export function detectWebGPU() {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

// Real WebGPU support is more than `'gpu' in navigator` — headless Chromium
// exposes the object but has no adapter. Probe for an adapter (async).
//
// Two more ways a present-looking GPU is not a usable one, both of which cost a ~330 MB
// fp32 download before anything notices (the on-device rung below is the caller):
// - a SOFTWARE fallback adapter, which onnxruntime-web's WebGPU backend is not worth
//   betting a download on — answered as false;
// - a probe that never answers. The spec says requestAdapter() resolves (null at worst),
//   but a GPU process that stalls at startup would hold the caller forever, so the probe
//   gives up after `timeoutMs` and answers false.
export async function probeWebGPU({ timeoutMs = 2000 } = {}) {
  try {
    if (typeof navigator === 'undefined' || !navigator.gpu) return false;
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
    const adapter = await Promise.race([navigator.gpu.requestAdapter(), timeout]);
    clearTimeout(timer);
    if (!adapter) return false;
    return !(adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter);
  } catch {
    return false;
  }
}

// (It lived, uncalled, in studio/ai/spend.js — an EAGER chunk; it moved here, to the lazily
// loaded voice model, so the Studio's eager JS budget does not pay for it.)

// Coarse pointer ≈ phone/tablet. A MAIN-THREAD Kokoro load (onnxruntime + ~80 MB)
// spikes memory enough to OOM-reload a mobile tab — the very bug the same-origin
// worker fixes. So on mobile we NEVER fall back to the main-thread loader: if the
// worker can't load, we surface the error and the user falls to the cloud voice.
function coarsePointer() {
  return typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
}

// Is the Kokoro model already on disk? transformers.js (under kokoro-js) caches the
// weights in Cache Storage, the SAME signal the Settings drawer reads to list
// "Downloaded on this device". The Practice button used to ask only whether the
// model was loaded INTO MEMORY (isReady), so a cached-but-not-yet-loaded model
// showed a misleading "download ~80 MB" glyph. This lets the UI say "ready"
// (pressing just loads from cache, fast) instead. Best-effort + never throws.
export async function detectKokoroCached() {
  try {
    if (typeof caches === 'undefined') return false;
    for (const cn of await caches.keys()) {
      if (!/transformers|onnx|hugging|xet|model/i.test(cn)) continue;
      const cache = await caches.open(cn);
      for (const req of await cache.keys()) {
        if (/Kokoro-82M/i.test(req.url)) return true;
      }
    }
    return false;
  } catch { return false; }
}

// ── Sentence segmentation ── NOT HERE ANYMORE ───────────────────────
// This file used to carry a local `splitSentences`, a deliberate byte-identical copy of
// Cadenza's canonical one (docs/src/lib/cadenza/segment.ts) with a parity test pinning
// the two. It is gone, and the reason is that it had NO production caller: voice-model is
// a BYTE SOURCE now (synthOne / synthSample) and no longer owns `speak()`, so the caller
// hands it one already-segmented sentence — read-aloud.ts builds its spoken sentences from
// `track.cues`, i.e. from Cadenza. The only importers of the copy were its own two tests.
//
// Keeping it would have meant duplicating the abbreviation tables segment.ts grew when the
// over-split was fixed (2026-09-21), doubling a drift surface to serve nobody.
// 2026-07-08-library-shape-cadenza-vetrina.md:119 called this shot in advance: once Cadenza
// is the one source of truth, "the hand-copied splitters become deletable — parity tests
// retired." Segment through `@laticent/cadenza`'s `splitSentences`; a browser caller that
// cannot reach it should pass its own sentences, not re-derive them here.

// ── Audio cache (skip a re-synth when replaying an unchanged sentence — e.g.
// navigating back to a slide already read aloud this session, or re-sampling a
// voice already previewed) ────────────────────────────────────────────────────
//
// Keyed on EVERYTHING that changes the resulting audio bytes: which rung, which
// MODEL (OpenRouter serves multiple TTS models via one rung; Kokoro's on-device
// model is fixed today but included for symmetry — a second on-device model
// later can't silently share a cache entry with this one), voice, speed, and
// the sentence text itself. A stale cache hit — replaying yesterday's voice
// after switching models — would be a worse bug than no caching at all, so
// every one of those five must be in the key, not just the text.
//
// `JSON.stringify` of the tuple is the key, not manual delimiter-joining — a
// hand-picked separator character risks colliding with real authored text (an
// earlier draft of this used a literal space, which of course appears in
// every sentence); JSON.stringify escapes quotes/backslashes internally so
// the tuple boundary can never be forged by the text itself. No real hash
// needed either: Map equality is exact-string, and a cryptographic digest
// only earns its keep when persisting to a fixed-key-length store, which
// this doesn't (in-memory, cleared on reload — the deck's spoken audio
// isn't worth persisting across sessions the way the ~80 MB Kokoro MODEL
// weights are, see detectKokoroCached above).
function cacheKeyFor(rungName, modelId, voice, speed, text) {
  return JSON.stringify([rungName, modelId || '', voice || '', speed, text]);
}

// A small FIFO cap so a very long deck / long session can't grow this
// unbounded. Deliberately simple (insertion order, no access-time tracking) —
// eviction here is a safety net, not a hit-rate optimization: a typical
// session's real working set (a few dozen sentences × one voice/model/speed
// combo at a time) sits well under this.
const AUDIO_CACHE_LIMIT = 200;
// AND a byte budget, because the count alone was sized for MP3. A Gemini voice answers uncompressed 24 kHz PCM, ten
// times the bytes a second: 200 such clips are about 95 MB. A safety limit, NOT the fix for the iPhone reload during
// narrated Present: the iOS Simulator grew about the same with and without it (PROBE=present-narration, runs
// 44025172449 and 44024954648). 24 MB still holds minutes of PCM, far past the slide being read and the ones warmed
// ahead of it; an evicted clip is synthesized again only if it is played again.
export const AUDIO_CACHE_MAX_BYTES = 24 * 1024 * 1024;

// warm()'s prefetch cap. Bounded, not unbounded fire-all: a long deck shouldn't
// spike into dozens of simultaneous OpenRouter requests (rate limit / cost /
// wasted work if the listener navigates away seconds in).
//
// RAISED 1 → 3 (2026-08-03). At 1, warm-ahead fetched the next slide's sentences
// strictly one at a time, so a 2-sentence slide (~8s of speech) followed by an
// 8-sentence slide warmed maybe three of them and the rest were audibly cold — the
// "long pause between slides" report. The old value was sized for a ONE-slide
// lookahead that only had to win the race for the next slide's first sentence or
// two; Present now warms a configurable window (default 2 slides), which that cap
// structurally could not fill in time. 3 still sits under Suono's own
// MAX_WARM_CONCURRENCY ceiling of 4, so the transient peak stays modest.
const WARM_CONCURRENCY = 3;

// How long the PLAYER waits for a sentence before giving up on it and moving on.
//
// This was cut to 6s on the theory that 6s is "comfortably above a healthy p95" — a number
// reasoned about, never measured, because no key was available to measure with. On a link
// where synthesis genuinely takes longer, EVERY sentence timed out and the deck went silent.
// Restored to the value that was empirically working before.
//
// A long wait is far less harmful than it used to be: the reader now HOLDS the highlight
// while starved instead of crawling captions over silence, and the rail's prefetch edge
// keeps moving. The wait is visible rather than a lie, so buying a tight deadline at the
// cost of dropped audio is a bad trade.
const SYNTH_WAIT_MS = 20000;

// The REQUEST's own ceiling — separate from the player's patience above. Past this a
// genuinely hung request is abandoned so it can't live forever; short of it, a request the
// player gave up on KEEPS RUNNING and still populates the cache (see startRequest).
const REQUEST_CEILING_MS = 45000;

// How long a request that has already blown its caller's deadline is allowed to keep
// running so its bytes can still be banked. See synthFor's timeout branch: the audio is
// already paid for, so finishing is free and canceling wastes both the money and the clip
// — but a host that never answers must not pin a socket and an abort listener forever.
const SYNTH_GRACE_MS = 60000;

// ── WAV encode (Kokoro returns Float32 PCM; OpenRouter returns MP3) ────────────
// Unify playback on one <audio> element by encoding Kokoro's raw samples into a
// 16-bit PCM WAV Blob. Pure → unit-tested for header correctness.
export { wavBlob };

// A model whose OpenRouter speech endpoint 400s on response_format:"mp3" and
// only returns raw PCM (live-verified 2026-07-11: google/gemini-3.1-flash-tts-
// preview). Kept as a tiny local fact rather than read from
// tts-voice-catalog.json's `audioFormat` field, for the same node-loadable-by-
// design reason as orPricePerM/splitSentences above (this file must not import
// JSON needing bundler resolution — see the file header). Mirrors
// tools/generate-voice-samples.mjs's synth()/pcmToWav() byte-for-byte; keep the
// two in sync if a second PCM-only model ever needs one — EXPORTED so
// test/unit/playground/voice-model.test.js can assert this Set never drifts
// from the catalog's own audioFormat:"wav" entries (red-team finding,
// 2026-07-11): unlike the voice roster, this ISN'T live-sourced, so nothing
// else catches a mismatch except that test.
export const PCM_ONLY_MODELS = new Set(['google/gemini-3.1-flash-tts-preview']);

// The Set above is pinned to the sample catalog's own audioFormat:"wav" engines (a test
// holds them equal), so a live Gemini TTS model with no sample-catalog engine yet (3.8
// flash, 3.8 flash-lite) would 400 on every clip. The family match (tts-cost.js) covers it.
export function isPcmOnlyModel(model) {
  const id = String(model || '');
  return PCM_ONLY_MODELS.has(id) || isGeminiTtsModel(id);
}

// Wraps raw 16-bit PCM bytes in a standard 44-byte WAV header, reading the real
// sample rate/channels off the response's own Content-Type header (e.g.
// "audio/pcm;rate=24000;channels=1") rather than assuming one — a per-model
// quirk, not a universal constant. Browser twin of generate-voice-samples.mjs's
// pcmToWav()/parsePcmContentType() (that one writes a Node Buffer to disk; this
// one hands back the clip the consumer (Suono) decodes directly, same header layout).
// It is a real `Blob` in every browser (`wavLike`, 2026-11-17): a browser may keep a
// Blob's bytes outside the page's memory, where an ArrayBuffer held in a cache always
// counts, and these uncompressed clips are the large ones. jsdom's Blob has no
// `.arrayBuffer()`, so under the unit tests `wavLike` falls back to the duck-typed
// {size, type, arrayBuffer()} shape the rung mocks use.
// The WAV wrap itself (and the one PCM-geometry parser every consumer shares) lives in voice-decode.js, so the
// Gemini decode worker produces the same bytes as this main-thread path.
function pcmBlobFromResponse(pcmBytes, contentType) {
  return wavLike(pcmToWavBuffer(pcmBytes, contentType));
}

function wavLike(buf) {
  // `arrayBuffer()` returns a FRESH COPY (`.slice(0)`) on every call, not the
  // closed-over `buf` itself — the consumer's `decodeAudioData` (Suono) DETACHES
  // whatever ArrayBuffer it's given (a real, spec'd side effect, not a bug in this
  // codebase), and this blob-like object is cached (audioCache) and REPLAYED —
  // "Play sample" clicked twice, or the same narration sentence spoken again.
  // Handing back the same `buf` reference every time meant the first play decoded
  // fine and every replay threw "Cannot decode detached ArrayBuffer" — caught live
  // in a real browser. A real Blob's own `.arrayBuffer()` already re-reads fresh
  // bytes per call for exactly this reason; `.slice(0)` gives this duck-typed
  // stand-in the same replay safety.
  // A REAL Blob wherever the engine has one that reads back (every browser): the browser may keep a Blob's bytes
  // outside the page's memory, where an ArrayBuffer held in a cache always counts against it, and a Gemini voice's
  // uncompressed clips are the large ones (2026-11-17; not shown to be the iPhone reload). jsdom's Blob cannot read back
  // (no `.arrayBuffer()`), so the tests keep the duck-typed shape with the same replay safety.
  if (typeof Blob === 'function' && typeof Blob.prototype.arrayBuffer === 'function') return new Blob([buf], { type: 'audio/wav' });
  return { size: buf.byteLength, type: 'audio/wav', arrayBuffer: async () => buf.slice(0) };
}

// ── Rungs ─────────────────────────────────────────────────────────────────────
//
// A blob rung is { name, ready(), synth({text, voice, signal}) → Promise<Blob> }.
// The adapter owns rung SELECTION + byte caching; rungs produce audio bytes and the
// CALLER (Suono) plays them — this module no longer owns playback. speechSynthesis
// is special-cased (it plays itself); silent is the floor (produces nothing).

// OpenRouter TTS — a fetch on Mastro's existing OAuth key. Deck text leaves
// the device (gated by the same consent the Mastro connect flow already takes).
/**
 * A provider's refusal as an Error the voice scheduler can act on (docs/src/playground/voice-scheduler.js): the HTTP `status`, the
 * `Retry-After` header when the provider sent one, and `kind` from the shared provider-error classifier, so a 429 that
 * says "quota exceeded" reads as billing (final) rather than as a rate limit (wait and retry).
 */
function voiceHttpError(message, res, detail, status = res.status) {
  return Object.assign(new Error(message), {
    status,
    retryAfter: res.headers?.get?.('retry-after') ?? null,
    kind: classifyProviderError(status, detail),
  });
}

function openRouterRung({ getKey, getModel, getVoice, fetchImpl, gone }) {
  const referer = () => (typeof location !== 'undefined' ? location.origin : 'https://feybon.com');
  return {
    name: 'openrouter-tts',
    ready() { return !!getKey(); },
    // `model`, if given, overrides the persisted "active" model for THIS call
    // only (never writes it) — the escape hatch previewVoice() needs to
    // audition a model-picker ROW that isn't selected yet (bug: 2026-07-09-
    // studio-cloud-ondevice-config-split.md's "model-row-preview" follow-up).
    // speak()'s own narration path never passes this — it always narrates the
    // one active model — so `getModel()` remains its only source, unaffected.
    async synth({ text, voice, signal, speed, model: modelOverride }) {
      const key = getKey();
      if (!key) throw Object.assign(new Error('OpenRouter not connected'), { kind: 'key' });
      const model = modelOverride || getModel();
      if (gone?.has('openrouter', model)) throw modelGoneError('openrouter', model);
      const wantsPcm = isPcmOnlyModel(model);
      // OpenAI-compatible speech route: POST the text, get a raw audio byte stream
      // back (mp3 for almost every model; PCM for the rare exception above, wrapped
      // into a WAV Blob below so the consumer's decodeAudioData (Suono) can play it).
      // `speed` is an optional multiplier (default 1.0); a model that doesn't
      // support it silently ignores it rather than erroring (live-verified per
      // model — see tts-voice-catalog.json's speedSupport/_speedNote — so passing
      // it is always safe even though it's a no-op for most of these 9 models).
      const res = await (fetchImpl || fetch)(OR_SPEECH_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + key,
          'HTTP-Referer': referer(),
          'X-Title': 'Feybon Studio',
        },
        body: JSON.stringify({
          model,
          input: text,
          voice: voice || getVoice(),
          response_format: wantsPcm ? 'pcm' : 'mp3',
          ...(speed && speed !== 1 ? { speed } : {}),
        }),
        signal,
      });
      // A 401 here is the same dead key the Studio's Workspace reports (lib/openrouter-key.js).
      noteOpenRouterStatus(res.status, key);
      if (!res.ok) {
        // Surface the API's reason (bad model slug, unknown voice, no credit) instead
        // of a silent fall-through — the only way to diagnose without the console.
        let detail = ''; try { detail = (await res.text()).slice(0, 200); } catch {}
        if (isModelGoneError(res.status, detail)) {
          gone?.add('openrouter', model, detail);
          throw modelGoneError('openrouter', model, detail);
        }
        if (classifyProviderError(res.status, detail) === 'billing') gone?.billing('openrouter');
        throw voiceHttpError('OpenRouter TTS error ' + res.status + (detail ? ': ' + detail : ''), res, detail);
      }
      if (wantsPcm) {
        const contentType = res.headers.get('content-type') || '';
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (!bytes.length) throw new Error('OpenRouter returned empty audio');
        // NOT compressed here. This is the one cloud model that answers in raw PCM, and an
        // earlier version encoded it to mp3 on the way out — on the main thread, on the live
        // reading path, which is exactly the jank the Kokoro worker exists to avoid. Its size
        // is dealt with once, at export. See kokoro-worker.js's header.
        return pcmBlobFromResponse(bytes, contentType);
      }
      const blob = await res.blob();
      if (!blob?.size) throw new Error('OpenRouter returned empty audio');
      return blob; // mp3; the consumer's decodeAudioData (Suono) handles it
    },
  };
}

// ── Gemini direct speech (the author's own Gemini key) ───────────────────────
//
// Gemini's native text-to-speech is not the OpenAI `/audio/speech` shape: it is
// `models/<id>:generateContent` with `responseModalities: ['AUDIO']` and a
// `speechConfig.voiceConfig`, answered with base64 audio in
// `candidates[0].content.parts[].inlineData`. The 3.8 TTS models return WAV with a RIFF header
// by default (https://ai.google.dev/gemini-api/docs/speech-generation); an older model's
// headerless 16-bit PCM is wrapped into WAV here so the consumer (Suono) can decode it.
// A chosen Gemini voice never bills OpenRouter: this rung only ever calls Google with the
// Gemini key (engineering/decisions/2026-11-07-studio-model-spine.md).
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
/** The curated default Gemini voice model (GA): Flash-Lite TTS. Used until the live list answers, which then decides. */
export const GEMINI_TTS_DEFAULT_MODEL = MODELS.defaults.voice.gemini;


/** The request body for one Gemini speech call. `voice` '' = the model's own default voice. */
export function geminiSpeechBody(text, voice) {
  return {
    contents: [{ parts: [{ text }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      ...(voice ? { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } : {}),
    },
  };
}

/**
 * Whether a failed speech call means the MODEL is gone (retired, renamed, not served to this key)
 * rather than a passing fault. Providers retire TTS models with little notice, so the Studio
 * must say so and stop, never retry every sentence or quietly use another model
 * (engineering/decisions/2026-11-07-studio-model-spine.md §6). A bad key, a billing failure or a
 * region refusal is not a gone model (lib/provider-errors.js).
 */
export function isModelGoneError(status, detail = '') {
  return classifyProviderError(status, detail) === 'model-gone';
}

/** An error that names a gone model, so callers can tell it from a passing fault. */
function modelGoneError(provider, model, detail) {
  const e = new Error(`${provider} no longer serves ${model}` + (detail ? ': ' + detail.slice(0, 160) : ''));
  e.modelGone = { provider, model };
  e.kind = 'model-gone'; // final: the voice scheduler fails it and everything queued behind it rather than retry
  return e;
}

function geminiTtsRung({ getKey, getModel, getVoice, fetchImpl, noteStatus, gone }) {
  return {
    name: 'gemini-tts',
    ready() { return !!getKey(); },
    async synth({ text, voice, signal, model: modelOverride }) {
      const key = getKey();
      if (!key) throw Object.assign(new Error('Gemini not connected'), { kind: 'key' });
      const model = modelOverride || getModel();
      // A model already found gone is not asked again: one notice, not a 404 per sentence.
      if (gone?.has('gemini', model)) throw modelGoneError('gemini', model);
      const res = await (fetchImpl || fetch)(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(geminiSpeechBody(text, voice ?? getVoice())),
        signal,
      });
      // Gemini answers a bad key with 400 API_KEY_INVALID; read it as the 401 it means.
      let detail = '';
      if (!res.ok) { try { detail = (await res.text()).slice(0, 300); } catch {} }
      const status = res.status === 400 && /API_KEY_INVALID/.test(detail) ? 401 : res.status;
      noteStatus?.(status, key);
      if (!res.ok && isModelGoneError(status, detail)) {
        gone?.add('gemini', model, detail);
        throw modelGoneError('gemini', model, detail);
      }
      // Out of quota or billing: the key and the model are fine. Say so once; this read goes silent.
      if (!res.ok && classifyProviderError(status, detail) === 'billing') gone?.billing('gemini');
      if (!res.ok) throw voiceHttpError('Gemini TTS error ' + status + (detail ? ': ' + detail.slice(0, 200) : ''), res, detail, status);
      // The clip arrives as base64 inside JSON. Parsing and decoding it is the one heavy step on this path: measured
      // at 75-87 ms per 20 s clip on a 4x-throttled main thread, while Present reads aloud. So the raw body goes to a
      // worker, which answers WAV bytes (voice-decode-pool.js; spine note §9.6). The fetch, the key and the
      // model-gone and billing latches stay here: they cost nothing measurable.
      const out = await decodeGeminiSpeechOffThread(await res.arrayBuffer());
      if ('error' in out) throw new Error(out.error);
      // Gemini's own WAV stays a real Blob; a wrapped headerless L16 clip goes through `wavLike`, as the OpenRouter PCM
      // path does: a real Blob in a browser, the duck-typed shape under jsdom.
      return out.wrapped ? wavLike(out.wav) : new Blob([out.wav], { type: 'audio/wav' });
    },
  };
}

/**
 * Gemini's prebuilt voices, read live from `/v1beta/voices` (every page: the named ids sort among
 * the locale ones). Measured 2026-11-09 on a real key: 2,114 voices in 39 languages. 30 are the
 * NAMED, multilingual voices (Achernar … Zephyr); the rest are locale personas (`pt-br-advisor-1`,
 * "Authoritative Advisor 1", with a language, accent, persona and gender). Never hand-typed: a
 * voice Google adds or drops shows up here. Each record keeps what the picker shows.
 * @returns {Promise<{ id: string, name: string, language: string, accent: string, persona: string, gender: 'F' | 'M' | undefined, named: boolean }[]>}
 */
async function listGeminiVoices(f, headers) {
  const out = [];
  let token = '';
  for (let page = 0; page < 10; page++) {
    const r = await f(`${GEMINI_API}/voices?type=prebuilt&page_size=1000${token ? `&page_token=${encodeURIComponent(token)}` : ''}`, { headers });
    if (!r.ok) break;
    const d = await r.json();
    for (const v of d.voices || []) {
      const id = String(v.id || v.name || '').replace(/^voices\//, '');
      if (!id) continue;
      const g = String(v.gender || '').toLowerCase();
      out.push({
        id,
        name: String(v.display_name || v.displayName || id),
        language: String(v.language_code || v.languageCode || ''),
        accent: String(v.accent || ''),
        persona: String(v.persona || ''),
        gender: g === 'female' ? 'F' : g === 'male' ? 'M' : undefined,
        // A named voice has a bare id; a locale persona's id starts with its language (`pt-br-…`).
        named: !/^[a-z]{2,3}-/i.test(id),
      });
    }
    token = d.next_page_token || d.nextPageToken || '';
    if (!token) break;
  }
  return out;
}

/**
 * The Gemini voice catalog on the author's key: the TTS models from the live `/models` list
 * (curated as a preference, never as pinned ids — provider-registry.js), the NAMED voices' ids
 * (`voices`, the picker's default list) and every voice's record (`records`, which the picker's
 * language filter reads; followups 3079-p3-gemini-locale-voices). `{ models, voices, records, reachable }`.
 */
export async function listGeminiVoiceCatalog(key, fetchImpl) {
  const f = fetchImpl || fetch;
  const headers = { 'x-goog-api-key': key };
  try {
    const [mr, records] = await Promise.all([f(`${GEMINI_API}/models?pageSize=1000`, { headers }), listGeminiVoices(f, headers)]);
    if (!mr.ok) return { models: [], voices: [], records: [], reachable: false };
    const md = await mr.json();
    const models = (md.models || [])
      .map((m) => ({ id: String(m.name || '').replace(/^models\//, ''), name: m.displayName || '' }))
      .filter((m) => /-tts(\b|$|-)/.test(m.id));
    return { models, voices: records.filter((v) => v.named).map((v) => v.id), records, reachable: true };
  } catch {
    return { models: [], voices: [], records: [], reachable: false };
  }
}

// ── One job at a time, playback ahead of prefetch ─────────────────────────────
//
// Kokoro is ONE model instance in ONE worker: synthesis is serial no matter how many
// requests are posted. Prefetch was therefore excluded from that rung entirely — a warm
// pass for the next slide would sit in the worker's FIFO ahead of the sentence the room
// is waiting to hear. That kept playback safe but cost the feature: on the rung
// recommended for a live room (no network in the loop), nothing was ever ready ahead of
// the playhead, so the rail's prefetch edge could never lead it.
//
// The fix is a scheduler rather than a ban. Exactly one job is in flight; the rest queue
// HERE, on the main thread, where they can still be REORDERED — a message already posted
// to the worker cannot be. Selection reads `priority.warm` at DEQUEUE time, and that
// object is shared with the model's request entry, so a playback caller that JOINS an
// already-queued warm request promotes it in place instead of waiting behind the backlog.
//
// HONEST LIMIT: preemption is per SENTENCE. A playback request arriving mid-inference
// waits for that one warm sentence to finish, because inference already running cannot be
// canceled. It never waits for the whole backlog, which was the failure mode that
// justified the ban.
export function createSerialQueue() {
  const queue = [];
  let inFlight = false;

  function pump() {
    if (inFlight) return;
    // The signal each job carries is `startRequest`'s OWN controller, which by design aborts
    // only at REQUEST_CEILING_MS — the caller's signal is deliberately never forwarded, so a
    // presenter leaving a slide cannot fire it. This sweep therefore drops genuinely expired
    // work and nothing else. An earlier version of this comment claimed it dropped work whose
    // "caller walked away", and a test proved it by passing a signal no call site produces:
    // abandoned prefetch DOES run to completion on device. Wiring a real cancel means plumbing
    // the warm caller's signal through fetchClip → startRequest, which is a change to the
    // deliberate "a paid-for request finishes and caches" invariant and is not made here.
    for (let i = queue.length - 1; i >= 0; i--) {
      const j = queue[i];
      // TWO reasons to remove a job that has not started, and they are different signals.
      //   · `signal` — the REQUEST's own ceiling controller. Genuinely expired work.
      //   · `priority.drop` — the enqueuing caller walked away (left the slide, closed
      //     Present, muted) and nobody else has claimed this sentence. Honored ONLY while
      //     `priority.warm` is still true: once playback joins, the sentence is promoted,
      //     `drop` is cleared, and it can never be dropped out from under the room.
      // Neither can touch a job already running — `inFlight` returns above — which is what
      // keeps "a paid-for request finishes and caches" intact. On device the cost being
      // saved is not money but the serial worker's next slot, which is exactly what the
      // presenter is about to need.
      if (j.signal?.aborted || (j.priority?.warm && j.priority.drop?.aborted)) {
        j.reject(new Error('aborted'));
        queue.splice(i, 1);
      }
    }
    if (!queue.length) return;
    let i = queue.findIndex((j) => !j.priority?.warm);
    // Nothing but prefetch queued — take the NEWEST. Prefetch relevance decays with age: after
    // a burst of navigation the oldest queued sentence is the one furthest from where the deck
    // now is, so FIFO spends the single serial slot on the least useful work in the queue.
    if (i < 0) i = queue.length - 1;
    const job = queue.splice(i, 1)[0];
    inFlight = true;
    Promise.resolve()
      .then(job.run)
      .then(job.resolve, job.reject)
      .finally(() => {
        inFlight = false;
        pump();
      });
  }

  return {
    /** Run `run` when the single slot frees. `priority` is read at dequeue time, so
     *  mutating `priority.warm` to false before selection promotes a queued job. */
    enqueue(run, signal, priority) {
      return new Promise((resolve, reject) => {
        queue.push({ run, signal, priority, resolve, reject });
        pump();
      });
    },
    depth: () => queue.length,
  };
}

// Kokoro in-browser rung. Prefers a SAME-ORIGIN module Worker (see kokoro-worker.js
// — that origin is what lets iOS run synthesis off the main thread); falls back to
// main-thread synthesis only if the Worker can't be constructed at all. Loaded only
// when summoned (the deliberate ~80 MB download), like the WebLLM/universal tiers.
function kokoroRung({ getVoice }) {
  let worker = null;
  let isReady = false;
  let mainLib = null; // main-thread fallback
  let mainTts = null;
  let nextId = 1;
  const pending = new Map();
  let onLoaded = null;
  let onLoadErr = null;
  let onProg = null;

  // WebGPU only when the browser can hand us an ADAPTER, not merely when `navigator.gpu`
  // exists. Measured 2026-09-28 on the deployed preview in headless Chromium: `navigator.gpu`
  // present, `requestAdapter()` → null ("Failed to create WebGPU Context Provider"). The old
  // `'gpu' in navigator` test picked fp32/WebGPU there, downloaded ~330 MB, and then the
  // worker's load failed — so the on-device voice never came up at all. Real desktops land in
  // the same place (Linux without GPU acceleration, VMs, a blocklisted GPU), and with on-device
  // as the desktop default that is the main path, not an edge. No adapter → q8 on wasm (~80 MB).
  async function dtypeAndDevice() {
    return (await probeWebGPU()) ? WEBGPU_FP32 : WASM_Q8;
  }

  function makeWorker() {
    if (worker) return worker;
    // Vite emits this as a hashed, SAME-ORIGIN asset (not a blob:), so the worker's
    // runtime cross-origin import() of kokoro-js is permitted on Safari/iOS.
    worker = new Worker(new URL('./kokoro-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === 'progress') onProg?.({ progress: (d.progress || 0) / 100, text: d.file, status: d.status });
      else if (d.type === 'loaded') { isReady = true; inference = workerInference; onLoaded?.(true); }
      else if (d.type === 'load-error') onLoadErr?.(new Error(d.error || 'load failed'));
      else if (d.type === 'audio') { const p = pending.get(d.id); pending.delete(d.id); p?.resolve?.(wavBlob(d.samples, d.rate)); }
      else if (d.type === 'gen-error') { const p = pending.get(d.id); pending.delete(d.id); p?.reject?.(new Error(d.error || 'synthesis failed')); }
    };
    worker.onerror = (ev) => onLoadErr?.(new Error(ev.message || 'worker error'));
    return worker;
  }

  async function loadMain(onProgress, choice) {
    mainLib = await import(/* @vite-ignore */ KOKORO_URL);
    const KokoroTTS = mainLib.KokoroTTS || mainLib.default?.KokoroTTS;
    const { dtype, device } = choice || await dtypeAndDevice();
    mainTts = await KokoroTTS.from_pretrained(KOKORO_MODEL, {
      dtype, device,
      progress_callback: (p) => onProgress?.({ progress: (p?.progress || 0) / 100, text: p?.file || p?.status, status: p?.status }),
    });
    inference = mainInference;
    isReady = true;
  }

  const { enqueue } = createSerialQueue();

  // The inference call, chosen by load(): the worker's postMessage round trip when a
  // same-origin module Worker could be constructed, else the main-thread generate. Held as
  // ONE function so `synth` has a single body — and so the one part a test can never run
  // (the 80MB model) is the one part a test can replace (`__setInference`).
  let inference = () => Promise.reject(new Error('Kokoro not summoned'));
  const workerInference = ({ text, voice, speed, signal }) => {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ type: 'generate', id, text, voice, speed });
      if (signal) signal.addEventListener('abort', () => { pending.delete(id); reject(new Error('aborted')); }, { once: true });
    });
  };
  const mainInference = ({ text, voice, speed }) =>
    mainTts.generate(text, { voice, ...(speed && speed !== 1 ? { speed } : {}) }).then((audio) => wavBlob(audio.audio, audio.sampling_rate));

  return {
    name: 'kokoro',
    ready() { return isReady; },
    // `opts.mainThread === false` forbids the main-thread fallback: a BACKGROUND load (the
    // desktop default, started by a read) must never run onnxruntime on the main thread in
    // the middle of that read. Only a load the author asked for may take that path.
    async load(onProgress, signal, opts) {
      const noMain = opts?.mainThread === false;
      const abortedError = () => new Error('aborted');
      const probed = await dtypeAndDevice();
      // The probe is an await, and the abort listener below is attached after it — so a
      // Cancel that landed DURING the probe would never fire it. Honor it here instead.
      if (signal?.aborted) throw abortedError();
      try { makeWorker(); } catch (e) {
        if (coarsePointer() || noMain) throw e; // never OOM the main thread on a phone
        await loadMain(onProgress, probed); return true;
      }
      onProg = onProgress;
      const viaWorker = ({ dtype, device }) => new Promise((resolve, reject) => {
        makeWorker();
        onLoaded = resolve; onLoadErr = reject;
        worker.postMessage({ type: 'load', url: KOKORO_URL, model: KOKORO_MODEL, dtype, device });
        if (signal) signal.addEventListener('abort', () => reject(abortedError()), { once: true });
      });
      // An adapter on the main thread is not proof WebGPU works for onnxruntime in the
      // worker. When the WebGPU load fails, try the wasm build once in a fresh worker before
      // giving up — otherwise the background default switches itself off for the session,
      // and an explicit load retries fp32 WebGPU on the main thread, which fails the same way.
      let lastErr = null;
      for (const choice of probed.device === 'webgpu' ? [probed, WASM_Q8] : [probed]) {
        if (signal?.aborted) throw abortedError();
        try {
          await viaWorker(choice);
          return true;
        } catch (e) {
          if (String(e?.message) === 'aborted') throw e;
          try { worker?.terminate(); } catch {}
          worker = null;
          lastErr = e;
        }
      }
      // On mobile the main-thread fallback is the exact OOM-reload we're avoiding
      // — surface the failure (the UI offers cloud / retry) instead.
      if (coarsePointer() || noMain) throw lastErr;
      await loadMain(onProgress, WASM_Q8);
      return true;
    },
    // `speed` is a native kokoro-js generate() option (like the cloud rung's OpenRouter
    // `speed` param) — real phoneme-duration pacing, not a client-side playback-rate hack.
    //
    // `priority` is a MUTABLE object (`{ warm }`), read at DEQUEUE time rather than at
    // enqueue time — see the queue above for why that matters.
    async synth({ text, voice, signal, speed, priority }) {
      if (!isReady) throw new Error('Kokoro not summoned');
      const v = voice || getVoice();
      const run = () => inference({ text, voice: v, speed, signal });
      return enqueue(run, signal, priority);
    },
    /** TEST SEAM — replace the INFERENCE CALL ONLY (the worker postMessage / main-thread
     *  generate), keeping every other part of this rung real: `ready()`, the one serial
     *  queue above, and the `enqueue(run, signal, priority)` wiring that carries
     *  prioritization. That wiring is the thing worth testing and the thing `__setRung`
     *  destroys — an earlier test "proved" the scheduler worked while driving an injected
     *  rung, i.e. with no scheduler in the path at all. The model weights are the one part
     *  no test can run; this seam replaces exactly that and nothing else. */
    __setInference(fn) {
      inference = fn;
      isReady = true;
    },
  };
}

// The BREATH inserted between one sentence's clip and the next — sized from the
// sentence's trailing punctuation. A clocked voice plays each sentence's clip back to
// back, so without a gap the narration rushes ("no time to breathe"). But the clip ALSO
// already carries its own sentence-final silence, so the AUDIO gap is only a fraction of
// the caption estimate's pause. These values are cadenza's graded PAUSE_MS (cadence.ts:
// comma 200 / clause 350 / sentence 550 / ellipsis 650) × 0.3 — the CLIP-SILENCE DISCOUNT.
// This is a DELIBERATE second copy of the ratio, not the same table: voice-model.js is
// node-loadable with no `@/` alias or TS import (see the file header), so it structurally
// CANNOT import cadence.ts — the two must be kept in step by hand. The ratio (breath ≤
// estimate pauseAfter) is what makes it race-SAFE: the estimate re-anchors the next
// sentence to `realEnd + gap`, and any `gap ≤ estimate pauseAfter` leaves the highlight
// resting in the silence rather than racing into it (only a LARGER gap reintroduces the
// race). A cross-file test pins `SENTENCE_PAUSE_MS[k] ≤ pauseAfter(k)` so the copies can't
// silently drift. A sentence with no terminator gets no breath.
export const SENTENCE_PAUSE_MS = { ',': 60, ';': 105, ':': 105, '.': 165, '!': 165, '?': 165, '…': 195 };

// ── The adapter ───────────────────────────────────────────────────────────────

// NOTE: no `= false`/`= 'db'` default on any destructured param here — a defaulted
// binding makes tsc (checkJs) infer the param type as ONLY the properties that HAVE
// a default (e.g. `{ keyPrefix?: string }`), which drops getOpenRouterKey and breaks
// every typed caller (read-aloud.ts, mastro.ts's Studio bridge). Default inside
// the body instead — `=== true` / `|| 'db'` below are already correct for undefined,
// so an inline default is unnecessary anyway.
// The two deadlines are injectable ONLY so tests can reach them without burning wall clock.
// Three cases in the unit suite have to cross the player's patience to assert anything, and at
// the shipped 20 s that took the file from 0.2 s to 86 s — a self-inflicted 86 s on every push
// (HARD RULE #18, found by the independent checker). Production passes nothing and gets the
// constants above.
// `selection` (the Studio): the voice is the author's STORED selection (lib/model-selection.js),
// resolved, never laddered — `{ read(), select(pick), keyState(provider), openKey(provider) }`.
// Without it (the /cadenza and /suono reference pages) the prefs below and the old ladder apply.
// engineering/decisions/2026-11-07-studio-model-spine.md
export function createVoiceModel({ getOpenRouterKey, getSettings, fetchImpl, allowBrowserVoice, keyPrefix, waitMs, ceilingMs, selection, onModelGone, onBilling, onSynthesized, packForStore } = {}) {
  const synthWaitMs = Number.isFinite(waitMs) && waitMs > 0 ? waitMs : SYNTH_WAIT_MS;
  const requestCeilingMs = Number.isFinite(ceilingMs) && ceilingMs > 0 ? ceilingMs : REQUEST_CEILING_MS;
  const settings = () => (getSettings ? getSettings() : {}) || {};
  const getKey = () => (getOpenRouterKey ? getOpenRouterKey() : null) || null;
  const K = voiceKeys(keyPrefix || 'db');

  const rungPref = () => readLS(K.RUNG) || 'auto';
  // The cloud voice. When the cheapest-voice setting has moved the model off the default,
  // the stored voice may belong to another model (the default `af_heart` is a Kokoro id, and
  // any other model rejects it), so it falls back to a voice the picked model publishes.
  // With a selection, the OpenRouter pick is the selection's (when OpenRouter is the selected
  // voice provider) or the author's last OpenRouter pick; otherwise the legacy prefs.
  const orPick = () => {
    if (!selection) return { model: readLS(K.OR_TTS_MODEL) || '', voice: readLS(K.OR_VOICE) || '' };
    const s = selection.read();
    return s.provider === 'openrouter' ? { model: s.model, voice: s.voice } : (s.last.openrouter ?? { model: '', voice: '' });
  };
  const orVoice = () => {
    const stored = orPick().voice;
    const m = orModel();
    if (!explicitOrModel() && m === cheapestModelId && m !== DEFAULT_OR_TTS_MODEL && cheapestVoices.length) {
      return stored && cheapestVoices.includes(stored) ? stored : cheapestVoices[0];
    }
    return stored || DEFAULT_OR_VOICE;
  };
  // A model the author PICKED is stored; the default never is. That difference is the whole
  // precedence rule: a stored pick always wins, over the cheapest-voice setting and over the
  // desktop on-device default alike.
  const explicitOrModel = () => orPick().model;
  // The cheapest-voice default, resolved from the live catalog the first time it is asked
  // for with the setting on. Until the catalog answers (or when it never does), orModel()
  // stays on DEFAULT_OR_TTS_MODEL — which is also the cheapest voice at the time of writing,
  // so the fallback and the answer agree in the common case.
  let cheapestModelId = null;
  let cheapestVoices = [];
  let cheapestRequested = false;
  function cheapestModel() {
    if (!cheapestRequested) {
      cheapestRequested = true;
      fetchTtsCatalog().then(({ models }) => {
        const id = pickCheapestTtsModel(models);
        if (id && id !== cheapestModelId) {
          cheapestModelId = id;
          cheapestVoices = (models.find((m) => m.id === id)?.voices || []).slice();
          emitChange();
        }
      }, () => {});
    }
    return cheapestModelId;
  }
  // Resolve it EAGERLY — at creation and the moment the setting turns on — not on the first
  // orModel() call. openRouterRung reads the model per sentence, so a pick that landed
  // mid-read would switch voices between one sentence and the next. Resolving up front
  // leaves that window only for a read started within the catalog fetch of page load.
  if (cheapestVoiceEnabled()) cheapestModel();
  onNarrationPrefsChange(() => { if (cheapestVoiceEnabled()) cheapestModel(); });
  const orModel = () => explicitOrModel() || (cheapestVoiceEnabled() && cheapestModel()) || DEFAULT_OR_TTS_MODEL;
  const kokoroVoice = () => {
    if (!selection) return readLS(K.KOKORO_VOICE) || DEFAULT_KOKORO_VOICE;
    const s = selection.read();
    return (s.provider === 'kokoro' ? s.voice : s.last.kokoro?.voice) || DEFAULT_KOKORO_VOICE;
  };
  // A speed multiplier both rungs forward natively (OpenRouter's API param; Kokoro's
  // own generate() option) — not a client-side playbackRate hack. 1 = default pace,
  // omitted from the wire request (see openRouterRung.synth / kokoroRung.synth).
  const speedPref = () => { const v = Number(readLS(K.SPEED)); return Number.isFinite(v) && v > 0 ? v : 1; };
  // The banned rung is reachable only when a dev opts in (localStorage / settings)
  // OR a caller explicitly passes `allowBrowserVoice` — the escape hatch for a
  // surface that WANTS the device-lottery voice as its keyless fallback (today only
  // the /cadenza reference page, to let a visitor hear the read-along without a key).
  // Off by default, so the production Playground read-aloud stays silent-floored per
  // engineering/decisions/2026-06-14-read-aloud-kokoro.md.
  const allowSpeech = () => allowBrowserVoice === true || readLS(K.DEV_SPEECH) === '1' || settings().voiceDevSpeech === true;

  // Voice models a provider told us are gone, for this page. The selection that names one reads
  // `unavailable` with reason `model-gone`, the author is told once (`onModelGone`), and nothing
  // speaks in its place. Another model is unaffected; a reload asks the provider again.
  const goneModels = new Map();
  const billingTold = new Set();
  const gone = {
    has: (provider, model) => goneModels.has(`${provider}:${model}`),
    add(provider, model, detail) {
      const k = `${provider}:${model}`;
      if (goneModels.has(k)) return;
      goneModels.set(k, { provider, model, detail: String(detail || '') });
      emitChange();
      // VERSION HEALING (2026-11-08-studio-ai-routes-ux.md rule 1): a retired Gemini voice model
      // moves to the newest NEWER version of its own family on the same key, which the selection
      // stores and announces. Checked against the live list: a model still listed is not retired.
      // With nothing newer, the author is told once and read-aloud stays silent.
      const told = () => { try { onModelGone?.({ provider, model }); } catch {} };
      if (provider !== 'gemini' || !selection?.heal) return told();
      geminiListed = null; // ask Google again: the cached list predates the retirement
      Promise.resolve(listGemini())
        .then((c) => {
          const live = c?.reachable ? c.models : null;
          if (!live?.length || live.some((m) => m.id === model)) return told();
          const to = healTarget(model, live);
          if (!to) return told();
          goneModels.delete(k);
          selection.heal({ provider, from: model, to });
          emitChange();
        })
        .catch(told);
    },
    // A billing or quota failure is told once per provider per page (a read retries each sentence).
    billing(provider) {
      if (billingTold.has(provider)) return;
      billingTold.add(provider);
      try { onBilling?.({ provider }); } catch {}
    },
  };
  const openrouter = openRouterRung({ getKey, getModel: orModel, getVoice: orVoice, fetchImpl, gone });
  // Direct-key voice rungs by selection provider. Gemini speaks on the author's own Gemini key.
  const geminiPick = () => {
    if (!selection) return { model: '', voice: '' };
    const s = selection.read();
    return s.provider === 'gemini' ? { model: s.model, voice: s.voice } : (s.last.gemini ?? { model: '', voice: '' });
  };
  // The curated default, refined from the LIVE model list once it has been read (curation is a
  // preference over the live list; the constant only stands in until then).
  let geminiDefault = GEMINI_TTS_DEFAULT_MODEL;
  let geminiListed = null;
  const listGemini = () => {
    if (geminiListed || !selection?.readKey?.('gemini')) return geminiListed ?? Promise.resolve(null);
    geminiListed = listGeminiVoiceCatalog(selection.readKey('gemini'), fetchImpl).then((c) => {
      if (!c.reachable) { geminiListed = null; return c; }
      geminiDefault = curatedDefault(c.models, CURATED.voice.gemini) ?? c.models[0]?.id ?? GEMINI_TTS_DEFAULT_MODEL;
      return c;
    });
    return geminiListed;
  };
  const geminiModel = () => geminiPick().model || geminiDefault;
  const geminiVoice = () => geminiPick().voice;
  const cloudRungs = selection?.readKey
    ? { gemini: geminiTtsRung({ getKey: () => selection.readKey('gemini'), getModel: geminiModel, getVoice: geminiVoice, fetchImpl, gone, noteStatus: selection.noteStatus ? (st, k) => selection.noteStatus('gemini', st, k) : undefined }) }
    : {};
  // The voice a rung speaks in, by rung name — one rule for every cache and latency key.
  const voiceForRung = (name) => (name === 'openrouter-tts' ? orVoice() : name === 'kokoro' ? kokoroVoice() : name === 'gemini-tts' ? geminiVoice() : '');
  // A tier alias ('openrouter' | 'gemini' | 'kokoro', what previews and the export name) → its rung.
  const rungForAlias = (alias) => (alias === 'openrouter' ? openrouter : alias === 'kokoro' ? kokoro : cloudRungs[alias] ?? null);
  const kokoro = kokoroRung({ getVoice: kokoroVoice });
  let injected = null; // test hook

  // This instance's audio cache — scoped per createVoiceModel() call (per
  // keyPrefix), matching the existing Studio/Drawing-Board pref isolation
  // (2026-07-09-studio-cloud-ondevice-config-split.md) rather than sharing one
  // cache across surfaces.
  const audioCache = new Map(); // cacheKeyFor(...) → Blob
  let audioCacheBytes = 0;
  function cacheSet(key, blob) {
    const had = audioCache.get(key);
    if (had) audioCacheBytes -= had.size || 0;
    audioCache.set(key, blob);
    audioCacheBytes += blob?.size || 0;
    // Oldest first, until under BOTH the count and the byte budget, never the clip just stored.
    while (audioCache.size > 1 && (audioCache.size > AUDIO_CACHE_LIMIT || audioCacheBytes > AUDIO_CACHE_MAX_BYTES)) {
      const oldest = audioCache.keys().next().value;
      if (oldest === undefined || oldest === key) break;
      audioCacheBytes -= audioCache.get(oldest)?.size || 0;
      audioCache.delete(oldest);
    }
  }
  // In-flight synth de-dup: two IDENTICAL sentences scheduled in the same
  // concurrency batch (a slide repeating a phrase across two bullets) used to
  // both miss `audioCache` and fire independent real requests, since the
  // cache only gets populated once a request RESOLVES. Joining an already
  // in-flight request for the SAME key fixes that for free. Stores `sig`
  // alongside the promise so a joiner can tell "this entry belongs to a call
  // that's already been stopped/aborted" from "genuinely still in flight" —
  // without that check, a barge-in (a new speak() stopping a prior one, then
  // immediately requesting the SAME text) could join the OLD call's
  // about-to-resolve-null promise instead of firing its own fresh request:
  // `stop()` sets `sig.aborted` SYNCHRONOUSLY, but the promise chain reacting
  // to that abort only settles (and cleans up its map entry) on a LATER
  // microtask — so the new call's synchronous scheduling would otherwise see
  // a stale, doomed entry still sitting in the map.
  const inFlightSynths = new Map(); // cacheKeyFor(...) → { promise, sig }
  // Live synth REQUESTS by cache key, whose lifetime is independent of any caller's patience
  // (see startRequest). A caller that times out leaves its request here to finish and cache.
  const liveRequests = new Map(); // cacheKeyFor(...) → Promise<Blob|null>
  // ONE SCHEDULER PER CLOUD VOICE MODEL, shared by live playback, Present's prefetch and the export bake
  // (docs/src/playground/voice-scheduler.js; 2026-11-11-voice-synthesis-spine.md §3.3). Every cloud request passes through it, so
  // the three callers share one limit, one in-flight map, and one answer to a rate limit, instead of three pools of 3
  // that knew nothing of each other. Lanes put the sentence playing ahead of prefetch, and prefetch ahead of the export.
  //
  // PER MODEL, not per provider: the 2026-11-11 bench measured each OpenRouter model's own ceiling, and one (CSM) gains
  // nothing past a single request while the rest scale to six. ON-DEVICE KOKORO STAYS OFF IT: its serial queue already
  // owns ordering (#1390 promotion, newest first) and dropping (#1391), and one model instance runs one sentence at a time,
  // so a scheduler there could only fight that queue (the S3 maker-checker review found it did).
  const schedulers = new Map(); // `${rung}|${model}` → scheduler
  function schedulerFor(name, model) {
    const id = `${name}|${model || ''}`;
    let s = schedulers.get(id);
    if (!s) {
      const cap = parallelCapFor(name, parallelPref(), model);
      s = createVoiceScheduler({ cap, start: Math.min(cap, autoParallelFor(name, model)) });
      s.rung = name;
      s.model = model;
      schedulers.set(id, s);
    }
    return s;
  }
  onNarrationPrefsChange(() => {
    for (const s of schedulers.values()) s.setCap(parallelCapFor(s.rung, parallelPref(), s.model));
  });
  // ONE priority object per SENTENCE, not per caller (#1390).
  //
  // Promotion works by mutation: a job sitting in the rung's serial queue is reordered by
  // flipping `priority.warm` to false, because the queue reads that field at DEQUEUE time.
  // That only works while every layer holding the sentence references the SAME object — and
  // there are three (the queued job, the `liveRequests` entry, the `inFlightSynths` entry).
  //
  // Letting each CALLER mint its own broke exactly when it mattered. A warm whose patience
  // expires resolves null, and that settles its `inFlightSynths` entry — while the request and
  // the job it queued live on to the 45s ceiling. The next `warm()` for the same sentence then
  // found no `inFlightSynths` entry, minted a SECOND priority object, and `startRequest`
  // returned the pre-existing entry without adopting it. Playback then joined at the outer
  // layer and promoted the detached copy; the queued job kept `{warm:true}` and ran in backlog
  // order. Precondition: a warm slower than SYNTH_WAIT_MS, i.e. the q8/WASM no-WebGPU path —
  // the one rung where prioritization is the whole point.
  //
  // Keyed by cache key and released when the request itself settles, so the object lives
  // exactly as long as something can still be reordered.
  const priorities = new Map(); // cacheKeyFor(...) → { warm }
  /** The live priority for `key`, created on first ask. A PLAYBACK caller (`warm:false`)
   *  promotes whatever is already there; a warm caller never demotes it back.
   *
   *  `drop` is the SECOND channel, and it is deliberately not the same thing as an abort
   *  (#1391). DROP means "nobody is waiting for this any more, so don't START it"; ABORT
   *  means "kill a request already in flight". Only the first is safe to honor: a request
   *  already issued is already paid for on the cloud rung, and killing it on timeout is what
   *  once meant nothing ever reached the cache and the deck went silent on a slow link. So
   *  `drop` is consulted ONLY for work still sitting in a queue, and only while the sentence
   *  is still merely prefetch — the moment playback claims it, `drop` is cleared for good.
   *
   *  Re-arming matters as much as arming: a later warm supersedes an earlier caller's signal,
   *  so moving from slide 3 to slide 4 does not drop slide 4's own prefetch on slide 3's
   *  now-aborted controller. */
  function priorityFor(key, warm, drop) {
    const existing = priorities.get(key);
    if (existing) {
      if (!warm) {
        existing.warm = false;
        existing.drop = null; // playback claimed it — never droppable again
      } else if (drop && !drop.aborted && existing.warm) {
        existing.drop = drop; // a fresh caller still wants it; adopt its signal
      }
      return existing;
    }
    const made = { warm: !!warm, drop: warm ? (drop ?? null) : null };
    priorities.set(key, made);
    return made;
  }
  /** Drop the registry entry once nothing can be reordered any more (identity-guarded, so a
   *  late release from a superseded request can't delete a newer sentence's live object). */
  function releasePriority(key, p) {
    if (priorities.get(key) === p) priorities.delete(key);
  }
  // The MODEL id for a given rung name — only OpenRouter's rung varies by model
  // (Kokoro's on-device model is fixed); anything else (mock/injected/
  // speechSynthesis) has no model concept, so it's simply excluded from the key.
  // A CLOUD clip was just made (not served from a cache): tell the caller, which books its cost
  // as voice spend on its route (2026-11-08-studio-ai-routes-ux.md, Spend). On-device is free.
  function tellSynthesized(rungName, model, text) {
    const route = rungName === 'openrouter-tts' ? 'openrouter' : rungName === 'gemini-tts' ? 'gemini' : '';
    if (!route || !onSynthesized) return;
    try { onSynthesized({ route, model, chars: String(text || '').length }); } catch {}
  }

  function modelIdFor(rungName) {
    if (rungName === 'openrouter-tts') return orModel();
    if (rungName === 'kokoro') return KOKORO_MODEL;
    if (rungName === 'gemini-tts') return geminiModel();
    return '';
  }

  /**
   * The key latency samples are stored under: `rung | modelId | voice`.
   *
   * ONE builder, used by the writer (`fetchClip`) AND every reader, because the two were
   * built independently and silently disagreed — the recorder wrote
   * `openrouter-tts|hexgrad/kokoro-82m|af_heart` while Present asked for the
   * calibration-shaped `openrouter-tts`. Every lookup missed, so `auto` lookahead saw
   * `n = 0` forever and could never adapt: the adaptive window was dead on arrival while
   * looking entirely healthy (Copilot review, #1352). A key shape shared across modules
   * has to have a single definition, or this recurs.
   */
  function latencyKeyFor(rungName, voice) {
    const effVoice = voice || voiceForRung(rungName);
    return `${rungName}|${modelIdFor(rungName)}|${effVoice || ''}`;
  }

  /** The latency key for the ACTIVE rung — what a consumer sizing its prefetch window
   *  should ask for, rather than assembling a key of its own. */
  function latencyKey() {
    return latencyKeyFor(pickRung().name);
  }

  /**
   * The exact CACHE key a sentence will be stored and looked up under, for the ACTIVE
   * rung/voice/speed — the identity `narration-store` is keyed by.
   *
   * Exported so a consumer asking "is this audio already on the device?" uses the SAME
   * builder playback does. The key is `JSON.stringify([rung, model, voice, speed, text])`
   * — a JSON array, not a delimiter-joined string — so any consumer that reconstructs it
   * by hand gets a shape that never matches and silently reads "nothing cached" forever.
   * That is not hypothetical: it is exactly how the latency key broke (#1352 review), and
   * a readiness meter failing the same way would quietly under-report every time.
   */
  function clipKey(text) {
    const rung = pickRung();
    const effVoice = voiceForRung(rung.name);
    return cacheKeyFor(rung.name, modelIdFor(rung.name), effVoice, speedPref(), text);
  }

  // Is Kokoro on disk? Probed async (Cache Storage) and cached here so the
  // synchronous availability() the button reads can distinguish "downloaded but not
  // loaded" from "never downloaded". Probed once on creation; re-probed after a
  // summon or a Settings "Remove models".
  let kokoroCachedFlag = false;
  async function probeKokoroCache() {
    kokoroCachedFlag = await detectKokoroCached();
    emitChange();
    return kokoroCachedFlag;
  }
  if (hasWindow) probeKokoroCache();

  const silentRung = { name: 'silent', ready() { return true; }, async synth() { return null; } };
  const speechReady = () => typeof speechSynthesis !== 'undefined' && allowSpeech();
  // On-device Kokoro is DESKTOP-ONLY for now. On a phone/tablet the ~80 MB
  // onnxruntime load is the unreliable, memory-heavy path on Safari/iOS, so we
  // don't offer it there — mobile uses the cloud voice. A coarse pointer (no mouse)
  // is the proxy for phone/tablet; the cloud voice works on every device.
  // Not on a phone (above), and not on a LITE device (device-capability-tiers §4): an 80-330 MB model on a machine that
  // cannot hold it. Hosted voices only there. model-selection.js `canRunKokoro` applies the same rule, so a LITE desktop is
  // never filled with Kokoro, and the Settings drawer (TtsSettings) says why when it was picked before.
  const kokoroSupported = () => !coarsePointer() && !isLiteDevice();

  // One Kokoro load at a time. The rung's load() is not re-entrant — a second call rewires
  // its onLoaded/onLoadErr callbacks and strands the first caller's promise — and there are
  // two callers that can overlap: the background desktop default and the Settings
  // "download" button. So every caller shares one load:
  //   - progress fans out to every caller that passed a callback, joiners included;
  //   - any caller's abort cancels the shared load (the author's Cancel means cancel);
  //   - a failed or canceled load switches the BACKGROUND default off for this session, so a
  //     browser that cannot load the model does not retry on every read, and a read never
  //     overrides the author's Cancel. An explicit download from Settings still works.
  let kokoroLoading = null;
  let kokoroPct = 0; // the shared load's progress, 0–100
  let kokoroCtl = null;
  const kokoroProgress = new Set();
  let backgroundLoadOff = false;
  function loadKokoroOnce(onProgress, signal, { background = false } = {}) {
    if (kokoro.ready()) return Promise.resolve(true);
    if (onProgress) kokoroProgress.add(onProgress);
    if (!kokoroLoading) {
      kokoroCtl = new AbortController();
      const fanOut = (p) => {
        // Kept for the surfaces that show the selected voice warming (Present's voice pill).
        const pct = Math.round((p?.progress || 0) * 100);
        if (pct !== kokoroPct) { kokoroPct = pct; emitChange(); }
        for (const fn of kokoroProgress) { try { fn(p); } catch {} }
      };
      kokoroLoading = kokoro.load(fanOut, kokoroCtl.signal, background ? { mainThread: false } : undefined)
        .then(() => { kokoroCachedFlag = true; emitChange(); return true; })
        .catch((e) => { backgroundLoadOff = true; throw e; })
        .finally(() => { kokoroLoading = null; kokoroCtl = null; kokoroPct = 0; kokoroProgress.clear(); emitChange(); });
    }
    const ctl = kokoroCtl;
    if (signal) {
      const cancel = () => { backgroundLoadOff = true; ctl?.abort(); };
      if (signal.aborted) cancel();
      else signal.addEventListener('abort', cancel, { once: true });
    }
    return kokoroLoading;
  }

  // The DESKTOP DEFAULT: on a desktop (fine-pointer) device with the rung left on `auto`,
  // the on-device Kokoro voice comes first — it is free per clip and works offline. It
  // yields to a cloud model the author picked by hand (a stored OR model pref): choosing a
  // model is choosing the cloud voice, and an explicit pick always wins.
  const preferOnDevice = () => rungPref() === 'auto' && kokoroSupported() && !explicitOrModel();

  // Resolve the SELECTION (Studio): the selected rung and its readiness, never another rung.
  //   ready | warming (key opening, model loading) | needs-key | unavailable (not on this device / not loaded)
  /** @returns {{ sel: any, rung: any, state: 'ready' | 'warming' | 'needs-key' | 'unavailable' | 'unset', reason?: 'model-gone' }} */
  function resolveVoice() {
    const s = selection.read();
    // Not set: nothing chosen yet; nothing speaks and nothing is guessed (captions).
    if (!s.provider) return { sel: s, rung: silentRung, state: 'unset' };
    // The browser's own speechSynthesis voice: only a page that opts in (`allowBrowserVoice`, the
    // /cadenza demo) may select it, as its default for a selection that was never set. The Studio never does.
    if (s.provider === 'browser') return speechReady() ? { sel: s, rung: { name: 'speechSynthesis' }, state: 'ready' } : { sel: s, rung: silentRung, state: 'unavailable' };
    if (s.provider === 'kokoro') {
      if (!kokoroSupported()) return { sel: s, rung: kokoro, state: 'unavailable' };
      return { sel: s, rung: kokoro, state: kokoro.ready() ? 'ready' : kokoroLoading ? 'warming' : 'unavailable' };
    }
    const rung = s.provider === 'openrouter' ? openrouter : cloudRungs[s.provider];
    if (!rung) return { sel: s, rung: silentRung, state: 'unavailable' };
    // Retired: a provider told this page so, or lib/models.config.json retires it (before any request).
    if (gone.has(s.provider, modelIdFor(rung.name)) || isConfigRetired(s.provider, modelIdFor(rung.name))) return { sel: s, rung, state: 'unavailable', reason: 'model-gone' };
    if (rung.ready()) return { sel: s, rung, state: 'ready' };
    return { sel: s, rung, state: selection.keyState(s.provider) === 'opening' ? 'warming' : 'needs-key' };
  }

  function pickRung() {
    if (!selection && rungPref() === 'off') return silentRung;
    if (injected) return injected;
    if (selection) {
      const r = resolveVoice();
      return r.state === 'ready' ? r.rung : silentRung;
    }
    if (rungPref() === 'openrouter' && openrouter.ready()) return openrouter;
    if (rungPref() === 'kokoro' && kokoroSupported() && kokoro.ready()) return kokoro;
    // auto ladder: (desktop default) local → connected cloud → summoned local (desktop
    // only) → (dev) speech → silent.
    if (preferOnDevice() && kokoro.ready()) return kokoro;
    if (openrouter.ready()) return openrouter;
    if (kokoroSupported() && kokoro.ready()) return kokoro;
    if (speechReady()) return { name: 'speechSynthesis' };
    return silentRung;
  }

  /**
   * Resolve a rung BY NAME, for a caller that pinned one at the start of a read.
   *
   * `pickRung` re-decides on every call, and `synthOne` calls it once per SENTENCE — so
   * a rung that becomes ready mid-deck (the ~80 MB on-device model finishing its
   * download, a key arriving, a second tab writing the pref) switches the speaking voice
   * between one sentence and the next. The two rungs read DIFFERENT voice prefs
   * (`feybon-db-voice-or` vs `feybon-db-voice-kokoro`), which may hold voices in
   * different LANGUAGES — measured: sentences 1-2 in `af_heart` (US English), 3-4 in
   * `if_sara` (Italian), with no user action. That is the "read in English, then in
   * another language" report.
   *
   * A pinned rung that is no longer READY falls back to `pickRung()` rather than going
   * silent: losing a key mid-slide should degrade to the other rung, not to nothing. The
   * flip is then bounded to once per read instead of once per sentence, and the next read
   * re-pins. Returns null for an unknown name so the caller's `?? pickRung()` still holds.
   */
  function rungByName(name) {
    if (injected && injected.name === name) return injected;
    if (name === 'silent') return silentRung;
    if (name === 'speechSynthesis') return speechReady() ? { name: 'speechSynthesis' } : null;
    if (name === 'openrouter-tts') return openrouter.ready() ? openrouter : null;
    for (const r of Object.values(cloudRungs)) if (r.name === name) return r.ready() ? r : null;
    if (name === 'kokoro') return kokoroSupported() && kokoro.ready() ? kokoro : null;
    return null;
  }

  // synthOne — synthesize ONE sentence to audio BYTES, the byte SOURCE for an EXTERNAL player (the
  // Studio read-aloud's Suono sequence, which owns the AudioContext + scheduler + clock). It picks the
  // active rung, uses this instance's shared byte cache + in-flight dedup, and PLAYS NOTHING (no
  // AudioContext here). Returns `{ rung, bytes, key }`:
  //   • rung  — the active rung name, so the caller decides how to play: a blob rung → decode+play the
  //             bytes on its own clock; 'speechSynthesis' → the caller drives speakThis() (that rung
  //             plays itself, no bytes — it can't cross a bytes-only player); 'silent' → nothing.
  //   • bytes — a Blob/blob-like for a blob rung; null for silent / speechSynthesis / empty text.
  //   • key   — the exact cache key, handed back so the caller's own decoded-buffer cache can share
  //             this identity (Suono's `keyOf`), and so a warm/replay lines up bit-for-bit.
  // Uses this instance's shared byte cache + in-flight dedup with the same timeout discipline warm()
  // applies; playback is the caller's (Suono's) job.

  /**
   * Get ONE sentence's audio bytes, past the in-memory cache — the single body both
   * `synthOne` (playback) and the warm queue (prefetch) run. Those two used to carry
   * near-copies of this logic, which the file's own comments flagged; every improvement
   * below (the persistent tier, the retry, the measurement) had to land in both places
   * or silently apply to only half the traffic.
   *
   * Three tiers, in order:
   *   1. the ON-DEVICE store — a hit here is instant and free, and is the whole reason a
   *      rehearsed deck presents without touching the network the second time;
   *   2. one real attempt, bounded by the player's PATIENCE (SYNTH_WAIT_MS). That is not
   *      the request's lifetime: a request we stop waiting for keeps running to
   *      REQUEST_CEILING_MS and still caches — see startRequest for why;
   *   3. ONE retry, but only after a FAST failure (a 429/5xx that came back before the
   *      deadline). A request that TIMED OUT is not retried — the model is stuck or the
   *      link is bad, and a second full wait doubles a stall the listener is already
   *      hearing. This asymmetry is the point: retry what is likely transient, give up
   *      quickly on what is not.
   *
   * Three things end the wait: the request lands, the patience runs out, or the CALLER
   * aborts. Only the first two say anything about the link, and both are recorded.
   *
   * Never throws and never rejects — every failure path resolves `null`, which the
   * callers already treat as "skip this sentence".
   */
  /**
   * The live request for one sentence, shared by every caller and outliving all of them.
   *
   * This exists because "how long the player is willing to wait" and "how long the request
   * should run" are different questions, and conflating them broke audio outright. A request
   * the player has given up on is ALREADY PAID FOR — letting it finish and cache costs
   * nothing extra and makes a slow link self-healing (the sentence lands late, and the next
   * pass finds it warm). Canceling it instead throws away both the money and the audio.
   *
   * Keying dedup on the REQUEST rather than on a caller's wait is also what actually delivers
   * the property the review asked for: a second call for the same sentence JOINS this promise
   * instead of firing a duplicate at a paid backend. The previous version cleared its
   * in-flight entry when the *caller* gave up, so a timeout left the entry gone while the
   * request was still running — the exact duplicate it was meant to prevent.
   *
   * REQUEST_CEILING_MS is the one hard stop, so a genuinely hung request cannot live forever.
   */
  function startRequest(rung, { text, voice, speed, key, priority }) {
    const existing = liveRequests.get(key);
    if (existing) {
      // A PLAYBACK caller joining a request started by prefetch promotes it. The rung's
      // scheduler reads this object at dequeue time, so on a serial rung (kokoro) the
      // sentence the room is waiting for jumps the prefetch backlog instead of sitting
      // behind it. A no-op for a rung with no queue.
      // Belt and braces: with the per-key registry these are the SAME object, so this is
      // already true. It stays because it is the invariant the queue depends on, and a
      // future caller that hand-rolls a priority must not silently lose the promotion.
      if (priority && !priority.warm) existing.priority.warm = false;
      return existing;
    }
    const ctl = new AbortController();
    // The REQUEST's own age, not any caller's wait. A second caller that JOINS a request
    // already five seconds old must not record five milliseconds when it lands — that
    // poisoned the latency reservoir with the join, and `auto` lookahead is sized off its
    // p95 (red team, #1352). The entry, not the bare promise, is what callers hold.
    const entry = { startedAt: Date.now(), promise: null, priority: priority || priorityFor(key, false) };
    let ceiling;
    const p = Promise.race([
      // A cloud request goes through its model's scheduler (see `schedulers`), which retries a rate limit or a 5xx itself.
      // `ctl.signal` is this request's own: the ceiling below aborting it cancels the request only if no other caller
      // (an export joining the same sentence) is still waiting on it. On-device Kokoro keeps its serial queue.
      rung.name === 'kokoro'
        ? rung.synth({ text, voice, speed, signal: ctl.signal, priority: entry.priority })
        : schedulerFor(rung.name, modelIdFor(rung.name)).run(
            key,
            entry.priority.warm ? 'next' : 'now',
            (attempt) => rung.synth({ text, voice, speed, signal: attempt, priority: entry.priority }),
            { signal: ctl.signal },
          ),
      new Promise((res) => {
        ceiling = setTimeout(() => {
          ctl.abort(); // genuinely hung — stop paying for an answer that is never coming
          res(null);
        }, requestCeilingMs);
      }),
    ])
      .then((blob) => {
        if (!blob) return null;
        cacheSet(key, blob);
        tellSynthesized(rung.name, modelIdFor(rung.name), text);
        // Write through to the device, unawaited — a caller may be waiting to PLAY this.
        const persist = (b) => {
          if (!narrationCacheEnabled()) return Promise.resolve();
          return Promise.resolve(putClip(key, b)).catch(() => {
            /* a full or blocked store just means no persistence this time */
          });
        };
        // KEEP IT COMPRESSED (engineering/decisions/2026-11-17-narration-codec-bakeoff.md). A raw-audio voice (Gemini's PCM,
        // on-device Kokoro) answers WAV, 48 KB a second; `packForStore` turns it into Ogg Opus off the main thread. The WAV
        // plays now and is stored now, as before, so neither a reader nor a reload waits on the encode queue (one worker on
        // an iPhone). When the Opus copy lands it replaces the WAV in memory (only if the cache still holds this clip) and on
        // the device (only if the device still holds it: `replaceClip`, so a clear during the encode stays cleared). Null
        // or a throw keeps the WAV: a missing encoder costs bytes, never audio.
        const stored = persist(blob);
        if (packForStore) {
          Promise.resolve()
            .then(() => packForStore(blob))
            .then(
              async (packed) => {
                if (!packed) return;
                if (audioCache.get(key) === blob) cacheSet(key, packed);
                // After the WAV's own write, so the replace finds the row it is meant to replace.
                await stored;
                if (narrationCacheEnabled()) await replaceClip(key, packed);
              },
              () => {},
            )
            .catch(() => {});
        }
        return blob;
      })
      .catch(() => null)
      .finally(() => {
        clearTimeout(ceiling);
        if (liveRequests.get(key) === entry) liveRequests.delete(key);
        // The queued job is gone with the request (the ceiling abort sweeps it), so nothing
        // can be reordered any more — retire the shared priority so the next pass starts clean.
        releasePriority(key, entry.priority);
      });
    entry.promise = p;
    liveRequests.set(key, entry);
    return entry;
  }

  async function fetchClip(rung, { text, voice, speed, signal, key, priority }) {
    // Tier 1 — the persistent store. Guarded by the workspace pref, and skipped entirely
    // when this device has no IndexedDB (private mode), where getClip resolves null.
    if (narrationCacheEnabled()) {
      try {
        const stored = await getClip(key);
        if (stored) {
          cacheSet(key, stored); // promote into the in-memory tier so a replay skips even the IDB read
          return stored;
        }
      } catch {
        /* a cold or unavailable store is a miss, never an error */
      }
    }
    if (signal?.aborted) return null;
    const voiceKey = latencyKeyFor(rung.name, voice);
    // ONE WAIT. Retrying is the voice scheduler's job now (startRequest runs through it): it reads the status, honors
    // Retry-After and backs off, where this loop used to retry any failure once after a fixed 300 ms, a 400 included.
    for (let attempt = 0; attempt < 1; attempt++) {
      if (signal?.aborted) return null;
      // Race OUR PATIENCE against the shared request — not against the request's life. A
      // request we stop waiting for keeps running and still caches (startRequest), which is
      // what makes a slow link self-healing: the sentence lands late, and the next pass or
      // the warm-ahead finds it already there. Aborting it instead threw away audio we had
      // already paid for, and on a link slower than the deadline that meant nothing ever
      // reached the cache at all — the deck simply went silent.
      const request = startRequest(rung, { text, voice, speed, key, priority });
      let timer;
      const outcome = await Promise.race([
        request.promise.then((blob) => (blob ? { blob } : { failed: true })),
        new Promise((res) => {
          timer = setTimeout(() => res({ timedOut: true }), synthWaitMs);
        }),
        // The caller's abort ENDS OUR WAIT — it does not end the request. Without this the
        // race could only be settled by the deadline, so a barge-in, a slide change, or
        // closing Present still parked this call (and Suono's produce slot, and the
        // `liveProduce` counter that gates warm) for the full patience window (red team,
        // #1352). The request itself deliberately runs on and still caches.
        new Promise((res) => {
          if (signal?.aborted) res({ aborted: true });
          else signal?.addEventListener('abort', () => res({ aborted: true }), { once: true });
        }),
      ]).finally(() => clearTimeout(timer));

      // The CALLER walked away mid-wait (barge-in, slide change, Present closed). Not a
      // failure to retry — just stop waiting. The request itself continues and still caches.
      if (outcome.aborted || signal?.aborted) return null;

      if (outcome.blob) {
        // Measure REAL work only — a cache hit returns above, so this reservoir stays a
        // reading of the model/network rather than of our own hit rate. Measured from the
        // REQUEST's start, not this caller's: a joiner that arrives late would otherwise
        // record a fraction of the true latency and drag the p95 down.
        recordLatency(voiceKey, Date.now() - request.startedAt);
        return outcome.blob;
      }
      // Timed out: give up on THIS sentence so the run moves on, but leave the request
      // alive. Not retried — a second wait would only stack more silence on a link that is
      // already too slow, and the in-flight request will cache if it ever lands.
      //
      // RECORD IT ANYWAY, censored at the deadline. Dropping the sample entirely made the
      // reservoir a p95 of the successes-under-20s only — so the slower the link, the more
      // of its slow samples were discarded, and `resolveLookahead` handed the WORST links
      // the SHALLOWEST prefetch window. That is the exact inverse of the design, and it hid
      // itself: the reservoir looked healthy because everything in it was fast.
      if (outcome.timedOut) {
        recordLatency(voiceKey, Math.max(synthWaitMs, Date.now() - request.startedAt));
        return null;
      }
    }
    return null;
  }

  async function synthOne({ text, voice, speed, rung: pinnedRung, signal } = {}) {
    // A caller that pinned a rung at the start of a read gets that rung for the whole read —
    // see rungByName for why re-deciding per sentence changes the LANGUAGE mid-deck.
    // Studio (selection): a pinned rung that stopped being ready goes silent for the rest of the
    // read rather than switching to another voice; the next read resolves the selection again.
    const rung = (pinnedRung ? rungByName(pinnedRung) : null) ?? (selection && pinnedRung ? silentRung : pickRung());
    const effSpeed = speed ?? speedPref();
    // Mirror each rung's own `voice || getVoice()` fallback EXACTLY (|| not ??) — see speak()'s
    // effVoiceFor note for why a `??` mirror would freeze a stale-voice cache key.
    const effVoice = voice || voiceForRung(rung.name);
    const key = cacheKeyFor(rung.name, modelIdFor(rung.name), effVoice, effSpeed, text);
    if (!text || rung.name === 'silent' || rung.name === 'speechSynthesis') {
      return { rung: rung.name, bytes: null, key };
    }
    const cached = audioCache.get(key);
    if (cached) return { rung: rung.name, bytes: cached, key };
    // Join an in-flight request for this key — unless it belongs to an already-aborted call (the same
    // barge-in safety speak()'s synth() documents).
    const joined = inFlightSynths.get(key);
    if (joined && !joined.sig.aborted) {
      // PROMOTE what we join. `inFlightSynths` is a second dedup layer ABOVE startRequest's
      // own, so a playback caller that joins here never reaches the promotion there — and on
      // a serial rung that left the sentence the room is waiting for sitting in the prefetch
      // backlog. The priority object is created by the caller precisely so both layers
      // reference the SAME one.
      // Promote through the REGISTRY, not only through the entry we happened to find: the
      // two are the same object now, and going through the registry is what keeps that true
      // even when the outer entry is a leftover from a caller that already gave up (#1390).
      priorityFor(key, false);
      if (joined.priority) joined.priority.warm = false;
      return { rung: rung.name, bytes: await joined.promise, key };
    }
    const priority = priorityFor(key, false);
    // `effVoice`, NOT `voice` — the two are different reads of the same pref, taken at different
    // times. The key froze `effVoice` above; passing a bare `voice` (routinely undefined) lets the
    // rung re-read storage at request time, with an IndexedDB await and a retry backoff in between.
    // Measured: the wire carried `if_sara` while the key said `af_heart`, and the Italian bytes were
    // written to IndexedDB under the English key and replayed from cache on the next visit — a
    // wrong-language clip that survives a reload. `warm()` already passes its snapshot explicitly
    // (see its `voice: item.effVoice`); this is the same discipline on the playback path.
    const p = fetchClip(rung, { text, voice: effVoice, speed: effSpeed, signal, key, priority }).finally(() => {
      if (inFlightSynths.get(key)?.promise === p) inFlightSynths.delete(key);
    });
    inFlightSynths.set(key, { promise: p, sig: signal ?? new AbortController().signal, priority });
    return { rung: rung.name, bytes: await p, key };
  }

  /**
   * A clip this device ALREADY holds for `text` under the active voice, or null. Never synthesizes,
   * so it never bills: Present together serves a member's clip request from here, and a peer must not
   * be able to spend the presenter's key (live-uniform note §6 rule 7).
   */
  async function peekClip(text) {
    const rung = pickRung();
    if (!text || rung.name === 'silent' || rung.name === 'speechSynthesis') return null;
    const key = clipKey(text);
    const mem = audioCache.get(key);
    if (mem) return mem;
    if (narrationCacheEnabled()) {
      try {
        return (await getClip(key)) ?? null;
      } catch {
        /* a cold or blocked store is a miss */
      }
    }
    return null;
  }

  /** Whether the active voice is making this sentence's clip now, or has it in line: a miss in `peekClip` that will end. */
  function makingClip(text) {
    if (!text) return false;
    const key = clipKey(text);
    return liveRequests.has(key) || inFlightSynths.has(key) || warmQueue.some((q) => q.text === text && !q.signal?.aborted);
  }

  function speakViaSpeech(text, signal, lang) {
    return new Promise((resolve) => {
      if (typeof speechSynthesis === 'undefined') { resolve(); return; }
      const u = new SpeechSynthesisUtterance(text);
      // SET THE LANGUAGE. With no `lang`, the browser picks a voice by the document language
      // or the system default — so on a machine whose default voice is not English, an English
      // deck is read in that language, and the choice can differ between one utterance and the
      // next. This is the one rung where the platform gives us a real language control, so it
      // gets one. A deck that declares no language leaves it unset, as before.
      const sub = langSubtag(lang);
      if (sub) u.lang = sub;
      u.onend = resolve; u.onerror = resolve;
      if (signal) signal.addEventListener('abort', () => { try { speechSynthesis.cancel(); } catch {} resolve(); }, { once: true });
      try { speechSynthesis.speak(u); } catch { resolve(); }
    });
  }

  // Background prefetch: populate `audioCache` for `sentences` WITHOUT playing
  // anything — the counterpart to speak()'s in-playback concurrency scheduler,
  // but for the gap ACROSS a slide boundary rather than between sentences of
  // the same slide. speak()'s SYNTH_CONCURRENCY overlap only ever runs while
  // that slide is already playing; the FIRST sentence of the NEXT slide has
  // nothing overlapping it, so autoplay chaining (Present's onFinish → next
  // slide) always paid a full cold-start synth latency at every transition —
  // exactly the gap the within-slide fix didn't reach. A caller (Present, while
  // autoplaying) calls this with the upcoming slide's sentences as soon as the
  // CURRENT slide starts, so by the time onFinish chains to it, its audio is
  // already in `audioCache` (or in flight and about to land).
  //
  // Shares `audioCache` + `inFlightSynths` with speak()'s own `synth(t)` so the
  // two can never race into duplicate requests for the same key — whichever
  // fires first, the other joins it. Best-effort only: no lastError plumbing
  // (nobody is waiting on this), no waitIfPaused/onSentence/onState (nothing to
  // report to), and a synth failure here just leaves the cache unpopulated —
  // speak() will synth it for real, for keeps, when it actually gets there.
  //
  // KNOWN, ACCEPTED DUPLICATION (Munger-inversion finding): this pump()'s
  // cache-key/dedup/timeout body is a near-copy of speak()'s own synth(t)
  // scheduler above, deliberately NOT refactored into one shared helper —
  // extracting one would mean re-touching speak()'s already independently
  // red-teamed, adversarially-verified internals for a purely cosmetic DRY
  // win, which is a worse trade than the duplication itself. The real risk
  // this creates: if a future change adds a per-call `voice` override to
  // speak()'s `effVoiceFor` (today only `orVoice()`/`kokoroVoice()`), warm()'s
  // `effVoice` here won't automatically follow it, and nothing but code
  // review would catch the two cache-key derivations drifting apart. Flagged
  // for a follow-up extraction if/when that happens, not before.
  //
  // `signal` (optional) lets a caller stop THIS call from firing any FURTHER
  // requests once it goes away — e.g. Present's autoplay effect aborts its
  // signal on cleanup (autoplay turned off, the slide advanced again before
  // this warm finished, or Present closed), so an abandoned warm doesn't keep
  // working through the rest of the upcoming slide's sentences in the
  // background (independent-checker finding: unbounded here would be the
  // same real-cost mistake speak()'s own pause-gating fix addressed
  // elsewhere in this file). Deliberately does NOT forcibly cancel a request
  // already in flight when `signal` aborts — that request's `inFlightSynths`
  // entry may by then be JOINED by a different, still-live caller (another
  // warm() for the same text, or a real speak() that reaches this sentence
  // first); tearing down the shared promise out from under a joiner who never
  // asked to abort would hand them a false failure. WARM_CONCURRENCY already
  // bounds this to at most one such already-started, left-to-finish request
  // per abandoned warm() call — a small, capped cost, not a leak.
  // WARM_CONCURRENCY is a budget for THIS VOICE-MODEL INSTANCE, not per call —
  // `warmQueue`/`warmActive` live here (createVoiceModel's scope), shared by
  // every warm() invocation, because a caller can legitimately call warm()
  // MORE THAN ONCE while earlier calls are still draining: Present's autoplay
  // effect re-fires on every `clamped` change while autoplay is on, which
  // includes a presenter manually clicking Next/Prev a few times in a row,
  // not just autoplay's own advances. A per-call-local counter (the original
  // shape here) bounded nothing ACROSS those calls — each fired its own
  // request immediately regardless of how many earlier ones were still in
  // flight, so N rapid navigation steps meant N concurrent real, billed
  // requests with no cap at all (red-team finding, empirically reproduced:
  // 5 distinct-text warm() calls fired 5 concurrent real requests). Routing
  // every call through one shared queue + one shared active-count is what
  // actually delivers the "not a burst attack on the API" property the
  // per-call WARM_CONCURRENCY cap only ever claimed to.
  const warmQueue = []; // { rung, effVoice, effSpeed, text, signal }
  let warmActive = 0;
  function pumpWarmQueue() {
    while (warmActive < WARM_CONCURRENCY && warmQueue.length) {
      const item = warmQueue.shift();
      // This item's own caller walked away before its turn came up — skip it
      // rather than spend a slot on a prefetch nobody's waiting on anymore
      // (lazy version of the old per-call "stop firing further requests").
      if (item.signal?.aborted) continue;
      const cacheKey = cacheKeyFor(item.rung.name, modelIdFor(item.rung.name), item.effVoice, item.effSpeed, item.text);
      if (audioCache.has(cacheKey)) continue;
      const inflight = inFlightSynths.get(cacheKey);
      if (inflight && !inflight.sig.aborted) {
        // Already being fetched — but this caller still WANTS it, so re-arm the drop channel
        // on the shared priority before skipping (#1391). Without this a sentence named by
        // both the old and the new prefetch window keeps the OLD window's controller, and
        // navigating away from slide 3 drops the prefetch slide 4 just asked for.
        priorityFor(cacheKey, true, item.signal);
        continue;
      }
      warmActive++;
      const sig = new AbortController().signal; // this request's own lifetime — never the enqueuing caller's `signal` (see warm()'s own comment)
      // The SAME body playback runs (fetchClip): one persistent-store tier, one bounded
      // attempt, one retry on a fast failure, one latency sample. Prefetch and playback
      // used to carry near-copies of this, so an improvement to either silently applied
      // to only half the traffic — and a warm that skipped the on-device store would
      // re-buy audio the device already held.
      // The enqueuing caller's signal is the DROP channel — never the abort channel. `sig`
      // above stays a fresh, never-aborted controller precisely so an in-flight request
      // outlives its caller and still lands in the cache (the self-healing property).
      const priority = priorityFor(cacheKey, true, item.signal);
      const p = fetchClip(item.rung, { text: item.text, voice: item.effVoice, speed: item.effSpeed, signal: sig, key: cacheKey, priority }).finally(() => {
        if (inFlightSynths.get(cacheKey)?.promise === p) inFlightSynths.delete(cacheKey);
        warmActive--;
        pumpWarmQueue(); // a slot just freed — drain whatever's queued, from ANY caller
      });
      inFlightSynths.set(cacheKey, { promise: p, sig, priority });
    }
  }
  function warm(sentences, { signal } = {}) {
    const rung = pickRung();
    // Both BLOB rungs prefetch now. `speechSynthesis`/`silent` cannot — they produce no
    // blob to cache — so they are still excluded here.
    //
    // Kokoro used to be excluded too (an earlier Munger-inversion finding): its synthesis
    // is CPU/GPU-bound on ONE shared, effectively single-threaded resource (the same-origin
    // worker; onnxruntime-web's WASM backend has no multi-threading without cross-origin
    // isolation, which this static docs site doesn't have — see kokoro-worker.js), so a
    // warm pass would queue ahead of the sentence the room is waiting to hear. That
    // reasoning was right about the hazard and wrong about the remedy: it cost the rung
    // recommended for a LIVE ROOM the entire benefit of prefetch, and left the rail's
    // prefetch edge permanently unable to lead the playhead there.
    //
    // The hazard is now handled where it belongs — in the kokoro rung's own scheduler,
    // which runs one job at a time and lets playback jump the prefetch backlog (see
    // `enqueue`/`pump` there). Warming is safe because it can no longer delay playback by
    // more than the single sentence already in flight.
    if (rung.name !== 'openrouter-tts' && rung.name !== 'kokoro' && rung.name !== 'gemini-tts') return;
    if (!Array.isArray(sentences) || !sentences.length) return;
    const effSpeed = speedPref();
    // Mirrors speak()'s own effVoiceFor exactly (including the '' fallback for
    // anything that isn't openrouter-tts/kokoro) — the cache key this computes
    // must match what speak() looks up later bit-for-bit, or every warmed
    // entry is a silent cache miss.
    const effVoice = voiceForRung(rung.name);
    const todo = sentences.map((s) => String(s || '').trim()).filter(Boolean);
    for (const t of todo) warmQueue.push({ rung, effVoice, effSpeed, text: t, signal });
    pumpWarmQueue();
  }

  // stop/pause/resume now control ONLY the browser speechSynthesis rung (the one
  // rung that plays itself). Every other rung is a pure byte source — the CALLER
  // (Suono) owns that playback, so it starts/pauses/stops those clips itself; there
  // is no owned WebAudio context here to touch anymore. Read-aloud and /cadenza
  // still call these for the speechSynthesis rung. Never throw.
  function stop() {
    try { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); } catch {}
  }
  function pause() {
    try { if (typeof speechSynthesis !== 'undefined') speechSynthesis.pause(); } catch {}
  }
  function resume() {
    try { if (typeof speechSynthesis !== 'undefined') speechSynthesis.resume(); } catch {}
  }

  /**
   * The EXPLICIT-IDENTITY half of the module: resolve a rung/model/voice/speed the caller
   * NAMES, rather than the one the ladder and the stored prefs happen to pick.
   *
   * Playback and prefetch both want the active voice — that's `pickRung()` plus the prefs,
   * and it's right for them. Two callers do not. The Voice tab's "play sample" auditions a
   * model-picker row that is not selected yet, and the webpage export bakes the voice the
   * author chose IN THE EXPORT PANEL, which may not be their workspace default and must not
   * become it. Both need the same thing: an identity handed in, honored exactly, and never
   * written back to localStorage.
   *
   * `rung` is the TIER name ('openrouter' | 'kokoro'), matching what previewVoice took;
   * the CACHE key is built from the rung's real `.name` ('openrouter-tts' | 'kokoro') so a
   * sample, a rehearsed sentence and a baked one all share one entry when their identity
   * matches.
   */
  function resolveIdentity({ rung, voice: v, speed, model } = {}) {
    const r = rungForAlias(rung);
    if (!r) return null;
    const effSpeed = speed ?? speedPref();
    const effVoice = v || voiceForRung(r.name);
    const effModel = (rung !== 'kokoro' && model) || modelIdFor(r.name);
    return { r, effSpeed, effVoice, effModel };
  }

  /**
   * The cache key a sentence WOULD be stored under for an identity the caller names —
   * `clipKey`'s explicit twin, and the reason it exists rather than the caller assembling
   * one: the key is a content-complete JSON array (see `clipKey`), so anything rebuilt by
   * hand never matches and reads as "nothing cached" forever. Same builder, or no lookup.
   *
   * Returns '' for an unknown tier, which is the honest answer — there is no key.
   */
  function clipKeyFor({ rung, voice: v, speed, model, text } = {}) {
    const id = resolveIdentity({ rung, voice: v, speed, model });
    return id ? cacheKeyFor(id.r.name, id.effModel, id.effVoice, id.effSpeed, text) : '';
  }

  /**
   * Synthesize ONE sentence for an EXPLICIT rung/voice/model, bypassing the auto ladder, and
   * return its BYTES — the caller plays or stores them. Never rejects; never plays audio.
   * Returns `{ ok, bytes, key, error }`.
   *
   * ONE ATTEMPT, deliberately. A retry policy belongs to the caller, because the two callers
   * want opposite ones: an audition that fails should say so at once, while a 300-sentence
   * bake should back off and try again rather than fail the whole export on one 429. So this
   * reports the outcome and the caller decides — see `bakeNarration`'s backoff.
   */
  async function synthFor({ rung, voice: v, speed, model, text, signal, timeoutMs, lane } = {}) {
    // Defaulted in the BODY, not in the destructuring pattern: a default there makes
    // TypeScript infer this whole parameter from the `= {}` initializer widened by that one
    // key, so every OTHER property vanishes from the inferred type and each call site fails
    // to typecheck. (A .d.ts would also fix it; this file has none by design — it must stay
    // plain-Node-loadable.)
    const wait = Number.isFinite(timeoutMs) ? timeoutMs : 20000;
    const id = resolveIdentity({ rung, voice: v, speed, model });
    if (!id) return { ok: false, bytes: null, key: '', error: 'unknown voice' };
    const { r, effSpeed, effVoice, effModel } = id;
    if (!r.ready()) return { ok: false, bytes: null, key: '', error: rung === 'kokoro' ? 'voice not ready' : 'cloud voice not connected' };
    // The KEY the bytes will be banked under. `effVoice` — not the caller's raw `v` — and the
    // request below sends the SAME resolved value, which is the whole point: a clip must never
    // be stored under a key naming a voice it was not spoken in.
    //
    // It used to pass `voice: v` to the rung and key on `effVoice`, resolving the "no voice
    // given, use the stored pref" fallback TWICE — once here and once inside the rung's own
    // `voice || getVoice()`. The two agree today, so nothing is currently mis-keyed. They agree
    // by coincidence of two separate expressions, though, and this file has already paid for
    // exactly that shape once: the latency key was built by a writer and a reader that were
    // "obviously" the same and were not, so every lookup missed forever while looking healthy
    // (#1352). Resolving once and passing the result removes the second expression rather than
    // documenting it.
    //
    // What this does NOT fix, because a client cannot: the PROVIDER may substitute its own
    // default when it does not recognize the voice we ask for, and says nothing. Those bytes
    // are then cached under the voice we requested. Unfalsifiable from here — the response
    // carries no voice identity — so it is named rather than guarded against.
    const key = cacheKeyFor(r.name, effModel, effVoice, effSpeed, text);
    const cached = audioCache.get(key);
    if (cached) return { ok: true, bytes: cached, key };
    let timer;
    // ONE controller, and the caller's signal is CHAINED into it rather than replacing it.
    //
    // The first version did `const sig = signal ?? ctl.signal` — so whenever a caller passed a
    // signal (which the bake always does), the timeout fired `ctl.abort()` on a controller
    // nothing was listening to. The request was never canceled: it ran to completion and was
    // BILLED, while the bake had already given up and fired a second, independent billed
    // request for the same sentence. Three attempts could mean three charges for one clip.
    const ctl = new AbortController();
    // On-device Kokoro keeps its serial queue; a cloud model goes through its scheduler (see `schedulers`).
    const sched = r.name === 'kokoro' ? null : schedulerFor(r.name, effModel);
    const laneName = lane === 'now' ? 'now' : 'bulk';
    const relay = () => ctl.abort();
    if (signal) {
      if (signal.aborted) ctl.abort();
      else signal.addEventListener('abort', relay, { once: true });
    }
    const sig = ctl.signal;
    let graceTimer;
    const done = () => { clearTimeout(timer); clearTimeout(graceTimer); if (signal) signal.removeEventListener('abort', relay); };
    let timedOut = false;
    try {
      // THE TIMEOUT STOPS WAITING; IT DOES NOT STOP THE REQUEST.
      //
      // A TTS request is billed when it is ISSUED, on the input characters — canceling the read
      // does not refund it. So a sentence this call has given up on is ALREADY PAID FOR, and
      // letting it finish costs nothing beyond the socket while banking the audio. Aborting
      // instead threw away both the money and the clip: on a link where a sentence genuinely
      // takes longer than the ceiling, the bake paid three times per sentence (once per
      // attempt), banked nothing, and then refused the export.
      //
      // This is the same reasoning the live reader already applies to a sentence it has stopped
      // waiting for; the bake path was the one place that contradicted it.
      //
      // The retry picks the late clip up for free WHEN IT LANDS IN TIME: `audioCache.get(key)`
      // is checked at the top of every attempt, and `bakeNarration` backs off 600 ms before
      // attempt two, so a response arriving inside that window is a cache hit rather than a
      // second charge. Stated precisely, because the first version of this comment claimed more
      // than the code delivers: a response that lands LATER than the backoff does not prevent
      // attempt two from being issued, and `synthFor` has no in-flight join (unlike the live
      // reader's `synthOne`). Net cost is still no worse than aborting — those attempts were
      // billed either way — but the clip is banked now instead of thrown away, which is the
      // whole point. A real in-flight join belongs here and is a separate change.
      //
      // The CALLER's signal still aborts for real. A canceled export must stop spending, and it
      // does — `relay` fires `ctl.abort()` and the request dies with it. What is dropped here is
      // only OUR patience, never the caller's cancellation.
      // A CLOUD MODEL GOES THROUGH ITS SCHEDULER, on the export's lane (an audition someone is listening for runs on
      // `now`). It joins a request live playback or prefetch already has in flight for this sentence instead of paying for
      // a second, retries a 429 or a 5xx itself (answers no provider bills), and yields every free slot to the sentence a
      // room is listening to. `sig` is THIS call's: when it aborts (the export was canceled, or patience and grace ran
      // out) this call leaves, and the request is canceled only if no other caller is still waiting on it.
      //
      // Patience starts when an attempt does, so time queued behind playback is not mistaken for a slow voice. A call that
      // JOINS a request already in flight starts it at once: the other caller's attempt is already under way.
      let startPatience;
      const patienceStarts = new Promise((res) => { startPatience = res; });
      const synth = (attemptSignal) => {
        startPatience();
        return r.synth({ text, voice: effVoice, speed: effSpeed, model: rung !== 'kokoro' ? effModel : undefined, signal: attemptSignal });
      };
      if (sched?.has(key)) startPatience();
      const inflight = (sched ? sched.run(key, laneName, synth, { signal: sig }) : synth(sig))
        .then((b) => { if (b) { cacheSet(key, b); tellSynthesized(r.name, effModel, text); } return b; })
        .finally(done);
      // Swallow a late rejection so an abandoned request cannot surface as an unhandled
      // rejection after this function has already returned its answer.
      inflight.catch(() => {});
      const blob = await Promise.race([
        inflight,
        new Promise((res) => {
          patienceStarts.then(() => { timer = setTimeout(() => {
            timedOut = true;
            res(null);
            // ON-DEVICE, ABORT AT ONCE — there is no bill to salvage, and the thing being spent
            // is the ONLY inference slot. Kokoro runs one generation at a time, and the serial
            // queue drops a superseded job only when its signal aborts, so holding the abort for
            // the grace window keeps a dead sentence in the slot the RETRY needs: measured at 105
            // s of blockage instead of 45, with the abandoned job and its retry both eventually
            // running. The grace window's whole justification ("the audio is already paid for, so
            // finishing is free") is a claim about a cloud bill, and it is simply false here.
            if (rung === 'kokoro') ctl.abort();
            // CLOUD: a grace window, then a real abort. Letting an abandoned request finish is
            // what banks the audio we already paid for; letting it run FOREVER would leak the
            // socket and the abort listener on a host that never answers. So the request outlives
            // our patience by a bounded margin and no longer.
            else graceTimer = setTimeout(() => ctl.abort(), SYNTH_GRACE_MS);
          }, wait); });
        }),
      ]);
      // The timeout's CAUSE differs by rung, so its advice does too. The on-device voice makes no
      // request, and "check your connection" sent a keyless author to debug a network that was
      // never involved; what runs out is this device's time per sentence. Measured on a software
      // WebGPU adapter: 204–266 s per sentence, where the WASM path took 4–6 s.
      const slow = rung === 'kokoro' ? 'the on-device voice is too slow on this device' : 'check your connection';
      if (!blob?.size) return { ok: false, bytes: null, key, error: timedOut ? `timed out waiting for audio (${Math.round(wait / 1000)}s) — ${slow}` : 'no audio returned (empty response)' };
      return { ok: true, bytes: blob, key };
    } catch (e) { return { ok: false, bytes: null, key, error: (e?.message) || String(e || 'synth failed') }; }
  }

  // The fixed-sample audition, in terms of the general form above — so the Voice tab's
  // preview and the export's bake resolve their identity and their cache key through ONE
  // function. They used to differ only in the text, and a divergence there is invisible
  // until a preview and the sentence it previews stop sharing a cache entry.
  function synthSample({ rung, voice: v, speed, model, signal } = {}) {
    return synthFor({ rung, voice: v, speed, model, signal, text: PREVIEW_TEXT, lane: 'now' });
  }

  return {
    // synthOne — the byte SOURCE for an external player (Studio's Suono sequence). See its definition.
    synthOne,
    // synthSample — the byte SOURCE for the Voice-tab "play sample" audition (explicit rung/voice/model,
    // bypassing the ladder); the caller (Suono) plays the returned bytes. See its definition.
    synthSample,
    // synthFor / clipKeyFor — the same explicit-identity pair for ARBITRARY text: what the webpage
    // export bakes with, so the voice chosen in the export panel is honored without becoming the
    // workspace default. See their definitions.
    synthFor,
    clipKeyFor,
    // Speak ONE sentence via the browser speechSynthesis rung (which plays itself, no bytes) — the
    // parallel path a bytes-only external player uses when pickRung() lands on 'speechSynthesis'.
    speakThis: speakViaSpeech,
    // stop/pause/resume control ONLY the speechSynthesis rung now — every other rung's playback is
    // the caller's (Suono's). See their definitions.
    stop,
    pause,
    resume,
    warm,
    latencyKey,
    clipKey,
    peekClip,
    makingClip,
    rung() { return pickRung().name },
    kokoroSupported,
    availability() {
      return {
        rung: pickRung().name,
        readiness: selection ? (() => { const r = resolveVoice(); return { progress: r.state === 'warming' && r.sel.provider === 'kokoro' ? kokoroPct / 100 : null, state: r.state, reason: r.reason ?? null, source: r.sel.source, provider: r.sel.provider, model: r.sel.provider === 'kokoro' ? 'kokoro' : modelIdFor(r.rung.name), voice: voiceForRung(r.rung.name) }; })() : null,
        openRouterReady: openrouter.ready(),
        geminiReady: !!cloudRungs.gemini?.ready(),
        kokoroReady: kokoro.ready(),
        kokoroCached: kokoroCachedFlag, // on disk (may not be loaded into memory yet)
        kokoroSupported: kokoroSupported(), // on-device is desktop-only
        webgpu: detectWebGPU(),
        speechAllowed: allowSpeech(),
      };
    },
    // Summon the in-browser Kokoro model (the deliberate ~80 MB download). Mirrors
    // mastro-model's summon()/loadUniversal(). Surfaces progress; never throws
    // into the caller's flow beyond an explicit reject the UI can show.
    async loadKokoro(onProgress, signal) { return loadKokoroOnce(onProgress, signal); },
    // Start the desktop default's download in the background, if it applies and has not
    // started. Called when a read BEGINS, never from a passive status read, so opening a
    // panel downloads nothing. Until it lands, pickRung keeps using the cloud voice (or the
    // captions-only floor with no key); the next read after it lands uses the local voice.
    // Never throws; resolves true when the local voice is (now) ready.
    summonDefaultVoice() {
      if (selection) return this.prepareSelectedVoice();
      if (injected || backgroundLoadOff || !preferOnDevice() || kokoro.ready()) return Promise.resolve(kokoro.ready());
      return loadKokoroOnce(undefined, undefined, { background: true }).catch(() => false);
    },
    // Studio: make the SELECTED voice ready before a read pins it — open its key, or load the
    // selected on-device model (off the main thread). A read awaits this, so the voice it speaks
    // is the selection, never whatever happened to be ready first. Resolves true when ready.
    async prepareSelectedVoice() {
      if (injected || !selection) return true;
      const s = selection.read();
      // Nothing chosen yet, which is how every phone starts (a touch device cannot run Kokoro, so nothing migrates it
      // in): nothing to make ready, and the key store throws on a provider it does not know (`''` is one). The read
      // waits on this before it starts the read-along with the Voice on, so a throw here left Present on its first cue
      // (read-aloud.ts; with the Voice off the read starts first, and the throw escaped uncaught).
      if (!s.provider) return false;
      if (s.provider === 'kokoro') {
        if (!kokoroSupported()) return false;
        if (kokoro.ready()) return true;
        return loadKokoroOnce(undefined, undefined, { background: true }).then(() => true, () => false);
      }
      if (selection.keyState(s.provider) === 'opening') await Promise.resolve(selection.openKey?.(s.provider)).catch(() => {});
      if (s.provider === 'gemini' && !s.model) await listGemini().catch(() => null);
      return resolveVoice().state === 'ready';
    },
    preferOnDevice,
    explicitOrModel,
    // Re-probe the on-disk cache (after Settings "Remove models", say).
    probeKokoroCache,
    // Prefs.
    // Every pref setter emits `db-voice-changed` so EVERY subscribed surface re-reads —
    // the TTS settings panel, the Present voice indicator, a second open Workspace. Only
    // setRungPref did before, so changing the MODEL/voice/speed wrote to storage but
    // broadcast nothing, and other surfaces kept showing the stale pick until remount.
    // With a selection every setter IS a selection (it makes that voice active at once) and the
    // store announces it; without one they write the legacy prefs.
    rungPref,
    setRungPref(name) {
      if (selection) { if (name === 'openrouter' || name === 'kokoro') selection.select({ provider: name }); return; }
      writeLS(K.RUNG, name || null); emitChange();
    },
    orVoice, setOrVoice(v) { if (selection) selection.select({ provider: 'openrouter', voice: v || '' }); else { writeLS(K.OR_VOICE, v || null); emitChange(); } },
    // The Gemini voice model and voice as they will speak (the curated default fills a blank pick).
    geminiModel, geminiVoice,
    orModel, setOrModel(m) { if (selection) selection.select({ provider: 'openrouter', model: m || '' }); else { writeLS(K.OR_TTS_MODEL, m || null); emitChange(); } },
    kokoroVoice, setKokoroVoice(v) { if (selection) selection.select({ provider: 'kokoro', voice: v || '' }); else { writeLS(K.KOKORO_VOICE, v || null); emitChange(); } },
    /** The voice / model a rung speaks in, by rung name (cache keys, labels). */
    voiceForRung,
    modelForRung: modelIdFor,
    /** Studio: select a voice outright (provider + optional model/voice). */
    selectVoice(pick) { selection?.select(pick); },
    speedPref, setSpeed(n) { const v = Number(n); writeLS(K.SPEED, Number.isFinite(v) && v > 0 && v !== 1 ? String(v) : null); emitChange(); },
    webgpu: detectWebGPU(),
    // Test hooks (exercise the ladder + sequencing without real audio/models).
    __setRung(b) { injected = b; },
    /** TEST SEAM — swap ONLY Kokoro's inference call, keeping the real rung, its real serial
     *  queue, and the model's two dedup layers in the path. Unlike `__setRung` (which replaces
     *  the rung wholesale and takes the scheduler out with it), a test using this exercises the
     *  actual code that carries prioritization. Pair with a `rung: 'kokoro'` setting. */
    __setKokoroInference(fn) { kokoro.__setInference(fn); },
  };
}

// Announce a voice-tier change so live surfaces re-evaluate what they offer
// (mirrors mastro-model's db-model-changed event).
function emitChange() {
  if (!hasWindow) return;
  try { window.dispatchEvent(new Event('db-voice-changed')); } catch {}
}

// A scripted rung for tests + previews — records what it was asked to synth and
// returns tiny canned WAV blobs, so the full split→prefetch→play flow is
// exercised with no real model or audio device.
export function MockRung({ name = 'mock' } = {}) {
  const calls = [];
  return {
    name,
    ready() { return true; },
    calls,
    async synth({ text }) { calls.push(text); return wavBlob(new Float32Array(8), 24000); },
  };
}
