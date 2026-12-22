import type { Page } from '@playwright/test';

/**
 * Drive a page's fake clock one animation frame at a time.
 *
 * Present's reader times its cues on `performance.now()` and ticks on `requestAnimationFrame`; the Guide's ink and focus
 * follow those cues. A spec that watched them for "25 s of wall clock" or grouped them by real arrival time passed or
 * failed on how loaded the runner was (HARD RULE #32, F1/F2). With `page.clock.install()` before the page loads and
 * `pauseFrames(page)` before Play, the page's time moves only when `stepFrame` moves it, so every window and every
 * gap the spec reads is virtual time: the same on a loaded box as on an idle one.
 *
 * Each step also waits for React. React commits on a MessageChannel task, which the fake clock does not own; a message
 * posted after the step is queued behind React's, so when it arrives the commit for that frame has run. Without this,
 * a frame's state could land after the next step and smear one onset into the next frame.
 */
export const FRAME_MS = 16;

/**
 * Stop the page's clock just ahead of where it is, so nothing time-driven runs until the test steps it.
 *
 * `pauseAt` must name a moment the clock has not reached yet. Two readings, and the later one wins: the page's own
 * `Date.now()` (exact, but it can be well AHEAD of the real clock after a run this helper stepped and then resumed),
 * and the test's `Date.now()` (where an installed clock that has only ever run in real time is). The two seconds on
 * top cover the round trip between the read and the pause; a first version with one second, read from the page only,
 * failed with "Cannot fast-forward to the past" under four workers. A runner slower than that is refused once and aims
 * again from the stopped clock (below). The seconds jumped are idle time the page sees pass at once.
 */
export async function pauseFrames(page: Page): Promise<void> {
	// A FIXED MARGIN CAN LOSE UNDER LOAD: the clock runs in real time between the read and the pause, and at a load average of
	// 23 that took longer than two seconds (present-beat.spec.ts:81, 1 run in 60, 2026-12-07). A refused `pauseAt` has
	// already paused every frame before it throws (Playwright's in-page ClockController pauses, then fast-forwards and
	// throws), so the clock stands still from then on: one more read is exact, and one more aim from it lands. That is not a
	// retried test: the assertions run once; only this setup aims again at a clock that has now stopped.
	const aim = async () => {
		const pageNow = await page.evaluate(() => Date.now());
		await page.clock.pauseAt(Math.max(pageNow, Date.now()) + 2000);
	};
	try {
		await aim();
	} catch (e) {
		if (!/fast-forward to the past/i.test(String((e as Error)?.message))) throw e;
		await aim();
	}
}

/**
 * Advance `frames` frames (one by default), then return once React has committed what the last of them set.
 *
 * Within one document a batch runs the same frames in the same order: the clock fires each timer and animation frame
 * by its due time, and after each one it waits for one MessageChannel task (Playwright's ClockController, `postTask`),
 * which lets the commit React scheduled in that callback run. Two limits. Work that needs more than one task to land
 * (an effect that commits again) can slip a frame. And `page.clock` is the context's: each page and iframe runs its
 * own clock through the whole batch, so two windows (Present's console and the Stage popup) can drift up to `frames`
 * apart. Batch only when the assertion does not time one window against another. What a batch saves is calls: each
 * `runFor` is a round trip that evaluates in every frame of every page in the context, adds an init script to the
 * context, and is one more traced action in the nightly, which traces every test (and keeps a failed one's trace).
 */
export async function stepFrame(page: Page, frames = 1): Promise<void> {
	await page.clock.runFor(FRAME_MS * frames);
	await page.evaluate(
		() =>
			new Promise<void>((done) => {
				const ch = new MessageChannel();
				ch.port1.onmessage = () => done();
				ch.port2.postMessage(0);
			}),
	);
}

/**
 * Step frames until `done()` says the state the test waits for has arrived, or `limit` frames have passed. `done()` is
 * a round trip to the page, so it is asked every `every` frames. Returns the number of frames stepped, so a caller can
 * turn it into virtual milliseconds (`frames * FRAME_MS`) or fail on hitting the limit.
 */
export async function stepFramesUntil(page: Page, done: () => Promise<boolean>, limit: number, every = 1): Promise<number> {
	let frames = 0;
	while (frames < limit && !(frames % every === 0 && (await done()))) {
		await stepFrame(page);
		frames++;
	}
	return frames;
}
