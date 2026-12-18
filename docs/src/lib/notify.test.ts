import { beforeEach, describe, expect, it, vi } from 'vitest';

// Sonner is a DOM-mounted singleton; what this module owns is the OPTIONS OBJECT
// it hands over, so the toast function is the seam worth stubbing.
const toast = Object.assign(vi.fn(), { dismiss: vi.fn() });
// The kernel raises through Sonner's typed raisers (`toast.info`, `toast.error`). Every raise lands on the one spy, and
// `raisers` records which typed raiser each call went through, since that is what picks the icon.
const raisers: string[] = [];
const typed = (name: string) => (...args: unknown[]) => {
	raisers.push(name);
	return toast(...args);
};
vi.mock('sonner', () => ({ toast: Object.assign(typed('toast'), { info: typed('info'), error: typed('error'), dismiss: (id: unknown) => toast.dismiss(id) }) }));

// This file tests what the kernel hands Sonner, so its toasts are not recorded (src/test/notices.ts).
const { renderNotices } = await import('@/test/notices');
renderNotices();
const { ACTION_DURATION, NOTICE_ID_PREFIX, STATUS_DURATION, __resetNotify, actionLive, actionRaise, dismissActionNotice, dismissNotice, notify, notifyAction, notifySticky } = await import('./notify');

/** The options object from the nth call (0-based). */
function opts(n: number): Record<string, unknown> {
	return toast.mock.calls[n]?.[1] as Record<string, unknown>;
}
/** Close the pill raised by the nth call, the way Sonner's own dwell would. */
function autoClose(n: number): void {
	(opts(n).onAutoClose as () => void)();
}

describe('notify — the status kind', () => {
	beforeEach(() => {
		toast.mockClear();
		__resetNotify();
	});

	it('writes consecutive messages to ONE id, so the second REPLACES the first', () => {
		notify('Deck created.');
		notify('Renamed to “Q3”.');
		expect(toast).toHaveBeenCalledTimes(2);
		expect(String(opts(0).id)).toContain(NOTICE_ID_PREFIX.status);
		// Same id both times is the whole mechanism: Sonner rewrites the existing
		// toast instead of stacking a second one.
		expect(opts(1).id).toBe(opts(0).id);
	});

	// THE REGRESSION GUARD. Sonner's auto-close starts a 200ms exit animation and
	// schedules `removeToast` for the end of it, matching BY ID. Reusing the id of a
	// pill that has just closed therefore renders the new message and then deletes
	// it 200ms later, on the PREVIOUS message's timer — a flash-and-vanish at an
	// ordinary working pace. The id must rotate once the pill is no longer live.
	// A placement is per message: the Share sheet raises a failure at the top, and the next plain
	// notice must not inherit it through Sonner's merge of a live id's options (trap 1).
	it('passes a placement, and clears it again for the next message on the same live pill', () => {
		notify('Webpage failed: the step “load the theme” did not finish within 60 s.', { position: 'top-center' });
		notify('Deck saved.');
		expect(opts(0).position).toBe('top-center');
		expect(opts(1).id).toBe(opts(0).id);
		expect('position' in opts(1)).toBe(true);
		expect(opts(1).position).toBeUndefined();
	});

	// A phone's toasts sit bottom-center (ui/sonner.tsx (5)), over the bottom controls of a full-screen surface (Present's
	// dock, a sheet's rows). A toast raised while one is open goes to the top; one that asks for a place keeps it.
	it('on a phone, sends a toast raised over a full-screen surface to the top, and only then', () => {
		const mm = window.matchMedia;
		const phone = (matches: boolean) => {
			window.matchMedia = ((q: string) => ({ matches: matches && q.includes('max-width: 600px'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
		};
		const present = document.createElement('div');
		present.setAttribute('role', 'dialog');
		present.setAttribute('aria-modal', 'true');
		try {
			phone(true);
			notify('Deck saved.');
			expect(opts(0).position).toBeUndefined();
			document.body.append(present);
			notify('Copied.');
			expect(opts(1).position).toBe('top-center');
			notify('Webpage failed.', { position: 'bottom-center' });
			expect(opts(2).position).toBe('bottom-center');
			phone(false);
			notify('Copied again.');
			expect(opts(3).position).toBeUndefined();
			present.remove();
			const sheet = document.createElement('div');
			sheet.dataset.slot = 'sheet-content';
			sheet.dataset.state = 'open';
			document.body.append(sheet);
			phone(true);
			notify('Shared.');
			expect(opts(4).position).toBe('top-center');
			sheet.dataset.state = 'closed';
			notify('Shared again.');
			expect(opts(5).position).toBeUndefined();
			sheet.remove();
		} finally {
			window.matchMedia = mm;
			present.remove();
		}
	});

	it('rotates the id once the pill has closed, so the next message is not swallowed', () => {
		notify('First message.');
		autoClose(0);
		notify('Second message.');
		expect(opts(1).id).not.toBe(opts(0).id);
	});

	it('rotates on a manual dismiss too, not only on the dwell expiring', () => {
		notify('First message.');
		(opts(0).onDismiss as () => void)();
		notify('Second message.');
		expect(opts(1).id).not.toBe(opts(0).id);
	});

	// A callback for an id the slot has already moved past must not mark the CURRENT
	// pill dead — that would rotate the next message onto a fresh id and put two pills
	// on screen where one was asked for.
	it('ignores a late close for an id the slot has already moved past', () => {
		notify('First message.');
		autoClose(0); // the first pill closes: the id rotates
		notify('Second message.');
		autoClose(0); // the first pill's callback again, late
		notify('Third message.');
		expect(opts(1).id).not.toBe(opts(0).id);
		expect(opts(2).id).toBe(opts(1).id);
	});

	// Trap 3 (ci-flake-audit §3). The first raise's close firing AFTER a rewrite was
	// raised onto its id is not stale: Sonner re-arms the timer whenever a rewrite lands,
	// so that close can only fire before the rewrite reached the pill, and the pill (with
	// the rewrite merged into it) is being deleted. The rewrite is raised again on a fresh
	// id, and the next message rewrites THAT pill in place: still one pill.
	it('raises a rewrite again on a fresh id when the pill it landed on closes', () => {
		notify('First message.');
		notify('Second message.'); // a rewrite, same id
		autoClose(0); // the first raise's close, before the rewrite reached the pill
		expect(opts(2).id).not.toBe(opts(1).id);
		expect(toast.mock.calls[2][0]).toBe('Second message.');
		notify('Third message.');
		expect(opts(3).id).toBe(opts(2).id);
	});

	// Sonner merges by id (`{...toast, ...data}`), so a key this function omits
	// would silently inherit the previous message's value — stale explanatory lines
	// riding along under new text, in the card shape rather than the capsule.
	it('passes `description` on every call, as undefined when there is none', () => {
		notify('Imported 2 themes.', { description: 'Refused scene-a — its motion plan is not valid.' });
		notify('Deck saved.');
		expect(opts(0).description).toBe('Refused scene-a — its motion plan is not valid.');
		expect('description' in opts(1)).toBe(true);
		expect(opts(1).description).toBeUndefined();
	});

	// PRESENT and undefined, not absent. An affordance keeps its own toast (see the
	// module header), and an omitted key is exactly what would let an `action` set by
	// another writer survive onto the next status message — the symptom the gotchas
	// entry names and prescribes this function as the fix for.
	it('clears any action rather than leaving the key off', () => {
		notify('Deck deleted.');
		expect('action' in opts(0)).toBe(true);
		expect(opts(0).action).toBeUndefined();
	});

	it('dwells for the Studio default, and honors an override', () => {
		notify('Deck saved.');
		notify('A longer read that needs longer on screen.', { duration: 8000 });
		expect(opts(0).duration).toBe(STATUS_DURATION);
		expect(opts(1).duration).toBe(8000);
	});
});

describe('the kinds are separate slots', () => {
	beforeEach(() => {
		toast.mockClear();
		__resetNotify();
	});

	// The whole reason `action` is a kind and not a flag: a status message must never
	// be able to replace a button the reader is reaching for.
	it('a status message does not touch the action pill', () => {
		notifyAction('Set pace to deliberate.', { label: 'Undo', onClick: () => {} });
		notify('Applied indaco.');
		expect(opts(1).id).not.toBe(opts(0).id);
		expect(String(opts(0).id)).toContain(NOTICE_ID_PREFIX.action);
		expect(String(opts(1).id)).toContain(NOTICE_ID_PREFIX.status);
	});

	// One at a time WITHIN a kind, though — the superseded Undo is a dead button.
	it('a second action rewrites the first, in place', () => {
		notifyAction('Set split to 40/60.', { label: 'Undo', onClick: () => {} });
		notifyAction('Set pace to deliberate.', { label: 'Undo', onClick: () => {} });
		expect(opts(1).id).toBe(opts(0).id);
	});

	it('sticky never expires and keeps its own slot', () => {
		notifySticky('This page is out of date.', { label: 'Reload', onClick: () => {} });
		notifyAction('Deleted.', { label: 'Undo', onClick: () => {} });
		notify('Applied indaco.');
		expect(opts(0).duration).toBe(Number.POSITIVE_INFINITY);
		const ids = new Set([opts(0).id, opts(1).id, opts(2).id]);
		expect(ids.size).toBe(3);
	});

	it('an action dwells for the unified duration', () => {
		notifyAction('Deleted.', { label: 'Undo', onClick: () => {} });
		expect(opts(0).duration).toBe(ACTION_DURATION);
	});

	it('hands back a handle the caller can retire early', () => {
		const h = notifyAction('Deleted.', { label: 'Undo', onClick: () => {} });
		dismissNotice(h);
		expect(toast.dismiss).toHaveBeenCalledWith(h);
	});
});

describe('actionLive — is this action pill still on screen', () => {
	beforeEach(() => {
		toast.mockClear();
		__resetNotify();
	});

	it('is true while it shows, false once it closes or a later pill replaces it', () => {
		notifyAction('Theme changed', { label: 'Undo', onClick: () => {} });
		const raise = actionRaise();
		expect(actionLive(raise)).toBe(true);
		notifyAction('Amina wants to join', { label: 'Admit', onClick: () => {} });
		expect(actionLive(raise)).toBe(false);
		const later = actionRaise();
		expect(actionLive(later)).toBe(true);
		(opts(1).onAutoClose as () => void)();
		expect(actionLive(later)).toBe(false);
	});
});

describe('dismissActionNotice — withdraw only your own action pill', () => {
	beforeEach(() => {
		toast.mockClear();
		toast.dismiss.mockClear();
		__resetNotify();
	});

	it('closes the pill while it is still the one on screen', () => {
		const id = notifyAction('Amina wants to join', { label: 'Admit', onClick: () => {} });
		dismissActionNotice(id, actionRaise());
		expect(toast.dismiss).toHaveBeenCalledWith(id);
	});

	it('leaves a LATER action pill alone, though it reuses the live id', () => {
		const id = notifyAction('Amina wants to join', { label: 'Admit', onClick: () => {} });
		const raise = actionRaise();
		const undo = notifyAction('Theme changed', { label: 'Undo', onClick: () => {} });
		expect(undo).toBe(id);
		dismissActionNotice(id, raise);
		expect(toast.dismiss).not.toHaveBeenCalled();
	});

	it('does nothing once the pill has already closed', () => {
		const id = notifyAction('Amina wants to join', { label: 'Admit', onClick: () => {} });
		const raise = actionRaise();
		(opts(0).onAutoClose as () => void)();
		dismissActionNotice(id, raise);
		expect(toast.dismiss).not.toHaveBeenCalled();
	});
});

describe('notify — the tone picks the raiser, and so the icon', () => {
	beforeEach(() => {
		toast.mockClear();
		raisers.length = 0;
		__resetNotify();
	});

	it('raises a plain notice through toast.info and an error through toast.error, for every kind', () => {
		notify('Saved.');
		notify('Could not save.', { tone: 'error' });
		notifyAction('Pagination off', { label: 'Undo', onClick: () => {} });
		notifyAction('Restore failed', { label: 'Retry', onClick: () => {}, tone: 'error' });
		notifySticky("Couldn't save a deck to this browser.", { tone: 'error' });
		expect(raisers).toEqual(['info', 'error', 'info', 'error', 'error']);
	});

	it('only a sticky carries the close X, and a sticky without a label carries no button', () => {
		notify('Saved.');
		notifyAction('Pagination off', { label: 'Undo', onClick: () => {} });
		notifySticky("Couldn't save a deck to this browser.", { tone: 'error' });
		notifySticky('This page is out of date.', { label: 'Reload', onClick: () => {} });
		expect([0, 1, 2, 3].map((i) => opts(i).closeButton)).toEqual([false, false, true, true]);
		expect(opts(2).action).toBeUndefined();
		expect((opts(3).action as { label: string }).label).toBe('Reload');
	});

	it('an error rewritten in place by a plain notice goes back to the info mark', () => {
		notify('Could not save.', { tone: 'error' });
		notify('Saved.');
		// Same live id: Sonner updates the toast in place, so the second raise must carry its own type.
		expect(opts(1).id).toBe(opts(0).id);
		expect(raisers).toEqual(['error', 'info']);
	});
});
