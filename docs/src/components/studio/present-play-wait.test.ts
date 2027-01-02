import { expect, it } from 'vitest';
import { type ReadingState, readingIsFinal } from './present-play-wait';

const early: ReadingState = { landed: false, adopted: false, arrived: true, stopWaiting: false, ownWords: false };

it('is not final before the full reading lands, nor before the reader has taken it', () => {
	expect(readingIsFinal(early)).toBe(false);
	expect(readingIsFinal({ ...early, landed: true })).toBe(false);
	expect(readingIsFinal({ ...early, landed: true, adopted: true })).toBe(true);
});

it('is final with no full reading when none is coming, or the slide has words of its own', () => {
	expect(readingIsFinal({ ...early, stopWaiting: true })).toBe(true);
	expect(readingIsFinal({ ...early, ownWords: true })).toBe(true);
});

it('once landed, a slide still arriving is not waited for: it takes the full reading as it arrives', () => {
	expect(readingIsFinal({ ...early, landed: true, arrived: false })).toBe(true);
	expect(readingIsFinal({ ...early, arrived: false })).toBe(false);
});
