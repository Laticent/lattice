import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetOverlayBack, pushOverlayBack, useOverlayBack } from './overlay-back';

// The back-stack controller (#1226). These cases exist because the FIRST implementation
// passed review, passed jsdom, and failed on the device — it owned one history entry per
// open level from a `depth`-keyed effect, and the entries interleaved. So the assertions
// here are deliberately about HISTORY TRAFFIC (how many entries we push and pop), not
// just about whether `onBack` fires: the traffic is what got corrupted, and it is
// invisible to a test that only checks the callback.
//
// Driven through React on purpose. The decisive case is the drawer's own hand-off —
// `closeDrawerAndOpen` closes the drawer and opens the child in ONE commit — and that
// batching only exists when the hooks run inside a real render.

/** Both levels of the stack, driven from props. */
function Harness({ outer, inner, onOuter, onInner }: { outer: boolean; inner: boolean; onOuter: () => void; onInner: () => void }) {
	useOverlayBack(outer, onOuter);
	useOverlayBack(inner, onInner);
	return null;
}

let push: ReturnType<typeof vi.spyOn>;
let back: ReturnType<typeof vi.spyOn>;

/**
 * Let the controller's reconcile microtask run. The controller queues it (`queueMicrotask`) during the
 * commit or the popstate that scheduled it, before this is called, so a microtask queued here runs after
 * it: the queue is first in, first out. No clock is involved.
 */
const settle = () => new Promise<void>((r) => queueMicrotask(r));

/**
 * A history traversal, driven by hand — jsdom's `history.back()` does not reliably emit
 * `popstate`, and its timing is jsdom's rather than ours.
 *
 * BOTH halves matter, and a first version only did the second. A traversal moves the
 * current entry to the PREVIOUS one, which does not carry our marker; dispatching a bare
 * `popstate` while `history.state` still says `__feybonOverlayBack` models a browser
 * that does not exist, and it is what let a real defect hide — `adopt()` re-claiming an
 * entry the traversal had already spent. Clearing the state first is the whole difference
 * between a test that can tell the two orderings of `adopt()` apart and one that cannot.
 */
const traverse = async () => {
	history.replaceState(null, '');
	window.dispatchEvent(new PopStateEvent('popstate'));
	await settle();
};
/** The user pressed back. */
const userBack = traverse;
/** A traversal WE started has landed. */
const landTraversal = traverse;

beforeEach(() => {
	__resetOverlayBack();
	history.replaceState(null, '');
	// CALL THROUGH, deliberately. A first version mocked this to a no-op, which meant
	// `history.state` was never marked — so `adopt()` could not fire in ANY test, and the
	// one state transition that makes this module non-trivial was invisible to the whole
	// suite. It hid a real defect (see "re-arms after a deferred traversal"). Counting the
	// calls is the assertion; the marker has to be real for the assertion to mean anything.
	push = vi.spyOn(window.history, 'pushState');
	// Call-through is wrong here: a real jsdom `back()` would emit a popstate the
	// controller must swallow, and the timing of that is jsdom's, not ours. Counting the
	// call is the assertion; the swallow is exercised explicitly below.
	back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
});
afterEach(() => {
	push.mockRestore();
	back.mockRestore();
});

describe('a level that goes first (a guided tour)', () => {
	it('takes Back ahead of a sheet opened after it, leaves the sheet, and re-arms for it', async () => {
		const onTour = vi.fn(() => off());
		const onSheet = vi.fn();
		const off = pushOverlayBack(onTour, { top: true });
		await settle();
		render(<Harness outer={true} inner={false} onOuter={onSheet} onInner={() => {}} />);
		await settle();
		expect(push).toHaveBeenCalledTimes(1); // still one entry for both
		await userBack();
		expect(onTour).toHaveBeenCalledTimes(1);
		expect(onSheet).not.toHaveBeenCalled();
		await settle();
		expect(push).toHaveBeenCalledTimes(2); // the sheet has Back again
		await userBack();
		expect(onSheet).toHaveBeenCalledTimes(1);
	});

	it('ended another way, it takes its entry with it, once', async () => {
		const off = pushOverlayBack(() => {}, { top: true });
		await settle();
		off();
		off();
		await settle();
		expect(push).toHaveBeenCalledTimes(1);
		expect(back).toHaveBeenCalledTimes(1);
	});
});

describe('useOverlayBack', () => {
	it('owns exactly ONE history entry no matter how deep the stack goes', async () => {
		const noop = () => {};
		const { rerender } = render(<Harness outer={false} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(push).not.toHaveBeenCalled();

		// Drawer opens at its index → one entry.
		rerender(<Harness outer={true} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(push).toHaveBeenCalledTimes(1);

		// A door pushes a SECOND level. This is where the reverted version pushed a second
		// entry and then raced its own teardown rewinding the first.
		rerender(<Harness outer={true} inner={true} onOuter={noop} onInner={noop} />);
		await settle();
		expect(push).toHaveBeenCalledTimes(1);
		expect(back).not.toHaveBeenCalled();
	});

	it('publishes its settled state and a generation on <html>, for the e2e specs to wait on', async () => {
		const html = document.documentElement;
		const noop = () => {};
		const { rerender } = render(<Harness outer={true} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(html.dataset.overlayBack).toBe('1/1/0');
		const opened = Number(html.dataset.overlayBackGen);

		// A door: depth 2, still one owned entry, and a newer generation.
		rerender(<Harness outer={true} inner={true} onOuter={noop} onInner={noop} />);
		await settle();
		expect(html.dataset.overlayBack).toBe('2/1/0');
		expect(Number(html.dataset.overlayBackGen)).toBeGreaterThan(opened);

		// Everything closed: the entry is consumed, and the traversal we started is in flight until its popstate lands.
		rerender(<Harness outer={false} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(html.dataset.overlayBack).toBe('0/0/1');
		window.dispatchEvent(new PopStateEvent('popstate'));
		expect(html.dataset.overlayBack).toBe('0/0/0');
	});

	it('pops the INNERMOST level first, then closes the outer one', async () => {
		const onOuter = vi.fn();
		const onInner = vi.fn();
		const { rerender } = render(<Harness outer={true} inner={true} onOuter={onOuter} onInner={onInner} />);
		await settle();

		// Back inside a door pops the door, not the drawer.
		await userBack();
		expect(onInner).toHaveBeenCalledTimes(1);
		expect(onOuter).not.toHaveBeenCalled();

		// The door closes in response; the drawer is still open, so the entry re-arms.
		rerender(<Harness outer={true} inner={false} onOuter={onOuter} onInner={onInner} />);
		await settle();
		expect(push).toHaveBeenCalledTimes(2);

		// Back again closes the drawer itself.
		await userBack();
		expect(onOuter).toHaveBeenCalledTimes(1);
		expect(onInner).toHaveBeenCalledTimes(1);
	});

	it('leaves NO history residue when the sheet is closed by X or scrim', async () => {
		const noop = () => {};
		const { rerender } = render(<Harness outer={true} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(push).toHaveBeenCalledTimes(1);

		// Dismissed without a back gesture — the entry we own must be consumed, or the
		// user's NEXT back would be eaten by a drawer that is no longer on screen
		// (issue #1226, acceptance check 3).
		rerender(<Harness outer={false} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(back).toHaveBeenCalledTimes(1);

		// And the popstate that pop generates is bookkeeping, not a user gesture: it must
		// NOT be forwarded to a handler or counted as a new level.
		//
		// The handler has to be LIVE for this to mean anything. A first cut asserted on a
		// `vi.fn()` that was never registered with anything — it could not have been called
		// under any implementation, so it passed vacuously. Found by the independent
		// checker, in the same file whose own docblock congratulates itself for catching a
		// vacuous assertion elsewhere.
		const after = vi.fn();
		rerender(<Harness outer={true} inner={false} onOuter={after} onInner={noop} />);
		await settle();
		push.mockClear();
		await landTraversal();
		expect(after).not.toHaveBeenCalled();
	});

	it('nets out a close and an open that land in the SAME commit', async () => {
		// THE regression case. `closeDrawerAndOpen` runs `setMoreOpen(false)` and the
		// child's open in one batch, so React tears down one registration and sets up
		// another within a single commit. Reconciling synchronously would fire
		// `history.back()` for the momentarily-empty stack and land that queued pop on
		// the entry the child had just pushed — leaving `sentinel` true with no entry
		// actually owned, i.e. the next back gesture leaves the app. Exactly the failure
		// shape that got the first attempt reverted.
		const noop = () => {};
		const { rerender } = render(<Harness outer={true} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(push).toHaveBeenCalledTimes(1);

		// Drawer closes, child opens, one commit.
		rerender(<Harness outer={false} inner={true} onOuter={noop} onInner={noop} />);
		await settle();
		expect(back).not.toHaveBeenCalled();
		expect(push).toHaveBeenCalledTimes(1);
	});

	it('does not re-register when only the callback identity changes', async () => {
		// A fresh closure every render is the norm in this codebase (`() => onOpenChange(false)`
		// at some call sites, inline arrows at others). If that re-ran the effect, every
		// render would pop and re-push an entry — the other half of what made the first
		// attempt fragile.
		const { rerender } = render(<Harness outer={true} inner={false} onOuter={() => {}} onInner={() => {}} />);
		await settle();
		expect(push).toHaveBeenCalledTimes(1);

		for (let i = 0; i < 3; i += 1) {
			rerender(<Harness outer={true} inner={false} onOuter={() => {}} onInner={() => {}} />);
		}
		await settle();
		expect(push).toHaveBeenCalledTimes(1);
		expect(back).not.toHaveBeenCalled();
	});

	it('ADOPTS an entry left behind by a reload instead of pushing a second one', async () => {
		// A page can reload with a panel open — pull-to-refresh, a tab discard, or
		// `WorkspaceSheet`'s own `location.reload()` after Privacy & Data clears a
		// workspace, which fires with the sheet still up. The document is new (module
		// state empty) but the entry we pushed survives, marked, as the current entry.
		//
		// Simulated by marking the current entry and resetting module state, which is
		// exactly the post-reload condition. Before this, the module read that marked
		// entry as "a genuine page navigation" and pushed a SECOND one on top, so every
		// open/close cycle after a reload orphaned one more. Found by the checker.
		history.replaceState({ __feybonOverlayBack: true }, '');
		__resetOverlayBack();
		const noop = () => {};

		const { rerender } = render(<Harness outer={true} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(push).not.toHaveBeenCalled();

		// And the adopted entry is spent on close, exactly like one we pushed ourselves —
		// so the stack does not drift.
		rerender(<Harness outer={false} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(back).toHaveBeenCalledTimes(1);
		history.replaceState(null, '');
	});

	it('DEFERS while a traversal we started is still in flight', async () => {
		// The latent re-entry of the reverted bug. `history.back()` is asynchronous, so
		// between firing it and its popstate the stack is un-owned. A push landing in
		// that window creates an entry the in-flight traversal pops INSTEAD, leaving the
		// controller believing it owns one it does not — the next back gesture then
		// leaves the app. Nothing in the UI reaches this today (the drawer's own
		// close-and-open hand-off coalesces into one reconcile), so before this the
		// margin was React's scheduling, not the module. Flagged by the checker.
		const noop = () => {};
		const { rerender } = render(<Harness outer={true} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(push).toHaveBeenCalledTimes(1);

		// Everything closes — a traversal is fired and has NOT landed (back is mocked, so
		// no popstate follows on its own).
		rerender(<Harness outer={false} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(back).toHaveBeenCalledTimes(1);

		// Something re-opens inside the window. It must NOT push.
		rerender(<Harness outer={true} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(push).toHaveBeenCalledTimes(1);

		// The traversal lands. Now the deferred work runs and the entry is re-armed —
		// deferring must not mean dropping.
		await landTraversal();
		expect(push).toHaveBeenCalledTimes(2);
	});

	it('re-arms after a deferred traversal — deferring must not mean DROPPING', async () => {
		// The guard's whole claim, asserted against a REAL `pushState` so the entry is
		// genuinely marked. With `adopt()` running before the in-flight check, it re-claimed
		// the entry we had just given up (the browser has not traversed yet, so the marker is
		// still on the current entry) — the deferred reconcile then saw `sentinel` already
		// true and re-armed nothing, leaving the controller owning an entry it did not have.
		// Found by the independent checker; the mocked `pushState` is why the suite missed it.
		const noop = () => {};
		const { rerender } = render(<Harness outer={true} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(push).toHaveBeenCalledTimes(1);
		expect(history.state?.__feybonOverlayBack, 'the entry must really be marked').toBe(true);

		rerender(<Harness outer={false} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(back).toHaveBeenCalledTimes(1);

		// Re-opens inside the traversal window — deferred, no push yet.
		rerender(<Harness outer={true} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(push).toHaveBeenCalledTimes(1);

		// The traversal lands: the current entry becomes the previous, unmarked one.
		await landTraversal();
		expect(push, 'the deferred work must actually run').toHaveBeenCalledTimes(2);
	});

	it('ignores a popstate when nothing is open', async () => {
		// Opens once FIRST so the module's listener is definitely attached. Without that
		// this passed vacuously in isolation: `__resetOverlayBack` does not clear
		// `listening`, and if nothing ever registers, `listen()` is never called — so the
		// case asserted against a module with no `popstate` handler at all, and only meant
		// anything because earlier cases in the file happened to attach one. Found by the
		// independent checker.
		const onOuter = vi.fn();
		const { rerender } = render(<Harness outer={true} inner={false} onOuter={onOuter} onInner={() => {}} />);
		await settle();
		await userBack();                       // consumes our entry, fires onOuter once
		rerender(<Harness outer={false} inner={false} onOuter={onOuter} onInner={() => {}} />);
		await settle();
		onOuter.mockClear();
		push.mockClear();

		await userBack();                       // nothing open — must be ignored entirely
		expect(onOuter).not.toHaveBeenCalled();
		expect(push).not.toHaveBeenCalled();
	});

	it('does NOT install a pageshow handler — it fired a second traversal for one entry', async () => {
		// A `pageshow` handler was added to recover a traversal whose `popstate` never
		// arrives, then removed: it reset `pendingPops` to 0, which is the only thing
		// keeping `adopt()` off an entry already on its way out. The deferred reconcile
		// re-adopted the still-marked entry, saw nothing open, and traversed AGAIN — two
		// `back()` calls for one push, the second consuming a real user entry. Measured
		// before removal; this pins it so the same reasoning cannot re-introduce it.
		const noop = () => {};
		const { rerender } = render(<Harness outer={true} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		rerender(<Harness outer={false} inner={false} onOuter={noop} onInner={noop} />);
		await settle();
		expect(back).toHaveBeenCalledTimes(1);

		window.dispatchEvent(new PageTransitionEvent('pageshow'));
		await settle();
		expect(back, 'a pageshow must not spend a second traversal').toHaveBeenCalledTimes(1);
	});
});
