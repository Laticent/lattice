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
// It listens to pointerdown and pointerup, never to `click`: WebKit sends no click for a finger on an inert,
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
		if (!onPage || !e.isPrimary || e.button || late || shell.dataset.handoff || spokenFor()) return '';
		return names.find((name) => [...shell.querySelectorAll(`[aria-label="${name}"]`)].some((b) => covers(b, e))) ?? '';
	};
	const on = (type: string, run: (e: never) => void, target: EventTarget = document) => target.addEventListener(type, run as EventListener, { capture: true, signal: stop.signal });
	on('pointerdown', (e: PointerEvent) => {
		// Cancel counts from the finger's landing: the app may take over before it lifts. The cover goes with the lift.
		if (early.name && cancel.contains(e.target as Node)) early.name = '';
		down = at(e);
	});
	on('pointerup', (e: PointerEvent) => {
		const name = down;
		down = '';
		if (name && at(e) === name) {
			early.name = name;
			cover.style.display = '';
		} else if (!early.name) drop();
	});
	on('pointercancel', () => {
		down = '';
		if (!early.name) drop();
	});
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
