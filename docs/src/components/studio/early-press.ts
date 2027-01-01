// THE EARLY PRESS — a press on Present while the loading screen is still up is kept, and the app acts on it once it runs.
//
// The loading screen (studio.astro #studio-ssr-shell) draws the app's own buttons and is inert, so a press on it used to be
// lost. On a phone that is the first few seconds of every visit.
//
//   installEarlyPress   runs inline in studio.astro, before any module. It is serialized with toString(), so it closes
//                       over nothing.
//   window.__studioEarly   what it kept: a button's NAME, so another button is one more name in EARLY_BUTTONS and one more
//                       line in StudioShell.
//
// It listens to pointerdown, pointerup and pointercancel (a tap iOS cut short), never to `click`: WebKit sends no click for a finger on an inert,
// `pointer-events: none` layer (measured on Playwright WebKit, 2026-12-29).

/** The loading screen's buttons whose early press is kept, by `aria-label`. */
export const EARLY_BUTTONS = ['Present'];

export interface EarlyPress {
	/** The button pressed, or '' when none is waiting. */
	name: string;
	/** Forget the press and hide the cover. */
	drop(): void;
	/** The app has the press, or there was none: stop listening and take the cover away. */
	end(): void;
}

declare global {
	interface Window {
		__studioEarly?: EarlyPress;
	}
}

export function installEarlyPress(names: string[], liveKeys: string[]): void {
	const shell = document.getElementById('studio-ssr-shell');
	const cover = document.getElementById('studio-early');
	const cancel = cover?.querySelector('button');
	if (!shell || !cover || !cancel) return;
	const stop = new AbortController();
	let down = '';
	let from = { x: 0, y: 0, at: 0 };
	let strayed = false;
	let canceled = Number.NEGATIVE_INFINITY;
	let late = false;
	const drop = () => {
		early.name = down = '';
		cover.style.display = 'none';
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
	const covers = (b: Element, e: PointerEvent) => {
		const r = b.getBoundingClientRect();
		return r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
	};
	/** The kept button under this pointer, or ''. The screen is inert, so a press on it lands on the page itself. */
	const at = (e: PointerEvent) => {
		const onPage = e.target === document.body || e.target === document.documentElement;
		if (!onPage || !e.isPrimary || e.button > 0 || late || shell.dataset.handoff || spokenFor()) return '';
		return names.find((name) => [...shell.querySelectorAll(`[aria-label="${name}"]`)].some((b) => covers(b, e))) ?? '';
	};
	const on = (type: string, run: (e: never) => void, target: EventTarget = document) => target.addEventListener(type, run as EventListener, { capture: true, signal: stop.signal });
	on('pointerdown', (e: PointerEvent) => {
		// Cancel counts from the finger's landing: the app may take over before it lifts. The cover goes with the lift.
		if (early.name && cancel.contains(e.target as Node)) early.name = '';
		down = at(e);
		from = { x: e.clientX, y: e.clientY, at: e.timeStamp };
		strayed = false;
	});
	const lift = (e: PointerEvent) => {
		const name = down;
		down = '';
		if (name && at(e) === name) {
			early.name = name;
			cover.style.display = '';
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
		if (e.key === 'Escape') drop();
		if (e.key === 'Tab') {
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
