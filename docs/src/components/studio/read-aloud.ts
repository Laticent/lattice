import * as React from 'react';
import { type Active, buildTrack, type CaptionTrack, interCueGapMs, makeReader, type Reader, rateScale } from '@/lib/cadenza';
import { modelDisplayName, voiceDisplayName } from '@/lib/model-name';
import { normalizeStoredVoice, readVoiceSelection, selectVoice } from '@/lib/model-selection.js';
import { loadOpenRouterKey, loadProviderKey, noteProviderStatus, providerKeyState, readOpenRouterKey, readProviderKey } from '@/lib/openrouter-key.js';
import type { Bytes, Sequence, Stage } from '@/lib/suono';
import { createStage } from '@/lib/suono';
import { narrationBitrate, narrationCacheEnabled } from '@/playground/narration-prefs.js';
import { readyKeys } from '@/playground/narration-store.js';
import { loadCalibration, recordObservation, voiceKeyOf } from '@/playground/readaloud-calibration';
import { speechOnsetMs } from '../../../../lib/core/speech-pcm.mjs';
import { cachedSampleUrl, type GeminiVoiceRecord, KOKORO_MODEL_ID, resolveVoice, speedSupported, voicesForModel } from './tts-voice-catalog';

// slideToSpeech is the shared base narration flattener — one source of truth in
// lib/core/slide-speech.js (HARD RULE #1), bundled to the browser via
// read-along-core (#902 Gap 1). Re-exported here so this module's long-standing
// `import { slideToSpeech } from './read-aloud'` consumers keep working while the
// LOGIC lives once, in the same kernel the CLI/export narrates from.
export { slideToSpeech } from '@/playground/read-along-core.generated.js';

// Studio read-aloud — the REAL synchronized read-along, WORD by word.
//
// Same engine as the /cadenza demo (the reference implementation):
//   buildTrack(text)  → a word-timed CaptionTrack (each word: a display + spoken form)
//   makeReader(track) → a pure clock→word cursor (emits the active {cueIndex, wordIndex})
//   a requestAnimationFrame loop ticks the reader against a clock:
//     • 'audio' — a quality voice (OpenRouter / Kokoro) is speaking: ride its OWN WebAudio
//       clock (audioTimeMs − outputLatency), and each sentence's MEASURED onset re-anchors
//       that cue's words via reader.align() — so the highlight tracks the real voice.
//     • 'silent' — no blob clock (browser voice / no key): a plain wall-clock estimate off
//       Cadenza's built-in word timings, so the read-along always runs.
//   The loop's FIRST tick is deferred until the mode above is actually decided (see
//   play()) — starting it eagerly in 'silent' mode raced the highlight ahead of a
//   clocked voice that hadn't resolved yet, then snapped it back to word 0 once it
//   did; see engineering/decisions/2026-07-09-cadenza-narration-quality.md.
//
// Spoken audio rides the production voice ladder (voice-model.js); we never use raw
// speechSynthesis (the per-device lottery banned in production; see
// engineering/decisions/2026-06-14-read-aloud-kokoro.md). This replaced an older
// sentence-block estimate that ignored the audio entirely (drifted + coarse).


// How far (ms) to bias the word-highlight AHEAD of the heard voice — a lagging highlight is
// the more noticeable sync error (asymmetric lip-sync tolerance; see the pace-model doc §5).
export const SYNC_LEAD_MS = 40;

/**
 * How far (ms) the GUIDE's sentence runs ahead of the reader's. The focus is a crossfade, and on a
 * phone the render between the clock and the class swap costs frames, so a focus that starts on the
 * sentence's first word finishes after it: heard as "slightly behind" on an iPhone (owner,
 * 2026-09-28). Starting the next sentence's focus this much early lands it as the word is heard; a
 * visual that leads its audio reads as in sync, one that trails reads as late (the same asymmetry
 * as SYNC_LEAD_MS). Only the Guide leads: the caption and the read-along keep the reader's clock.
 */
export const GUIDE_LEAD_MS = 120;

/**
 * THE LEAD CALIBRATES ITSELF to the device it plays on (owner, 2026-09-28). A fixed lead is right for
 * one machine: what delays the focus is not the chip's speed but how long THIS page takes, at THIS
 * moment, to get from the clock's tick to a painted frame (the React render, the class swap, the
 * frame), which a CPU benchmark cannot see. So Present reports, per sentence, when its focus reached
 * a frame (`reportGuidePaint`), and the lead becomes the recent median of that delay plus
 * GUIDE_SETTLE_MS, the part of the ease-out fade-in before the focus reads as on. A fast desktop
 * lands near GUIDE_LEAD_MS; a busy phone gets more. A median and a cap, so one bad frame cannot
 * run the focus a whole word ahead. Audio latency the browser does not report (Bluetooth) stays
 * outside it: nothing in the page can measure it.
 */
export const GUIDE_SETTLE_MS = 70;
export const GUIDE_LEAD_MAX_MS = 300;
/** How many recent sentences the median is taken over. */
export const GUIDE_LAG_WINDOW = 8;
/** How many samples before the measured lead replaces GUIDE_LEAD_MS. */
export const GUIDE_MIN_SAMPLES = 3;

/**
 * The cue the Guide is on: the reader's `active` cue, or a later one whose start is within `leadMs`
 * of the reader's clock; -1 while the reader shows nothing. `held` is the Guide's cue a frame ago.
 *
 * NEVER BACK A SENTENCE IN PLAY. The lead is taken against the next cue's ESTIMATED start; when its
 * clip's real onset lands later (`reader.align`), the estimate moves back and the Guide would step
 * k+1 → k → k+1, retargeting the focus twice (checker, 2026-09-29). So the Guide holds its cue while
 * the reader is on it or the one before it; a real jump back (a seek) leaves the reader two or more
 * cues behind, and the Guide follows it.
 */
export function guideCueFor(active: number, held: number, cues: readonly { start: number }[], elapsedMs: number, leadMs: number): number {
	if (active < 0) return -1;
	let lead = active;
	while (lead + 1 < cues.length && (cues[lead + 1]?.start ?? Infinity) <= elapsedMs + leadMs) lead++;
	return held > lead && active >= held - 1 && held < cues.length ? held : lead;
}

/** The Guide's lead for these measured delays (ms from the Guide's tick to its painted frame). */
export function guideLeadFor(lags: readonly number[]): number {
	// Three samples before the default gives way: a session's first beat is its coldest (the JIT, the
	// fonts, the first plan), and one slow frame must not set the lead outright (checker, 2026-09-29).
	if (lags.length < GUIDE_MIN_SAMPLES) return GUIDE_LEAD_MS;
	const sorted = [...lags].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	const median = sorted.length % 2 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
	// Never under GUIDE_SETTLE_MS (a delay is never negative); capped above.
	return Math.min(GUIDE_LEAD_MAX_MS, Math.round(median + GUIDE_SETTLE_MS));
}

/**
 * One captured audio-timing event, for the on-device read-aloud diagnostics
 * (gated behind `?readaloud-debug=1` in Present). Purely observational — the
 * regression this exists to pin ("skips words / races") can only be verified on
 * a real iOS device, so we surface the numbers the desync would show up in.
 */
export type ReadAloudDebugEvent = {
	/** 'read' — a fresh play() started (a slide boundary in an autoplay trace);
	 *  'attempt' — voice reached this sentence; 'timing' — its measured onset landed. */
	kind: 'read' | 'attempt' | 'timing';
	/** The sentence index the VOICE reports (its position in the filtered spoken array). */
	index: number;
	/** 'read' events only: the slide label + its spoken/cue counts, delimiting a slide in the trace. */
	label?: string;
	spokenCount?: number;
	cueCount?: number;
	/** 'read' events only: the model/voice that synthesized this slide (`model · voice`) — so a
	 *  multi-model trace self-labels which voice produced each slide's behavior. */
	voice?: string;
	/** Measured audio onset (ms, WebAudio clock) — 'timing' events only. */
	onsetMs?: number;
	/** Onset relative to sentence-0's onset (the reader's time origin) — 'timing' events only. */
	relOnsetMs?: number;
	/** Measured clip duration (ms) — 'timing' events only. */
	durationMs?: number;
	/** AudioContext state at capture ('none' | 'suspended' | 'running'). */
	ctxState: string;
	/** Wall-clock ms since play() started, for spotting stalls between events. */
	sincePlayMs: number;
};

/** A live snapshot of the reader clock vs the audio clock, refreshed each frame in debug mode. */
export type ReadAloudDebugLive = {
	mode: 'silent' | 'audio';
	rung: string | null;
	/** The active model/voice (`model · voice`) this read is synthesizing through. */
	voice: string;
	ctxState: string;
	/** The reader clock (ms) driving the highlight this frame. */
	elapsedMs: number;
	/** Raw WebAudio clock (ms), before subtracting the base + latency. */
	audioClockMs: number;
	/** Active highlight position this frame. */
	activeCue: number;
	activeWord: number;
	/** #spoken sentences handed to the voice vs #cues in the track — a mismatch is the desync tell. */
	spokenCount: number;
	cueCount: number;
	/** The last cue index whose measured audio onset landed (−1 before any). */
	lastTimedCue: number;
	/** How many cues the highlight is AHEAD of the last-spoken sentence — the rush, quantified. */
	aheadCues: number;
	/** Peak `aheadCues` seen this read — the worst the highlight raced past the voice. */
	peakAhead: number;
	/** The active voice's calibration key (per-voice pace fit), '' before a clocked voice resolves. */
	calVoiceKey: string;
	/** Fitted per-voice rate scalar `k` (1.0 until enough clean samples) — see calibrate.ts. */
	calK: number;
	/** Clean calibration samples observed for this voice so far. */
	calN: number;
};

export type ReadAloudState = {
	/** Read-along active (the play button is in its playing state). */
	playing: boolean;
	/** The word-timed track for the current slide — the teleprompter renders its cues/words. */
	track: CaptionTrack;
	/** The word being spoken NOW ({cueIndex, wordIndex}), or null when idle / in a gap. */
	active: Active | null;
	/** The cue the Guide is on: `active`'s, or the next once it is the Guide's lead away; -1 with nothing active. */
	guideCue: number;
	/** The Guide's focus for `cue` reached a frame at `paintedAt` (performance.now): one sample of this
	 *  device's delay, which the lead calibrates on (`guideLeadFor`). */
	reportGuidePaint: (cue: number, paintedAt: number) => void;
	/** Read progress 0..1 (elapsed / duration), for the transport bar. */
	progress: number;
	/** The active voice rung — 'silent' (captions only) | 'openrouter-tts' | 'kokoro' | … */
	rung: string | null;
	/** The clocked voice wants to speak but has no audio yet — a synth/decode stall.
	 *
	 *  The EFFECT of this is the hold: while it is true the tick freezes the caption highlight
	 *  and the rail's progress edge instead of riding the WebAudio clock over silence, so the
	 *  prefetch edge visibly runs on alone. Nothing renders the flag directly, deliberately —
	 *  the 2026-08-04 amendment reverted a "Catching up…" label because a control that renames
	 *  itself mid-delivery reads, to a screen reader, as becoming a different control. Exposed
	 *  for diagnostics and for a consumer that has no rail of its own. */
	buffering: boolean;
	/** Captured audio-timing events this read (debug mode only; empty otherwise). */
	debugEvents: ReadAloudDebugEvent[];
	/** Live clock snapshot (debug mode only; null otherwise). */
	debugLive: ReadAloudDebugLive | null;
	play: () => void;
	pause: () => void;
	/** Stopped partway by `pause`: the next `play` goes on from there. */
	paused: () => boolean;
	/** Call inside a tap whose Play will start later: unlocks sound and starts getting the voice ready. */
	prime: () => void;
	toggle: () => void;
	stop: () => void;
};

// Lazily-created shared voice model (the ~80 MB Kokoro worker + prefs are heavy;
// build it once, only when the user first plays). Dynamic-imported so the engine
// bundle stays out of the initial island and SSR never touches window.
type VoiceModel = {
	/** Synthesize ONE sentence to audio BYTES (no playback) — the byte SOURCE the Studio read-aloud's
	 *  Suono sequence produces from. `rung` tells the caller how to play (a blob rung → decode+play the
	 *  bytes on Suono's own clock); `key` is the exact cache identity, so a warm/replay lines up. */
	// `voice` / `speed` / `rung` are the caller's PINNED identity for a whole read. Omit them and
	// synthOne re-resolves each one per sentence, which is how a deck came to be read in English and
	// then in Italian (see startClocked's effVoice note). A pinned rung that is no longer ready falls
	// back to the ladder rather than going silent.
	synthOne: (o: { text: string; voice?: string; speed?: number; rung?: string; signal?: AbortSignal }) => Promise<{ rung: string; bytes: Bytes | null; key: string } | null>;
	/** Speak one string via the browser speechSynthesis rung (it plays ITSELF — no bytes to cross a
	 *  bytes-only player). The parallel path used when the active rung is 'speechSynthesis' (dev-only
	 *  here — Studio never passes allowBrowserVoice). */
	speakThis: (text: string, signal?: AbortSignal, lang?: string) => void;
	stop: () => void;
	pause: () => void;
	resume: () => void;
	/** The key measured synth latencies are stored under for the ACTIVE rung
	 *  (`rung | modelId | voice`) — ask for it rather than assembling one, or a reader and
	 *  the recorder drift into never matching. */
	latencyKey: () => string;
	/** The exact cache key a sentence is stored under for the ACTIVE rung/voice/speed. Ask
	 *  for it — the key is a JSON array, so any hand-built equivalent silently never matches. */
	clipKey: (text: string) => string;
	/** Background-prefetch these spoken sentences into the shared audio cache — no playback, best-effort. `signal` stops any FURTHER requests once aborted (already-started ones finish; see voice-model.js). */
	warm: (sentences: string[], opts?: { signal?: AbortSignal }) => void;
	rung: () => string;
	/** A clip this device already holds for the sentence under the active voice, or null. Never synthesizes. */
	peekClip?: (text: string) => Promise<Bytes | null>;
	makingClip?: (text: string) => boolean;
	// The config surface the Workspace TTS settings panel drives (below) — same
	// instance as playback, so a pick there takes effect immediately.
	availability: () => VoiceAvailability;
	orVoice: () => string;
	setOrVoice: (v: string) => void;
	orModel: () => string;
	geminiModel?: () => string;
	geminiVoice?: () => string;
	setOrModel: (m: string) => void;
	kokoroVoice: () => string;
	setKokoroVoice: (v: string) => void;
	speedPref: () => number;
	setSpeed: (n: number) => void;
	kokoroSupported: () => boolean;
	probeKokoroCache: () => Promise<boolean>;
	loadKokoro: (onProgress?: (p: VoiceLoadProgress) => void, signal?: AbortSignal) => Promise<boolean>;
	/** Make the SELECTED voice ready (open its key, load the selected on-device model) before a read
	 *  pins it, so the read speaks the selection. Resolves true when ready. Never rejects. */
	prepareSelectedVoice?: () => Promise<boolean>;
	/** The voice / model a rung speaks in, by rung name — the same rule the cache keys use. */
	voiceForRung?: (rungName: string) => string;
	modelForRung?: (rungName: string) => string;
	/** Select a voice outright; active at once. */
	selectVoice?: (pick: { provider: string; model?: string; voice?: string }) => void;
	/** Synthesize the fixed sample sentence for an EXPLICIT rung/voice/model (bypassing the auto ladder)
	 *  and return its BYTES — the caller plays them on the Suono stage (voice-model owns no playback).
	 *  Never rejects; `{ ok:false, error }` on an unready rung / synth failure. */
	synthSample: (o: { rung: VoiceTier; voice?: string; model?: string; speed?: number; signal?: AbortSignal }) => Promise<{ ok: boolean; bytes: Bytes | null; key: string; error?: string }>;
	/** `synthSample`'s general form — ARBITRARY text in an EXPLICIT rung/voice/model, one attempt, no
	 *  playback and no write-back to the prefs. What the webpage export bakes through. */
	synthFor: (o: { rung: VoiceTier; text: string; voice?: string; model?: string; speed?: number; signal?: AbortSignal; timeoutMs?: number }) => Promise<{ ok: boolean; bytes: Bytes | null; key: string; error?: string }>;
	/** `clipKey`'s explicit-identity twin: the key a sentence WOULD live under for a named
	 *  rung/model/voice/speed, from the same builder. */
	clipKeyFor: (o: { rung: VoiceTier; text: string; voice?: string; model?: string; speed?: number }) => string;
};

export type VoiceAvailability = {
	rung: string;
	openRouterReady: boolean;
	kokoroReady: boolean;
	kokoroCached: boolean;
	kokoroSupported: boolean;
	webgpu: boolean;
	speechAllowed: boolean;
	/** A Gemini key is open (the direct Gemini voice can speak). */
	geminiReady?: boolean;
	/** The Studio's voice SELECTION and whether it can speak now (lib/model-selection.js). Null outside the Studio. */
	readiness?: VoiceReadiness | null;
};

/** The voice selection's readiness. It never names a substitute. */
export type VoiceReadiness = {
	state: 'ready' | 'warming' | 'needs-key' | 'unavailable' | 'unset' | 'retired';
	/** Why it is unavailable: `model-gone` = the provider no longer serves the selected model. */
	reason?: 'model-gone' | null;
	source: 'cloud' | 'device';
	provider: string;
	model: string;
	voice: string;
	/** While an on-device voice loads: 0–1. */
	progress?: number | null;
};

export type VoiceLoadProgress = { progress: number; text?: string; status?: string };
export type OrVoiceModel = { id: string; name: string; promptPerM: number | null; completionPerM: number | null; voices: string[] };
let voicePromise: Promise<VoiceModel | null> | null = null;
/** The rungs that synthesize bytes with measured onsets (a clocked voice). */
const CLOCKED_RUNGS = new Set(['openrouter-tts', 'gemini-tts', 'kokoro']);
/** How long a read waits for the selected voice to be ready before reading the slide on captions alone. */
export const PREPARE_WAIT_MS = 2500;
/** The longest a sentence waits for the presenter's clip, counted from when it was asked for, ahead of its turn. The live
 *  session ends every wait itself, one sentence after another, so this is only the backstop. */
const ROOM_CLIP_WAIT_MS = 300_000;
/** Voices whose preparation outlasted PREPARE_WAIT_MS and is still pending. A later slide skips the wait for them,
 *  instead of freezing its first word for another 2.5 s each time (#3333's maker-checker, F3). Keyed by the voice
 *  object, so a fresh voice (and every test's stub) starts clean; an entry is dropped when preparation settles. */
const stalledVoices = new WeakSet<object>();
/** The tier alias a voice selection names for the explicit-identity calls. */
export type VoiceTier = 'openrouter' | 'gemini' | 'kokoro';

/** Where a member's Present gets its audio while it follows a presentation with narration. */
export type RoomClipSource = (spoken: string, signal?: AbortSignal) => Promise<Bytes | null>;
let roomClips: RoomClipSource | null = null;
/** Which presentation the source belongs to: it is in the decoded-clip cache key, so audio from one run is
 *  never replayed in another (the stage's cache outlives a presentation). */
let roomRun = 0;
/** While set, every read on this page takes its sentences' audio from the room instead of a voice engine:
 *  no synthesis, no warm-ahead, no key use (live-uniform note §6 rule 7). `null` puts the member's own voice back. */
export function setRoomClipSource(src: RoomClipSource | null): void {
	if (src) roomRun++;
	roomClips = src;
}
/** The voice a read sees while `roomClips` is set: the real model's config surface, with every route to
 *  a synthesizer replaced. It reports the rung 'room', which `startClocked` plays like any clocked voice. */
function roomVoice(real: VoiceModel | null, src: RoomClipSource): VoiceModel {
	const none = () => {};
	const room: Partial<VoiceModel> = {
		rung: () => 'room',
		synthOne: async ({ text, signal }) => ({ rung: 'room', bytes: await src(text, signal), key: `room|${text}` }),
		clipKey: (text) => `room|${text}`,
		latencyKey: () => 'room',
		warm: none,
		peekClip: undefined,
		makingClip: undefined,
		prepareSelectedVoice: undefined,
		selectVoice: undefined,
		speakThis: none,
		stop: none,
		pause: none,
		resume: none,
	};
	return Object.assign(Object.create(real ?? null), room) as VoiceModel;
}
function getVoice(): Promise<VoiceModel | null> {
	const src = roomClips;
	return src ? getRealVoice().then((real) => roomVoice(real, src)) : getRealVoice();
}
function getRealVoice(): Promise<VoiceModel | null> {
	if (!voicePromise) {
		voicePromise = import('@/playground/voice-model.js')
			.then((m) =>
				m.createVoiceModel({
					// Studio-scoped voice prefs — a separate namespace from the Drawing
					// Board's (2026-07-09-studio-cloud-ondevice-config-split.md), so a
					// voice/speed pick in one surface never silently changes the other.
					keyPrefix: 'studio',
					getOpenRouterKey: readOpenRouterKey,
					// Keep raw-audio narration (Gemini PCM, on-device Kokoro) as Ogg Opus, encoded in workers at the workspace's
					// narration bitrate (engineering/decisions/2026-11-17-narration-codec-bakeoff.md). Loaded on first use, off
					// the boot path.
					packForStore: (blob: { type?: string; arrayBuffer(): Promise<ArrayBuffer> }) => import('@/playground/opus-encode-pool.js').then((p) => p.packForStore(blob, narrationBitrate())),
					// The voice is the author's stored selection, resolved and never laddered
					// (engineering/decisions/2026-11-07-studio-model-spine.md). Independent of chat.
					selection: {
						read: readVoiceSelection,
						select: selectVoice,
						keyState: providerKeyState,
						readKey: (p: string) => (p === 'openrouter' ? readOpenRouterKey() : readProviderKey(p)),
						noteStatus: noteProviderStatus,
						openKey: (p: string) => (p === 'openrouter' ? loadOpenRouterKey() : loadProviderKey(p)),
						// Loaded on use: healing and the out-of-credit mark are off the boot path (route budget).
						heal: (h: { provider: string; from: string; to: string }) => import('@/lib/model-retired.js').then((m) => m.healSelections(h)),
					},
					// A provider retired (or stopped serving) the selected voice model: read-aloud
					// goes silent and the author is told once, with where to choose another.
					onModelGone: ({ provider, model }: { provider: string; model: string }) =>
						voiceNotice(`${voiceProviderName(provider)} retired your voice model, so read-aloud is off.`, modelDisplayName({ id: model, provider })),
					// Out of credit or quota: the key and model are fine, so nothing is switched off; this
					// read is silent and the author is told once where to fix it.
					// A cloud clip was made: book its estimated cost as voice spend on its route.
					onSynthesized: ({ route, model, chars }: { route: string; model: string; chars: number }) => {
						// Loaded on the first paid clip, off the boot path (route budget).
						import('./voice-spend').then((m) => m.bookVoiceSpend(route, model, chars)).catch(() => {});
					},
					onBilling: ({ provider }: { provider: string }) => {
						import('@/lib/model-retired.js').then((m) => m.noteOutOfCredit(provider));
						voiceNotice(`${voiceProviderName(provider)} has no credit left on this key, so read-aloud is silent.`);
					},
				}),
			)
			.catch(() => null);
	}
	return voicePromise;
}

// Lazily-created shared Suono stage — one owned AudioContext + WebAudio clock + sequence scheduler:
// the audio backend the CLOCKED read-aloud plays through (it REPLACED voice.speak()'s internal
// context; voice-model now only SYNTHESIZES bytes, via synthOne). A module singleton, mirroring
// getVoice — so the stage's decoded-clip cache and its context persist across plays, which is exactly
// why the per-sentence keyOf below MUST be content-complete (a decoded-cache key HIT skips re-decode
// without comparing bytes). Suono is SSR-safe: createStage touches no window until unlock/decode/play,
// so this import is inert on the server and the singleton is only ever built client-side.
let stageSingleton: Stage | null = null;
function getStage(): Stage {
	// A HARD CAP under the narration window below (decodeAhead): four decoded clips or 24 MiB, where Suono's defaults are 64
	// and 256 MiB. The window releases each clip once it has played; this only stops anything that slips past it from
	// piling up. The defaults let a long narrated Present on an iPhone hold every sentence it had decoded (2026-11-17).
	if (!stageSingleton) stageSingleton = createStage({ decodedCacheLimit: 4, maxDecodedBytes: 24 * 1024 * 1024 });
	return stageSingleton;
}
/** The stage every narration plays on: a live session taps it to send a presenter's narration on the call
 *  (engineering/decisions/2026-10-20-live-uniform-experience.md §7.3). */
export function narrationStage(): Stage {
	return getStage();
}
// The in-flight Voice-tab sample audition (played on the shared stage), so stopTtsPreview can cut it.
let previewHandle: { stop(): void } | null = null;

function nowMs(): number {
	return typeof performance !== 'undefined' ? performance.now() : 0;
}

/** The presenter's clip for one spoken sentence, if this device already holds it: from memory or the clip
 *  store, never synthesized. What Present together serves a member's request from. */
export async function narrationClipFor(spoken: string): Promise<Bytes | null> {
	if (roomClips) return null;
	const v = await getVoice();
	return (await v?.peekClip?.(spoken)) ?? null;
}

/** Whether this device's own voice is still making the clip of a sentence it does not hold yet. */
export async function narrationClipComing(spoken: string): Promise<boolean> {
	if (roomClips) return false;
	return (await getVoice())?.makingClip?.(spoken) ?? false;
}

/** Whether this device's own voice is a clocked one (a key, or on-device Kokoro) that can make clips. */
export async function narrationCanSynthesize(): Promise<boolean> {
	const v = await getRealVoice();
	try {
		const r = v?.rung();
		return !!r && CLOCKED_RUNGS.has(r);
	} catch {
		return false;
	}
}

/** What a sentence is called on the wire: the first 16 hex digits of the SHA-256 of its spoken text. A member
 *  and the presenter hash the same sentence of the same frozen deck, so they name the same clip; nothing
 *  else about the presenter's store (its keys hold plain text) is ever addressable (§7.3). */
export async function sentenceHash(spoken: string): Promise<string> {
	const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(spoken));
	return [...new Uint8Array(d, 0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Background-prefetch `text`'s spoken-sentence audio into the shared voice
 * cache — no playback, no state, best-effort. Present's autoplay calls this
 * with the UPCOMING slide's narration as soon as the CURRENT slide starts
 * reading, so the next slide's audio is already cached (or in flight) by the
 * time onFinish chains to it — closing the one gap the within-slide
 * concurrency scheduler never reached (it only overlaps sentences of the
 * SAME slide that's already playing). Splits into the exact same spoken-word
 * sentence strings play() uses (buildTrack's cue.words[].spoken, not a plain
 * splitSentences(text)) so the cache key this populates is the SAME one
 * speak() will look up later — a mismatch here would silently defeat the
 * whole prefetch (every warmed entry a cache miss). No-ops before the voice
 * model has loaded (a warm-ahead nicety, never worth blocking or racing the
 * caller for). `signal`, if given, stops any FURTHER prefetch requests once
 * aborted (a request already in flight finishes on its own) — pass one tied
 * to the caller's own lifetime (e.g. an effect's cleanup) so an abandoned
 * warm (autoplay turned off, the slide advanced again, Present closed)
 * doesn't keep working through the rest of the slide's sentences.
 */
export function warmNarration(
	text: string,
	signal?: AbortSignal,
	terms?: ReadonlyMap<string, string>,
	lang?: string,
): void {
	// MUST pass the same `terms` AND `lang` play() will use, or the warmed spoken
	// sentences won't match the ones synthesized on playback — every prefetch a cache miss.
	const sentences = spokenSentences(text, terms, lang);
	if (!sentences.length) return;
	// getVoice() is the SAME memoized singleton play() uses — this never spins up
	// a second instance, and it's a no-op microtask once a reader has already
	// warmed it on mount (the common case: Present's autoplay only calls this
	// after a reader is already mounted and playing).
	getVoice().then((v) => v?.warm?.(sentences, { signal }));
}

/** The spoken-sentence strings a narration text will be synthesized as — the SAME
 *  `cue.words[].spoken` join `play()` uses, so anything derived from this lines up with
 *  the cache keys playback will look up. Shared by the warm-ahead and the prepare pass;
 *  a second, plainer split here would silently make every prefetch a cache miss. */
function spokenSentences(text: string, terms?: ReadonlyMap<string, string>, lang?: string): string[] {
	if (!text) return [];
	const track = buildTrack(text, { terms, lang });
	return track.cues.map((c) => c.words.map((w) => w.spoken).join(' '));
}

/**
 * Warm a WINDOW of upcoming slides, nearest first.
 *
 * Present's prefetch used to be one hardcoded slide, fired only while autoplaying — so a
 * short slide followed by a long one left most of the long one cold, and arrow-key
 * navigation prefetched nothing at all. This takes the resolved lookahead window and
 * warms it in order, so the slide about to be spoken is always ahead of the ones after it
 * in the (shared, capped) prefetch queue.
 *
 * Best-effort throughout: `signal` stops any FURTHER requests once the window moves.
 */
export function warmNarrationWindow(
	texts: string[],
	signal?: AbortSignal,
	terms?: ReadonlyMap<string, string>,
	lang?: string,
): void {
	for (const text of texts) warmNarration(text, signal, terms, lang);
}

/**
 * Read-aloud controller for one slide's prose. `text` is the readable narration
 * (run the slide through `slideToSpeech`). Returns transport + the live word cursor
 * (`active`) over the slide's `track`. Stops automatically when `text` changes (slide
 * nav) and on unmount. `opts.onFinish` fires ONLY when a slide is read to its natural
 * end (not on a manual stop/pause or a slide change) — the signal Present's autoplay
 * chains on.
 */
export function useReadAloud(
	text: string,
	opts?: {
		onFinish?: () => void;
		/** The deck's term registry (`termsSpokenMap`): written key → what the voice says. */
		terms?: ReadonlyMap<string, string>;
		lang?: string;
		muted?: boolean;
		debug?: boolean;
		debugLabel?: string;
		/** Emphasis spans over `text` — char offsets from the shared projection. The LIVE reader
		 *  must spend the same beats the CLI export bakes, or a deck sounds different in Present
		 *  than it does in its own exported captions. Omit for uniform pacing. */
		emphasis?: readonly { start: number; end: number; weight: number }[];
	},
): ReadAloudState {
	// One word-timed track per slide. The voice speaks Cadenza's SPOKEN expansion (so
	// "$4.2M" is said "four point two million dollars"), while the cursor highlights the
	// DISPLAY words — the measured onset re-anchors the right cue, so they stay aligned.
	// The deck's term registry (author pronunciations — `terms:`) rides into
	// every track; the deck's `lang` gates the English say-as so a non-English deck isn't anglicized (#919).
	const terms = opts?.terms;
	const lang = opts?.lang;
	// Voice muted — captions still run (the silent cadence estimate), no TTS is attached. Read via
	// a ref so play() sees the current value without re-creating the reader (present redesign S3).
	const mutedRef = React.useRef(false);
	mutedRef.current = !!opts?.muted;
	const debug = !!opts?.debug;
	const debugLabel = opts?.debugLabel;
	const debugLabelRef = React.useRef(debugLabel);
	debugLabelRef.current = debugLabel;
	const emphasis = opts?.emphasis;
	const track = React.useMemo(() => buildTrack(text, { terms, emphasis, lang }), [text, terms, emphasis, lang]);
	const [playing, setPlaying] = React.useState(false);
	const [active, setActive] = React.useState<Active | null>(null);
	// The sentence the Guide is on: the reader's, or the next one once it is GUIDE_LEAD_MS away.
	const [guideCue, setGuideCue] = React.useState(-1);
	const guideCueRef = React.useRef(-1);
	// When the Guide's cue last moved (performance.now), the recent measured delays, and the lead they give.
	const guideCueAtRef = React.useRef(0);
	const guideLagsRef = React.useRef<number[]>([]);
	const guideLeadRef = React.useRef(GUIDE_LEAD_MS);
	// The cue last sampled: one sample per cue, the one its arrival produced. A later beat on the same
	// cue (a pause and resume, the Guide turned on mid-sentence) measures wall time, not rendering.
	const guideSampledRef = React.useRef(-1);
	const reportGuidePaint = React.useCallback((cue: number, paintedAt: number) => {
		if (cue < 0 || cue !== guideCueRef.current) return; // a later cue already moved on
		if (guideSampledRef.current === cue) return;
		guideSampledRef.current = cue;
		const lag = paintedAt - guideCueAtRef.current;
		if (!(lag >= 0 && lag < 1000)) return; // a backgrounded tab, a clock mixup: not a render delay
		const lags = guideLagsRef.current;
		lags.push(lag);
		if (lags.length > GUIDE_LAG_WINDOW) lags.shift();
		guideLeadRef.current = guideLeadFor(lags);
	}, []);
	const [progress, setProgress] = React.useState(0);
	// Last progress value pushed into React state — the quantizer's reference (see tick).
	const lastProgressRef = React.useRef(0);
	const [rung, setRung] = React.useState<string | null>(null);
	// Audio-starved: the sequence wants to play and has nothing yet.
	//
	// The REF is what does the work — the RAF tick (deps `[]` by design) reads it every frame,
	// and the hold is the whole mechanism. The state exists only so the flag is observable from
	// the outside; it is set through the same guarded helpers so the two can never disagree.
	// Kept rather than dropped because a consumer WITHOUT the rail (the export player, the
	// diagnostics overlay) has no other way to see a stall — but nothing in Present renders it,
	// and nothing should start without re-reading why the "Catching up…" label was reverted.
	const [buffering, setBuffering] = React.useState(false);
	const bufferingRef = React.useRef(false);
	// Identity of the sequence whose starvation reports we still honor. A torn-down run
	// clears its own watch asynchronously (Suono's `finally`), so without this token a
	// slide change could land the OLD run's `onStarve(false)` after the NEW run already
	// reported `true` — releasing the hold and re-opening the race this fix exists to
	// close. Same ctl-identity discipline Suono applies to its own teardown.
	const starveTokenRef = React.useRef<object | null>(null);
	const setBufferingFrom = React.useCallback((token: object, starving: boolean) => {
		if (starveTokenRef.current !== token) return; // a superseded run — its report is stale
		bufferingRef.current = starving;
		setBuffering(starving);
	}, []);
	/** Drop any hold and stop honoring the live run's reports — every teardown path. */
	const clearBuffering = React.useCallback(() => {
		starveTokenRef.current = null;
		bufferingRef.current = false;
		setBuffering(false);
	}, []);
	const [debugEvents, setDebugEvents] = React.useState<ReadAloudDebugEvent[]>([]);
	const [debugLive, setDebugLive] = React.useState<ReadAloudDebugLive | null>(null);
	// Read via refs so the tick/play closures never re-create (they're deps-`[]` by
	// design — the RAF loop captures one `tick` for the whole read).
	const debugRef = React.useRef(debug);
	debugRef.current = debug;
	const rungRef = React.useRef<string | null>(rung);
	rungRef.current = rung;
	// Origin for the "sincePlayMs" column — set at each fresh play().
	const playStartRef = React.useRef(0);
	const spokenCountRef = React.useRef(0);
	const cueCountRef = React.useRef(track.cues.length);
	cueCountRef.current = track.cues.length;
	// Rush tracking: the last cue the voice actually started, and the worst the
	// highlight got ahead of it this read.
	const lastTimedCueRef = React.useRef(-1);
	const peakAheadRef = React.useRef(0);
	// The model/voice this read synthesizes through — resolved once per play() (below), so
	// a multi-model device trace self-labels which voice produced each slide's behavior.
	const voiceLabelRef = React.useRef('');
	// Per-voice pace calibration (2026-07-12-per-voice-pace-calibration.md): the storage key for
	// the resolved voice, and its live fitted scalar `k` + sample count for the diagnostics readout.
	// Collection runs whenever a clocked voice reports onsets — independent of the debug overlay.
	const calVoiceKeyRef = React.useRef('');
	const calKRef = React.useRef(1);
	const calNRef = React.useRef(0);

	// Read the latest onFinish through a ref so it never re-creates the reader effect.
	const onFinishRef = React.useRef(opts?.onFinish);
	onFinishRef.current = opts?.onFinish;

	const readerRef = React.useRef<Reader | null>(null);
	// THE TRACK THE ENGINE WAS BUILT FOR. A commit that rebuilds `track` (Present's projection landing a
	// moment after it opens) hands callers the new `play` at once, but the engine is rebuilt in a passive
	// effect, after the commit. A Play in that gap started the OLD track's engine; the effect's cleanup
	// then tore it down with no finish, and the transport sat on Play (the keepalive probe in WebKit at
	// iPhone size, 2026-12-19). So `play()` for a track the engine does not hold yet is held here, keyed
	// to that track, and the effect that builds the engine starts it.
	const builtTrackRef = React.useRef<CaptionTrack | null>(null);
	const pendingPlayRef = React.useRef<CaptionTrack | null>(null);
	const playRef = React.useRef<() => void>(() => {});
	const rafRef = React.useRef(0);
	const playingRef = React.useRef(false);
	const pausedRef = React.useRef(false);
	// True once the current play() session's mode (audio vs. estimate) has been
	// decided and the loop has run its arming logic at least once — see play()'s
	// getVoice().then() below. Lets pause()/resume() tell "the loop is already
	// correctly armed, just restart it" apart from "a play() is still arming" —
	// without it, a pause+resume during the arming window (a real voice load takes
	// real wall-clock time) restarted the loop in the stale default mode, then the
	// still-pending arming callback landed later and reset it — the exact
	// race-then-rewind this file exists to fix, just reachable via pause/resume
	// instead of a cold play(). See
	// engineering/decisions/2026-07-09-cadenza-narration-quality.md §3.3.
	const armedRef = React.useRef(false);
	const ctlRef = React.useRef<AbortController | null>(null);
	const voiceRef = React.useRef<VoiceModel | null>(null);
	// The Suono stage (owned audio context + clock) and the in-flight sequence handle for the current
	// clocked read. seqRef replaces the old voiceRef.stop()/pause()/resume() playback control.
	const stageRef = React.useRef<Stage | null>(null);
	const seqRef = React.useRef<Sequence | null>(null);
	const modeRef = React.useRef<'silent' | 'audio'>('silent');
	const audioBaseRef = React.useRef<number | null>(null); // sentence-0 measured onset (audio clock origin)
	const elapsedRef = React.useRef(0);
	const lastTRef = React.useRef(0);
	// Where the highlight HOLDS while audio mode waits for its first onset: 0 for a fresh play (hold at
	// word 0), or the current sentence's start for a mid-slide unmute-resume (hold there, don't snap to
	// word 0). Generalizes the old hard-coded "hold at 0 until sentence-0's onset."
	const audioHoldMsRef = React.useRef(0);
	// True while THIS slide's clocked audio is suppressed by MUTE (muted at play OR muted mid-read) and
	// a clocked voice is available — the signal that an UNMUTE should resume the audio on this slide.
	// Distinguishes a mute-suppressed estimate from a synth-FAILED one (which unmuting must not retry).
	const audioSuppressedRef = React.useRef(false);
	// The last cue the highlight actually sat on — the anchor a mid-slide unmute resumes from (robust to
	// an unmute landing in a between-words gap, where reader.current() is momentarily null).
	const lastCueRef = React.useRef(0);

	const cancelRaf = React.useCallback(() => {
		if (rafRef.current) {
			cancelAnimationFrame(rafRef.current);
			rafRef.current = 0;
		}
	}, []);

	const stop = React.useCallback(() => {
		pendingPlayRef.current = null;
		cancelRaf();
		playingRef.current = false;
		pausedRef.current = false;
		armedRef.current = false;
		ctlRef.current?.abort();
		ctlRef.current = null;
		try {
			seqRef.current?.stop();
		} catch {
			/* best-effort */
		}
		seqRef.current = null;
		try {
			voiceRef.current?.stop();
		} catch {
			/* best-effort */
		}
		elapsedRef.current = 0;
		audioBaseRef.current = null;
		modeRef.current = 'silent';
		lastProgressRef.current = 0;
		clearBuffering();
		readerRef.current?.reset();
		setActive(null);
		guideCueRef.current = -1;
		guideSampledRef.current = -1;
		setGuideCue(-1);
		setProgress(0);
		setPlaying(false);
		if (debugRef.current) setDebugLive(null);
	}, [cancelRaf, clearBuffering]);

	// Warm the voice model as soon as the reader mounts (Present opens), so it's ready
	// to `unlock()` SYNCHRONOUSLY on the first play tap. iOS only grants audio when the
	// context resumes inside a user gesture; a voice loaded lazily *after* the tap
	// resumes too late and stays muted.
	React.useEffect(() => {
		let live = true;
		// The Suono stage is a synchronous module singleton — grab it on mount so the debug clock reads
		// and the play tap's unlock() have it without waiting on the async voice load.
		stageRef.current = getStage();
		getVoice().then((v) => {
			if (live && v) voiceRef.current = v;
		});
		return () => {
			live = false;
		};
	}, []);

	// (Re)build the reader for each slide's track; tear down any run in flight on slide
	// nav or unmount (the onFinish latch lives in the reader, so a fresh track re-arms it).
	React.useEffect(() => {
		builtTrackRef.current = track;
		readerRef.current = makeReader({
			track,
			onWord: (a) => {
				if (a) lastCueRef.current = a.cueIndex; // remember the last HIGHLIGHTED cue (survives a between-words gap where current() is null) — the resume anchor for a mid-slide unmute
				setActive(a);
			},
			onEnd: () => {
				// Natural end — stop the voice too (don't let trailing audio play past the
				// highlight), then signal a chaining caller.
				cancelRaf();
				playingRef.current = false;
				armedRef.current = false;
				ctlRef.current?.abort();
				ctlRef.current = null;
				try {
					seqRef.current?.stop();
				} catch {
					/* best-effort */
				}
				seqRef.current = null;
				try {
					voiceRef.current?.stop();
				} catch {
					/* best-effort */
				}
				clearBuffering();
				setPlaying(false);
				setActive(null);
				guideCueRef.current = -1;
				guideSampledRef.current = -1;
				setGuideCue(-1);
				onFinishRef.current?.();
			},
		});
		// A Play pressed for this track before its engine existed starts now, on this engine.
		// Only a Play held for the track just built starts; one held for a track that never committed is dropped.
		const held = pendingPlayRef.current;
		pendingPlayRef.current = null;
		if (held === track) playRef.current();
		return () => {
			// Slide nav (new track) or unmount: tear down the engine AND reset the visible
			// state — otherwise the new slide inherits the old one's playing/active/progress
			// (a ghost teleprompter highlighting a stale word with no audio).
			cancelRaf();
			playingRef.current = false;
			pausedRef.current = false;
			armedRef.current = false;
			ctlRef.current?.abort();
			ctlRef.current = null;
			try {
				seqRef.current?.stop();
			} catch {
				/* best-effort */
			}
			seqRef.current = null;
			try {
				voiceRef.current?.stop();
			} catch {
				/* best-effort */
			}
			readerRef.current = null;
			clearBuffering();
			setPlaying(false);
			setActive(null);
			guideCueRef.current = -1;
			guideSampledRef.current = -1;
			setGuideCue(-1);
			lastProgressRef.current = 0; // the quantizer's reference follows the state it mirrors
			setProgress(0);
		};
	}, [track, cancelRaf, clearBuffering]);

	// One frame: advance the clock (audio or estimate), tick the reader (fires onWord /
	// onEnd), update progress, and re-arm. Reads only refs, so it never goes stale.
	const tick = React.useCallback((now: number) => {
		const reader = readerRef.current;
		if (!reader || !playingRef.current) return;
		if (modeRef.current === 'audio' && stageRef.current) {
			// Ride the Suono stage's owned WebAudio clock, but HOLD at 0 until sentence-0's measured
			// onset arrives (audioBase) — otherwise the highlight races ahead on the estimate and snaps
			// back to word 0 when the onset lands. Mirrors the /cadenza demo exactly.
			const stage = stageRef.current;
			// SYNC_LEAD_MS biases the highlight slightly AHEAD of the heard word. Broadcast lip-sync
			// tolerance is asymmetric (ITU-R BT.1359 / EBU R37): a visual leading its audio is far more
			// forgivable (~125 ms) than lagging it (~45 ms), so a small lead keeps the reader's eye
			// on-or-ahead of the voice. See 2026-07-12-narration-pace-model.md §5.
			// stage.clockMs() is ALREADY latency-compensated (clockMs = audioTimeMs − outputLatency) and
			// audioBase is the RAW Onset.onsetMs, so `clockMs() − base + LEAD` equals the old
			// `audioTimeMs() − base − lat + LEAD` EXACTLY — the latency is subtracted once, by clockMs.
			// Do NOT subtract latencyMs() again.
			//
			// BUFFERING HOLD: while the sequence is starved (producing/decoding, nothing playing),
			// FREEZE the highlight instead of riding the clock. The WebAudio clock advances in real
			// time whether or not a clip is sounding, so without this the captions crawl on through
			// a synth stall over total silence and then snap when audio returns — the visible half
			// of the "audio hangs" report. Holding is safe precisely because the next clip's
			// measured onset re-anchors its cue through reader.align(): the timeline moves to meet
			// the real audio, so a hold can never leave the highlight permanently behind.
			if (bufferingRef.current && audioBaseRef.current != null) {
				// hold: elapsedRef keeps its last value, and the wait is taken out of the clock. Left in, a sentence given up on
				// (no clip, so no onset to re-anchor by) let the clock land the whole wait later, past the end, and the read stopped.
				audioBaseRef.current = stage.clockMs() + SYNC_LEAD_MS - elapsedRef.current;
			} else {
				// Never below the hold: the base is the first sentence's SPEECH onset, so the clock runs
				// short of it through that clip's silent head, where the first word stays lit.
				elapsedRef.current = audioBaseRef.current == null ? audioHoldMsRef.current : Math.max(audioHoldMsRef.current, stage.clockMs() - audioBaseRef.current + SYNC_LEAD_MS);
			}
		} else {
			elapsedRef.current += now - lastTRef.current;
		}
		lastTRef.current = now;
		const activeNow = reader.sync(elapsedRef.current);
		// THE GUIDE'S LEAD. Never further ahead of the reader's clock than the Guide's lead (calibrated,
		// `guideLeadFor`), never behind the reader, and nothing while the reader shows nothing.
		const lead = guideCueFor(activeNow?.cueIndex ?? -1, guideCueRef.current, reader.trackNow().cues, elapsedRef.current, guideLeadRef.current);
		if (lead !== guideCueRef.current) {
			guideCueRef.current = lead;
			guideCueAtRef.current = now;
			setGuideCue(lead);
		}
		const dur = reader.durationMs();
		// QUANTIZED. This ran `setProgress` on every animation frame, so a ~60 Hz React render
		// of the whole Present tree rode on the audio clock. That was survivable when the only
		// consumer was a thin bar; it is not now that the rail draws three layers per slide with
		// fresh inline styles, and a saturated main thread both stutters playback and starves
		// this very loop — the bar then looks frozen while the audio chops. The rail is a few
		// pixels tall, so sub-half-percent motion is invisible: update state only when the value
		// actually moves enough to see, and always at the 0 and 1 endpoints so start and finish
		// are exact. The reader's own clock still advances every frame; only the React state
		// does not.
		const nextProgress = dur ? Math.min(1, elapsedRef.current / dur) : 0;
		if (nextProgress === 0 || nextProgress === 1 || Math.abs(nextProgress - lastProgressRef.current) >= 0.004) {
			lastProgressRef.current = nextProgress;
			setProgress(nextProgress);
		}
		if (debugRef.current) {
			const stage = stageRef.current;
			const activeCue = activeNow?.cueIndex ?? -1;
			// How far the highlight has raced past the last sentence the voice truly
			// started. In 'audio' mode a positive value means the clock free-ran through
			// a synth/decode gap — the systematic "moves fast / skips" signature.
			const ahead =
				modeRef.current === 'audio' && activeCue >= 0 && lastTimedCueRef.current >= 0
					? Math.max(0, activeCue - lastTimedCueRef.current)
					: 0;
			if (ahead > peakAheadRef.current) peakAheadRef.current = ahead;
			setDebugLive({
				mode: modeRef.current,
				rung: rungRef.current,
				voice: voiceLabelRef.current,
				ctxState: stage?.state ? stage.state() : 'none',
				elapsedMs: Math.round(elapsedRef.current),
				// The stage clock (latency-compensated). Diagnostics only.
				audioClockMs: Math.round(stage?.clockMs ? stage.clockMs() : 0),
				activeCue,
				activeWord: activeNow?.wordIndex ?? -1,
				spokenCount: spokenCountRef.current,
				cueCount: cueCountRef.current,
				lastTimedCue: lastTimedCueRef.current,
				aheadCues: ahead,
				peakAhead: peakAheadRef.current,
				calVoiceKey: calVoiceKeyRef.current,
				calK: calKRef.current,
				calN: calNRef.current,
			});
		}
		if (playingRef.current) rafRef.current = requestAnimationFrame(tick);
	}, []);

	const startLoop = React.useCallback(() => {
		lastTRef.current = nowMs();
		cancelRaf();
		rafRef.current = requestAnimationFrame(tick);
	}, [tick, cancelRaf]);

	// Start (or resume) the CLOCKED Suono read from cue `fromCue`, holding the highlight at `holdMs`
	// until the first onset lands. fromCue=0 / holdMs=0 is a fresh slide (hold at word 0); a mid-slide
	// unmute resumes from the CURRENT sentence (fromCue = current cue, holdMs = its aligned start) so
	// audio returns on THIS slide instead of waiting for the next. Suono owns the AudioContext +
	// scheduler + WebAudio clock; we hand it a per-sentence byte producer (voice.synthOne) and fold
	// each clip's MEASURED onset back through onItemStart → reader.align() + the per-voice calibration.
	const startClocked = React.useCallback(
		(voice: VoiceModel, fromCue: number, holdMs: number) => {
			const reader = readerRef.current;
			const stage = stageRef.current ?? getStage();
			stageRef.current = stage;
			if (!reader) return;
			// Defensive: never orphan a still-playing sequence. Every caller nulls/stops seqRef first
			// today, but the resume paths rely on that invariant implicitly — make it explicit here.
			try {
				seqRef.current?.stop();
			} catch {
				/* best-effort */
			}
			const from = Math.max(0, fromCue);
			// One spoken sentence per cue keeps item index i == cue i (offset by `from`) for re-anchoring.
			const spoken = track.cues.slice(from).map((c) => c.words.map((w) => w.spoken).join(' '));
			if (!spoken.length) return;
			let r: string;
			try {
				r = voice.rung();
			} catch {
				r = 'silent';
			}
			// THE READ'S VOICE IDENTITY, resolved ONCE here and pinned for every sentence below.
			//
			// `synthOne` used to re-resolve the rung AND the voice pref on every sentence, so anything
			// that changed between two sentences changed the speaking voice mid-slide: the on-device
			// model finishing its ~80 MB download, a key expiring, a second Studio tab writing the pref
			// (localStorage is origin-shared). The two rungs read DIFFERENT prefs, which may hold voices
			// in different LANGUAGES — measured, sentences 1-2 spoke `af_heart` (US English) and 3-4
			// `if_sara` (Italian) with no user action. That is the "read in English, then in another
			// language" report, and it is ours, not the model's.
			//
			// It also made `keyPrefix` below a lie: it froze the voice LABEL at play() while synthesis
			// re-read the pref per sentence, so voice-B bytes could land in the stage's decoded cache
			// under voice-A's key and replay for the rest of the session.
			const effSpeed = voice.speedPref?.() ?? 1;
			const effVoice = voice.voiceForRung?.(r) ?? '';
			// keyOf is CONTENT-COMPLETE (rung · model·voice · speed · sentence): the module-singleton
			// stage's decoded-clip cache persists across plays and a key HIT skips the byte compare, so a
			// bare-sentence key would replay a stale-voice clip after a voice/speed/model change.
			const keyPrefix = `${r}|${voiceLabelRef.current}|${effSpeed}`;
			// This run's identity for starvation reporting (see setBufferingFrom). Claimed
			// before the sequence exists, so the very first report already belongs to it.
			const runToken = {};
			starveTokenRef.current = runToken;
			bufferingRef.current = false;
			setBuffering(false);
			const dbg = debugRef.current;
			const pushEvent = (e: ReadAloudDebugEvent) => setDebugEvents((prev) => (prev.length >= 500 ? prev : [...prev, e]));
			audioHoldMsRef.current = holdMs;
			audioBaseRef.current = null; // hold the highlight at holdMs until fromCue's onset arrives
			modeRef.current = 'audio';
			const seq = stage.sequence<string>({
				// THE NARRATION WINDOW (engineering/decisions/2026-07-12-suono-audio-library.md §10): decoded audio for the
				// sentence playing and the next two, each released once it has played, and warm() fetching bytes only. The
				// byte cache keeps a dozen clips; anything older is read back from the voice model's cache or the device.
				decodeAhead: 2,
				cacheLimit: 12,
				items: spoken,
				// Pass the PINNED identity, never let synthOne re-resolve it per sentence (see effVoice above).
				// The room's voice comes from the presenter's computer, one sentence at a time, so a later sentence can
				// rightly take longer than the library's 20 s. The live session ends a wait that has gone quiet itself.
				...(r === 'room' ? { produceTimeoutMs: ROOM_CLIP_WAIT_MS } : {}),
				produce: async (s, { signal }) => (await voice.synthOne({ text: s, voice: effVoice, speed: effSpeed, rung: r, signal }))?.bytes ?? null,
				keyOf: (s) => `${keyPrefix}|${s}`,
				// The inter-clip breath: the boundary pause minus the clip's own sentence-final silence —
				// `interCueGapMs`, the SAME formula (and the SAME `lastWord.display` argument) buildTrack
				// uses, so the clocked audio and the silent estimate space cues identically. Passing the
				// cue's last DISPLAY word — not the whole spoken join — matters: toSpoken softens a trailing
				// `:`/`;` to `,`, so the spoken form's terminator can differ from the display's; both paths
				// must key off the same token or they drift ~40–105 ms. `index` maps to cue `from + index`
				// on the original (never-mutated) track, where `endsParagraph` and the words live.
				gapMs: (s, _next, index) => {
					const cue = track.cues[from + index];
					const lastDisplay = cue?.words[cue.words.length - 1]?.display ?? s;
					// `cue.weight` rides along for the same reason `endsParagraph` does: it widens this gap in
					// buildTrack, so omitting it here would make the clocked audio space an emphasized cue
					// tighter than the estimate that drew the caption — the exact drift this shared formula exists
					// to prevent.
					return interCueGapMs(lastDisplay, !!cue?.endsParagraph, cue?.weight);
				},
				onItemStart: ({ index, onsetMs, durationMs, clip }) => {
					const cue = from + index; // sliced item i ↦ cue (from + i) — re-anchoring stays cue-accurate
					// THE VOICE'S OWN LEADING SILENCE. A clip starts before its voice does: Kokoro puts
					// ~300 ms of near-silence ahead of every sentence (lib/core/speech-pcm.mjs), and anchoring
					// the cue on the clip's onset lit each caption that much before the first word. So the
					// cue starts where the speech does, measured on the decoded clip by the rule the bake
					// trims with, and runs for the speech that is left. The exported player gets the same
					// by seeking past `leadMs`; this is the live-playback half (followups.d/2372-p3).
					const buf = clip?.buffer;
					const lead = buf ? Math.min(speechOnsetMs(buf.getChannelData(0), buf.sampleRate, 1, 1), Math.max(0, durationMs - 1)) : 0;
					// fromCue's SPEECH onset ↦ holdMs. The loop holds elapsed at holdMs until then, so the
					// first word stays lit through the silent head rather than the caption going blank.
					if (audioBaseRef.current == null) audioBaseRef.current = onsetMs + lead - holdMs;
					// Per-voice pace calibration: fold this sentence's measured clip duration vs the model's
					// PREDICTED cue duration, from the ORIGINAL never-mutated `track` (align clones the timeline).
					const estCue = track.cues[cue];
					const estDurMs = estCue ? estCue.end - estCue.start : 0;
					reader.align(cue, onsetMs + lead - audioBaseRef.current, durationMs - lead);
					// The NEXT sentence's estimate follows this one's end, which is its CLIP's start, not its
					// speech's: for the frames between this clip ending and the next one reporting its start,
					// that estimate lit the next caption early and then snapped back (measured live: one
					// frame, about 300 ms before the voice). Push it on by this clip's own lead, the best guess
					// at the next one's. The next clip's start re-aligns it exactly, before its voice begins.
					const next = reader.trackNow().cues[cue + 1];
					if (next && lead > 0) reader.align(cue + 1, next.start + lead, next.end - next.start);
					if (estDurMs > 0 && durationMs > 0 && calVoiceKeyRef.current) {
						try {
							const next = recordObservation(calVoiceKeyRef.current, estDurMs, durationMs);
							calNRef.current = next.n;
							calKRef.current = rateScale(next); // from the returned state — no second load
						} catch {
							/* calibration is best-effort — never break playback */
						}
					}
					if (cue > lastTimedCueRef.current) lastTimedCueRef.current = cue;
					if (dbg) {
						pushEvent({
							kind: 'timing',
							index: cue,
							onsetMs: Math.round(onsetMs),
							relOnsetMs: Math.round(onsetMs - (audioBaseRef.current ?? 0)),
							durationMs: Math.round(durationMs),
							ctxState: stage.state ? stage.state() : 'none',
							sincePlayMs: Math.round(nowMs() - playStartRef.current),
						});
					}
				},
				onStarve: (starving) => setBufferingFrom(runToken, starving),
				onState: ({ playing: seqPlaying, aborted }) => {
					// Every sentence's synth failed (no onset ever landed) — fall back to the silent estimate
					// so the highlight never hangs. TERMINAL (playing:false), NOT a barge-in (aborted).
					if (!seqPlaying && !aborted && modeRef.current === 'audio' && playingRef.current && audioBaseRef.current == null) {
						modeRef.current = 'silent';
						lastTRef.current = nowMs();
					}
				},
			});
			seqRef.current = seq;
			seq.play();
		},
		[track, setBufferingFrom],
	);
	// Read startClocked through a ref so the mute/unmute effect (deps `[mutedProp]`) can resume audio
	// without re-subscribing on every track change.
	const startClockedRef = React.useRef(startClocked);
	startClockedRef.current = startClocked;

	// Resume the CLOCKED read on the CURRENT slide from the current sentence — the shared UNMUTE path,
	// used whether the mute happened mid-read or the slide started muted, and whether the unmute lands
	// while playing (the effect below) or is deferred to the next resume (play()'s resume branch). A
	// no-op unless audio is mute-suppressed, we're on the silent estimate, and a clocked voice is live.
	// Returns whether it actually resumed. Reads only refs → stable (`[]`).
	const resumeClockedFromCurrent = React.useCallback((): boolean => {
		const voice = voiceRef.current;
		const reader = readerRef.current;
		if (!audioSuppressedRef.current || !voice || !reader || modeRef.current !== 'silent') return false;
		let r: string;
		try {
			r = voice.rung();
		} catch {
			r = 'silent';
		}
		if (!CLOCKED_RUNGS.has(r) && r !== 'room') return false; // not a clocked voice — stay on the estimate
		// A read that began on one voice resumes on whichever voice the room now calls for: a member's own key is
		// never what a read in the room's voice resumes on, and the room's voice is never what a detached
		// member's own read resumes on. (Play and unmute both come through here.)
		if (!!roomClips !== (r === 'room')) {
			void getVoice().then((v) => {
				if (!v || mutedRef.current || !!roomClips !== (v.rung() === 'room')) return;
				voiceRef.current = v;
				resumeClockedFromCurrentRef.current();
			});
			return true;
		}
		audioSuppressedRef.current = false;
		// Resume from the CURRENT sentence, holding the highlight at that cue's live (aligned) start.
		// current() is null in a between-words gap — fall back to the last highlighted cue, never cue 0.
		const fromCue = Math.max(0, reader.current()?.cueIndex ?? lastCueRef.current);
		const holdMs = reader.trackNow().cues[fromCue]?.start ?? elapsedRef.current;
		startClockedRef.current(voice, fromCue, holdMs);
		return true;
	}, []);
	const resumeClockedFromCurrentRef = React.useRef(resumeClockedFromCurrent);
	resumeClockedFromCurrentRef.current = resumeClockedFromCurrent;

	const play = React.useCallback(() => {
		// The engine is still the previous track's: hold the Play for the effect that builds this one,
		// for THIS track only. The audio unlock below must still run inside the tap, so a held Play
		// unlocks first: on iPhone a context resumed later, from an effect, can stay muted.
		if (builtTrackRef.current !== track) {
			try {
				getStage().unlock();
			} catch {
				/* best-effort */
			}
			pendingPlayRef.current = track;
			return;
		}
		const reader = readerRef.current;
		if (!reader || !track.cues.length) return;
		// iOS audio handshake: resume the Suono stage's context NOW, synchronously in the tap,
		// before the async voice load + sequence below — which would be muted on iPhone otherwise.
		// The stage (not voice-model) owns the AudioContext now. Mirrors the /cadenza demo's handler.
		const stage = getStage();
		stageRef.current = stage;
		try {
			stage.unlock();
		} catch {
			/* best-effort */
		}

		// Resume from a paused position rather than restarting.
		if (pausedRef.current) {
			pausedRef.current = false;
			playingRef.current = true;
			setPlaying(true);
			// Voice unmuted while paused (or the slide started muted) → resume the CLOCKED audio from the
			// current sentence rather than the (null) paused sequence. Otherwise resume the paused seq.
			const resumedAudio = !mutedRef.current && resumeClockedFromCurrent();
			if (!resumedAudio) {
				try {
					seqRef.current?.resume();
				} catch {
					/* best-effort */
				}
				try {
					voiceRef.current?.resume();
				} catch {
					/* best-effort */
				}
			}
			// Only start the loop here if it was already armed (mode decided) before
			// the pause. A pause tapped WHILE the original play() was still arming
			// (voice load in flight) leaves armedRef false — in that case the still-
			// pending getVoice().then() callback below is what starts the loop, once
			// it sees pausedRef is false again; starting it here too would race the
			// loop in the stale default mode against that callback's later mode
			// decision — the exact bug this file exists to fix.
			if (armedRef.current) startLoop();
			return;
		}

		// Barge-in: a fresh (non-resume) play() cancels any run still in flight. Abort the prior
		// AbortController — so a stale getVoice().then bails on its `ctl.signal.aborted` guard instead
		// of starting a SECOND sequence — and stop the prior Suono sequence. voice.speak() used to
		// self-barge-in internally; the sequence doesn't, so we do it here.
		ctlRef.current?.abort();
		try {
			seqRef.current?.stop();
		} catch {
			/* best-effort */
		}
		seqRef.current = null;
		const ctl = new AbortController();
		ctlRef.current = ctl;
		elapsedRef.current = 0;
		audioBaseRef.current = null;
		audioHoldMsRef.current = 0; // a fresh play holds at word 0 (a mid-slide unmute overrides this)
		audioSuppressedRef.current = false; // no mute-suppressed audio (yet) for this play
		lastCueRef.current = 0; // resume anchor starts at the top for a fresh play
		lastTimedCueRef.current = -1;
		peakAheadRef.current = 0;
		voiceLabelRef.current = '';
		modeRef.current = 'silent'; // the default mode; overridden below once the rung is known
		armedRef.current = false;
		reader.reset();
		playingRef.current = true;
		setPlaying(true);
		if (debugRef.current) {
			// Accumulate across slides so ONE autoplay pass = a full-deck trace (a 'read'
			// marker below delimits each slide); sincePlayMs is per-slide (this reset).
			playStartRef.current = nowMs();
			spokenCountRef.current = 0;
		}
		// The RAF loop's FIRST tick is deferred to getVoice().then() below, once the
		// mode (audio vs. estimate) is actually decided — starting it here, in
		// 'silent' mode, before knowing whether a clocked voice would attach made the
		// highlight visibly race ahead on the estimate and then snap back to word 0
		// when a clocked voice's onset landed (see
		// engineering/decisions/2026-07-09-cadenza-narration-quality.md §2/§3.3). The
		// existing "hold at 0 until the real onset arrives" behavior in tick() is
		// unrelated and unchanged — that gap was never the bug.

		// Spoken audio in parallel once the voice model is ready (best-effort).
		getVoice().then(async (voice) => {
			// THE CAPTIONS NEVER WAIT ON A VOICE THAT IS NOT COMING. Preparing the selected voice can take as
			// long as an on-device model download (~80 MB), and on a slow or blocked link it never finishes —
			// measured: `prepareSelectedVoice` still pending after 6 s, the highlight frozen on word one with the
			// voice MUTED, on every surface (2026-11-20, owner report from an iPhone). So:
			//   · muted — nothing is going to speak, so the estimate starts NOW. Preparation still finishes in
			//     the background, so an unmute mid-slide can resume the clocked voice as before.
			//   · unmuted — wait for the voice up to PREPARE_WAIT_MS. Past that, this slide is read on the
			//     estimate (captions) and the voice joins at the next slide's play, once it is ready. It does
			//     NOT join mid-slide: that is the race-ahead-then-snap-back the deferred start exists to prevent.
			//   · whichever way the slide started on the estimate, the voice, once ready, attaches MUTE-SUPPRESSED:
			//     a presenter who unmutes on this slide gets the voice from the CURRENT sentence (the unmute path),
			//     never a reset to word 0, and a mute tapped during the wait never freezes the captions
			//     (#3333's maker-checker, F1 and F2).
			//   · a voice that already stalled skips the wait on later slides until it is ready (F3).
			let estimateStarted = false;
			const startEstimate = () => {
				if (estimateStarted || ctl.signal.aborted) return;
				estimateStarted = true;
				armedRef.current = true;
				if (!pausedRef.current) startLoop();
			};
			const mutedAtPlay = mutedRef.current;
			if (voice) {
				const ready = Promise.all([voice.prepareSelectedVoice?.(), normalizeVoiceSelection().catch(() => false)]);
				let prepared = false;
				const settled = () => {
					prepared = true;
					stalledVoices.delete(voice);
				};
				ready.then(settled, settled);
				if (mutedAtPlay) startEstimate();
				let timedOut = stalledVoices.has(voice);
				if (!timedOut) {
					let timer: ReturnType<typeof setTimeout> | undefined;
					timedOut = await Promise.race([ready.then(() => false), new Promise<boolean>((res) => { timer = setTimeout(() => res(true), PREPARE_WAIT_MS); })]);
					clearTimeout(timer);
					if (timedOut && !prepared) stalledVoices.add(voice);
				}
				if (ctl.signal.aborted) return;
				if (timedOut) {
					setRung('silent');
					startEstimate();
				}
				if (estimateStarted) {
					try {
						await ready;
					} catch {
						/* a voice that cannot prepare stays on the estimate: its rung() reads silent below */
					}
					if (ctl.signal.aborted) return;
				}
			}
			if (ctl.signal.aborted) return;
			if (!voice) {
				// Voice model failed to load — the silent estimate still runs the
				// read-along (the header's "always runs" floor), it just never got a
				// chance to start until now. armedRef is set regardless of whether we
				// start the loop immediately — a pause tapped during this wait means
				// resume(), not this callback, starts it (see the pausedRef check above).
				armedRef.current = true;
				if (!pausedRef.current) startLoop();
				return;
			}
			voiceRef.current = voice;
			// The selected voice was made ready above (prepareSelectedVoice): the rung resolved here
			// is the selection, or silent if it cannot speak; never another voice.
			let r: string;
			try {
				r = voice.rung();
			} catch {
				r = 'silent';
			}
			// A BLOB voice (measured onsets) drives the audio clock; browser voice stays on the estimate
			// (it speaks in parallel but reports no onsets).
			const clocked = CLOCKED_RUNGS.has(r) || r === 'room';
			// Resolve the concrete model/voice behind the rung — a multi-model device trace self-labels
			// which voice produced each slide, AND it keys per-voice pace calibration (so `k` is fit per
			// model·voice). Resolved for ANY clocked voice REGARDLESS of mute (before the muted branch
			// below), because a later unmute-resume builds its decoded-cache key from voiceLabelRef — an
			// EMPTY label there would voice-blind the persistent stage cache and replay a stale-voice clip
			// after a voice switch (red-team finding). Best-effort + guarded.
			if (clocked) {
				try {
					voiceLabelRef.current =
						r === 'room'
							? `room · ${roomRun}`
							: r === 'kokoro'
								? `kokoro · ${voice.kokoroVoice?.() || '?'}`
								: `${voice.modelForRung?.(r) || '?'} · ${voice.voiceForRung?.(r) || '?'}`;
				} catch {
					voiceLabelRef.current = r;
				}
				calVoiceKeyRef.current = voiceKeyOf(voiceLabelRef.current);
				// Seed the live readout from what's already stored for this voice (one load).
				try {
					const cal = loadCalibration(calVoiceKeyRef.current);
					calKRef.current = rateScale(cal);
					calNRef.current = cal.n;
				} catch {
					calKRef.current = 1;
					calNRef.current = 0;
				}
			}
			// Voice MUTED — run the silent cadence estimate (captions) and attach NO TTS. Same "always
			// runs" path as a failed voice load, but chosen deliberately by the user. If a CLOCKED voice
			// is behind the mute, remember the audio is only mute-suppressed — a later unmute resumes it
			// on THIS slide (Present opens muted-by-default, so play-muted → unmute is the common path).
			// A slide that already started on the estimate (muted at play, or a voice that kept it waiting) takes the
			// same path: the voice attaches suppressed and the running estimate is left alone. If the presenter
			// unmuted after a muted start, resume from the current sentence now (the unmute itself landed before the
			// voice was attached, so it could not). An unmuted slide that timed out keeps its estimate: the voice joins
			// at the next slide, by the rule above.
			if (mutedRef.current || estimateStarted) {
				setRung('silent');
				if (clocked) audioSuppressedRef.current = true;
				armedRef.current = true;
				if (!estimateStarted && !pausedRef.current) startLoop();
				if (estimateStarted && mutedAtPlay && !mutedRef.current) resumeClockedFromCurrentRef.current();
				return;
			}
			setRung(r);
			if (clocked) {
				try {
					stage.unlock();
				} catch {
					/* best-effort */
				}
				modeRef.current = 'audio';
				elapsedRef.current = 0; // hold at 0 until sentence-0's onset arrives
				reader.reset();
			}
			// The mode is decided — arm. If a pause() landed while we were waiting on
			// the voice, don't start the loop out from under it; resume() will, and it
			// will do so already in the right mode since armedRef is now true (see the
			// pausedRef check in play()'s resume branch above).
			armedRef.current = true;
			if (!pausedRef.current) startLoop();
			if (r && r !== 'silent') {
				const spoken = track.cues.map((c) => c.words.map((w) => w.spoken).join(' '));
				spokenCountRef.current = spoken.length;
				const dbg = debugRef.current;
				const pushEvent = (e: ReadAloudDebugEvent) =>
					setDebugEvents((prev) => (prev.length >= 500 ? prev : [...prev, e]));
				if (dbg) {
					// Slide boundary in the accumulated trace, carrying the counts whose
					// mismatch would be the desync tell (spoken sentences vs. track cues).
					pushEvent({
						kind: 'read',
						index: -1,
						label: debugLabelRef.current,
						spokenCount: spoken.length,
						cueCount: track.cues.length,
						voice: voiceLabelRef.current,
						ctxState: stage.state ? stage.state() : 'none',
						sincePlayMs: 0,
					});
				}
				if (clocked) {
					startClocked(voice, 0, 0); // fresh slide: read from cue 0, hold the highlight at word 0
				} else {
					// Non-clocked, non-silent = the browser speechSynthesis rung (dev-only — Studio never
					// passes allowBrowserVoice). It plays ITSELF (no bytes to cross a bytes player), in
					// PARALLEL with the wall-clock estimate and reporting no onsets — exactly as voice.speak
					// did for this rung. No Suono sequence (there are no clip bytes to schedule).
					try {
						// The deck's language, so the browser does not pick a voice by system default.
						voice.speakThis(spoken.join(' '), ctl.signal, lang);
					} catch {
						/* best-effort — the estimate still runs the read-along */
					}
				}
			}
		});
	}, [track, startLoop, startClocked, resumeClockedFromCurrent, lang]);

	const pause = React.useCallback(() => {
		// A Play still held for its engine has started nothing: forgetting it is the whole pause.
		if (pendingPlayRef.current) {
			pendingPlayRef.current = null;
			return;
		}
		cancelRaf();
		pausedRef.current = true;
		playingRef.current = false;
		setPlaying(false);
		try {
			seqRef.current?.pause();
		} catch {
			/* best-effort */
		}
		try {
			voiceRef.current?.pause();
		} catch {
			/* best-effort */
		}
	}, [cancelRaf]);

	playRef.current = play;

	const paused = React.useCallback(() => pausedRef.current, []);
	/**
	 * A Play that will start later (present-play-wait.ts), called INSIDE the tap: iPhone lets sound start only from there.
	 * The voice starts getting ready now too, so its own wait (`PREPARE_WAIT_MS`) runs beside this one, not after it.
	 */
	const prime = React.useCallback(() => {
		try {
			getStage().unlock();
		} catch {
			/* best-effort */
		}
		if (!mutedRef.current) void getVoice().then((v) => v?.prepareSelectedVoice?.()).catch(() => {});
	}, []);

	const toggle = React.useCallback(() => {
		if (playingRef.current) pause();
		else play();
	}, [pause, play]);

	// React to a mid-playback Voice MUTE/UNMUTE (present redesign S3): `muted` is otherwise only sampled
	// at play() start. MUTE mid-speech stops the (paid) TTS and falls the loop back to the silent cadence
	// (captions keep animating) — else the deck talks to the end of the slide. UNMUTE mid-slide RESUMES
	// the clocked audio on THIS slide from the current sentence — "i unmute, i expect the sound to
	// return and be heard" — rather than waiting for the next slide. It re-speaks the current sentence
	// from its start (holding the highlight there until the onset), so the correction is at most one
	// sentence, never a snap back to word 0.
	const mutedProp = !!opts?.muted;
	React.useEffect(() => {
		if (mutedProp) {
			// Suppress the clocked audio when it's LIVE — playing OR merely paused (mode stays 'audio'
			// across a pause). Gating on playingRef alone dropped a mute tapped while paused, leaving a
			// paused-but-live sequence that then RESUMED AUDIBLY on the next play despite the mute
			// (checker finding). `pausedRef` covers that; a read that has ended (neither playing nor
			// paused) has nothing to suppress.
			if ((playingRef.current || pausedRef.current) && modeRef.current === 'audio') {
				try {
					seqRef.current?.stop();
				} catch {
					/* best-effort */
				}
				seqRef.current = null;
				try {
					voiceRef.current?.stop();
				} catch {
					/* best-effort */
				}
				modeRef.current = 'silent';
				audioSuppressedRef.current = true;
				clearBuffering(); // the silent estimate has nothing to wait for — never hold on it
				lastTRef.current = nowMs();
			}
			return;
		}
		// UNMUTE while PLAYING → resume the clocked audio now. While PAUSED, `audioSuppressedRef` stays
		// set and the resume is DEFERRED to the next play() (see the resume branch) — so a
		// mute → pause → unmute → play still brings the audio back on this slide.
		if (!playingRef.current) return;
		// A read that began before the room's narration was on this page holds the member's own voice (silent
		// without a key, which never became "suppressed"). Unmuting into the room's voice must pick that voice
		// up now, never resume on the old one: the old one is the member's own key.
		const onRoom = voiceRef.current?.rung() === 'room';
		// The mirror case: a member who detached still holds the room's voice; unmuting must take their own.
		if (!roomClips && onRoom) {
			void getVoice().then((v) => {
				if (!v || mutedRef.current || roomClips) return;
				voiceRef.current = v;
				audioSuppressedRef.current = true;
				resumeClockedFromCurrentRef.current();
			});
			return;
		}
		if (roomClips && !onRoom) {
			void getVoice().then((v) => {
				if (!v || mutedRef.current || !roomClips) return;
				voiceRef.current = v;
				audioSuppressedRef.current = true;
				resumeClockedFromCurrentRef.current();
			});
			return;
		}
		resumeClockedFromCurrentRef.current();
	}, [mutedProp, clearBuffering]);

	return { playing, track, active, guideCue, reportGuidePaint, progress, rung, buffering, debugEvents, debugLive, play, pause, paused, prime, toggle, stop };
}

// ── TTS settings bridge (the Workspace AI-tab TTS section) ──────────────────
// Thin wrappers over the SAME shared voice-model instance useReadAloud plays
// through (getVoice()'s singleton) — a pick here takes effect on the next
// speak() with no separate instance/download. Mirrors mastro.ts's bridge-
// function style (listStudioModels/setStudioModel/summonWebLLM/…) so the
// Workspace components never touch a raw model object directly.

/**
 * Per-slide readiness: for each narration text, can this slide speak with NO network?
 *
 * This is what the Present rail draws as its "ready" band — the signal that separates a
 * deck that is buffering from one that has stopped, which for a self-presenting deck is
 * the difference between "wait a moment" and "this is broken". It reads the on-device
 * store, so a deck prepared in an earlier session reads ready immediately: readiness is a
 * CURRENT fact about this device, not a record of what this session fetched.
 *
 * Returns each slide's cached FRACTION (0..1). The caller collapses these into one contiguous
 * front (see `prefetchFrontOf`) — a slide's audio is only reachable if every slide before it
 * is complete, so a later cached slide behind a gap adds nothing to the real runway.
 *
 * All-false when there is no clocked voice, no store, or the cache is switched off: with
 * nothing cacheable there is no readiness to report, and claiming any would be a lie.
 *
 * Takes PRE-SPLIT sentences (see `spokenSentencesPerSlide`) rather than raw text, because
 * this is polled while presenting: splitting a whole deck runs `buildTrack` per slide, and
 * redoing that every couple of seconds on a 60-slide deck is real main-thread work on the
 * one surface that must never stutter. The split depends only on the deck, so the caller
 * memoizes it once and each poll costs a single `getAllKeys` plus a set intersection.
 */
export function spokenSentencesPerSlide(
	texts: string[],
	opts?: { terms?: ReadonlyMap<string, string>; lang?: string },
): string[][] {
	return texts.map((t) => spokenSentences(t, opts?.terms, opts?.lang));
}

export async function narrationReadiness(perSlide: string[][]): Promise<number[]> {
	const empty = perSlide.map(() => 0);
	if (!narrationCacheEnabled()) return empty;
	const voice = await getVoice();
	if (!voice) return empty;
	let rung: string;
	try {
		rung = voice.rung();
	} catch {
		return empty;
	}
	if (!CLOCKED_RUNGS.has(rung)) return empty; // no clocked voice → nothing to be ready
	// The SAME key playback looks up, from the voice model's OWN builder. Reconstructing it
	// here is the bug that made `auto` lookahead inert (#1352 review) — and the cache key is
	// a JSON array, so a hand-built string would never match on a single sentence.
	const all = [...new Set(perSlide.flat())].filter(Boolean);
	if (!all.length) return empty;
	const keyOf = (s: string) => voice.clipKey(s);
	const ready = await readyKeys(all.map(keyOf));
	// A FRACTION per slide, not a boolean: a half-fetched slide fills its segment halfway, so
	// the rail's prefetch edge advances smoothly instead of flipping segments on and off.
	// A contentless slide has nothing to fetch, so it counts as fully ready — it must not read
	// as a gap in the runway.
	return perSlide.map((sentences) => {
		if (sentences.length === 0) return 1;
		let have = 0;
		for (const sentence of sentences) if (ready.has(keyOf(sentence))) have++;
		return have / sentences.length;
	});
}

/**
 * Collapse per-slide cached fractions into the rail's prefetch FRONT — a fractional slide
 * index marking how far narration can play, FROM WHERE THE DECK IS NOW, without stalling.
 *
 * Contiguous by construction: it accumulates whole slides while they are fully cached, adds
 * the partial fraction of the first incomplete one, and stops there. A slide cached AFTER a
 * gap is deliberately not counted — you would stall at the gap before ever reaching it, so
 * including it would draw runway that does not exist.
 *
 * The scan STARTS at the playhead, not at slide 0. Scanning from 0 made the runway mean
 * "how far from the top of the deck", which is not a question anyone is asking mid-delivery,
 * and it collapsed the signal in two everyday cases (red team, #1352): jumping to slide 10
 * pinned the front at 10 even with the next five slides fully warm, and ONE sentence that
 * never landed early on pinned it for the entire rest of the deck. In both, the prefetch
 * edge sat exactly on the frozen progress edge — so a stall looked identical to a crash,
 * which is the one thing this indicator exists to tell apart.
 *
 * `progressFront` is a slide INDEX, so within the current slide the prefetch edge can still
 * sit behind the progress edge when that slide is only partly cached. That is honest — you
 * really will stall there — and the taller progress fill covers it either way.
 */
export function prefetchFrontOf(fractions: number[], progressFront = 0): number {
	const start = Math.max(0, Math.floor(progressFront));
	let front = start;
	for (let i = start; i < fractions.length; i++) {
		const f = fractions[i];
		if (f >= 1) {
			front = i + 1;
			continue;
		}
		front = i + Math.max(0, Math.min(1, f));
		break;
	}
	return Math.max(front, progressFront);
}

/** The active voice's latency key — the identity `resolveLookahead` sizes the prefetch
 *  window from. Bridged through the SAME shared voice-model instance playback records
 *  against, so the reader and the writer can never key differently. '' when no voice has
 *  loaded (callers then get the default window). */
export async function narrationLatencyKey(): Promise<string> {
	try {
		return (await getVoice())?.latencyKey() ?? '';
	} catch {
		return '';
	}
}

/**
 * The SELECTED voice as Present's voice pill names it, live: "Heart · on-device", "Eve · OpenRouter",
 * or "Loading voice… 42%" while the selected voice warms (a read waits for it, visibly). Null until
 * the voice module answers, and when the selection cannot speak (captions only).
 */
export function useSelectedVoiceLabel(): { label: string | null; loading: boolean; progress: number | null } {
	// `progress` (0–1, or null when the loader reports none) feeds Present's load ring (PresentOverlay VoiceLoadRing).
	const [out, setOut] = React.useState<{ label: string | null; loading: boolean; progress: number | null }>({ label: null, loading: false, progress: null });
	React.useEffect(() => {
		let live = true;
		let seq = 0;
		const read = () => {
			const mine = ++seq;
			voiceAvailability().then((a) => {
				if (!live || mine !== seq) return;
				const r = a.readiness;
				if (!r) return setOut({ label: null, loading: false, progress: null });
				if (r.state === 'warming') return setOut({ label: `Loading voice…${r.progress != null ? ` ${Math.round(r.progress * 100)}%` : ''}`, loading: true, progress: r.progress ?? null });
				if (r.state !== 'ready') return setOut({ label: null, loading: false, progress: null });
				const where = r.provider === 'kokoro' ? 'on-device' : r.provider === 'gemini' ? 'Gemini' : 'OpenRouter';
				setOut({ label: `${voiceDisplayName(r.voice)} · ${where}`, loading: false, progress: null });
			});
		};
		read();
		window.addEventListener('db-voice-changed', read);
		window.addEventListener('db-model-changed', read);
		return () => {
			live = false;
			window.removeEventListener('db-voice-changed', read);
			window.removeEventListener('db-model-changed', read);
		};
	}, []);
	return out;
}

/**
 * Raised when the selected voice cannot speak for a reason the author must hear about (a retired
 * model, no credit or quota): `{ message, description }` for one notice. An event the Studio
 * shell turns into the notice, because importing the notice kernel here would split it into a
 * chunk of its own on two routes (docs/route-budget.json).
 */
export const VOICE_NOTICE_EVENT = 'feybon:voice-notice';
const voiceProviderName = (p: string) => (p === 'gemini' ? 'Gemini' : 'OpenRouter');
function voiceNotice(message: string, description?: string) {
	window.dispatchEvent(new CustomEvent(VOICE_NOTICE_EVENT, { detail: { message, description } }));
}

/** Live voice status — which rung is active, what's ready/cached/supported. */
export async function voiceAvailability(): Promise<VoiceAvailability> {
	const v = await getVoice();
	return (
		v?.availability?.() ?? {
			rung: 'silent', openRouterReady: false, kokoroReady: false, kokoroCached: false, kokoroSupported: false, webgpu: false, speechAllowed: false,
		}
	);
}

/** The catalog, plus WHY it is the size it is. `reachable: false` means we never heard back —
 *  the roster is unknown, not known-empty. Callers that render an explanation need the
 *  difference; callers that just want a list can read `models`. */
export type TtsCatalog = { models: OrVoiceModel[]; reachable: boolean };

/**
 * The OpenRouter TTS-capable model catalog — id/name/pricing/live-published `voices` roster per
 * model. `voices` is the single source of truth every voice dropdown derives from
 * (tts-voice-catalog.ts).
 *
 * BOUNDED. `listOpenRouterVoiceModels` already degrades a FAILED fetch to `[]`, but a fetch
 * that never settles — a blackholed request behind a captive portal or a corporate proxy,
 * rather than a refused one — leaves that promise pending forever, and every caller
 * distinguishes "still loading" from "nothing there" by exactly that. The export panel then sat
 * on `models === null` indefinitely and rendered its empty-roster copy ("this model hasn't
 * published a voice list"), blaming the model for the network.
 *
 * REACHABILITY IS RETURNED SEPARATELY rather than encoded as an empty array, and that is the
 * point of this shape. Racing a timeout that resolves `[]` makes "we gave up" and "OpenRouter
 * published no speech models" the same value, so a caller explaining the emptiness has to guess
 * — and would confidently say "couldn't reach the catalog" about a catalog it reached. That is
 * the same class of lie this bound was added to remove, one layer down. An empty roster from a
 * live answer is `{models: [], reachable: true}`; a timeout is `{models: [], reachable: false}`.
 */
export async function listTtsCatalog(): Promise<TtsCatalog> {
	try {
		const m = await import('@/playground/voice-model.js');
		const TIMED_OUT = Symbol('tts-catalog-timeout');
		let timer: ReturnType<typeof setTimeout> | undefined;
		const raced = await Promise.race([
			m.listOpenRouterVoiceCatalog(),
			// Cleared below rather than left to fire into a settled race — a pending timer per
			// call is harmless but pointless, and on a surface that remounts it is noise.
			new Promise<typeof TIMED_OUT>((res) => {
				timer = setTimeout(() => res(TIMED_OUT), CATALOG_TIMEOUT_MS);
			}),
		]);
		clearTimeout(timer);
		// A hang is silence too — the upstream promise is memoized and keeps running, so a later
		// caller can still get the real answer once it lands.
		return raced === TIMED_OUT ? { models: [], reachable: false } : (raced as TtsCatalog);
	} catch {
		return { models: [], reachable: false };
	}
}

/**
 * The roster alone, UNBOUNDED — and the missing bound is the point.
 *
 * The Workspace's TTS settings panel fetches once and guards with `if (models) return`, and
 * `[]` is truthy, so whatever it is handed first is final for the life of the mount. Feeding it
 * the bounded answer turned a slow-but-working catalog into a permanently empty, disabled voice
 * roster at the 6s mark — the panel then blames the model for a list that had arrived two
 * seconds later and was sitting memoized. That is strictly worse than waiting, because it is
 * wrong rather than pending, and it is a surface this change had no business touching.
 *
 * So the timeout stays where it earns its keep: on the export panel, which has an explanation
 * to render and a spend button underneath it. A caller with nothing to explain waits.
 * (A blackholed fetch can still hang this one forever. That is the behavior it has always had,
 * not something introduced here, and fixing it means giving that panel a retry — its own
 * change.)
 */
/**
 * Correct a stored voice id the live roster no longer lists (a provider rename such as Grok's
 * "Eve" -> "eve", a dropped voice, or an unset voice that would fall back to an id this model
 * does not publish), so storage, the Workspace and synthesis all use the same, valid id. A
 * NORMALIZATION write (lib/model-selection.js normalizeStoredVoice): it never changes which
 * provider or model is selected. A catalog that cannot be reached changes nothing.
 */
export async function normalizeVoiceSelection(models?: OrVoiceModel[]): Promise<boolean> {
	const list = models ?? (await listTtsModels());
	if (!list.length) return false;
	const sel = readVoiceSelection();
	let changed = false;
	const fix = (provider: string, storedModel: string, effectiveModel: string, stored: string, fallback: string) => {
		const roster = voicesForModel(effectiveModel, list.find((m) => m.id === effectiveModel)?.voices ?? []);
		if (!roster.length) return;
		const current = stored || fallback;
		if (roster.some((x) => x.id === current)) return;
		changed = normalizeStoredVoice({ provider, model: storedModel, from: stored, to: resolveVoice(roster, current) }) || changed;
	};
	const or = sel.provider === 'openrouter' ? { model: sel.model, voice: sel.voice } : sel.last.openrouter;
	// The cheapest-voice default picks its own valid voice (voice-model.js orVoice), so only a model
	// the author chose, or the hosted-Kokoro default, is checked here.
	if (or && (or.model || or.voice)) fix('openrouter', or.model, or.model || KOKORO_MODEL_ID, or.voice, or.model ? '' : 'af_heart');
	const k = sel.provider === 'kokoro' ? { model: sel.model, voice: sel.voice } : sel.last.kokoro;
	if (k?.voice) fix('kokoro', k.model, KOKORO_MODEL_ID, k.voice, 'af_heart');
	return changed;
}

/** The Gemini voice catalog on the author's own Gemini key: the live TTS models, curated as a
 *  preference (provider-registry.js), and the live prebuilt voices. Empty without a key. */
export async function geminiVoiceCatalog(): Promise<{ models: { id: string; name: string; curated: boolean }[]; voices: string[]; records: GeminiVoiceRecord[]; reachable: boolean }> {
	const key = readProviderKey('gemini');
	if (!key) return { models: [], voices: [], records: [], reachable: false };
	try {
		const [vm, reg] = await Promise.all([import('@/playground/voice-model.js'), import('@/lib/provider-registry.js')]);
		const c = await vm.listGeminiVoiceCatalog(key);
		return { ...c, models: reg.curate(c.models, reg.CURATED.voice.gemini, { perFamily: 1 }) };
	} catch {
		return { models: [], voices: [], records: [], reachable: false };
	}
}

export async function listTtsModels(): Promise<OrVoiceModel[]> {
	try {
		const m = await import('@/playground/voice-model.js');
		return await m.listOpenRouterVoiceModels();
	} catch {
		return [];
	}
}

/** How long to wait for the TTS catalog before calling it unreachable. Generous enough that a
 *  slow-but-working link still populates the picker, short enough that a hung one does not sit
 *  behind a misleading message. */
const CATALOG_TIMEOUT_MS = 6000;

/**
 * The voice a webpage export BAKES with — an identity chosen at export time, not read off
 * the workspace prefs at synthesis time.
 *
 * Why it is its own type rather than "whatever the ladder picks". The baked voice stops
 * being a property of the listener's settings and becomes a property of the ARTIFACT (the
 * design doc's question 4): the recipient has no key, so the deck can only speak in the
 * voice it left with. That makes the choice worth surfacing — and it must not write back to
 * the workspace, because picking a different narrator for one board deck is not a decision
 * to re-record every future rehearsal in that voice.
 *
 * OPENROUTER ONLY, and this is the one real constraint. The on-device Kokoro rung needs an
 * ~80 MB model, is desktop-only, and returns WAV — several times the bytes of the same
 * sentence as mp3, in a file the author is being asked to consent to the size of. The cloud
 * rung serves the SAME Kokoro model (`hexgrad/kokoro-82m`, the default here and by a wide
 * margin the cheapest speech model OpenRouter lists), so choosing it costs an author who
 * rehearsed on-device their voice's continuity, not the voice itself.
 */
export type BakeVoice = {
	/** Which tier the clips live under. `'openrouter'` is the default; `'kokoro'` is the
	 *  on-device rung, and BOTH can synthesize at export time when their rung is ready — the
	 *  on-device one for free. See `onDeviceBakeVoice` and `synthBakeClip`. */
	rung?: VoiceTier;
	model: string;
	voice: string;
	speed: number;
};

/** The export's narrator: the VOICE MODEL the author selected in Workspace › AI, on its own route
 *  (2026-11-08-studio-ai-routes-ux.md §3). A deck ships sounding like the rehearsal; the export
 *  has no narrator picker of its own. Kokoro on this device, a Gemini key, or OpenRouter. `model:
 *  ''` lets the voice model fill in the route's default, the same identity read-aloud keys on. */
export async function defaultBakeVoice(): Promise<BakeVoice> {
	const sel = readVoiceSelection();
	if (sel.provider === 'kokoro') return onDeviceBakeVoice();
	const v = await getVoice();
	const speed = v?.speedPref() ?? 1;
	// Resolved the way the Gemini rung resolves it, so the label and the price name the model that will speak.
	if (sel.provider === 'gemini') return { rung: 'gemini', model: sel.model || v?.geminiModel?.() || '', voice: sel.voice || v?.geminiVoice?.() || '', speed };
	return { rung: 'openrouter', model: v?.orModel() ?? '', voice: v?.orVoice() ?? '', speed };
}

/**
 * The identity the ON-DEVICE rung's clips live under — the author's Kokoro voice, as
 * rehearsed. A first-class narrator for this export, offered whenever the rung is available.
 *
 * The design's answer to "whose voice" assumed a key, and the first build hard-coded the
 * cloud rung, which locked out the author who had ALREADY fully synthesized a deck — 100% of
 * the bytes on their own disk, 0% of the feature, on the rung that exists precisely so no key
 * is needed. That was fixed by admitting this identity READ-ONLY, and only when no cloud key
 * existed at all.
 *
 * Both halves of that narrowing are now gone (#1462 item 2). It is no longer read-only — the
 * size objection behind the refusal was that this rung returns WAV, and it does not any more
 * (see `synthBakeClip`). And it is no longer conditional on having NO key: gating it on
 * `cloudReady === false` meant an author who had a key AND had rehearsed the whole deck
 * on-device was measured against the cloud voice, quoted for 100% of a deck already sitting on
 * their disk, and told they could "pick the voice you rehearsed in, to pay nothing" — advice
 * the panel made impossible to take. Having a key is not a reason to be billed for audio you
 * already own.
 */
export async function onDeviceBakeVoice(): Promise<BakeVoice> {
	const v = await getVoice();
	return { rung: 'kokoro', model: 'hexgrad/kokoro-82m', voice: v?.kokoroVoice() ?? '', speed: v?.speedPref() ?? 1 };
}

/**
 * The clip-store keys a deck's sentences live under FOR A CHOSEN VOICE — from the voice
 * model's own builder, never assembled here.
 *
 * The key is a content-complete JSON array (voice-model.js › clipKey), so a key rebuilt by
 * hand matches nothing and reads as "nothing cached" forever — which on this path would not
 * merely under-report, it would re-synthesize and re-bill a deck that was already prepared.
 * Same builder, or no lookup.
 *
 * Index-aligned to the input. Returns empty rows when no voice model is reachable.
 */
export async function bakeClipKeys(perSlide: string[][], voice: BakeVoice): Promise<string[][]> {
	const v = await getVoice();
	if (!v?.clipKeyFor) return perSlide.map(() => []);
	try {
		const rung = voice.rung ?? 'openrouter';
		return perSlide.map((sentences) => sentences.map((text) => v.clipKeyFor({ rung, model: voice.model, voice: voice.voice, speed: voice.speed, text })));
	} catch {
		return perSlide.map(() => []);
	}
}

/**
 * Synthesize ONE sentence in the chosen bake voice. One attempt — the caller owns the retry
 * policy (see narration-bake.ts). Never throws.
 *
 * BOTH RUNGS CAN SYNTHESIZE NOW, and the on-device one is free. This used to be cloud-only,
 * for two stated reasons, and only one of them survived:
 *
 *  · "It returns WAV — several times the bytes of the same sentence as mp3, in a file whose
 *    size the author is being asked to consent to." No longer true of what SHIPS. That audio
 *    is compressed on its way into the exported file (narration-bake.ts's `attach`), at the
 *    same bitrate class as the cloud roster. The clip on the device is still uncompressed —
 *    deliberately, since the store feeds playback — but the size objection was always about the
 *    artifact, and there it is gone, and with it the reason to lock a free narrator out of the
 *    one surface where a free narrator matters most.
 *
 *  · "It needs an ~80 MB model resident, and is desktop-only." Still true — and it is a
 *    PRECONDITION, not a reason to refuse. So the gate is `kokoroReady`: the model is loaded
 *    right now. An export must never silently trigger an 80 MB download; if the rung is merely
 *    CACHED rather than loaded, this still refuses and says how to fix it.
 */
export async function synthBakeClip(text: string, voice: BakeVoice, signal?: AbortSignal, timeoutMs?: number): Promise<{ ok: boolean; bytes: Bytes | null; key: string; error?: string }> {
	const v = await getVoice();
	if (!v?.synthFor) return { ok: false, bytes: null, key: '', error: 'voice unavailable' };
	const rung = voice.rung ?? 'openrouter';
	if (rung === 'kokoro' && !v.availability?.().kokoroReady) {
		return { ok: false, bytes: null, key: '', error: 'the on-device voice is not loaded, so it can only ship what it already prepared — summon it in the Workspace, then re-run this export' };
	}
	try {
		return await v.synthFor({ rung, model: voice.model, voice: voice.voice, speed: voice.speed, text, signal, timeoutMs });
	} catch (e) {
		return { ok: false, bytes: null, key: '', error: (e as Error)?.message || 'synth failed' };
	}
}

export async function ttsOrVoice(): Promise<string> { return (await getVoice())?.orVoice() ?? ''; }
export async function setTtsOrVoice(v: string): Promise<void> { (await getVoice())?.setOrVoice(v); }
export async function ttsOrModel(): Promise<string> { return (await getVoice())?.orModel() ?? ''; }
export async function setTtsOrModel(id: string): Promise<void> { (await getVoice())?.setOrModel(id); }
export async function ttsKokoroVoice(): Promise<string> { return (await getVoice())?.kokoroVoice() ?? ''; }
export async function setTtsKokoroVoice(v: string): Promise<void> { (await getVoice())?.setKokoroVoice(v); }
export async function ttsSpeed(): Promise<number> { return (await getVoice())?.speedPref() ?? 1; }
export async function setTtsSpeed(n: number): Promise<void> { (await getVoice())?.setSpeed(n); }

/** Summon the on-device Kokoro model (the deliberate ~80 MB download). Never throws. */
export async function loadTtsKokoro(onProgress?: (p: VoiceLoadProgress) => void, signal?: AbortSignal): Promise<boolean> {
	const v = await getVoice();
	if (!v) return false;
	try {
		return await v.loadKokoro(onProgress, signal);
	} catch {
		return false;
	}
}

// A pre-generated, committed sample plays as a plain <audio> element — same-origin,
// no network latency, no live API cost, and it keeps working even if the live
// model is later pulled from OpenRouter's catalog. Bounded to 10s (generous for a
// few-second clip) so a genuinely broken/missing file still resolves rather than
// hanging the "Playing…" button — the same never-leave-the-UI-stuck principle as
// the live path's synth-phase timeout.
// The <audio> element playing the current cached sample + a resolver for its pending
// promise, tracked so a NEW preview (or stopTtsPreview) can barge in on it — otherwise
// rapidly clicking ▶ down a voice list would overlap several samples at once (the
// Suono/live path already barges in via previewHandle; this is the cached fast path's
// equivalent). Barge-in RESOLVES the interrupted promise as a (successful) stop, not an
// error — else its unfired 10s watchdog would later surface a spurious "timed out" toast.
let currentSampleAudio: HTMLAudioElement | null = null;
let resolveCurrentSample: ((res: { ok: boolean; error?: string }) => void) | null = null;
function stopLocalSample() {
	try {
		currentSampleAudio?.pause();
	} catch {
		/* best-effort */
	}
	currentSampleAudio = null;
	const resolve = resolveCurrentSample;
	resolveCurrentSample = null;
	resolve?.({ ok: true }); // settle the interrupted preview cleanly — barged, not failed
}
function playLocalSample(url: string): Promise<{ ok: boolean; error?: string }> {
	return new Promise((resolve) => {
		let settled = false;
		const finish = (res: { ok: boolean; error?: string }) => {
			if (settled) return;
			settled = true;
			if (resolveCurrentSample === finish) resolveCurrentSample = null;
			resolve(res);
		};
		try {
			stopLocalSample(); // barge-in on a prior cached sample
			const audio = new Audio(url);
			currentSampleAudio = audio;
			resolveCurrentSample = finish;
			const done = (res: { ok: boolean; error?: string }) => {
				if (currentSampleAudio === audio) currentSampleAudio = null;
				finish(res);
			};
			audio.onended = () => done({ ok: true });
			audio.onerror = () => done({ ok: false, error: 'cached sample failed to load' });
			audio.play().catch((e) => done({ ok: false, error: String((e as Error)?.message || e) }));
			setTimeout(() => done({ ok: false, error: 'cached sample timed out (10s)' }), 10_000);
		} catch (e) {
			finish({ ok: false, error: String((e as Error)?.message || e) });
		}
	});
}

/** Play a short sample with an explicit rung + voice + speed (bypasses the auto
 *  ladder). `model` is optional but needed for the cache lookup on the cloud rung
 *  (the on-device rung is always Kokoro, no ambiguity) — a curated voice at the
 *  default speed plays a committed local sample first, no live call at all; an
 *  uncurated voice or a non-default speed falls back to the live path as before.
 *
 *  `speed` is CLAMPED to 1 when the target model's speed param is verified to do
 *  nothing (speedSupported — tts-voice-catalog.ts). Without this, `speed` is a
 *  single cross-model preference (unlike voice, it's never reset when the model
 *  changes — see TtsSettings.tsx's pickOrModel) — pick 1.3x on Kokoro, then Play
 *  a CACHED voice on Grok/Gemini/Orpheus/CSM/Voxtral, and cachedSampleUrl's own
 *  `speed !== 1` check (it only serves the free static asset at the default
 *  speed) silently forces a live, billed OpenRouter call for a model where that
 *  speed value could never have sounded any different anyway. This PR's own
 *  Speed-section redesign made the leak WORSE: it removed the slider (the one
 *  visible cue a stale non-default speed was even set) for exactly these models
 *  (Munger-inversion finding, 2026-07-11 — see the decision doc). */
export async function previewTtsVoice(o: { rung: VoiceTier; voice?: string; model?: string; speed?: number }): Promise<{ ok: boolean; error?: string }> {
	const model = o.rung === 'kokoro' ? KOKORO_MODEL_ID : o.model || '';
	const speed = speedSupported(model) ? (o.speed ?? 1) : 1;
	const cached = o.voice ? cachedSampleUrl(model, o.voice, speed) : null;
	if (cached) {
		const res = await playLocalSample(cached);
		if (res.ok) return res;
		// A cached file existing but failing to play (network hiccup fetching the
		// static asset, decode error) is rare — fall back to live rather than surface
		// a confusing error for a voice that's SUPPOSED to just work.
	}
	const v = await getVoice();
	if (!v) return { ok: false, error: 'voice unavailable' };
	// Live fallback (uncurated voice / non-default speed): voice-model now only SYNTHESIZES the sample
	// bytes; we play them on the shared Suono stage (the same engine the read-along uses) — voice-model
	// no longer owns any WebAudio playback. unlock() runs synchronously-ish on the gesture path.
	const stage = getStage();
	try {
		stage.unlock();
	} catch {
		/* best-effort */
	}
	const s = await v.synthSample({ ...o, speed });
	if (!s.ok || !s.bytes) return { ok: false, error: s.error || 'no audio returned' };
	return playPreviewBytes(stage, s.bytes, s.key);
}

/**
 * Speak ONE line in the reader's current voice — the Terms editor's ▶, so an author hears how a term
 * will be said before a slide uses it. `text` is already the SPOKEN form (the editor runs it through
 * Cadenza with the deck's terms). Uses the same ladder a read uses (`synthOne`), and the browser
 * speechSynthesis rung plays itself when that is the active one. Never throws.
 */
export async function speakLinePreview(text: string, lang?: string): Promise<{ ok: boolean; error?: string }> {
	const line = String(text ?? '').trim();
	if (!line) return { ok: false, error: 'nothing to say' };
	const v = await getVoice();
	if (!v) return { ok: false, error: 'voice unavailable' };
	const stage = getStage();
	try {
		stage.unlock();
	} catch {
		/* best-effort */
	}
	const s = await v.synthOne({ text: line });
	if (!s) return { ok: false, error: 'no voice is ready' };
	if (!s.bytes) {
		v.speakThis(line, undefined, lang); // the speechSynthesis rung: it plays itself
		return { ok: true };
	}
	return playPreviewBytes(stage, s.bytes, s.key);
}

/** Play preview bytes on the shared stage: barge in on any earlier preview, and report a clip that
 *  never ends (a context stuck suspended) instead of hanging the caller's "Playing…" state. */
async function playPreviewBytes(stage: Stage, bytes: Bytes, key: string): Promise<{ ok: boolean; error?: string }> {
	try {
		previewHandle?.stop(); // barge-in on a prior sample
		const clip = await stage.decode(bytes, key);
		const handle = stage.play(clip);
		previewHandle = handle;
		let playTimer: ReturnType<typeof setTimeout> | undefined;
		// Watchdog: a decoded clip that never reaches 'ended' means the context is stuck suspended
		// (iOS, no gesture) — report it rather than hang the "Playing…" button.
		const res = await Promise.race<{ ok: boolean; aborted?: boolean; error?: string }>([
			handle.done,
			new Promise((r) => {
				playTimer = setTimeout(() => r({ ok: false, error: 'no sound — audio ' + (stage.state ? stage.state() : 'unavailable') }), 8000);
			}),
		]);
		clearTimeout(playTimer);
		handle.stop(); // idempotent: no-op on natural end, but STOPS the orphaned source if the watchdog won
		if (previewHandle === handle) previewHandle = null;
		if (res.aborted) return { ok: true }; // stopped by the user, not an error
		return res.ok ? { ok: true } : { ok: false, error: res.error || 'playback failed' };
	} catch (e) {
		return { ok: false, error: String((e as Error)?.message || e) };
	}
}

/** Stop any in-flight preview — called on TTS settings unmount so a sample started
 *  just before the Workspace sheet closes doesn't keep playing (mirrors
 *  useReadAloud's own unmount cleanup, above). Never throws. */
export async function stopTtsPreview(): Promise<void> {
	try {
		previewHandle?.stop(); // the Suono-played sample audition
		previewHandle = null;
	} catch {
		/* best-effort */
	}
	stopLocalSample(); // the cached <audio> fast path
	const v = await getVoice();
	try {
		v?.stop(); // also cancel any speechSynthesis-rung preview
	} catch {
		/* best-effort */
	}
}
