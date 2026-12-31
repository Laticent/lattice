/**
 * SWIPE DOWN TO DISMISS a phone bottom sheet (engineering/motion.md rule 10).
 *
 * While the finger is down, the sheet tracks it 1:1 with its transition off (`data-swiping`). On release it closes past
 * 40% of its height or above 0.11 px/ms downward (Sonner's threshold), and otherwise settles back. Either way the settle
 * runs as the sheet's own transition from where the finger left it, timed from the release speed so it does not start
 * slower than the finger was moving (CSS cannot seed a velocity; `settleMs` approximates one).
 *
 * The drag starts only in the sheet's top band (`GRAB_BAND`, its header) and never on a control, so a tap on the back
 * chevron stays a tap and the body still scrolls. Touch and pen only: a mouse has Escape and the scrim.
 */

/** How far down from the sheet's top edge a drag may start, in CSS pixels: the 44 px header plus a little. */
export const GRAB_BAND = 56;
/** Past this share of its height, a release closes the sheet. */
export const DISMISS_SHARE = 0.4;
/** Above this downward speed at release, in px/ms, a release closes the sheet however far it went. */
export const DISMISS_VELOCITY = 0.11;
/** A finger must move this far down before the sheet follows, so a tap does not nudge it. */
const DRAG_SLOP = 6;
/** Release speed is read over the last this-many ms of the drag. */
const VELOCITY_WINDOW = 100;

/** What a release does. PURE. `dy` is how far the sheet moved down, `height` its height, `v` the release speed. */
export function swipeDecision(dy: number, height: number, v: number): 'dismiss' | 'settle' {
	if (dy <= 0) return 'settle';
	return dy >= height * DISMISS_SHARE || v > DISMISS_VELOCITY ? 'dismiss' : 'settle';
}

/** How long the settle runs: the remaining distance at the release speed, held between 120 ms and the sheet's own time. PURE. */
export function settleMs(remaining: number, v: number, max: number): number {
	if (!(v > 0)) return max;
	return Math.round(Math.min(max, Math.max(120, Math.abs(remaining) / v)));
}

const CONTROL = 'button, a, input, textarea, select, label, [role="button"], [role="slider"], [contenteditable="true"]';

/**
 * Wires swipe-to-dismiss on `el` and returns the function that unwires it. `dismiss.current` closes the sheet (Radix's
 * close, or the surface's own); the sheet's closed state must slide it out on a `translate` transition, as
 * `sheetBox('bottom')` does. Loaded on first use by `useSwipeDismiss` (swipe-dismiss-hook.ts), so no page pays for it
 * until a phone sheet opens.
 */
export function attachSwipeDismiss(el: HTMLElement, dismiss: { current: () => void }): () => void {
	{
		let closing = false;
		// A release's own timers. A new gesture or the cleanup clears them, so one release never undoes the next.
		let timers: ReturnType<typeof setTimeout>[] = [];
		const later = (fn: () => void, ms: number) => timers.push(setTimeout(fn, ms));
		// Listeners a release left waiting (the reduced-motion hold), removed with the timers.
		let listeners: (() => void)[] = [];
		const clearTimers = () => {
			for (const t of timers) clearTimeout(t);
			timers = [];
			for (const stop of listeners) stop();
			listeners = [];
		};
		let drag: { id: number; y0: number; dy: number; following: boolean; samples: [number, number][] } | null = null;
		const clear = () => {
			delete el.dataset.swiping;
			drag = null;
		};
		// The settle: the transition comes back on with the inline position still set, then the inline position is dropped
		// one frame later, so the sheet moves from where the finger left it to where its state puts it.
		const release = (dy: number, v: number) => {
			const height = el.offsetHeight || 1;
			const decision = swipeDecision(dy, height, v);
			clear();
			// Back where it started: nothing to settle, and no transition would run to clear an inline duration.
			if (decision === 'settle' && dy <= 0) {
				el.style.translate = '';
				return;
			}
			const ms = settleMs(decision === 'dismiss' ? height - dy : dy, v, decision === 'dismiss' ? 300 : 400);
			el.style.transitionDuration = `${ms}ms`;
			// The inline duration goes once the settle is over, whether or not a transitionend arrives for it.
			const dropDuration = () => {
				el.style.transitionDuration = '';
				el.removeEventListener('transitionend', onEnd);
				el.removeEventListener('transitioncancel', onEnd);
			};
			const onEnd = (e: TransitionEvent) => {
				if (e.target === el && (e.propertyName === 'translate' || e.propertyName === 'opacity')) dropDuration();
			};
			el.addEventListener('transitionend', onEnd);
			el.addEventListener('transitioncancel', onEnd);
			later(dropDuration, ms + 100);
			if (decision === 'dismiss') {
				// The close is itself a click (Radix's hidden Close): let it through the guard below.
				closing = true;
				dismiss.current();
				closing = false;
			}
			// Reduced motion closes by fading where the finger left it (rule 11): the position is dropped only once it is
			// invisible, so it never slides back up while it fades.
			if (decision === 'dismiss' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
				// Dropped when the exit hold ends (`lx-hold`), the moment the sheet is hidden or unmounted, never on a timer:
				// a stalled frame let a timer land before the fade had drawn, and the sheet slid back up.
				// A reopen inside the hold cancels it instead: the position goes then too, with translate out of the transition
				// for that frame, so the sheet does not slide up as it fades back in. The reopen is read from `data-state`, not
				// only from `animationcancel`: a reopen before the hold's first frame starts no animation, so none is cancelled.
				const reopened = () => {
					stop();
					el.style.transitionProperty = 'opacity';
					el.style.translate = '';
					requestAnimationFrame(() => {
						el.style.transitionProperty = '';
					});
				};
				const gone = (e: AnimationEvent) => {
					if (e.target !== el || e.animationName !== 'lx-hold') return;
					if (e.type === 'animationcancel') return reopened();
					stop();
					el.style.translate = '';
				};
				const watch = new MutationObserver(() => {
					if (el.dataset.state === 'open') reopened();
				});
				const stop = () => {
					watch.disconnect();
					el.removeEventListener('animationend', gone);
					el.removeEventListener('animationcancel', gone);
				};
				el.addEventListener('animationend', gone);
				el.addEventListener('animationcancel', gone);
				watch.observe(el, { attributes: true, attributeFilter: ['data-state'] });
				listeners.push(stop);
				return;
			}
			// The settle: the transition is back on with the inline position still set; dropping the position one frame
			// later moves the sheet from where the finger left it to where its state puts it.
			requestAnimationFrame(() => {
				el.style.translate = '';
			});
		};
		// On a phone held sideways the sheet itself scrolls: the rule that makes it do so says it here (ui/tokens.css).
		const scrollsWhole = () => getComputedStyle(el).getPropertyValue('--sheet-scrolls').trim() === '1';
		const down = (e: PointerEvent) => {
			// A second finger is a pinch, not a swipe: drop the drag so the browser's pinch-zoom goes through.
			if (drag && e.pointerId !== drag.id) {
				if (drag.following) release(0, 0);
				else clear();
				return;
			}
			if (drag || e.pointerType === 'mouse' || !e.isPrimary || el.dataset.state !== 'open') return;
			if (e.clientY - el.getBoundingClientRect().top > GRAB_BAND) return;
			if (e.target instanceof Element && e.target.closest(CONTROL)) return;
			// Scrolled down, a pull down scrolls back up.
			if (el.scrollTop > 0 && scrollsWhole()) return;
			clearTimers();
			el.style.transitionDuration = '';
			drag = { id: e.pointerId, y0: e.clientY, dy: 0, following: false, samples: [[e.timeStamp, e.clientY]] };
		};
		const move = (e: PointerEvent) => {
			if (!drag || e.pointerId !== drag.id) return;
			const dy = e.clientY - drag.y0;
			if (!drag.following) {
				if (dy < DRAG_SLOP) return;
				drag.following = true;
				el.dataset.swiping = '';
				// Keeps the moves coming if the finger leaves the sheet. A pointer the browser no longer tracks cannot be captured.
				try {
					el.setPointerCapture?.(e.pointerId);
				} catch {}
			}
			drag.dy = Math.max(0, dy);
			el.style.translate = `0 ${drag.dy}px`;
			drag.samples.push([e.timeStamp, e.clientY]);
			while (drag.samples.length > 2 && e.timeStamp - drag.samples[0][0] > VELOCITY_WINDOW) drag.samples.shift();
			e.preventDefault();
		};
		const up = (e: PointerEvent) => {
			if (!drag || e.pointerId !== drag.id) return;
			if (!drag.following) return clear();
			const [t0, y0] = drag.samples[0];
			const dt = e.timeStamp - t0;
			// Moves that arrive in the same instant as the first sample are the fastest flick there is, not a standstill.
			const v = dt > 0 ? (e.clientY - y0) / dt : e.clientY > y0 ? Number.POSITIVE_INFINITY : 0;
			release(drag.dy, v);
		};
		const cancel = (e: PointerEvent) => {
			if (!drag || e.pointerId !== drag.id) return;
			if (drag.following) release(0, 0);
			else clear();
		};
		// A drag that moved is not a click: the control under the finger at release must not fire.
		const click = (e: MouseEvent) => {
			if (el.dataset.swipeEnded !== undefined && !closing) {
				e.stopPropagation();
				e.preventDefault();
			}
		};
		const markEnd = (e: PointerEvent) => {
			if (drag?.following && e.pointerId === drag.id) {
				el.dataset.swipeEnded = '';
				setTimeout(() => delete el.dataset.swipeEnded, 0);
			}
		};
		// THE BROWSER MUST NOT PAN. Without this, a finger dragging the header starts the browser's own pan and the drag
		// ends in a pointercancel after a move or two (measured with real CDP touch: 2 moves, then cancel). Cancelling the
		// touchmove while a drag that started in the grab band is live is what stops it; `preventDefault` on a pointermove
		// cannot. The body below the band keeps its own scrolling, since no drag starts there.
		const touchmove = (e: TouchEvent) => {
			// There an upward drag is a scroll: let the browser have it, and start no swipe.
			if (drag && !drag.following && e.touches[0]?.clientY < drag.y0 && scrollsWhole()) return clear();
			if (drag && e.cancelable) e.preventDefault();
		};
		el.addEventListener('touchmove', touchmove, { passive: false });
		// The gesture is live: a test (or anything else) can wait for this instead of guessing when the module loaded.
		el.dataset.swipeReady = '';
		el.addEventListener('pointerdown', down);
		el.addEventListener('pointermove', move, { passive: false });
		el.addEventListener('pointerup', markEnd, { capture: true });
		el.addEventListener('pointerup', up);
		el.addEventListener('pointercancel', cancel);
		el.addEventListener('click', click, { capture: true });
		return () => {
			el.removeEventListener('touchmove', touchmove);
			delete el.dataset.swipeReady;
			el.removeEventListener('pointerdown', down);
			el.removeEventListener('pointermove', move);
			el.removeEventListener('pointerup', markEnd, { capture: true });
			el.removeEventListener('pointerup', up);
			el.removeEventListener('pointercancel', cancel);
			el.removeEventListener('click', click, { capture: true });
			// A drag still under the finger is undone; a release already in flight finishes on its own timers, unless the
			// sheet is going away (the element changed or swipe was switched off), when they are dropped with it.
			if (drag?.following || timers.length || listeners.length) {
				delete el.dataset.swiping;
				el.style.translate = '';
				el.style.transitionDuration = '';
			}
			clearTimers();
		};
	}
}
