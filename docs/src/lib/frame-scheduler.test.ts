import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFrameScheduler, RAF_BACKSTOP_MS } from './frame-scheduler';

// Every wait below is fake time stepped forward, so a frame, the coalesce timer, the watchdog and the
// wall-clock backstop all land on the scheduler's own constants, whatever the machine's load. Faking
// `performance` too makes the backstop's "took longer than heavyRenderMs" a reading of the fake clock.
beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('createFrameScheduler', () => {
	it('renders once on the next frame, coalescing a burst into a single render', async () => {
		const render = vi.fn(async () => ({ heavy: false }));
		const s = createFrameScheduler({ render });

		// A burst of edits in one frame.
		s.schedule();
		s.schedule();
		s.schedule();
		// Synchronously, before the frame fires: nothing rendered yet.
		expect(render).toHaveBeenCalledTimes(0);
		// Next frame: exactly ONE render.
		await tick(40);
		expect(render).toHaveBeenCalledTimes(1);
	});

	it('schedule(now) commits at once, for a caller already on a frame, but still waits out a heavy render\'s coalesce window', async () => {
		let heavy = false;
		const render = vi.fn(async () => ({ heavy }));
		const s = createFrameScheduler({ render });
		s.schedule(true);
		expect(render, 'no frame to wait for').toHaveBeenCalledTimes(1);
		await tick(0);
		heavy = true;
		s.schedule(true);
		expect(render).toHaveBeenCalledTimes(2);
		await tick(0);
		// The last render was a full write: the next one waits the 120 ms window, as `schedule()` does.
		s.schedule(true);
		expect(render).toHaveBeenCalledTimes(2);
		await tick(130);
		expect(render).toHaveBeenCalledTimes(3);
	});

	it('applies backpressure — a schedule mid-render does not overlap; it renders once the in-flight one settles', async () => {
		let release: () => void = () => {};
		const render = vi.fn(
			() =>
				new Promise<{ heavy: boolean }>((res) => {
					release = () => res({ heavy: false });
				}),
		);
		// High heavyRenderMs so the deliberately-hung render doesn't trip the wall-clock
		// backstop — this test is about backpressure, not the slow-render classification.
		const s = createFrameScheduler({ render, heavyRenderMs: 100000 });

		s.schedule();
		await tick(40); // first render starts, hangs
		expect(render).toHaveBeenCalledTimes(1);

		s.schedule(); // arrives mid-render
		await tick(40);
		expect(render).toHaveBeenCalledTimes(1); // must NOT overlap

		release(); // in-flight render settles → pending change paints
		await tick(40);
		expect(render).toHaveBeenCalledTimes(2);
	});

	it('tells the host when a change overtakes a render in flight, and never otherwise', async () => {
		let release: () => void = () => {};
		const onOvertaken = vi.fn(() => release());
		const render = vi.fn(() => new Promise<{ heavy: boolean }>((res) => (release = () => res({ heavy: false }))));
		const s = createFrameScheduler({ render, heavyRenderMs: 100000, onOvertaken });
		s.schedule();
		await tick(40);
		expect(onOvertaken, 'the render itself overtakes nothing').not.toHaveBeenCalled();
		s.schedule();
		await tick(40);
		expect(onOvertaken).toHaveBeenCalledTimes(1);
		// The host ended the waiting render, so the change drew at once instead of after it.
		expect(render).toHaveBeenCalledTimes(2);
	});

	it('adaptive: after a HEAVY render the next schedule coalesces on the timer, not the next frame', async () => {
		const render = vi.fn(async () => ({ heavy: true }));
		const s = createFrameScheduler({ render, heavyCoalesceMs: 80 });

		s.schedule();
		await tick(40); // first render (rAF), reports heavy
		expect(render).toHaveBeenCalledTimes(1);

		s.schedule();
		await tick(40); // a frame has passed — a NON-heavy host would have rendered by now
		expect(render).toHaveBeenCalledTimes(1); // still coalescing on the 80ms timer
		await tick(70);
		expect(render).toHaveBeenCalledTimes(2); // fired after the coalesce window
	});

	it('after a heavy render and a pause longer than the window, the next schedule paints on the next frame', async () => {
		// The Studio's first Next press after startup (#3644): the startup's full write was heavy, then the author
		// read the slide for a second. Timed from the schedule, that press waited the whole coalesce window.
		const render = vi.fn(async () => ({ heavy: true }));
		const s = createFrameScheduler({ render, heavyCoalesceMs: 120 });
		s.schedule();
		await tick(20); // the heavy render
		expect(render).toHaveBeenCalledTimes(1);
		await tick(1000); // a pause, well past the window
		s.schedule();
		await tick(20); // one frame
		expect(render).toHaveBeenCalledTimes(2);
	});

	it('a schedule partway through the window waits only for the rest of it', async () => {
		const render = vi.fn(async () => ({ heavy: true }));
		const s = createFrameScheduler({ render, heavyCoalesceMs: 120 });
		s.schedule();
		await tick(20); // heavy render settles at about 16 ms
		await tick(80); // about 100 ms after it settled
		s.schedule();
		await tick(10); // still inside the window
		expect(render).toHaveBeenCalledTimes(1);
		await tick(30); // window over (about 136 ms after the settle)
		expect(render).toHaveBeenCalledTimes(2);
	});

	it('wall-clock backstop: a SLOW render (reports cheap, but over heavyRenderMs) coalesces the next', async () => {
		// Reports heavy:false, but takes ~40ms > the 15ms backstop → treated heavy anyway.
		// The render takes 40 ms of the fake clock on its own timer (not a nested tick, which would move the clock the
		// test reads), and settles at about 56 ms.
		const render = vi.fn(() => new Promise<{ heavy: boolean }>((res) => setTimeout(() => res({ heavy: false }), 40)));
		const s = createFrameScheduler({ render, heavyRenderMs: 15, heavyCoalesceMs: 90 });
		s.schedule();
		await tick(80); // first render done (~40ms > 15 → classified heavy)
		expect(render).toHaveBeenCalledTimes(1);

		s.schedule();
		await tick(45); // a frame has passed — a genuinely-cheap host would have re-rendered
		expect(render).toHaveBeenCalledTimes(1); // still coalescing on the 90ms timer
		await tick(80);
		expect(render).toHaveBeenCalledTimes(2);
	});

	it('watchdog unwedges a never-settling render so later edits still fire', async () => {
		let resolve: (v: { heavy: boolean }) => void = () => {};
		const render = vi.fn(() => new Promise<{ heavy: boolean }>((r) => (resolve = r)));
		const s = createFrameScheduler({ render, watchdogMs: 30 });
		s.schedule();
		await tick(20);
		expect(render).toHaveBeenCalledTimes(1); // in-flight, hung

		s.schedule(); // arrives while hung
		await tick(70); // watchdog (30ms) clears inFlight → dirty reschedules → render 2
		expect(render).toHaveBeenCalledTimes(2);
		resolve({ heavy: false }); // release the first (no-op now)
	});

	it('flush() renders immediately (synchronously kicked, not next-frame) and stays backpressured', async () => {
		let release: (v: { heavy: boolean }) => void = () => {};
		const render = vi.fn(() => new Promise<{ heavy: boolean }>((res) => (release = res)));
		const s = createFrameScheduler({ render });
		s.flush();
		expect(render).toHaveBeenCalledTimes(1); // synchronous — no frame wait
		s.flush(); // arrives mid in-flight render
		expect(render).toHaveBeenCalledTimes(1); // backpressured — must not overlap
		release({ heavy: false });
		await tick(40);
		expect(render).toHaveBeenCalledTimes(2); // the deferred flush paints after settle
	});

	it('a frame that never comes still renders: the timer backstop commits the queued render', async () => {
		// WebKit pauses requestAnimationFrame for a page it treats as hidden or occluded, and a loaded runner can starve
		// it. The preview then waited on that frame alone, for good: draw-frame-preview.spec.ts:119 lost an edit that way
		// in the nightly (47657741151), or in a way that looks just like it. Stop the frames and the render must still land.
		vi.stubGlobal('requestAnimationFrame', () => 1);
		vi.stubGlobal('cancelAnimationFrame', () => {});
		const render = vi.fn(async () => ({ heavy: false }));
		const s = createFrameScheduler({ render });
		s.schedule();
		await tick(RAF_BACKSTOP_MS - 1);
		expect(render).toHaveBeenCalledTimes(0);
		await tick(2);
		expect(render).toHaveBeenCalledTimes(1);
		// And the scheduler is not wedged: the next edit takes the same way out.
		s.schedule();
		await tick(RAF_BACKSTOP_MS + 1);
		expect(render).toHaveBeenCalledTimes(2);
	});

	it('a frame that comes after the backstop fired does not render again', async () => {
		// A hidden tab: the backstop commits, then the tab is shown and the paused frame fires. That frame must not commit a
		// second time, nor clear a newer timer a later schedule armed. The independent checker on #3898 found nothing else
		// covered the backstop's `cancelAnimationFrame`.
		const frames = new Map<number, () => void>();
		let id = 0;
		vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
			frames.set(++id, cb);
			return id;
		});
		vi.stubGlobal('cancelAnimationFrame', (h: number) => {
			frames.delete(h);
		});
		const render = vi.fn(async () => ({ heavy: false }));
		const s = createFrameScheduler({ render });
		s.schedule();
		await tick(RAF_BACKSTOP_MS + 1);
		expect(render).toHaveBeenCalledTimes(1);
		for (const cb of [...frames.values()]) cb();
		await tick(1);
		expect(render).toHaveBeenCalledTimes(1);
	});

	it('a frame that comes renders once: the backstop that it beat does nothing', async () => {
		const render = vi.fn(async () => ({ heavy: false }));
		const s = createFrameScheduler({ render });
		s.schedule();
		await tick(40);
		expect(render).toHaveBeenCalledTimes(1);
		await tick(RAF_BACKSTOP_MS * 2);
		expect(render).toHaveBeenCalledTimes(1);
	});

	it('cancel() drops the backstop with the frame', async () => {
		vi.stubGlobal('requestAnimationFrame', () => 1);
		vi.stubGlobal('cancelAnimationFrame', () => {});
		const render = vi.fn(async () => ({ heavy: false }));
		const s = createFrameScheduler({ render });
		s.schedule();
		s.cancel();
		await tick(RAF_BACKSTOP_MS * 2);
		expect(render).toHaveBeenCalledTimes(0);
	});

	it('cancel() drops a pending frame', async () => {
		const render = vi.fn(async () => ({ heavy: false }));
		const s = createFrameScheduler({ render });
		s.schedule();
		s.cancel();
		await tick(40);
		expect(render).toHaveBeenCalledTimes(0);
	});

	// A host unmounted while its render hangs (an engine that never loads, as in jsdom) must leave nothing behind. `cancel()`
	// alone left the watchdog, which fired after the page was gone: merge-queue run 52006656654 failed on `window is not
	// defined` from DeckPreview's trace, four seconds after studio.present-loading-cover.test.tsx ended.
	it('dispose() leaves no timer behind, the hung render\'s watchdog included', async () => {
		const trace = vi.fn();
		const render = vi.fn(() => new Promise<{ heavy: boolean }>(() => {}));
		const s = createFrameScheduler({ render, trace });
		s.flush();
		s.schedule(); // a change queued behind the hung render
		expect(vi.getTimerCount(), 'the watchdog, the frame and its backstop').toBe(3);
		s.dispose();
		expect(vi.getTimerCount()).toBe(0);
		await tick(10_000);
		expect(trace.mock.calls.map(([e]) => e)).not.toContain('watchdog');
		expect(render).toHaveBeenCalledTimes(1);
	});

	it('cancel() keeps the hung render\'s watchdog, so a deck swap still unwedges', async () => {
		const render = vi.fn(() => new Promise<{ heavy: boolean }>(() => {}));
		const s = createFrameScheduler({ render, watchdogMs: 30 });
		s.flush();
		s.cancel();
		expect(vi.getTimerCount()).toBe(1);
		s.schedule();
		await tick(70);
		expect(render).toHaveBeenCalledTimes(2);
	});

	it('after dispose(), a remount renders at once, and the abandoned render settling late changes nothing (StrictMode)', async () => {
		const settle: Array<(v: { heavy: boolean }) => void> = [];
		const render = vi.fn(() => new Promise<{ heavy: boolean }>((r) => settle.push(r)));
		const s = createFrameScheduler({ render });
		s.flush();
		s.schedule();
		s.dispose();
		// StrictMode remounts at once, while the first render still hangs.
		s.flush();
		expect(render, 'not held back by the abandoned render').toHaveBeenCalledTimes(2);
		// The abandoned render settles now: it must not release the guard the remount's render holds.
		settle[0]({ heavy: false });
		s.schedule();
		await tick(40);
		expect(render, 'no overlap with the render in flight').toHaveBeenCalledTimes(2);
		settle[1]({ heavy: false });
		await tick(40);
		expect(render, 'the queued change renders once the remount\'s render settles').toHaveBeenCalledTimes(3);
	});

	it('a rejected render clears the guard so later edits still render', async () => {
		let fail = true;
		const render = vi.fn(async () => {
			if (fail) throw new Error('boom');
			return { heavy: false };
		});
		const s = createFrameScheduler({ render });
		s.schedule();
		await tick(40);
		expect(render).toHaveBeenCalledTimes(1); // rejected
		fail = false;
		s.schedule();
		await tick(40);
		expect(render).toHaveBeenCalledTimes(2); // guard cleared, renders again
	});
});
