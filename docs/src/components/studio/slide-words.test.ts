import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { putLines, usePanelWords, type WriteSlide } from './slide-words';
import type { WaitingWords } from './waiting-words';

/** Presses "Put on this slide" for words of the slide itself, on a deck of the one slide `chunk`: what it answers, and the slide after. */
function put(chunk: string, words: Pick<WaitingWords, 'text' | 'was'>) {
	let slide = chunk;
	const onMutate: WriteSlide = (fn) => {
		slide = fn(slide);
		return true;
	};
	const { result } = renderHook(() => usePanelWords({ deckId: 'put', chunk, source: chunk, slideNumber: 1, onMutate }, 0));
	const landed = result.current.waiting.onPut({ id: 'w', field: 'text', slide: '', ...words });
	return { landed, slide };
}

describe('words of the slide itself, put on a slide', () => {
	afterEach(() => localStorage.clear());

	it.each([
		['cost', '# Prices\n\nLow costs win'],
		['AI', '# Retail\n\nMAIN point: retail'],
		['a plan', '# Next\n\nWe have a plan for it'],
		['a plan', '# Next\n\n<!-- @note{\na plan\n} -->\n\nbody'],
	])('%j is written on a slide that only has it inside other text: %j', (text, chunk) => {
		expect(put(chunk, { text, was: '' })).toEqual({ landed: true, slide: `${chunk}\n\n${text}` });
	});

	it('are written once: a slide that has them as lines of its own stays as it is', () => {
		const chunk = '# Next\n\n  - one\n  - two\n';
		expect(put(chunk, { text: '- one\n- two', was: '' })).toEqual({ landed: true, slide: chunk });
	});

	it.each([
		['-', '- My point', 'A well-known fact'],
		['1.', '1. Ship it', 'It is 41.5m long'],
		['Q', 'Q3 up', 'Quick wins'],
		['beta', 'beta MINE', 'beta one\n\nbeta two'],
		['beta', 'beta MINE', 'beta\n\nbeta'],
		['beta', 'beta MINE', '<!-- beta -->'],
	])('were typed in the line %j: %j never goes inside other text of %j, or in one of two such lines', (was, text, body) => {
		expect(putLines(`# X\n\n${body}\n`, { text, was })).toBe(`# X\n\n${body}\n\n${text}`);
	});

	it.each([
		['the line they were typed in', '# X\n\nbeta\n\ngamma\n', 'beta', 'beta MINE', '# X\n\nbeta MINE\n\ngamma\n'],
		['an empty bullet, where it is', '# X\n\n- one\n  -\n- two\n', '-', '- MINE', '# X\n\n- one\n  - MINE\n- two\n'],
		['a line with a note after it, which stays', '# X\n\nbeta <!-- @note{keep beta} -->\n', 'beta', 'beta MINE', '# X\n\nbeta MINE <!-- @note{keep beta} -->\n'],
		['two lines, and one more', '# X\n\n  - a\n  - b\n\nend\n', '- a\n- b', '- a1\n- b1\n- c', '# X\n\n  - a1\n  - b1\n- c\n\nend\n'],
	])('go back in %s', (_, slide, was, text, after) => {
		expect(putLines(slide, { text, was })).toBe(after);
	});
});
