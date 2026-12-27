// A PAGE'S HALF OF THE WORKER'S DIRECT ROUTE (docs/public/sw.js, DIRECT). On feybon.studio, Chromium answers a page's own scripts from
// the worker's store without asking the worker, so a script the store lacked is one only this page knows about. This
// tells the worker, which stores it for offline use: what the store missed, and what loaded before a worker was in
// control. A normal repeat launch has neither, so it sends nothing.
//
// WHO CALLS IT. The pages of that origin that open offline: the Studio and the gift page. A page that does not call it loads
// as before, but a script only that page uses is not stored.
//
// WHEN. `whenQuiet` says when: storing must not compete with startup. The Studio waits as its warm-ups do. From then on, as
// each script loads. Closing the page sends what is left; if even that is lost, the next launch misses the same files
// and reports them again.
//
// Call it as the page's code first runs: the browser keeps only a page's first 250 files for an observer that starts late,
// and the Studio loads more.

/** `workerFinalRouterSource`: who answered a request the route matched ('cache' or 'network'), else empty. */
type Loaded = PerformanceResourceTiming & { workerFinalRouterSource: string };

export function reportLoadedScripts(whenQuiet: (report: () => void) => void): void {
	const sw = navigator.serviceWorker;
	if (!sw || typeof PerformanceResourceTiming === 'undefined' || !('workerFinalRouterSource' in PerformanceResourceTiming.prototype)) return;
	const ours = `${location.origin}/_astro/`;
	const loaded: string[] = [];
	let started = false;
	const send = () => {
		if (sw.controller && loaded.length) sw.controller.postMessage({ loaded: loaded.splice(0) });
	};
	const sendIfStarted = () => {
		if (started) send();
	};
	new PerformanceObserver((list) => {
		for (const e of list.getEntries() as Loaded[]) {
			const missed = e.workerFinalRouterSource ? e.workerFinalRouterSource === 'network' : !e.workerStart;
			if (missed && e.name.startsWith(ours)) loaded.push(e.name);
		}
		sendIfStarted();
	}).observe({ type: 'resource', buffered: true });
	whenQuiet(() => {
		started = true;
		send();
	});
	sw.addEventListener('controllerchange', sendIfStarted);
	window.addEventListener('pagehide', send);
}
