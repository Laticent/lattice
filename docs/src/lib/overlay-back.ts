// ONE history entry for the whole overlay stack, owned in ONE place.
//
// THE BUG (#1226). On iOS the edge-swipe-from-the-left is the *primary* back
// affordance — there is no system back button to avoid. With a drawer open it
// navigated page history, i.e. straight out of the Studio. The drawer handled
// `onEscapeKeyDown` and nothing else, and a back gesture is not Escape.
//
// THE FIRST ATTEMPT, AND WHY THIS IS SHAPED THE WAY IT IS. The reverted version
// (`useSheetBackGuard(depth, onBack)`) owned one history entry PER OPEN LEVEL, from
// one `useEffect` keyed on `depth`. Entering a door tore down the depth-1 effect,
// whose cleanup called `history.back()` to rewind its entry — asynchronously — while
// the depth-2 effect was already calling `pushState`. The two interleaved and the
// history stack ended up corrupted, taking the drawer's own level state with it. In
// WebKit the door never opened and back still left the app.
//
// Two changes make that race unrepresentable rather than merely unlikely:
//
//   1. ONE SENTINEL, NOT ONE PER LEVEL. However deep the overlay stack goes, we own
//      exactly one history entry. Depth is tracked in `stack` (plain memory), which
//      costs nothing and cannot interleave. There is no per-level entry to rewind, so
//      there is no cleanup-driven `history.back()` to race a sibling's `pushState`.
//
//   2. RECONCILE ON A MICROTASK, NEVER INSIDE A CLEANUP. Every mutation marks the
//      controller dirty; one `reconcile()` runs after the commit has finished. This is
//      what makes the drawer's own hand-off correct: `closeDrawerAndOpen` closes the
//      drawer and opens the child IN THE SAME COMMIT, so a synchronous reconciler
//      would see an empty stack mid-commit, fire `history.back()`, and then have that
//      queued pop land on the entry the child had just pushed — the identical failure,
//      relocated. Batched, the close and the open net out to no history traffic at all.
//
// The effect below deliberately depends on `active` ONLY. `onBack` rides a ref, so a
// re-render never tears the registration down and rebuilds it — the other half of what
// made the first attempt fragile.
//
// SCOPE: phones. `PanelSheet` registers itself when it is a bottom sheet (`useIsPhone`),
// `StudioDrawer` registers twice — once for the sheet, once for an open door — and the
// off-Studio sheets register individually (site nav, the site search dialog, both
// Playground sheets, `MetricDetail`). Desktop and tablet never register, so history stays
// untouched there, which is what the issue's acceptance check #5 requires.
//
// A guided tour registers too, with `top`: it goes before any sheet it opened, and only on a
// touch device (`hasBackGesture`), so a desktop's Back button still leaves the page.
//
// Still genuinely unwired: Present, and dialogs NESTED inside an already-registered sheet (WorkspaceSheet's confirm) — where back closes the sheet
// underneath rather than the dialog on top.
//
// THIS PARAGRAPH HAS BEEN WRONG IN THREE CONSECUTIVE COMMITS. It said `MetricDetail` and
// the Playground sheets were "deliberately NOT wired" in the commit that wired them, and
// then listed `SlidePicker` as unwired when `SlidePicker` renders a `PanelSheet` and is
// therefore registered by construction. That is not three comment bugs; it is what a
// hand-maintained roster does when registration is one opt-in line and invisible from
// here. Compare `SANCTIONED_PREVIEW_BUILDERS`, which fails on an unlisted builder AND on
// a stale entry. Until this has that, treat the list as a hint and grep
// `useOverlayBack` for the truth.
//
// ── AN INVARIANT THIS MODULE IMPOSES ON THE WHOLE DOCS CODEBASE ────────────────
// `history.state` is where ownership is recorded (`STATE_KEY`), and it is the ONLY
// record that survives a reload. Anything that calls `history.replaceState(null, …)`
// wipes it. Nothing breaks immediately — the in-memory `sentinel` carries on — but
// `adopt()` then fails after the next reload, and the module falls back to the
// orphan-accumulating behavior described above.
//
// The last two call sites that did this, PlaygroundApp.tsx's address-bar sync (an effect keyed on
// [view, walk]), now pass `history.state` through (#3156). They wiped a LIVE marker: a sheet opened
// just before the trailing-edge write lost it, and `docs/e2e/back-gesture.spec.ts`'s Galleries test
// waited 10 s for a marker that was gone (1 run in 60 under load on webkit-phone).
//
// Two more (`theme-studio.js` and `drawing-board.astro`, both `{}` URL tidies — `{}` wipes
// the marker just as thoroughly as `null`) went away with the Workbench and Drawing Board
// routes, not by being fixed (2026-07-03-studio-succession.md P5).
//
// Two were fixed while building a deck URL that was NOT merged (#1244): `StudioShell.tsx`'s
// `?new=1` scrub and `mastro.ts`'s OAuth scrub now both pass `history.state` through.
// Neither was losing a LIVE marker — both run once on mount, before any panel can have pushed
// the sentinel — so that pair was a latent trap rather than an active bug, and it is worth
// saying which, because the paragraph above records this file getting exactly that distinction
// wrong three commits running. What changed is that the invariant now holds by construction
// there instead of by the order two unrelated effects happen to run in.
//
// The two remaining are the same shape: a URL tidy, at boot in practice. The
// PlaygroundApp pair is the one to watch, because its effect is keyed on `[view, walk]` and
// the Playground's sheets are `modal={false}` — nothing structurally prevents a `walk` change
// while a registered sheet is open. This roster is hand-maintained and has been wrong before;
// grep `replaceState` for the truth.
//
// An earlier draft of this paragraph said the PlaygroundApp calls run "repeatedly during
// normal use" AND, three lines later, that they "run before any sheet opens". Both cannot
// be true, and the checker was right to call it. The accurate statement: they are all
// URL-tidying calls that in practice run at boot, but the PlaygroundApp pair is in an
// effect keyed on [view, walk], and the Playground's sheets are `modal={false}` with the
// page behind live — so nothing structurally prevents a `walk` change while a registered
// sheet is open. It has not been driven to happen; it is also not excluded.
//
// If you are adding a `replaceState`, PRESERVE the existing state object rather than
// passing `null` or `{}`. Flagged by the Munger inversion, corrected by the checker;
// ungated, so it rides on this comment.
import * as React from 'react';

type Entry = { onBack: () => void; top: boolean };

/** Open overlay levels, innermost LAST. Plain memory — not history entries. */
let stack: Entry[] = [];
/** Do we currently own a history entry? */
let sentinel = false;
/** `popstate` events WE caused, still in flight, to be swallowed. */
let pendingPops = 0;
let listening = false;
let dirty = false;
/** A reconcile arrived while a traversal was in flight and must be re-run after it. */
let deferred = false;

/** Marks our entry so it can be attributed after a reload — see `adopt()`. */
const STATE_KEY = '__feybonOverlayBack';

/**
 * A page can RELOAD while a panel is open — a pull-to-refresh, a tab discard, or the
 * Studio's own `location.reload()` after Privacy & Data clears a workspace
 * (`WorkspaceSheet` fires that with the sheet still up). The document is new, so this
 * module's state is empty — but the history entry we pushed SURVIVES, marked, and is
 * still the current entry.
 *
 * Adopt it instead of pushing a second one. Without this the module treats a marked,
 * demonstrably-ours entry as "a genuine page navigation" (`sentinel` is false, so
 * `onPopState` returns early), and the counts then drift: the next panel to open pushes
 * a SECOND entry on top of the orphan, and every open/close cycle after the reload
 * leaves one more behind.
 *
 * KNOWN RESIDUAL, stated because it is a real cost and not a hypothetical: adopting
 * does not remove the orphan, so if the user presses back with nothing open, that press
 * is spent closing a panel that is no longer there. Consuming it eagerly here is the
 * obvious alternative and it is worse — measured in WebKit at iPhone 15 Pro, traversing
 * to the previous entry is a FULL document load (3 loads across reload → back → back),
 * so eager consumption would reload the whole Studio a second time every time this
 * happens, to save a gesture the user may never make. The honest fix is to restore the
 * panel that was open rather than the history around it, which needs a per-surface id
 * this module does not have; that is panel deep-linking, not a back guard.
 */
function adopt(): void {
	if (typeof window === 'undefined' || sentinel) return;
	if (history.state?.[STATE_KEY]) sentinel = true;
}


/** Counts every level added or removed, so an observer can tell a NEW depth-1 stack from the old one. */
let generation = 0;

/**
 * Publish the controller's state on `<html data-overlay-back="depth/owned/pending">`, with a trailing `*` while a
 * reconcile is queued or deferred, and `data-overlay-back-gen` (see `generation`). It is read by the e2e specs that
 * drive the back gesture: a drawer's level is registered in a passive effect, after paint, so "the drawer is on
 * screen" does not mean "a back gesture will pop it", and they used to sleep 650 ms to cover the gap (HARD RULE #32).
 * Settled at depth N reads `N/1/0` (or `0/0/0` with nothing open). Nothing in the app reads either attribute.
 */
function publish(): void {
	if (typeof document === 'undefined') return;
	const root = document.documentElement.dataset;
	root.overlayBack = `${stack.length}/${sentinel ? 1 : 0}/${pendingPops}${dirty || deferred ? '*' : ''}`;
	root.overlayBackGen = String(generation);
}

function reconcile(): void {
	dirty = false;
	reconcileInner();
	publish();
}

function reconcileInner(): void {
	// A traversal WE started has not landed yet. Touching history now is the latent
	// re-entry of the bug that got the first implementation reverted: `history.back()` is
	// asynchronous, so between firing it and its `popstate` the stack is un-owned, and a
	// push landing in that window creates an entry the in-flight traversal pops INSTEAD —
	// leaving the controller believing it owns an entry it does not, i.e. the next back
	// gesture leaves the app. Nothing in the UI reaches this today (the drawer's own
	// close-and-open hand-off coalesces into ONE reconcile, so the window never opens),
	// which meant the margin was React's scheduling rather than anything this module
	// enforced. Flagged as latent by the independent checker; deferring makes it
	// structural. `onPopState` re-schedules when the traversal lands — deferring must
	// never mean dropping.
	if (pendingPops > 0) {
		deferred = true;
		return;
	}
	// AFTER the guard above, and that order is load-bearing. Running it first re-claimed
	// the very entry we had just given up: while our own `history.back()` is in flight the
	// browser has not traversed yet, so `history.state` still carries the marker — `adopt`
	// would set `sentinel = true` for an entry that is on its way out, and the deferred
	// reconcile would then see `want && sentinel` and re-arm NOTHING. Deferring would have
	// meant dropping, which is exactly what the guard claims not to do. The shipped test
	// could not see it because it mocked `pushState` to a no-op, so `history.state` was
	// never marked and `adopt` never fired. Found by the independent checker.
	adopt();
	const want = stack.length > 0;
	if (want && !sentinel) {
		// No URL argument: the address bar must not change. This only adds an entry.
		history.pushState({ [STATE_KEY]: true }, '');
		sentinel = true;
	} else if (!want && sentinel) {
		// Everything closed by chevron / scrim / Escape — consume the entry we own so a later
		// back behaves as if the drawer had never opened (acceptance check #3).
		sentinel = false;
		pendingPops += 1;
		history.back();
	}
}

function schedule(): void {
	if (dirty || typeof window === 'undefined') return;
	dirty = true;
	publish();
	queueMicrotask(reconcile);
}

function onPopState(): void {
	// A pop we asked for. Swallow it — it is bookkeeping, not a user gesture.
	if (pendingPops > 0) {
		pendingPops -= 1;
		// The window is closed; run whatever reconcile deferred while it was open.
		if (pendingPops === 0 && deferred) {
			deferred = false;
			schedule();
		}
		publish();
		return;
	}
	// Not our entry: a genuine page navigation. Let it happen.
	if (!sentinel) return;
	// The browser has consumed the entry we owned. Pop ONE logical level; whatever
	// remains open re-arms on the next reconcile.
	sentinel = false;
	(stack.findLast((e) => e.top) ?? stack[stack.length - 1])?.onBack();
	schedule();
	publish();
}

// NO `pageshow` HANDLER, and that is a decision, not an omission.
//
// One was added to recover from a traversal whose `popstate` never arrives — a
// cross-document back, then a bfcache restore — on the reasoning that `pendingPops` would
// stay stuck above zero and wedge `reconcile` PERMANENTLY. Both halves of that were wrong,
// and the handler was strictly worse than the problem:
//
//   • THE WEDGE SELF-HEALS. `pendingPops` is decremented by ANY `popstate`, not only the
//     one we were waiting for, so the next back gesture clears it. Measured: with a
//     traversal stuck in flight, one later `popstate` re-arms the sentinel (`push` goes
//     0 → 1). The real cost is a single dead gesture, not a permanent wedge.
//   • THE HANDLER FIRED A SECOND `history.back()` FOR ONE OWNED ENTRY. It reset
//     `pendingPops` to 0, which is the ONLY thing keeping `adopt()` off an entry that is
//     already on its way out — so the deferred reconcile re-adopted the still-marked
//     entry, saw nothing open, and traversed again. Measured: `back()` called twice for a
//     single push. The second traversal consumes a real user history entry, i.e. back
//     leaves the app — precisely the class of bug this module exists to prevent.
//
// Trading a self-healing dead gesture for a spurious navigation is a bad trade. Found by
// the independent checker; both measurements reproduced before the handler was removed.
function listen(): void {
	if (listening || typeof window === 'undefined') return;
	listening = true;
	window.addEventListener('popstate', onPopState);
}

export type OverlayBackOptions = {
	/** Takes the back gesture ahead of every other level, whenever those opened. A guided tour sets it: the sheets it
	 *  opens are part of the tour, so Back ends the tour and leaves them as they are. */
	top?: boolean;
};

/** `useOverlayBack` for code outside React. Returns the function that takes the level away again. */
export function pushOverlayBack(onBack: () => void, { top = false }: OverlayBackOptions = {}): () => void {
	const entry: Entry = { onBack, top };
	stack.push(entry);
	generation += 1;
	listen();
	schedule();
	return () => {
		if (!stack.includes(entry)) return;
		stack = stack.filter((e) => e !== entry);
		generation += 1;
		schedule();
	};
}

/** Where a back gesture is a thumb's reach away: a phone, or anything driven by touch. */
export const hasBackGesture = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse), (max-width: 699px)').matches;

/**
 * Register one overlay level with the back stack.
 *
 * While `active`, the browser/OS back gesture calls `onBack` instead of navigating.
 * The innermost registered level goes first, so a drawer that has pushed a door pops
 * the door before it closes the drawer.
 */
export function useOverlayBack(active: boolean, onBack: () => void, { top = false }: OverlayBackOptions = {}): void {
	const cb = React.useRef(onBack);
	// Assigned during render on purpose: the effect must not depend on `onBack`, or
	// every re-render with a fresh closure would unregister and re-register this level.
	cb.current = onBack;
	React.useEffect(() => {
		if (!active || typeof window === 'undefined') return;
		return pushOverlayBack(() => cb.current(), { top });
	}, [active, top]);
}

/** Test seam — resets module state between cases. Not used by the app. */
export function __resetOverlayBack(): void {
	stack = [];
	sentinel = false;
	pendingPops = 0;
	dirty = false;
	deferred = false;
	generation = 0;
	if (typeof document !== 'undefined') {
		delete document.documentElement.dataset.overlayBack;
		delete document.documentElement.dataset.overlayBackGen;
	}
}
