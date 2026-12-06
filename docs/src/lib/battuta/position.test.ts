// @vitest-environment node
// The conformance fixtures (conformance/*.json) against the SOURCE of `positionAt` and `timeline`.
// The same fixtures run against the inlined, minified copy the exported player carries in
// test/unit/export/ltt-conformance.test.js, so the two cannot drift apart.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeCursor } from './cursor';
import { positionAt, timeline } from './position';
import type { Ltt, LttSegment } from './types';
import { validateLtt } from './validate';

type Probe = { segment: string; time: number; phase: string; cueIndex: number; wordIndex: number; trackTime: number; why: string; due?: number };
type Fixture = { name: string; ltt: Ltt; timeline: { duration: number; segments: { id: string; start: number; length: number }[] }; probes: Probe[] };

const dir = join(__dirname, 'conformance');
const fixtures: Fixture[] = readdirSync(dir)
	.filter((f) => f.endsWith('.json'))
	.map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));

describe('LTT conformance fixtures', () => {
	it('there are fixtures to run', () => expect(fixtures.length).toBeGreaterThanOrEqual(3));
	for (const f of fixtures) {
		describe(f.name, () => {
			it('is a valid LTT', () => expect(validateLtt(f.ltt)).toEqual([]));
			it('lays out on the timeline the player plays', () => expect(timeline(f.ltt)).toEqual(f.timeline));
			for (const p of f.probes) {
				it(`${p.segment} @ ${p.time} ${f.ltt.unit ?? "ms"} — ${p.why}`, () => {
					const seg = f.ltt.segments.find((s) => s.id === p.segment) as LttSegment;
					const got = positionAt(seg, p.time, undefined, f.ltt.unit);
					expect({ phase: got.phase, cueIndex: got.cueIndex, wordIndex: got.wordIndex, trackTime: got.trackTime }).toEqual({
						phase: p.phase,
						cueIndex: p.cueIndex,
						wordIndex: p.wordIndex,
						trackTime: p.trackTime,
					});
					if (p.due !== undefined) expect(got.due.length).toBe(p.due);
				});
			}
		});
	}
});

describe('positionAt', () => {
	it('keeps both silent-cue floors their length in any unit: 300 ms, and 900 ms for an empty estimate', () => {
		const H = `sha256:${'ab'.repeat(32)}`;
		const cue = (start: number, end: number) => ({ display: 'x', words: [{ display: 'x', spoken: 'x', start, end, charOffset: 0 }], start, end, charOffset: 0 });
		// A 100-unit estimate (under the floor) and an empty one, in each unit, written as the same length.
		for (const [unit, per] of [['ms', 1], ['us', 1000], ['ns', 1000000]] as const) {
			const seg = { id: 'd1', kind: 'slide' as const, at: { slide: 1 }, hash: H, basis: 'estimate' as const, hold: 0, track: { cues: [cue(0, 100 * per), cue(200 * per, 200 * per)], duration: 200 * per }, tail: 0 };
			expect(positionAt(seg, 0, undefined, unit).played, unit).toEqual([300 * per, 900 * per]);
		}
		// No unit is milliseconds.
		const ms = { id: 'd1', kind: 'slide' as const, at: { slide: 1 }, hash: H, basis: 'estimate' as const, hold: 0, track: { cues: [cue(0, 0)], duration: 0 }, tail: 0 };
		expect(positionAt(ms, 0).played).toEqual([900]);
	});

	const audio = fixtures.find((f) => f.name === 'deck, with audio and lead trim') as Fixture;
	const seg = audio.ltt.segments[0];

	it('a caller-supplied cursor is used as it stands — the player aligns its own as clips decode', () => {
		if (seg.kind !== 'slide') throw new Error('fixture shape');
		// An UNALIGNED cursor: the player before the clip's metadata arrives. The second word then
		// starts at the estimate's 500 ms, not the measured 750.
		const got = positionAt(seg, 600, makeCursor(seg.track));
		expect([got.cueIndex, got.wordIndex]).toEqual([0, 1]);
		// And the same cursor, aligned the way the player aligns it, agrees with the default.
		const cur = makeCursor(seg.track);
		cur.align(0, 0, 1546 - 46);
		expect(positionAt(seg, 600, cur)).toEqual(positionAt(seg, 600));
	});

	it('clamps a time before the segment, and past its end', () => {
		expect(positionAt(seg, -50).phase).toBe('cue');
		expect(positionAt(seg, Number.NaN).cueIndex).toBe(0);
		expect(positionAt(seg, 1e12).phase).toBe('end');
	});

	it('does not mutate the segment', () => {
		const before = JSON.stringify(seg);
		positionAt(seg, 900);
		timeline(audio.ltt);
		expect(JSON.stringify(seg)).toBe(before);
	});
});

describe('positionAt — a cue whose first word starts late', () => {
	it('shows none of the line as spoken until its first word starts, then the words in order', () => {
		// Red team, step 2: the fallback took "not this cue" to mean "past its end" and lit the whole
		// line before a word of it was spoken.
		const w = (display: string, start: number, end: number) => ({ display, spoken: display, start, end, charOffset: 0 });
		const seg: LttSegment = {
			id: 'd1',
			kind: 'slide',
			at: { slide: 1 },
			hash: `sha256:${'0'.repeat(64)}`,
			basis: 'estimate',
			hold: 0,
			tail: 0,
			track: { cues: [{ display: 'a b', words: [w('a', 100, 150), w('b', 200, 400)], start: 0, end: 400, charOffset: 0 }], duration: 400 },
		};
		expect([0, 50, 120, 250].map((t) => positionAt(seg, t).wordIndex)).toEqual([-1, -1, 0, 1]);
	});
});

describe('timeline', () => {
	it('refuses a file that is not seekable, rather than guessing a wait', () => {
		const tour = fixtures.find((f) => f.ltt.source.kind === 'tour') as Fixture;
		expect(() => timeline({ ...tour.ltt, seekable: false })).toThrow(/not seekable/);
	});
});

describe('bookends on the timeline', () => {
	const f = fixtures.find((x) => x.ltt.source.kind === 'deck' && x.ltt.seekable && !x.ltt.unit) as Fixture;
	const H = `sha256:${'ab'.repeat(32)}`;
	const track = (display: string, ms: number) => ({ cues: [{ display, words: [{ display, spoken: display, start: 0, end: ms, charOffset: 0 }], start: 0, end: ms, charOffset: 0 }], duration: ms });
	const line = (id: string, ms: number, hold: number, tail: number) => ({ id, kind: 'bookend' as const, hash: H, basis: 'estimate' as const, hold, track: track(id, ms), tail });
	const ltt: Ltt = {
		...f.ltt,
		bookends: {
			greeting: { morning: line('greeting-morning', 1000, 0, 600), afternoon: line('greeting-afternoon', 1100, 0, 600), evening: line('greeting-evening', 1200, 0, 600), neutral: line('greeting-neutral', 500, 0, 600) },
			closing: line('closing', 800, 600, 0),
		},
	};

	it('looks a greeting variant up on the file only, never its prototype', () => {
		// A plain-JS caller can pass any string. 'constructor' used to reach Object.prototype and
		// throw reading `duration`; now it is an unknown variant, which lays out no greeting.
		const tl = timeline(ltt, { greeting: 'constructor' as never });
		expect(tl.greeting).toBeUndefined();
		expect(tl.segments.map((s) => s.start)).toEqual(timeline(f.ltt).segments.map((s) => s.start));
	});

	it('lays a bookend out as a slide: hold, cues, tail', () => {
		const p = positionAt(ltt.bookends?.closing as never, 0);
		expect(p.wait).toBe(600);
		expect(p.length).toBe(600 + 800);
		expect(p.phase).toBe('hold');
	});

	it('puts the greeting at 0, shifts every slide by it, and ends with the closing', () => {
		const plain = timeline(f.ltt);
		const tl = timeline(ltt, { greeting: 'afternoon' });
		expect(tl.greeting).toEqual({ id: 'greeting-afternoon', start: 0, length: 1700 });
		expect(tl.segments.map((s) => s.start)).toEqual(plain.segments.map((s) => s.start + 1700));
		expect(tl.closing).toEqual({ id: 'closing', start: plain.duration + 1700, length: 1400 });
		expect(tl.duration).toBe(plain.duration + 1700 + 1400);
	});

	it('defaults to the neutral greeting, and can leave the bookends out', () => {
		expect(timeline(ltt).greeting?.id).toBe('greeting-neutral');
		expect(timeline(ltt, { bookends: false })).toEqual(timeline(f.ltt));
	});
});
