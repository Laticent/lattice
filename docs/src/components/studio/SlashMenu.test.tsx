// The `/` menu's state resets on EVERY edit of the text, including an edit away and back. The reset used to be an
// effect on the text, which rendered the whole chat panel twice per keystroke (studio.chat-typing-cost.test.tsx); the
// state is tagged with the edit it belongs to instead. Tagged with the TEXT, an edit away and back brought an old
// "no such action" note and an old highlighted row back (the checker on #4287).
import { act, renderHook } from '@testing-library/react';
import type * as React from 'react';
import { describe, expect, it } from 'vitest';
import { useSlashMenu } from './SlashMenu';
import { slashItems } from './slash-actions';
import type { StudioCommand } from './studio-commands';

const Icon = () => null;
const COMMANDS: StudioCommand[] = [
	{ id: 'present', label: 'Present', icon: Icon, group: 'actions', run: () => {} },
	{ id: 'new-deck', label: 'New deck', icon: Icon, group: 'actions', run: () => {} },
];

function setup(first: string) {
	const field = { current: null } as React.RefObject<HTMLTextAreaElement | null>;
	const hook = renderHook(({ input }) => useSlashMenu({ input, deckId: 'd', setInput: () => {}, getItems: () => slashItems(COMMANDS), field }), { initialProps: { input: first } });
	act(() => hook.result.current.fieldProps.onFocus());
	return hook;
}

describe('the / menu resets on every edit', () => {
	it('the "no such action" note does not come back when the text returns to what was sent', () => {
		const { result, rerender } = setup('/xyz more');
		act(() => {
			expect(result.current.resolve('/xyz more')).toBeNull();
		});
		expect(result.current.open).toBe(true); // the note is up
		rerender({ input: '/xyz mor' });
		expect(result.current.open).toBe(false);
		rerender({ input: '/xyz more' });
		expect(result.current.open).toBe(false);
	});

	it('the highlighted row goes back to the first after an edit away and back', () => {
		const { result, rerender } = setup('/');
		const key = (k: string) => ({ key: k, shiftKey: false, nativeEvent: { isComposing: false }, preventDefault: () => {} }) as unknown as React.KeyboardEvent<HTMLTextAreaElement>;
		const first = result.current.fieldProps['aria-activedescendant'];
		expect(first).toBeTruthy();
		act(() => {
			result.current.onKeyDown(key('ArrowDown'));
		});
		expect(result.current.fieldProps['aria-activedescendant']).not.toBe(first);
		rerender({ input: '/p' });
		rerender({ input: '/' });
		expect(result.current.fieldProps['aria-activedescendant']).toBe(first);
	});
});
