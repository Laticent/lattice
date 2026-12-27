// Adaptive frame-aligned render scheduler — the "video-game render loop" shared by BOTH
// live-preview paths: the single-slide DeckPreview (Studio / landing / showcases) and the
// multi-slide Playground filmstrip. Extracted from the Playground copy and adopted by
// DeckPreview too, so the one state machine lives in ONE place — no drift between two
// copies (the risk the earlier deliberate duplication carried; the missing wall-clock
// backstop was exactly that drift, now impossible with a single kernel).
//
// It replaces a fixed trailing debounce. A change marks the preview dirty and schedules ONE
// render on the next animation frame; a burst within a frame collapses into a single render
// of the latest state (coalescing, bounded by the frame rate rather than a fixed timer).
// ADAPTIVE: a cheap render (a section/body patch, ~2ms) reschedules on the next frame for
// instant live feedback; a heavy render — a full srcdoc rewrite (theme/mode/size reparse)
// OR one that simply TOOK too long (a big-deck O(N) `__feybonFit` reflow, a fat/math slide)
// — coalesces on a short trailing timer so it can't strobe / storm. An in-flight guard
// applies backpressure (never overlap two renders on the one iframe); a watchdog clears the
// guard if a render never settles (a hung engine/theme load) so edits can't wedge. A frame that
// never comes (a hidden tab, a starved machine) cannot wedge it either: a queued render commits on
// a timer after RAF_BACKSTOP_MS if its frame has not fired by then.
//
// API: schedule() (frame-aligned, coalesced — the edit path); flush() (render NOW, still
// backpressured — a host's first paint / eager one-shot that must not wait for a frame);
// cancel() (drop a pending frame); dispose() (teardown: drop every timer, the in-flight render's
// watchdog included, so nothing of a host outlives its unmount).
//
// See engineering/decisions/2026-07-15-frame-aligned-preview-render.md (single-slide) and
// 2026-07-15-playground-frame-loop-decouple.md (filmstrip + the shared-kernel convergence).

export type FrameSchedulerOptions = {
	/**
	 * Run one render of the LATEST state. Resolves to `{ heavy }` — true when the render
	 * was a full srcdoc write (so the NEXT render coalesces instead of firing next-frame).
	 * Returning nothing (or throwing) is treated as "not heavy"; the scheduler always
	 * clears its in-flight guard so a failed render can't wedge the loop.
	 */
	render: () => Promise<{ heavy: boolean } | undefined>;
	/** Trailing coalesce window (ms) after a heavy render. Default 120 (~the retired debounce). */
	heavyCoalesceMs?: number;
	/**
	 * Wall-clock backstop (ms): a render that TOOK longer than this is treated as heavy
	 * even if the host reported a cheap patch — so the NEXT render coalesces instead of
	 * firing next-frame. This is the safety valve the single-slide sibling added after its
	 * red-team pass (`DeckPreview.tsx` HEAVY_RENDER_MS): a filmstrip patch is NOT the ~2ms
	 * single-slide patch — `patchSections` ends every patch with an O(N-section) `__feybonFit`
	 * reflow ("a layout storm on large decks", deck-preview.js). Without this, a 50-slide deck
	 * would run that storm every frame while typing. Default 50 (matches the sibling).
	 */
	heavyRenderMs?: number;
	/** Backstop (ms) to clear a stuck in-flight guard if a render never settles. Default 4000. */
	watchdogMs?: number;
	/** Told that a change arrived while a render is in flight. The host may end that render's waiting early (a part of the
	 *  preview runtime still on its way): it is out of date, and the newer one starts when it settles. */
	onOvertaken?: () => void;
	/** Told each decision (schedule, the frame or timer it picked, the frame backstop, commit, settle, watchdog) in a few words. The Studio's live preview passes its trace (DeckPreview.tsx `previewTrace`); every other host passes nothing. */
	trace?: (e: string) => void;
};

export type FrameScheduler = {
	/** Request a render of the latest state — call on every edit. Coalesces automatically. `now`: the caller is already
	 *  on a frame (the focus hub's frame lane), so commit at once when no coalesce window holds the render back. */
	schedule: (now?: boolean) => void;
	/**
	 * Render NOW (not next-frame), still honoring the in-flight backpressure guard — for a
	 * host's first paint or an eager one-shot that must not wait for a frame. If a render is
	 * already in flight it marks dirty and defers (same as schedule), so it never overlaps.
	 */
	flush: () => void;
	/** Cancel a pending frame/timer (deck swap supersede). Does not abort an in-flight render: its watchdog stays armed. */
	cancel: () => void;
	/**
	 * Teardown, for a host's unmount: cancel, AND drop the in-flight render's watchdog, and ignore that render's settle.
	 * After it, no timer of this scheduler is left. `cancel()` alone left the watchdog: a render still hung at unmount
	 * fired it up to `watchdogMs` later, after the host and, in a test, its page were gone (merge-queue run 52006656654:
	 * `window is not defined` from DeckPreview's trace). The scheduler stays usable, because StrictMode remounts the
	 * same instance with the same refs.
	 */
	dispose: () => void;
};

/** How long a queued render waits for its animation frame before a timer commits it instead. Far past a frame on any
 *  machine that is painting (16 ms; about 100 ms on a loaded CI runner), so it fires only when frames have stopped. */
export const RAF_BACKSTOP_MS = 250;

export function createFrameScheduler({ render, heavyCoalesceMs = 120, heavyRenderMs = 50, watchdogMs = 4000, onOvertaken = () => {}, trace = () => {} }: FrameSchedulerOptions): FrameScheduler {
	let raf = 0;
	let timer = 0;
	let dirty = false; // a change is waiting for a paint
	let inFlight = false; // a render is resolving right now
	let lastHeavy = false; // was the last render a full write? → coalesce the next one
	let heavyEndAt = 0; // when that heavy render settled (performance.now())
	let watchdog = 0; // the in-flight render's watchdog timer
	let generation = 0; // dispose() moves it on: a render from before then settles into nothing

	const scheduleNext = (now?: boolean) => {
		// One pending schedule at a time (dedup a burst → 1 render).
		if (raf || timer) {
			trace(`next:pending raf=${raf} timer=${timer}`);
			return;
		}
		// The coalesce window runs from the END of the heavy render, not from this schedule: a burst
		// right after a full write still waits out the window, but a change after a pause longer than
		// the window paints on the next frame. Timed from the schedule, the Studio's first Next press
		// after startup waited the full window behind the startup's own full write (#3644).
		const wait = lastHeavy ? heavyCoalesceMs - (performance.now() - heavyEndAt) : 0;
		trace(`next:${wait > 0 ? 'timer ' + Math.round(wait) : 'raf'} heavy=${lastHeavy}`);
		if (wait > 0) {
			timer = window.setTimeout(() => {
				timer = 0;
				commit();
			}, wait);
		} else if (now) {
			commit();
		} else {
			raf = requestAnimationFrame(() => {
				trace('raf:fired');
				raf = 0;
				window.clearTimeout(timer);
				timer = 0;
				commit();
			});
			// THE FRAME MAY NEVER COME. Every engine pauses requestAnimationFrame in a hidden tab, WebKit also for a page it
			// treats as occluded, and a loaded machine can starve it, and nothing else would commit this render: the preview kept the last slide
			// it drew while the author's edit sat queued (draw-frame-preview.spec.ts:119 lost an edit that way, or in a way
			// that looks just like it, in nightly 47657741151). The backstop shares `timer`, so a schedule meanwhile still
			// dedups, and whichever of the two fires first cancels the other.
			timer = window.setTimeout(() => {
				trace('backstop:fired');
				timer = 0;
				if (raf) cancelAnimationFrame(raf);
				raf = 0;
				commit();
			}, RAF_BACKSTOP_MS);
		}
	};

	const commit = () => {
		// Backpressure: a render is still resolving → mark dirty and bail; its settle
		// reschedules, so the newest state paints the moment it finishes.
		if (inFlight) {
			trace('commit:inflight→dirty');
			dirty = true;
			onOvertaken();
			return;
		}
		trace('commit:render');
		dirty = false;
		inFlight = true;
		let settled = false;
		const born = generation;
		const done = (heavy: boolean) => {
			if (settled || born !== generation) return;
			settled = true;
			trace(`done heavy=${heavy} dirty=${dirty}`);
			window.clearTimeout(watchdog);
			watchdog = 0;
			inFlight = false;
			lastHeavy = heavy;
			heavyEndAt = performance.now();
			if (dirty) scheduleNext();
		};
		// If the render never settles (hung engine/theme load), unwedge on the backstop
		// keeping the prior regime as the guess for the next schedule.
		watchdog = window.setTimeout(() => {
			watchdog = 0;
			trace('watchdog');
			done(lastHeavy);
		}, watchdogMs);
		const t0 = performance.now();
		Promise.resolve(render())
			// Heavy if the host said so (a full write) OR the render simply TOOK too long —
			// the wall-clock backstop that catches a slow patch (the filmstrip's O(N) FIT
			// storm on a big deck) so the next render coalesces instead of firing next-frame.
			.then((r) => done(!!r?.heavy || performance.now() - t0 > heavyRenderMs))
			.catch(() => done(false));
	};

	const cancel = () => {
		trace('cancel');
		if (raf) {
			cancelAnimationFrame(raf);
			raf = 0;
		}
		if (timer) {
			window.clearTimeout(timer);
			timer = 0;
		}
		dirty = false;
	};

	return {
		schedule(now) {
			trace(`schedule inFlight=${inFlight}`);
			dirty = true;
			scheduleNext(now);
		},
		flush() {
			// Commit immediately (commit() itself is backpressured: if a render is in flight
			// it marks dirty and bails, and that render's settle reschedules).
			commit();
		},
		cancel,
		dispose() {
			trace('dispose');
			cancel();
			window.clearTimeout(watchdog);
			watchdog = 0;
			generation += 1;
			inFlight = false;
		},
	};
}
