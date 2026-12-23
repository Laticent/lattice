import { describe, expect, it } from 'vitest';
import { isBlankDeck } from '@/lib/deck-empty';
import { BLANK_DECK_RE, bootPhonePane, PHONE_PANE_KEY, readPhonePane, writePhonePane } from './boot-pane';

// The seed's pattern and the app's rule must give the same answer, or the pre-paint shell draws one pane and the app
// mounts the other: the flip this module exists to remove.
const CASES = [
	'',
	' ',
	'\n\n',
	'﻿',
	'---\npalette: cuoio\n---\n',
	'---\npalette: cuoio\n---',
	'---\r\npalette: cuoio\r\n---\r\n\r\n',
	'﻿---\nsize: 4:3\n---\n  \n',
	'---\n---\n',
	'---\na: 1\n---\n---\n',
	'---\na: 1\n---\n# Title\n',
	'---\na: 1\n---foo\n',
	'--- \na: 1\n---\n',
	'# Title',
	'---',
	'---\n',
	'Hello\n---\n',
	'---\na: 1\n\n---\n\n\n',
	'---\na: |\n  x\n---\n\t\n',
	'---\na: 1\n---\n<!-- note -->\n',
];

describe('boot pane', () => {
	const re = new RegExp(BLANK_DECK_RE);
	it.each(CASES.map((c) => [JSON.stringify(c), c]))('the seed pattern agrees with isBlankDeck for %s', (_, c) => {
		expect(re.test(c)).toBe(isBlankDeck(c));
	});

	it('opens an empty deck in Compose and a deck with slides in Preview', () => {
		expect(bootPhonePane('')).toBe('edit');
		expect(bootPhonePane('---\npalette: cuoio\n---\n')).toBe('edit');
		expect(bootPhonePane('# One\n\n---\n\n# Two')).toBe('preview');
	});

	it('opens Preview for text the tab has not read yet', () => {
		expect(bootPhonePane(null)).toBe('preview');
		expect(bootPhonePane(undefined)).toBe('preview');
	});

	it('remembers the pane for the deck it was left on, and for no other deck', () => {
		localStorage.removeItem(PHONE_PANE_KEY);
		expect(readPhonePane('a')).toBeNull();
		writePhonePane('a', 'edit');
		expect(readPhonePane('a')).toBe('edit');
		expect(readPhonePane('b')).toBeNull();
		writePhonePane('b', 'preview');
		expect(readPhonePane('a')).toBeNull();
		expect(readPhonePane('b')).toBe('preview');
	});

	it('reads a corrupt or foreign record as nothing remembered', () => {
		for (const raw of ['{', '"edit"', '{"deck":"a","pane":"source"}', '{"deck":1,"pane":"edit"}']) {
			localStorage.setItem(PHONE_PANE_KEY, raw);
			expect(readPhonePane('a')).toBeNull();
		}
	});
});
