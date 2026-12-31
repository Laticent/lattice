import { describe, expect, it } from 'vitest';
import { sameCaret } from './same-caret';

/** `|` is the caret. */
const at = (was: string, now: string) => {
	const [before, after] = was.split('|');
	const p = sameCaret(before + after, before.length, now);
	return `${now.slice(0, p)}|${now.slice(p)}`;
};

describe('sameCaret: the caret of an editor that is built again on a newer text', () => {
	it.each([
		['the same text', 'one tw|o', 'one two', 'one tw|o'],
		['my last letters are not in it', 'one QRS|\ntwo', 'one Q\ntwo', 'one Q|\ntwo'],
		['words came in above', 'one\ntwo|\nthree', 'one, more\ntwo\nthree', 'one, more\ntwo|\nthree'],
		['words came in below', 'one|\ntwo', 'one\ntwo, more', 'one|\ntwo, more'],
		['both: where the texts part', 'one QRS|\ntwo', 'one Q\ntwo, more', 'one Q|\ntwo, more'],
		['the text is gone', 'one|', '', '|'],
	])('%s', (_what, was, now, want) => expect(at(was, now)).toBe(want));
});
