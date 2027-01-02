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
		'width:max-content;max-width:calc(100vw - 24px);box-sizing:border-box;padding:6px 9px 6px 14px;border:var(--vt-caption-border);border-radius:var(--vt-caption-radius);background:var(--vt-caption-bg);color:var(--vt-caption-ink);' +
		'box-shadow:var(--vt-caption-shadow);font:500 15px/1.4 var(--vt-font);';
	const ring = document.createElement('span');
	ring.style.cssText = 'flex:none;width:16px;height:16px;box-sizing:border-box;border-radius:50%;border:2px solid var(--ctl-wash-hover);border-top-color:var(--accent);';
	const words = document.createElement('span');
	words.setAttribute('role', 'status');
	const button = document.createElement('button');
	button.type = 'button';
	button.setAttribute('aria-label', 'Stop');
	button.title = 'Stop';
	// The picture on the bar's own Stop, whose library is what is still loading.
	button.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="1.5"/></svg>';
	button.style.cssText = 'pointer-events:auto;flex:none;display:grid;place-items:center;width:44px;height:44px;padding:0;box-sizing:border-box;border:var(--vt-control-border);border-radius:var(--vt-control-radius);cursor:pointer;background:var(--vt-exit-bg);color:var(--vt-exit-ink);';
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
