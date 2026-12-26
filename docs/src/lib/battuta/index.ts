// FTT — the Feybon Timing Track. The public surface of `@laticent/battuta`.
//
// The format only: the types, a validator, the two encodings, and the timing functions a player
// reads it with (`makeCursor`, `positionAt`, `timeline`). No engine (that is Cadenza),
// no audio (Suono), no DOM, and no dependencies — this package imports nothing outside its own
// folder, and a boundary gate in tools/check-ownership.js holds it to that. The spec is
// spec/FTT-1.0.md; the JSON Schema beside this file is generated from `types.ts`.

export type { Active, Cursor } from './cursor.js';
export { makeCursor } from './cursor.js';
export type { PackedCue, PackedCueExtra, PackedFtt, PackedTrack, PackedWord, PackedWordExtra } from './encode.js';
export { pack, packTrack, unpack, unpackTrack } from './encode.js';
export { canonicalJson, segmentHashInput } from './hash.js';
export type { FttGreetingVariant, FttPhase, FttPosition, FttTimeline, FttTimelineEntry } from './position.js';
export { positionAt, timeline } from './position.js';
export type { FttStale } from './stale.js';
export { isStale } from './stale.js';
export { validateTrack } from './track.js';
export type {
	CaptionTrack,
	Cue,
	Ftt,
	FttAction,
	FttAfter,
	FttAudio,
	FttBasis,
	FttBeatIndex,
	FttBeatsAt,
	FttBookend,
	FttBookends,
	FttClip,
	FttDeckPace,
	FttGreeting,
	FttHash,
	FttHoldSegment,
	FttInputs,
	FttMotion,
	FttPace,
	FttSegment,
	FttSlideAt,
	FttSlideSegment,
	FttSource,
	FttStretchSegment,
	FttViewport,
	FttVoice,
	Word,
} from './types.js';
export { normalizeMatch, validateFtt } from './validate.js';

/** The spec version this package writes. It reads every 1.x file (spec/FTT-1.0.md §Versions). */
export const FTT_VERSION = '1.0';
