import { describe, expect, it, vi } from 'vitest';
import { actionLive, actionRaise, dismissActionNotice, dismissNotice, notify, notifyAction, notifySticky } from '@/lib/notify';
import { findNotice, notices, noticeTexts, pressNotice } from './notices';

// Record mode (lib/notify.ts): every unit test gets a fresh log, and no pill is drawn.
describe('record mode', () => {
	it('logs each raise with its kind and actions, and draws nothing', () => {
		notify('Saved.', { description: 'two lines' });
		notifyAction('Logo style', { label: 'Undo', onClick: () => {} });
		notifySticky('This page is out of date.', { label: 'Reload', onClick: () => {} });
		expect(notices().map(({ kind, message, actions, open }) => ({ kind, message, actions, open }))).toEqual([
			{ kind: 'status', message: 'Saved.', actions: [], open: true },
			{ kind: 'action', message: 'Logo style', actions: ['Undo'], open: true },
			{ kind: 'sticky', message: 'This page is out of date.', actions: ['Reload', 'Close'], open: true },
		]);
		expect(findNotice('Saved')?.description).toBe('two lines');
		expect(document.querySelector('[data-sonner-toast], [data-sonner-toaster]')).toBeNull();
	});

	it("a sticky's close X is its Close button: pressing it closes the notice without running the action", () => {
		const onClick = vi.fn();
		notifySticky("Couldn't save a deck to this browser.", { tone: 'error' });
		expect(findNotice("Couldn't save")?.actions).toEqual(['Close']);
		pressNotice("Couldn't save", 'Close');
		expect(findNotice("Couldn't save")?.open).toBe(false);
		notifySticky('This page is out of date.', { label: 'Reload', onClick });
		pressNotice('out of date', 'Close');
		expect(onClick).not.toHaveBeenCalled();
		expect(findNotice('out of date')?.open).toBe(false);
		notifyAction('Logo style', { label: 'Undo', onClick: () => {} });
		expect(() => pressNotice('Logo style', 'Close')).toThrow(/has no "Close"/);
	});

	it('starts every test with an empty log', () => {
		expect(noticeTexts()).toEqual([]);
	});

	it('a raise closes the open notice of its own kind only', () => {
		notify('One.');
		notifyAction('Undoable', { label: 'Undo', onClick: () => {} });
		notify('Two.');
		expect(notices().map((n) => [n.message, n.open])).toEqual([
			['One.', false],
			['Undoable', true],
			['Two.', true],
		]);
	});

	it('presses an action once, closes its notice, and refuses a closed one', () => {
		const onClick = vi.fn();
		notifyAction('Pagination on', { label: 'Undo', onClick });
		const raise = actionRaise();
		expect(actionLive(raise)).toBe(true);
		pressNotice('Pagination on');
		expect(onClick).toHaveBeenCalledOnce();
		expect(actionLive(raise)).toBe(false);
		expect(() => pressNotice('Pagination on')).toThrow(/no longer on screen/);
	});

	it('a superseded action cannot be pressed, and dismissActionNotice leaves the newer one alone', () => {
		const first = vi.fn();
		const handle = notifyAction('First', { label: 'Undo', onClick: first });
		const raise = actionRaise();
		notifyAction('Second', { label: 'Undo', onClick: () => {} });
		dismissActionNotice(handle, raise);
		expect(findNotice('Second')?.open).toBe(true);
		expect(() => pressNotice('First')).toThrow(/no longer on screen/);
		expect(first).not.toHaveBeenCalled();
	});

	it('dismissNotice closes the notice it names', () => {
		const handle = notifySticky('Out of date', { label: 'Reload', onClick: () => {} });
		dismissNotice(handle);
		expect(findNotice('Out of date')?.open).toBe(false);
	});
});
