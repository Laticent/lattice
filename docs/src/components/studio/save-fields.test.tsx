import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { onHideOrShow, saveFieldsOnHide } from './save-fields';

// The page going away while somebody types (#4929). The real browsers are in e2e/words-kept.spec.ts; what they do not do on
// demand is here: Firefox cutting a save off as the tab closes.

let stop = () => {};
afterEach(() => {
	stop();
	cleanup();
	vi.restoreAllMocks();
});
const setup = () => {
	const onBlur = vi.fn();
	const onFocus = vi.fn();
	stop = saveFieldsOnHide();
	render(
		<>
			<textarea aria-label="Note" onBlur={onBlur} onFocus={onFocus} />
			<button type="button">Elsewhere</button>
		</>,
	);
	return { onBlur, onFocus, note: screen.getByLabelText('Note') };
};

describe('saveFieldsOnHide', () => {
	it('tells the field it was left when the page goes away', () => {
		const { onBlur, note } = setup();
		note.focus();
		window.dispatchEvent(new Event('pagehide'));
		expect(onBlur).toHaveBeenCalledTimes(1);
	});

	it('tells it again when the browser already did: Firefox can cut that save off', () => {
		const { onBlur, note } = setup();
		note.focus();
		note.blur();
		window.dispatchEvent(new Event('pagehide'));
		expect(onBlur).toHaveBeenCalledTimes(2);
	});

	it('saves again what is typed after the page came back, and nothing once the focus went elsewhere', () => {
		const { onBlur, note } = setup();
		note.focus();
		const hide = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
		document.dispatchEvent(new Event('visibilitychange'));
		hide.mockReturnValue('visible');
		document.dispatchEvent(new Event('visibilitychange'));
		expect(onBlur).toHaveBeenCalledTimes(1);
		fireEvent.input(note, { target: { value: 'more' } });
		window.dispatchEvent(new Event('pagehide'));
		expect(onBlur).toHaveBeenCalledTimes(2);
		screen.getByRole('button').focus();
		expect(onBlur).toHaveBeenCalledTimes(3);
		window.dispatchEvent(new Event('pagehide'));
		expect(onBlur).toHaveBeenCalledTimes(3);
	});

	it('gives the field its focus back when the page returns with the caret still in it', () => {
		const { onFocus, note } = setup();
		note.focus();
		expect(onFocus).toHaveBeenCalledTimes(1);
		const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
		document.dispatchEvent(new Event('visibilitychange'));
		state.mockReturnValue('visible');
		document.dispatchEvent(new Event('visibilitychange'));
		expect(onFocus).toHaveBeenCalledTimes(2);
		// The page is merely shown: nobody was told anything.
		document.dispatchEvent(new Event('visibilitychange'));
		expect(onFocus).toHaveBeenCalledTimes(2);
	});

	it('says that the page goes before any field is told it was left, whoever listened first', () => {
		const { onBlur, note } = setup();
		const order: string[] = [];
		onBlur.mockImplementation(() => order.push('left'));
		const off = onHideOrShow((away) => order.push(away ? 'going' : 'back'));
		note.focus();
		window.dispatchEvent(new Event('pagehide'));
		off();
		expect(order.indexOf('going')).toBeLessThan(order.indexOf('left'));
		expect(order).toContain('left');
	});
});
