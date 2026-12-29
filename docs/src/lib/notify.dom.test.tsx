import { cleanup, fireEvent, render } from '@testing-library/react';
import { act } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/sonner';
import { __resetNotify, actionRaise, dismissActionNotice, dismissNotice, notify, notifyAction } from '@/lib/notify';
import { renderNotices } from '@/test/notices';

// This file tests the pill itself, so its toasts draw (src/test/notices.ts).
renderNotices();

// The sibling `notify.test.ts` stubs `toast` and asserts the options object —
// which is the right seam for the merge-by-id contract, and blind to the bug this
// file exists for. Sonner's exit-window race lives in its OWN store and timers, so
// catching it needs the real package, a real `<Toaster>`, and its real timers (run on a fake clock).
//
// This tier is jsdom, so it is the FAST arm, not the deciding one: no animation
// frames, no layout, and timers that are not the browser's. The exit-window and
// clicked-affordance claims are also driven in Chromium on the built Studio —
// `docs/e2e/status-pill.spec.ts`, "THE EXIT WINDOW, on the real surface" — where both
// are proven to fail against the defect each exists for. Change the window mechanics
// here and change them there too; neither tier alone is the evidence.

function pills(): string[] {
	return Array.from(document.querySelectorAll('[data-sonner-toast]')).map((p) => p.textContent ?? '');
}
/** Step the fake clock `ms` inside act(), so Sonner's timers and React's renders land together. */
async function tick(ms = 0): Promise<void> {
	await act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});
}

// Every test here runs on vi's fake clock: Sonner's dwell, its exit window, its frame-late
// dismiss and React's commits all land at the virtual millisecond the test names, so a window
// edge is hit exactly rather than hoped for on a loaded machine. A test that needs a narrower
// fake (no animation frames) installs its own.
const FAKE: Parameters<typeof vi.useFakeTimers>[0] = { toFake: ['setTimeout', 'clearTimeout', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] };

describe('the message kernel, against real Sonner', () => {
	beforeEach(() => {
		__resetNotify();
		vi.useFakeTimers(FAKE);
	});
	afterEach(() => {
		// Sonner's store is a module singleton that outlives the <Toaster> `cleanup()` unmounts, and
		// since 2.0.8 a newly mounted Toaster REPLAYS every toast still active in it. Dismiss them all,
		// so each test starts from an empty store rather than the previous test's pills.
		toast.dismiss();
		cleanup();
		vi.useRealTimers();
	});

	it('several messages in one tick leave a single pill, carrying the newest', async () => {
		render(<Toaster />);
		act(() => {
			notify('Deck created.');
			notify('Renamed to “Q3”.');
		});
		await tick(50);
		expect(pills()).toHaveLength(1);
		expect(pills().join('|')).toContain('Renamed to “Q3”.');
	});

	// The collapse above is a REPLACEMENT, so raising twice in one tick destroys the
	// first message — which is a hazard, not a feature, and Library's import funnel
	// walked into it: a `catch` naming the real reason, then a `finally` speaking
	// unconditionally, told the reader a corrupt file was empty. Library composes one
	// message now. This pins the hazard so the next caller meets it in a test.
	it('a second message in the same tick DESTROYS the first — compose, do not raise twice', async () => {
		render(<Toaster />);
		act(() => {
			notify('Import failed — invalid zip header.');
			notify('Nothing to import from that file.');
		});
		await tick(50);
		expect(pills().join('|')).not.toContain('invalid zip header');
	});

	it('renders a multi-line description as lines, not one run-on', async () => {
		render(<Toaster />);
		act(() => {
			notify('Nothing could be imported.', { description: 'Refused 2:\na — bad\nb — worse' });
		});
		await tick(50);
		const desc = document.querySelector('[data-description]');
		expect(desc).not.toBeNull();
		// Sonner renders the description as a BARE TEXT NODE — no <br>, no block
		// children — so the newlines survive only if something sets `white-space`.
		expect(desc?.children.length).toBe(0);
		expect(desc?.textContent).toContain('a — bad');
		// Only the class can be checked here: jsdom loads no Tailwind sheet, so
		// `getComputedStyle` returns '' for every utility. That the rule actually WINS
		// is a cascade question and is verified in a real browser by
		// `e2e/status-pill.spec.ts`, which reads the computed value off the real
		// import path — this repo has been bitten before by a class that matched and
		// silently lost (the radius override two files over, HARD RULE #26).
		expect(desc?.className).toContain('whitespace-pre-line');
	});

	// THE REGRESSION. Auto-close does not remove a toast; it starts a 200ms exit
	// animation and schedules `removeToast` for the end of it, matching BY ID. A
	// message raised on that id inside the window renders and is then deleted by the
	// PREVIOUS message's timer — it flashes and vanishes. Sharing one id is what
	// introduced this, so the id rotates once the pill is no longer live.
	it('a message raised while the previous pill is leaving is not swallowed', async () => {
		render(<Toaster />);
		act(() => {
			notify('First message.');
		});
		await tick(50);
		expect(pills().join('|')).toContain('First message.');

		// The window is 200ms wide and opens at the dwell's end. Overshoot it and the
		// pending removal has already fired, so the second message survives even with
		// the bug — a green test over a live defect. On the fake clock the re-raise lands
		// at exactly +2650 (plus the 50 above), inside the window by construction, where
		// real time had to measure the gap and fail on a box too loaded to land in it.
		// (Swept against a pinned fixed id: swallowed at +2622 and +2799, clean at +2854.)
		await tick(2650); // past the 2600ms dwell — the pill is mid-exit

		act(() => {
			notify('Second message.');
		});
		await tick(400); // past the previous toast's pending removal
		expect(pills().join('|')).toContain('Second message.');
	});

	// THE OTHER EDGE OF THE WINDOW (ci-flake-audit §3). Sonner publishes a toast a
	// macrotask late (`setTimeout` + `flushSync` in the Toaster's subscriber), so a message
	// raised a moment BEFORE the live pill's dwell ends reuses its id, and then the pill's
	// own close timer fires before the merge lands. The pill dies with the new text merged
	// into it, and the old raise's close callback, now superseded, used to leave the slot
	// marked live: the NEXT message reused the dying id too and vanished the same way.
	// studio-smoke caught it: "Generated .pricing-trio" landed 2.6 s after "Saved
	// .quarter-callout", and the "Saved .pricing-trio" that followed never showed.
	// Fake timers, because the order is the whole test: the raise must run in the same
	// tick as the close, ahead of it, which real time cannot schedule on purpose.
	it('a message raised just before the live pill closes, and the one after it, both survive', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
		try {
			render(<Toaster />);
			// Queued BEFORE the pill's own close timer exists, at the same due time, so it
			// runs first in that tick: the raise is ahead of the close, its publish behind it.
			act(() => {
				notify('Saved “.quarter-callout”.');
				setTimeout(() => notify('Generated “.pricing-trio”.'), 2600);
			});
			await act(async () => {
				vi.advanceTimersByTime(1);
			});
			expect(pills().join('|')).toContain('quarter-callout');
			await act(async () => {
				vi.advanceTimersByTime(2600);
			});
			await act(async () => {
				vi.advanceTimersByTime(400);
			});
			expect(pills().join('|'), 'the message raised as the old pill closed').toContain('Generated');
			act(() => {
				notify('Saved “.pricing-trio”.');
			});
			await act(async () => {
				vi.advanceTimersByTime(400);
			});
			expect(pills().join('|'), 'the message after it').toContain('Saved “.pricing-trio”.');
		} finally {
			vi.useRealTimers();
		}
	});

	// The same race, then the next message INSIDE the dying pill's 200 ms exit: the
	// studio-smoke timing, where Save finished about 100 ms after the generate's notice.
	it('the message after that race survives even inside the dying pill\'s exit window', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
		try {
			render(<Toaster />);
			act(() => {
				notify('Saved “.quarter-callout”.');
				setTimeout(() => notify('Generated “.pricing-trio”.'), 2600);
			});
			await act(async () => {
				vi.advanceTimersByTime(1);
			});
			await act(async () => {
				vi.advanceTimersByTime(2600 + 50);
			});
			act(() => {
				notify('Saved “.pricing-trio”.');
			});
			await act(async () => {
				vi.advanceTimersByTime(400);
			});
			expect(pills().join('|')).toContain('Saved “.pricing-trio”.');
		} finally {
			vi.useRealTimers();
		}
	});

	// The checker's three findings on trap 3, each against real Sonner.
	describe('after trap 3', () => {
		// An action pill A, then B raised in the tick A's 6 s dwell ends, ahead of A's close.
		const race = async (second: () => void) => {
			render(<Toaster />);
			act(() => {
				notifyAction('First?', { label: 'First', onClick: () => {} });
				setTimeout(second, 6000);
			});
			await act(async () => {
				vi.advanceTimersByTime(1);
			});
			await act(async () => {
				vi.advanceTimersByTime(6000);
			});
		};
		beforeEach(() => {
			vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
		});
		afterEach(() => vi.useRealTimers());

		it('a caller holding the dying id still retires the re-raised pill', async () => {
			let handle: string | number = '';
			// A status raise can land on a dying pill too; use an action so the handle path is the real one.
			render(<Toaster />);
			act(() => {
				notifyAction('Undo A.', { label: 'Undo', onClick: () => {} });
				setTimeout(() => {
					handle = notifyAction('Undo B.', { label: 'Undo', onClick: () => {} });
				}, 6000);
			});
			await act(async () => {
				vi.advanceTimersByTime(1);
			});
			await act(async () => {
				vi.advanceTimersByTime(6000 + 400);
			});
			expect(pills().join('|')).toContain('Undo B.');
			act(() => dismissNotice(handle));
			// The dismiss lands an animation frame late, and its 200 ms removal is scheduled by the
			// render that follows, so it takes two flushes.
			for (let i = 0; i < 3; i++) {
				await act(async () => {
					vi.advanceTimersByTime(300);
				});
			}
			expect(pills().join('|')).not.toContain('Undo B.');
		});

		it("runs a re-raised pill's action once, though two pills carry it for the exit window", async () => {
			let runs = 0;
			await race(() => notifyAction('Go?', { label: 'Go', onClick: () => runs++ }));
			const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-action]'));
			act(() => {
				for (const b of buttons) b.click();
			});
			expect(runs).toBe(1);
		});

	});

	// The loss needs Sonner's dismiss to arrive by animation frame, after the raise's publish has
	// merged into the pill it then deletes; the fake clock fakes the frame too, so that order holds.
	it('a dismiss and a raise of the same kind in one tick keep the raise', async () => {
		render(<Toaster />);
		let h: string | number = '';
		let r = 0;
		act(() => {
			h = notifyAction('Ann wants to join.', { label: 'Admit', onClick: () => {} });
			r = actionRaise();
		});
		await tick(50);
		act(() => {
			dismissActionNotice(h, r);
			notifyAction('Bob wants to join.', { label: 'Admit', onClick: () => {} });
		});
		await tick(300);
		await tick(300);
		// Live pills only: a pill being deleted keeps its text until its 200 ms removal.
		const live = Array.from(document.querySelectorAll('[data-sonner-toast]:not([data-removed="true"])')).map((p) => p.textContent ?? '');
		expect(live.join('|')).toContain('Bob wants to join.');
	});

	// The kinds are separate SLOTS, and this is the claim the Toaster's
	// `visibleToasts={3}` rests on: three kinds, one pill each, never a stack of
	// three arbitrary messages. A unit test sees the ids; only the DOM sees the count.
	it('a status message and an action pill coexist without evicting each other', async () => {
		render(<Toaster />);
		act(() => {
			notifyAction('Set pace to deliberate.', { label: 'Undo', onClick: () => {} });
			notify('Applied indaco.');
		});
		await tick(50);
		expect(pills()).toHaveLength(2);
		expect(pills().join('|')).toContain('Undo');
		expect(pills().join('|')).toContain('Applied indaco.');
	});

	// THE CLOSE PATH SONNER DOES NOT REPORT. Its action button runs the handler and
	// then `deleteToast()` with no `onDismiss`, so a slot that trusts the callbacks
	// stays `live` after a click, never rotates its id, and the NEXT message on that
	// kind is deleted by this one's still-pending removal — it flashes and vanishes.
	it('an action pill that was CLICKED does not swallow the next one', async () => {
		render(<Toaster />);
		act(() => {
			notifyAction('First action.', { label: 'Undo', onClick: () => {} });
		});
		await tick(50);
		const button = document.querySelector('[data-button]') as HTMLButtonElement;
		expect(button).not.toBeNull();
		act(() => button.click());
		await tick(20); // still inside the previous pill's 200ms removal window

		act(() => {
			notifyAction('Second action.', { label: 'Undo', onClick: () => {} });
		});
		await tick(400); // past that pending removal
		expect(pills().join('|')).toContain('Second action.');
	});

	it('a second action rewrites the first rather than stacking beside it', async () => {
		render(<Toaster />);
		act(() => {
			notifyAction('Set split to 40/60.', { label: 'Undo', onClick: () => {} });
		});
		await tick(50);
		act(() => {
			notifyAction('Set pace to deliberate.', { label: 'Undo', onClick: () => {} });
		});
		await tick(50);
		expect(pills()).toHaveLength(1);
		expect(pills().join('|')).toContain('Set pace to deliberate.');
	});

	// #4757. On a page that keeps freezing, the fade-in never starts: Sonner's pill stays at opacity 0 while its timer
	// runs, and it leaves unseen. Held at 0 here by a style the test owns; e2e/notices-render.spec.ts freezes a real page.
	describe('a notice nobody can see yet', () => {
		let veil: HTMLStyleElement;
		beforeEach(() => {
			veil = document.createElement('style');
			veil.textContent = '[data-sonner-toast] { opacity: 0 !important; }';
			document.head.append(veil);
		});
		afterEach(() => veil.remove());
		const live = () => Array.from(document.querySelectorAll('[data-sonner-toast]:not([data-removed="true"])')).map((p) => p.textContent ?? '').join('|');

		it.each([
			['a status notice', 2600, () => notify('Slow news.')],
			['an action notice', 6000, () => void notifyAction('Slow news.', { label: 'Undo', onClick: () => {} })],
		])('%s keeps its whole time until it shows', async (_, dwell, raise) => {
			render(<Toaster />);
			act(raise);
			await tick(20_000);
			expect(live(), 'still up: not seen yet').toContain('Slow news.');
			veil.remove();
			await tick(dwell - 100);
			expect(live(), 'its time began when it showed').toContain('Slow news.');
			await tick(400);
			expect(live(), 'and it ends').not.toContain('Slow news.');
		});

		// Sonner holds a pill for a pointer that enters the toasts or moves on them; the raise that gives a pill its time drops
		// that hold, so the wait must know of it, and of nothing more. `:hover` is stubbed true throughout, as WebKit leaves it.
		it.each([
			['a pointer that enters', true, (pill: Element) => pill.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }))],
			['a pointer that moves', true, (pill: Element) => pill.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }))],
			['a mouseover from another part of the toasts', false, (pill: Element) => pill.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: pill.parentElement }))],
			['a hover left behind by a tap', false, () => {}],
		])('%s holds it: %s', async (_, holds, point) => {
			render(<Toaster />);
			act(() => notify('Slow news.'));
			await tick(50);
			const pill = document.querySelector('[data-sonner-toast]') as HTMLElement;
			const list = pill.parentElement as HTMLElement;
			const matches = list.matches.bind(list);
			Object.defineProperty(list, 'matches', { value: (selector: string) => selector === ':hover' || matches(selector) });
			act(() => void point(pill));
			veil.remove();
			await tick(9000);
			expect(live().includes('Slow news.')).toBe(holds);
		});
	});

	// What waits for an Undo's end (a delete's purge) runs on the notice's own clock, so a late notice is a late purge.
	describe('onLapse', () => {
		const raise = (onLapse: () => void) => act(() => void notifyAction('Deleted “Q3”.', { label: 'Undo', onClick: () => {}, onLapse }));
		const veil = document.createElement('style');
		veil.textContent = '[data-sonner-toast] { opacity: 0 !important; }';
		afterEach(() => veil.remove());

		it('waits for a notice nobody has seen, then runs once, after its time and the grace', async () => {
			document.head.append(veil);
			const lapsed = vi.fn();
			render(<Toaster />);
			raise(lapsed);
			await tick(20_000);
			expect(lapsed).not.toHaveBeenCalled();
			veil.remove();
			await tick(6900);
			expect(lapsed).not.toHaveBeenCalled();
			await tick(300);
			expect(lapsed).toHaveBeenCalledTimes(1);
			await tick(20_000);
			expect(lapsed).toHaveBeenCalledTimes(1);
		});

		it('never runs once the button was pressed', async () => {
			const lapsed = vi.fn();
			render(<Toaster />);
			raise(lapsed);
			await tick(50);
			act(() => (document.querySelector('[data-button]') as HTMLButtonElement).click());
			await tick(20_000);
			expect(lapsed).not.toHaveBeenCalled();
		});

		it('waits while a pointer holds the notice open', async () => {
			const lapsed = vi.fn();
			render(<Toaster />);
			raise(lapsed);
			await tick(50);
			const list = document.querySelector('[data-sonner-toaster]') as HTMLElement;
			act(() => void fireEvent.mouseMove(list));
			await tick(20_000);
			expect(pills().join('|'), 'held open').toContain('Deleted “Q3”.');
			expect(lapsed, 'Undo still works').not.toHaveBeenCalled();
			act(() => void fireEvent.mouseLeave(list));
			await tick(8500);
			expect(lapsed).toHaveBeenCalledTimes(1);
		});

		it('runs with no Toaster on the page, where no notice ever shows', async () => {
			const lapsed = vi.fn();
			raise(lapsed);
			await tick(10_000);
			expect(lapsed).toHaveBeenCalledTimes(1);
		});

		it('still runs when another notice took its place before it showed', async () => {
			document.head.append(veil);
			const first = vi.fn();
			render(<Toaster />);
			raise(first);
			await tick(50);
			act(() => void notifyAction('Pagination off', { label: 'Undo', onClick: () => {} }));
			await tick(7100);
			expect(first).toHaveBeenCalledTimes(1);
		});
	});
});
