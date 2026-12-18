/**
 * Deck → LTT: the producer the exported HTML player embeds (LTT step 2,
 * engineering/decisions/2026-09-24-lattice-timing-track.md §6 and §8; the format is
 * engineering/ltt.md).
 *
 * It takes what a narration bake already holds, per slide: the narration text, the Cadenza
 * track built from it, and one clip per cue where audio ships. It adds what only the export
 * knows: which slides open a section (the arrival hold is the section hold there), the deck's
 * pace beats, and the slide count. It returns a canonical LTT, checked by `validateLtt`, so a
 * producer bug fails the export loudly instead of shipping a file no reader accepts.
 *
 * Pure apart from the digest, which the caller injects: `node:crypto` in Node,
 * `crypto.subtle` in a browser (engineering/ltt.md §Staleness). This module runs in both, inside
 * the player-core bundle the Studio imports.
 *
 * @typedef {import('@laticent/battuta').Ltt} Ltt
 * @typedef {import('@laticent/battuta').CaptionTrack} CaptionTrack
 *
 * @typedef {object} NarratedSlide
 * @property {string} text            the exact string handed to `buildTrack`
 * @property {CaptionTrack} track     the track Cadenza built from it
 * @property {Array<null | {src: string, clip: string, leadMs?: number}>} [clips]
 *   one entry per cue, index-aligned to `track.cues`; null for a cue with no audio
 * @property {Array<{start: number, end: number, weight: number}>} [emphasis]
 *   the emphasis spans `buildTrack` was given for `text`, if any. They are hashed with the text,
 *   so re-weighting a phrase reads as a changed segment (engineering/ltt.md §Staleness)
 *
 * @typedef {object} DeckLttInput
 * @property {string} id                                  the deck's name, for `source.id`
 * @property {Array<NarratedSlide | null | undefined>} slides  index-aligned to the deck's slides
 * @property {number} slideCount                          the rendered deck's slide count
 * @property {(i: number) => boolean} isSection           does slide i (0-based) open a section
 * @property {{slide: number, section: number, leave?: number}} beats     the arrival holds, and the
 *   leave beat after a slide's last sentence (ms; absent reads as 0)
 * @property {{pace?: string, deckPace?: string, lang?: string, terms?: object}} inputs
 *   `terms` is the deck's term registry as a plain object; this module hashes it
 * @property {{model: string, voice: string, speed: number} | null} [voice]  what spoke the clips
 * @property {{greeting?: Record<'morning'|'afternoon'|'evening'|'neutral', NarratedSlide>,
 *   closing?: NarratedSlide, gapMs?: number} | null} [bookends]
 *   what the deck says before slide 1 and after the last slide (`greeting:` / `closing:`,
 *   lib/core/resolve-bookends.mjs). The greeting carries all four variants because the viewer's
 *   clock picks one where the deck plays
 * @property {string} engine                              the timing engine's hash (`ENGINE_HASH`)
 * @property {(text: string) => Promise<string>} sha256Hex  SHA-256 of a string's UTF-8 bytes, hex
 */

import { canonicalJson, segmentHashInput, validateLtt } from '@laticent/battuta';
import { interCueGapMs } from '@laticent/cadenza';

/** The `src` an HTML export gives clip `n` of audio block `block` (engineering/ltt.md §Encodings). */
export function exportClipSrc(block, n) {
	return `#lp-audio/${block}/${n}`;
}

/** Round every time in a track to whole milliseconds, which the core requires. A Cadenza track
 *  built with emphasis can carry fractions; rounding keeps order because it never reverses two
 *  times. `duration` is then the rounded end of the last cue, as the spec defines it. */
function wholeMs(track) {
	const cues = track.cues.map((c) => {
		const cue = {
			display: c.display,
			words: c.words.map((w) => {
				const word = { display: w.display, spoken: w.spoken, start: Math.round(w.start), end: Math.round(w.end), charOffset: w.charOffset };
				if ('weight' in w) word.weight = w.weight;
				return word;
			}),
			start: Math.round(c.start),
			end: Math.round(c.end),
			charOffset: c.charOffset,
		};
		if ('endsParagraph' in c) cue.endsParagraph = c.endsParagraph;
		if ('weight' in c) cue.weight = c.weight;
		return cue;
	});
	return { cues, duration: cues.length ? cues[cues.length - 1].end : 0 };
}

/**
 * Build a deck's LTT.
 * @param {DeckLttInput} p
 * @returns {Promise<Ltt>}
 */
export async function deckLtt(p) {
	const inputs = { engine: p.engine, pace: p.inputs.pace || 'moderate' };
	if (p.inputs.deckPace) inputs.deckPace = p.inputs.deckPace;
	if (p.inputs.lang) inputs.lang = p.inputs.lang;
	// The map is hashed, not embedded: an input only has to say whether it CHANGED.
	const terms = p.inputs.terms;
	if (terms && Object.keys(terms).length) inputs.terms = `sha256:${await p.sha256Hex(canonicalJson(terms))}`;
	// One call per slide, and no closure inside this loop. Safari's engine (JavaScriptCore) can keep
	// a closure bound to an EARLIER pass of a loop in an async function once the loop has awaited:
	// under load, slide 1's clip list collected the clips of slides 14 to 30, and those slides
	// shipped silent (2026-12-12, share-narration-rate-limit.spec.ts on webkit-phone). A function
	// call gets a fresh scope every time, and `cueClips` is a plain loop, so nothing can bind late.
	const segments = [];
	for (let i = 0; i < p.slideCount; i++) segments.push(await slideSegment(p, inputs, i));
	const ltt = { format: 'ltt', version: '1.0', unit: 'ms', source: { kind: 'deck', id: p.id || 'deck' }, inputs, seekable: true, segments };
	const bookends = await deckBookends(p, inputs);
	if (bookends) ltt.bookends = bookends;
	const problems = validateLtt(ltt);
	if (problems.length) throw new Error(`deckLtt: the LTT this deck produced is not valid:\n  ${problems.slice(0, 8).join('\n  ')}`);
	return ltt;
}

/** Slide `i`'s segment: a hold when it says nothing, else its track, tail and clips. Its own
 *  function so each slide gets a fresh scope (see the loop in `deckLtt`). */
async function slideSegment(p, inputs, i) {
	// Play speaks slide 1 at once; every later slide waits one hold when it ARRIVES, narrated or
	// not, and the hold is the arriving slide's (engineering/ltt.md §The transport, rules 1–2).
	const hold = i === 0 ? 0 : Math.round(p.isSection(i) ? p.beats.section : p.beats.slide);
	const s = p.slides[i];
	const at = { slide: i + 1 };
	const id = `d${i + 1}`;
	if (!s?.track?.cues.length) return { id, kind: 'hold', at, hold };
	const track = wholeMs(s.track);
	const seg = {
		id,
		kind: 'slide',
		at,
		// Emphasis goes with the text, as the tour recorder hashes it: a deck's slide is one line.
		// No spans hashes exactly as before, so a deck without emphasis keeps its hashes.
		hash: `sha256:${await p.sha256Hex(segmentHashInput(s.text, inputs, s.emphasis?.length ? [s.emphasis] : undefined))}`,
		basis: 'estimate',
		hold,
		track,
		tail: slideTailMs(track.cues[track.cues.length - 1], p.beats.leave),
	};
	const clips = cueClips(s.clips, track.cues.length);
	if (clips.length) {
		if (!p.voice) throw new TypeError(`deckLtt: slide ${i + 1} ships audio, but no voice says what spoke it`);
		seg.audio = { voice: { model: p.voice.model, voice: p.voice.voice, speed: p.voice.speed }, clips };
	}
	return seg;
}

/** The breath after a slide's last sentence: the same formula, and the same three arguments, as
 *  the breath between sentences (Cadenza's `interCueGapMs`, which `buildTrack` spaces by), but
 *  never shorter than the pace's LEAVE beat, so a closing line lands before the next slide appears
 *  instead of the flip cutting it off (`paceBeatMs('leave')`, 2026-09-27). The leave beat replaces
 *  only the plain breath: a weighted closing line (a coda) keeps its emphasis hold ON TOP, so it
 *  still earns the extra beat it was given. */
function slideTailMs(last, leave) {
	const display = last.words[last.words.length - 1]?.display ?? '';
	const plain = interCueGapMs(display, !!last.endsParagraph, 1);
	const emphasis = interCueGapMs(display, !!last.endsParagraph, last.weight) - plain;
	return Math.max(0, Math.round(Math.max(leave ?? 0, plain) + emphasis));
}

/** The audio layer's clips for a track of `cueCount` cues: clip `k` speaks cue `k`, a missing clip
 *  leaves its cue silent, and a clip past the last cue is dropped. A plain loop, with no closure
 *  (see the loop in `deckLtt`). */
function cueClips(list, cueCount) {
	const clips = [];
	const n = Math.min(list?.length ?? 0, cueCount);
	for (let k = 0; k < n; k++) {
		const c = list[k];
		if (!c) continue;
		const clip = { cue: k, src: c.src, clip: c.clip };
		if (Number.isFinite(c.leadMs) && Math.round(c.leadMs) > 0) clip.lead = Math.round(c.leadMs);
		clips.push(clip);
	}
	return clips;
}

/** The greeting variants, in the order a file lists them. */
const GREETING_VARIANTS = ['morning', 'afternoon', 'evening', 'neutral'];

/**
 * The deck's bookends (engineering/ltt.md §Bookends), or null when it has none. Each is laid out
 * as a narrated slide is: `hold`, its track, `tail`. A greeting ships only when all four variants
 * have something to say, because a player that picked a missing one would greet nobody.
 */
async function deckBookends(p, inputs) {
	const b = p.bookends;
	if (!b) return null;
	const gap = Math.max(0, Math.round(Number.isFinite(b.gapMs) ? b.gapMs : 600));
	// The greeting speaks at once and breathes `gap` before slide 1; the closing waits `gap` after
	// the last slide and ends the deck when it is done.
	const one = async (s, id, label, hold, tail) => {
		if (!s?.track?.cues?.length) return null;
		const out = {
			id,
			kind: 'bookend',
			hash: `sha256:${await p.sha256Hex(segmentHashInput(s.text, inputs))}`,
			basis: 'estimate',
			hold,
			track: wholeMs(s.track),
			tail,
		};
		const clips = cueClips(s.clips, out.track.cues.length);
		if (clips.length) {
			if (!p.voice) throw new TypeError(`deckLtt: the ${label} ships audio, but no voice says what spoke it`);
			out.audio = { voice: { model: p.voice.model, voice: p.voice.voice, speed: p.voice.speed }, clips };
		}
		return out;
	};
	const res = {};
	if (b.greeting) {
		const g = {};
		for (const v of GREETING_VARIANTS) g[v] = await one(b.greeting[v], `greeting-${v}`, `${v} greeting`, 0, gap);
		if (GREETING_VARIANTS.every((v) => g[v])) res.greeting = g;
	}
	const closing = await one(b.closing, 'closing', 'closing', gap, 0);
	if (closing) res.closing = closing;
	return Object.keys(res).length ? res : null;
}
