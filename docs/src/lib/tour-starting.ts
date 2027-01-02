import { hasBackGesture, pushOverlayBack } from './overlay-back';

// The press that starts a tour or a lesson is followed by a wait: the tour library, the script and the list of its
// recorded lines load on demand, which takes seconds on a slow connection. This is the sign that the press was taken.
// It stands where the tour's own bar will, has the same Stop, and goes when that bar comes. It is plain DOM and needs
// nothing of the library, which is what is still loading.

/** Files that are already here start the tour sooner than this, and a sign that only flashes says nothing. */
export const SHOW_AFTER_MS = 150;

let stopShown: (() => void) | null = null;

/**
 * Say that `what` is starting, until the returned function is called. Stop, Escape and (with `back`) the Back gesture
 * call `onStop` and take the sign away. There is one at a time: a new start
 * stops the one before it, or that one would still come after Stop had taken away the only sign there was.
 */
export function showStarting(what: 'tour' | 'lesson', onStop: () => void, { back = false }: { back?: boolean } = {}): () => void {
	const life = new AbortController();
	const end = () => life.abort();
	const stop = () => {
		if (life.signal.aborted) return;
		end();
		onStop();
	};
	stopShown?.();
	stopShown = stop;
	const timer = setTimeout(() => draw(what, stop, back, life.signal), SHOW_AFTER_MS);
	life.signal.addEventListener('abort', () => {
		clearTimeout(timer);
		if (stopShown === stop) stopShown = null;
	});
	const onKey = (e: KeyboardEvent) => {
		if (e.key !== 'Escape' || e.isComposing) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		stop();
	};
	window.addEventListener('keydown', onKey, { capture: true, signal: life.signal });
	return end;
}

function draw(what: string, stop: () => void, back: boolean, gone: AbortSignal): void {
	const bar = document.createElement('div');
	bar.className = 'tour-starting';
	bar.style.cssText =
		'position:fixed;z-index:2147482000;left:50%;bottom:min(78px,12vh);transform:translateX(-50%);display:flex;align-items:center;gap:12px;' +
		'width:max-content;max-width:calc(100vw - 24px);box-sizing:border-box;padding:10px 12px 10px 16px;border-radius:14px;background:rgba(12,14,20,.92);color:#fff;' +
		'box-shadow:0 10px 34px rgba(0,0,0,.4);font:500 15px/1.4 system-ui,-apple-system,sans-serif;';
	const ring = document.createElement('span');
	ring.style.cssText = 'flex:none;width:16px;height:16px;box-sizing:border-box;border-radius:50%;border:2px solid rgba(255,255,255,.3);border-top-color:#fff;';
	const words = document.createElement('span');
	words.setAttribute('role', 'status');
	const button = document.createElement('button');
	button.type = 'button';
	button.textContent = 'Stop';
	button.style.cssText = 'pointer-events:auto;flex:none;position:relative;height:32px;padding:0 14px;border:0;border-radius:16px;cursor:pointer;background:rgba(255,255,255,.16);color:#fff;font:600 13px/1 system-ui,-apple-system,sans-serif;';
	// A finger gets 44 px, as on the tour's own Stop.
	const reach = document.createElement('span');
	reach.style.cssText = 'position:absolute;inset:-6px;';
	button.append(reach);
	button.addEventListener('click', stop);
	bar.append(ring, words, button);
	document.body.append(bar);
	words.textContent = `Starting the ${what}…`; // after it is in the page, so a screen reader hears it arrive
	if (!matchMedia('(prefers-reduced-motion: reduce)').matches) ring.animate?.({ transform: ['rotate(0deg)', 'rotate(360deg)'] }, { duration: 900, iterations: Number.POSITIVE_INFINITY });
	const offBack = back && hasBackGesture() ? pushOverlayBack(stop, { top: true }) : null;
	gone.addEventListener('abort', () => {
		bar.remove();
		offBack?.();
	});
}
