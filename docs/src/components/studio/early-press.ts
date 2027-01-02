// THE EARLY PRESS — a press on a button of the loading screen is kept, and the app presses its own once it runs.
//
// The loading screen (studio.astro #studio-ssr-shell) draws the app's own buttons and is inert, so a press on it used to be
// lost. On a phone that is the first few seconds of every visit.
//
//   installEarlyPress   runs inline in studio.astro, AHEAD of the loading screen, so no button is ever on screen before it
//                       listens. It looks the screen up at each press. It is serialized with toString(), so it closes over nothing.
//   window.__studioEarly   what it kept: the button's NAME, its `aria-label` or the `data-demo` value the app's button carries.
//   pressEarly          the app's half: presses its visible button of that name, once.
//
// The rule hangs on names, so a new button needs no line here; e2e/early-press-buttons.spec.ts presses every one the loading screen
// draws. Present alone has a cover of its own, because the app covers the Studio for it too.
//
// It listens to pointerdown, pointerup and pointercancel (a tap iOS cut short), never to `click`: WebKit sends no click for a finger on an inert,
// `pointer-events: none` layer (measured on Playwright WebKit, 2026-12-29).

/** The loading screen's buttons whose early press is NOT kept: they are about to change the deck. Fix all, Undo and Redo are disabled there. */
export const EARLY_SKIP = ['Reshape slide'];

export interface EarlyPress {
	/** The button pressed, or '' when none is waiting. */
	name: string;
	/** Forget the press: hide the cover, put the button's light out. */
	drop(): void;
	/** The app has the press, or there was none: stop listening and take the cover away. */
	end(): void;
}

declare global {
	interface Window {
		__studioEarly?: EarlyPress;
	}
}

/** The app's visible button called `name`. */
const appButton = (name: string) =>
	[...document.querySelectorAll<HTMLButtonElement>('button:enabled')].find(
		(b) => (b.getAttribute('aria-label') === name || b.dataset.demo === name) && (b.checkVisibility?.({ visibilityProperty: true }) ?? b.getClientRects().length > 0) && !b.closest('#studio-ssr-shell'),
	);

/** Light the app's button while the press waits for the deck, as the loading screen's was lit: what opens late is then no surprise. */
export const lightEarly = (name: string): void => appButton(name)?.setAttribute('data-early', '');

/** Press the app's button, as a finger would: a menu opens on the pointerdown, the rest on the click. One that is on
 *  already (a pane or map the last visit left open) is left alone, or the press would close it. */
export function pressEarly(name: string): void {
	const button = appButton(name);
	if (!button || button.matches('[aria-pressed="true"],[aria-expanded="true"]')) return;
	button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, isPrimary: true, pointerType: 'mouse' }));
	button.click();
}

export function installEarlyPress(skip: string[], liveKeys: string[]): void {
	const cover = document.getElementById('studio-early');
	const cancel = cover?.querySelector('button');
	const say = cover?.nextElementSibling;
	if (!cover || !cancel) return;
	const stop = new AbortController();
	let down = '';
	let from = { x: 0, y: 0, at: 0 };
	let strayed = false;
	let canceled = Number.NEGATIVE_INFINITY;
	let late = false;
	const drop = (next: unknown = '') => {
		early.name = '';
		down = typeof next === 'string' ? next : '';
		cover.style.display = 'none';
		for (const b of document.querySelectorAll('[data-early]')) b.removeAttribute('data-early');
		if (say) say.textContent = '';
	};
	const early: EarlyPress = {
		name: '',
		drop,
		end() {
			drop();
			stop.abort();
			cover.parentElement?.remove();
			window.__studioEarly = undefined;
		},
	};
	/** A live session or a lesson decides what this visit shows, so it keeps no press. */
	const spokenFor = () => {
		if (/(^#|&)live=/.test(location.hash) || /[?&]lesson=/.test(location.search)) return true;
		try {
			return liveKeys.some((k) => sessionStorage.getItem(k));
		} catch {
			return false;
		}
	};
	const nameOf = (b?: HTMLElement) => b?.dataset.ssrDemo || b?.getAttribute('aria-label') || '';
	const covers = (b: Element, e: PointerEvent) => {
		const r = b.getBoundingClientRect();
		return r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
	};
	/** The kept button under this pointer. The screen is inert, so a press on it lands on the page itself,
	 *  or on the layer that catches taps while a press waits. */
	const at = (e: PointerEvent) => {
		const shell = document.getElementById('studio-ssr-shell');
		const onPage = e.target === document.body || e.target === document.documentElement || e.target === say;
		if (!shell || !onPage || !e.isPrimary || e.button > 0 || late || shell.dataset.handoff || spokenFor()) return;
		return [...shell.querySelectorAll<HTMLElement>('button:enabled')].find((b) => !skip.includes(nameOf(b)) && covers(b, e));
	};
	const on = (type: string, run: (e: never) => void, target: EventTarget = document) => target.addEventListener(type, run as EventListener, { capture: true, signal: stop.signal });
	on('pointerdown', (e: PointerEvent) => {
		// Cancel counts from the finger's landing: the app may take over before it lifts. The cover goes with the lift.
		if (early.name && cancel.contains(e.target as Node)) early.name = '';
		down = nameOf(at(e));
		// Elsewhere forgets it, also in the app itself while the press still waits for the deck. The same button again keeps it.
		if (early.name && early.name !== 'Present' && early.name !== down) drop(down);
		from = { x: e.clientX, y: e.clientY, at: e.timeStamp };
		strayed = false;
	});
	const lift = (e: PointerEvent) => {
		const name = down;
		down = '';
		const b = at(e);
		if (name && nameOf(b) === name) {
			early.name = name;
			if (name === 'Present') cover.style.display = '';
			else {
				b?.setAttribute('data-early', '');
				if (say) say.textContent = 'Opens when the Studio is ready';
			}
		} else if (!early.name) drop();
	};
	on('pointerup', lift);
	// Safari can end a plain tap with a cancel while the page is still coming in: heard in the iPhone Simulator, on a first visit, at
	// the very spot the finger landed. That is a press. These are not, though a cancel ends them too: a finger that moved (a scroll or a
	// gesture), one held as long as a long press, a pinch (the second finger's pointerdown clears `down`), and a finger on the page when
	// another app or a system panel takes the screen, as the page can tell: it loses the focus or is hidden around the cancel.
	const moved = (e: PointerEvent) => Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8;
	on('pointermove', (e: PointerEvent) => {
		strayed ||= moved(e);
	});
	on('pointercancel', (e: PointerEvent) => {
		if (strayed || moved(e) || e.timeStamp - from.at > 450) down = '';
		if (down) canceled = e.timeStamp;
		lift(e);
	});
	// The window's own blur: one of an element, which a mouse press causes, passes here too.
	on('blur', (e: Event) => !(e.target instanceof Element) && (down || e.timeStamp - canceled < 1000) && drop(), window);
	on('click', drop, cancel);
	on('keydown', (e: KeyboardEvent) => {
		if (!early.name) return;
		if (e.key === 'Escape' || early.name !== 'Present') drop();
		else if (e.key === 'Tab') {
			e.preventDefault();
			cancel.focus();
		}
	});
	on('visibilitychange', () => document.hidden && drop());
	on('pagehide', drop, window);
	// The app will not start, or is late enough that the page offers Reload: nothing may cover that.
	on('astro:hydration-error', drop);
	on('animationstart', (e: AnimationEvent) => {
		if (e.animationName !== 'studio-late') return;
		late = true;
		drop();
	});
	window.__studioEarly = early;
}
