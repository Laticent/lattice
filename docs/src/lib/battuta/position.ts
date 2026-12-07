// The timing functions: where in a segment a player is (`positionAt`), and where each segment
// starts on one timeline (`timeline`). spec/LTT-1.0.md §The timing functions is the contract;
// 2026-09-24-lattice-timing-track.md §5 is why the work splits this way.
//
// `positionAt` is INLINED into the exported HTML player by serializing its source, exactly as
// `makeCursor` is, because that script is CSP-hashed and cannot import. So every reference inside
// it is local, with ONE deliberate exception: when the caller does not pass a cursor, it builds one
// with `makeCursor`. A minifier renames that module-scope reference, so an inlined copy would call
// a name that does not exist. The player therefore ALWAYS passes its own cursor, and that branch
// never runs there. test/unit/export/inlinable-kernels.test.js pins both halves, against the
// minified output too. The same idiom as `keyAction`'s keymap default (lib/export/player-core.mjs).

import { type Cursor, makeCursor } from './cursor.js';
import type { LttAction, LttBookend, LttGreeting, LttSegment, LttUnit } from './types.js';

/** What a segment is doing at a moment. */
export type LttPhase = 'wait' | 'hold' | 'cue' | 'gap' | 'end';

/** Where in a segment a player is. */
export interface LttPosition {
	/** `wait` and `hold` come before the first cue (a stretch's recorded wait, a slide's arrival
	 *  hold); `cue` while a cue plays; `gap` in the breath after one; `end` once the segment is over. */
	phase: LttPhase;
	/** The cue playing, or whose breath is running. -1 before the first cue. */
	cueIndex: number;
	/** The word to show as spoken. It is held through every pause inside the segment and never goes
	 *  dark between words. -1 before the first cue. */
	wordIndex: number;
	/** The time on the segment's track (re-timed to measured clips where known) that this position
	 *  reads. A caption crawl or a highlight reads the track at this time. */
	trackTime: number;
	/** When each cue starts to play, from the segment's start. */
	onsets: number[];
	/** How long each cue plays: its measured speech, or its estimate with the silent-cue floor. */
	played: number[];
	/** The breath after each cue: the gap to the next one, and after a slide's last cue its `tail`. */
	gaps: number[];
	/** How long the segment waits before its first cue: a slide's `hold`, a stretch's `waited`. */
	wait: number;
	/** How long the segment plays: its wait or hold, every cue, and every breath. */
	length: number;
	/** The actions whose word has been reached, in the order the segment lists them. */
	due: LttAction[];
}

/**
 * Where in `segment` a player is, `t` after the segment starts, in the file's `unit`.
 *
 * It lays the segment out as the transport plays it (spec/LTT-1.0.md §The transport):
 *  - a slide first holds for `hold`, and a stretch for its recorded `waited` (0 if none);
 *  - a cue with a clip in the audio layer plays for its measured speech: `measured − lead`,
 *    or the track's estimate when no measurement has been recorded;
 *  - a cue with NO clip plays for its estimate, but never less than 300 ms, and 900 ms when the
 *    estimate is 0 (rule 4). Its words still run on the estimate, and the last one is held
 *    through the rest of the floor;
 *  - then the breath after the cue: the track's gap to the next cue, and after a slide's last cue,
 *    its `tail`. A stretch has no tail.
 *  - a BOOKEND (the greeting or the closing) lays out exactly as a slide: `hold`, its cues,
 *    then its `tail`.
 *
 * Every time, in and out, is in the file's `unit` (spec/LTT-1.0.md §The file). The two floors are
 * given in milliseconds and keep their length in any unit, so `unit` scales them; it defaults to
 * `ms`, the unit of a file that names none.
 *
 * `cursor` is the caller's own cursor over this segment's track, already re-timed to whatever
 * clips it has decoded (`cursor.align`). Pass it when you have one; a player must (see this file's
 * header). Without it, `positionAt` builds one and re-times each cue that has a `measured`.
 *
 * The layout itself comes back too — `wait`, and each cue's `onsets`, `played` and `gaps` — so a
 * transport arms its timers from THIS function rather than restating the rules. The exported player
 * does: its only timing of its own is the clip's end (rule 3).
 */
export function positionAt(segment: LttSegment | LttBookend, time: number, cursor?: Cursor, unit?: LttUnit): LttPosition {
	const t = Number.isFinite(time) && time > 0 ? time : 0;
	// Inline, not a helper: this function is serialized into the exported player (this file's header).
	const perMs = unit === 'ns' ? 1000000 : unit === 'us' ? 1000 : 1;
	if (segment.kind === 'hold') {
		return { phase: t < segment.hold ? 'hold' : 'end', cueIndex: -1, wordIndex: -1, trackTime: 0, onsets: [], played: [], gaps: [], wait: segment.hold, length: segment.hold, due: [] };
	}
	const lead = segment.kind === 'stretch' ? segment.waited || 0 : segment.hold;
	const clips = (segment.audio?.clips) || [];
	const byCue: Record<number, { measured?: number; lead?: number }> = {};
	for (let c = 0; c < clips.length; c++) byCue[clips[c].cue] = clips[c];
	let cur = cursor;
	if (!cur) {
		// Only reached when the caller passed no cursor — never inside the exported player.
		cur = makeCursor(segment.track);
		for (let m = 0; m < segment.track.cues.length; m++) {
			const measured = byCue[m]?.measured;
			if (typeof measured === 'number' && measured > 0) {
				cur.align(m, cur.track().cues[m].start, Math.max(1, measured - (byCue[m].lead || 0)));
			}
		}
	}
	const cues = cur.track().cues;
	const n = cues.length;
	const onsets: number[] = [];
	const played: number[] = [];
	const gaps: number[] = [];
	let at = lead;
	for (let k = 0; k < n; k++) {
		const d = cues[k].end - cues[k].start;
		onsets.push(at);
		played.push(byCue[k] ? d : d === 0 ? 900 * perMs : Math.max(300 * perMs, d));
		gaps.push(k < n - 1 ? Math.max(0, cues[k + 1].start - cues[k].end) : segment.kind === 'slide' || segment.kind === 'bookend' ? segment.tail : 0);
		at += played[k] + gaps[k];
	}
	const length = at;
	const actions = ('actions' in segment && segment.actions) || [];
	if (t < lead || !n) {
		return { phase: !n ? 'end' : segment.kind === 'stretch' ? 'wait' : 'hold', cueIndex: -1, wordIndex: -1, trackTime: n ? cues[0].start : 0, onsets: onsets, played: played, gaps: gaps, wait: lead, length: length, due: [] };
	}
	let i = 0;
	while (i < n - 1 && onsets[i + 1] <= t) i++;
	const x = t - onsets[i];
	const cue = cues[i];
	const phase: LttPhase = x < played[i] ? 'cue' : t < length ? 'gap' : 'end';
	// The crawl runs on the track: inside the cue's own span while it plays, then held at its end
	// through a silent cue's floor and the breath after it.
	const trackTime = cue.start + Math.min(x, cue.end - cue.start);
	// The lookup is the cursor's own, probed just inside the cue so a touching next cue cannot
	// answer for it. When it does not name a word of THIS cue, either the cue's first word has not
	// started yet (-1: nothing of this line is spoken — a producer may start a cue before its first
	// word, though Cadenza never does), or the track's final word has ended and is the one to hold.
	const hit = cur.at(Math.max(cue.start, Math.min(trackTime, cue.end - 1)));
	const word = hit && hit.cueIndex === i ? hit.wordIndex : trackTime < cue.words[0].start ? -1 : cue.words.length - 1;
	const due: LttAction[] = [];
	for (let a = 0; a < actions.length; a++) {
		if (actions[a].cue < i || (actions[a].cue === i && actions[a].word <= word)) due.push(actions[a]);
	}
	return { phase: phase, cueIndex: i, wordIndex: word, trackTime: trackTime, onsets: onsets, played: played, gaps: gaps, wait: lead, length: length, due: due };
}

/** One segment's place on a seekable file's timeline. */
export interface LttTimelineEntry {
	id: string;
	/** When the segment starts, from the start of the file. */
	start: number;
	/** How long it plays (`positionAt`'s `length`). */
	length: number;
}

/** A seekable file's timeline: its length, and where each segment and bookend starts. */
export interface LttTimeline {
	/** How long the whole file plays. */
	duration: number;
	segments: LttTimelineEntry[];
	greeting?: LttTimelineEntry;
	closing?: LttTimelineEntry;
}

/** Which greeting variant a timeline lays out. */
export type LttGreetingVariant = keyof LttGreeting;

/**
 * Lay a seekable file's segments end to end. With `positionAt`, this answers "what is on screen
 * at 0:42.300": find the entry whose span holds the time, then ask `positionAt` for
 * `time − start` inside it. Every time is in the file's `unit`.
 *
 * A deck's BOOKENDS ride outside `segments`, so `segments[i]` stays slide i + 1: when the file has
 * a greeting, `greeting` is its entry at 0 and every slide starts that much later; when it has a
 * closing, `closing` is its entry after the last slide. `opts.greeting` picks the variant to lay
 * out, `neutral` by default, because a timeline is for a surface with no viewer clock (a video).
 * `opts.bookends: false` lays out the slides alone.
 *
 * Throws on a file that is not seekable, because a wait of unknown length has no place on a
 * timeline, and guessing one would put every later segment at the wrong time.
 */
export function timeline(
	ltt: { seekable: boolean; unit?: LttUnit; segments: LttSegment[]; bookends?: { greeting?: LttGreeting; closing?: LttBookend } },
	opts: { greeting?: LttGreetingVariant; bookends?: boolean } = {},
): LttTimeline {
	if (!ltt || ltt.seekable !== true) throw new TypeError('timeline: this file is not seekable — some wait has no recorded length (engineering/ltt.md §seekable)');
	const segments: LttTimelineEntry[] = [];
	const ends = opts.bookends === false ? undefined : ltt.bookends;
	const variant = opts.greeting || 'neutral';
	// Own keys only: a plain-JS caller's `greeting: 'constructor'` must not reach the prototype.
	const hello = ends?.greeting && Object.hasOwn(ends.greeting, variant) ? ends.greeting[variant] : undefined;
	let at = 0;
	let greeting: LttTimelineEntry | undefined;
	if (hello) {
		greeting = { id: hello.id, start: 0, length: positionAt(hello, 0, undefined, ltt.unit).length };
		at = greeting.length;
	}
	for (const seg of ltt.segments) {
		const length = positionAt(seg, 0, undefined, ltt.unit).length;
		segments.push({ id: seg.id, start: at, length });
		at += length;
	}
	let closing: LttTimelineEntry | undefined;
	if (ends?.closing) {
		closing = { id: ends.closing.id, start: at, length: positionAt(ends.closing, 0, undefined, ltt.unit).length };
		at += closing.length;
	}
	return { duration: at, segments, ...(greeting ? { greeting } : {}), ...(closing ? { closing } : {}) };
}
