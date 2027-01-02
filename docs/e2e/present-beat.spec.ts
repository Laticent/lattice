// @critical: present: details and narration
import type { Page } from '@playwright/test';
import { FRAME_MS, pauseFrames, stepFrame, stepFramesUntil } from './frame-clock';
import { expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// THE BETWEEN-SLIDE BEAT, on the real Present overlay.
//
// The beat (#1352) holds on each new slide before speaking, so the audience reads it first.
// It introduced a state the transport had never been in: mid-delivery with NO reader running.
// The previous slide's reader has ended and the next has not started, so `reader.playing` is
// false for 0.8–4s — and everything keyed on that flag alone got it wrong.
//
// The adversarial trio found three consequences, all reasoned from source and none reachable
// from a unit test, because they live in the overlay's own state machine on a real timer:
//   · the primary control flipped to Play at EVERY slide transition — the same "a control that
//     renames itself mid-delivery" defect that got the "Catching up…" label reverted, on a
//     bigger control, more often;
//   · Pause was UNREACHABLE during a beat: `togglePresentation` branched on the same flag, so
//     the tap took the else path and started the slide early;
//   · and that tap left the beat's timer pending, which then fired a second, non-resume
//     `play()` — a barge-in that cut the sentence already sounding and restarted from word one.
//
// This drives the actual surface a presenter touches. It needs NO voice and NO key: the beat
// fires on the autoplay chain regardless of rung, so a captions-only deck exercises it exactly
// as a narrated one does (HARD RULE #24 keeps our key off this path; HARD RULE #23 is why this
// is an e2e spec and not another unit test).
//
// EVERY TEST HERE RUNS ON A FAKE CLOCK, moved only by the test from Play (frame-clock.ts): one frame at a time, or in
// 250 ms chunks read by a sampler in the page (`runChunksUntil`). A beat is a timer and a hold is a span of frames, so
// the old real-clock polls (every 60 ms, with a stopwatch round them) passed or failed on runner load (HARD RULE #32).
// On the fake clock, "the instant the slide advances" is a frame on the virtual timeline, "4.5 s with nothing
// happening" is 4.5 s of virtual time in which the beat's timer had every chance to fire, and a hold's length is
// virtual milliseconds.
const CAP_FRAMES = (ms: number) => Math.ceil(ms / FRAME_MS);

/** How far the clock moves per step where a test needs no single-frame precision (see the transport test). */
const CHUNK_MS = 250;
/** Move the fake clock by `ms`, then return once React has committed what that span set (frame-clock.ts `stepFrame`). */
async function runAndCommit(page: Page, ms: number): Promise<void> {
	await page.clock.runFor(ms);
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
 * Move the fake clock in `CHUNK_MS` steps until `done()` holds, or `capMs` of virtual time has passed.
 *
 * The two timing tests below (the deck's pace, the leave beat) stepped one 16 ms frame at a time, two round trips a
 * frame, and about 390 frames each. Under four workers that is ~110 ms a frame: both ran at a median of 55 s against
 * their 60 s limit, and the leave-beat test timed out with every assertion passing (2026-11-21, 1 of 8 at
 * `--workers=4`, HARD RULE #32, F4). A chunk keeps the frame precision those steps were for. Inside one `runFor`,
 * Playwright's clock fires the due timers one by one and awaits a real task after each, so the React commit a timer
 * set lands before the next timer, at that timer's virtual time; a frame callback in the page then reads each frame's
 * committed state. The precision lives in that page-side sampler, not in the size of the step.
 */
async function runChunksUntil(page: Page, done: () => Promise<boolean>, capMs: number): Promise<void> {
	for (let ms = 0; ms < capMs && !(await done()); ms += CHUNK_MS) await runAndCommit(page, CHUNK_MS);
}

test.describe('Present — the between-slide beat', () => {
	test.beforeEach(async ({ page }) => {
		// A long, deliberate beat so the hold is a window a test can observe rather than a race.
		// These are the same workspace keys the Settings control writes.
		await page.addInitScript(() => {
			try {
				localStorage.setItem('feybon-present-slide-beat', '4000');
				localStorage.setItem('feybon-present-section-beat', '4000');
			} catch {
				/* storage unavailable — the app falls back to its defaults */
			}
		});
		await page.clock.install();
		await gotoStudio(page);
	});

	test('the transport reads Pause during the hold, and a tap cancels the beat rather than racing it', async ({ page }) => {
		await page.getByRole('button', { name: 'Present', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Present' });
		await expect(dialog).toBeVisible();

		const transport = dialog.getByRole('button', { name: /^(Pause|Play the presentation)$/ });
		const counter = dialog.locator('span.font-mono').first();
		const label = () => transport.getAttribute('aria-label');
		const position = async () => (await counter.textContent())?.trim() ?? '';

		await pauseFrames(page);
		// THE LABEL AT THE ADVANCE, read by the page in the commit that changes the slide counter. The hold is a window,
		// and catching a defect inside it means reading the control once, while it is open: `toHaveAccessibleName` would
		// poll and wait the hold out, which is why the first version of this test passed against the unfixed build. A
		// MutationObserver on the counter fires in the same task as the commit that changed it, so the label it reads is
		// the one the presenter sees on that frame.
		//
		// The clock then moves in 250 ms chunks rather than one 16 ms frame at a time. Frame by frame, the advance took
		// about 500 steps of three round trips each, and the hold below 281 more: on a loaded nightly runner that was
		// about 70 ms a frame, and the test crossed its 60 s limit with every assertion passing (run 44096554295,
		// 2026-11-17, HARD RULE #32). The observer keeps the precision the frame steps were for.
		await page.evaluate(
			([counterEl, transportEl]) => {
				const w = window as unknown as { __labelAtAdvance?: string | null };
				w.__labelAtAdvance = null;
				const before = counterEl?.textContent?.trim();
				const watch = new MutationObserver(() => {
					if (w.__labelAtAdvance !== null || counterEl?.textContent?.trim() === before) return;
					w.__labelAtAdvance = transportEl?.getAttribute('aria-label') ?? '';
					watch.disconnect();
				});
				if (counterEl) watch.observe(counterEl, { childList: true, characterData: true, subtree: true });
			},
			[await counter.elementHandle(), await transport.elementHandle()],
		);
		await transport.click(); // the ONE Play: narrate this slide AND chain

		const atAdvance = () => page.evaluate(() => (window as unknown as { __labelAtAdvance?: string | null }).__labelAtAdvance ?? null);
		let virtualMs = 0;
		while (virtualMs < 45_000 && (await atAdvance()) === null) {
			await runAndCommit(page, CHUNK_MS);
			virtualMs += CHUNK_MS;
		}
		const labelAtAdvance = await atAdvance();
		expect(labelAtAdvance, 'the deck never advanced inside 45 s of virtual time').not.toBeNull();

		// THE ASSERTION. Measured against the unfixed build, the control read "Play the
		// presentation" from the advance until the beat expired ~3.7s later, at every transition.
		expect(labelAtAdvance, 'the deck is mid-delivery — the transport must not offer Play').toBe('Pause');

		// And the tap must CANCEL the beat, not start the slide early and leave a timer armed to
		// barge in on it. Unfixed, the tap took the play branch (so this reads Pause), and the
		// pending timer then fired a second, non-resume play() that restarted the slide.
		await transport.click();
		// The label CHANGES on a correct tap (Pause → "Play the presentation"), so there IS a
		// signal — poll it, bounded. Unfixed, the tap took the play branch and the label stayed
		// "Pause", so exhausting this budget is the failure it is meant to report, not a flake.
		await expect
			.poll(label, { timeout: 2_000, message: 'a tap during the beat pauses the deck' })
			.toBe('Play the presentation');
		const held = await position();
		// The pass condition here is that NOTHING happens: no surviving timer resumes playback and
		// the deck does not advance. A poll would be satisfied by the already-correct state the
		// instant it ran. So the clock is stepped past the 4000 ms beat the tap interrupted (set in
		// beforeEach): a timer that survived the tap has then fired, on every runner, and its
		// barge-in is on the page when the state is read.
		for (let t = 0; t < 4_500; t += CHUNK_MS) await runAndCommit(page, CHUNK_MS);
		expect(await label(), 'no timer survived the tap to resume playback').toBe('Play the presentation');
		expect(await position(), 'and the deck did not advance past the slide it was paused on').toBe(held);
	});

	test('a tap in the hand-off, after the leave beat moves the deck and before the arrival beat arms, pauses it', async ({ page }) => {
		// THE HAND-OFF between the two beats. The leave beat's timer moves the deck on; the next slide's arrival beat arms
		// in the effect that move's commit runs. Between the two, no timer is pending and no reader is playing, yet the
		// deck is mid-delivery and the transport reads Pause. A tap there took the Play branch and started a slide early
		// (flake desk, 2026-12-12). On a real clock the span is a few milliseconds and widens under load.
		//
		// The tap lands inside it on purpose: the page's `setTimeout` is wrapped so that, the moment the leave beat's
		// timer has run, the page clicks the transport, before React has committed the move. The leave beat is the
		// `natural` preset's 700 ms (lib/core/resolve-pace.mjs PACE_BEATS); `__tapped.counter` proves the tap came
		// before the slide changed on screen.
		await page.getByRole('button', { name: 'Present', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Present' });
		await expect(dialog).toBeVisible();
		const transport = dialog.getByRole('button', { name: /^(Pause|Play the presentation)$/ });
		const counter = dialog.locator('span.font-mono').first();
		const position = async () => (await counter.textContent())?.trim() ?? '';
		const start = await position();

		await pauseFrames(page);
		await page.evaluate(
			([counterEl, transportEl]) => {
				const w = window as unknown as { __tapped?: { counter: string; label: string } | null };
				w.__tapped = null;
				const LEAVE_MS = 700;
				const set = window.setTimeout;
				window.setTimeout = ((fn: TimerHandler, ms?: number, ...rest: unknown[]) =>
					set(
						(...args: unknown[]) => {
							if (typeof fn === 'function') fn(...args);
							if (ms !== LEAVE_MS || w.__tapped) return;
							w.__tapped = { counter: counterEl?.textContent?.trim() ?? '', label: transportEl?.getAttribute('aria-label') ?? '' };
							(transportEl as HTMLButtonElement | null)?.click();
						},
						ms,
						...rest,
					)) as typeof window.setTimeout;
			},
			[await counter.elementHandle(), await transport.elementHandle()],
		);
		await transport.click(); // Play: narrate this slide, then chain

		const tapped = () => page.evaluate(() => (window as unknown as { __tapped?: { counter: string; label: string } | null }).__tapped ?? null);
		await runChunksUntil(page, async () => (await tapped()) !== null, 45_000);
		const at = await tapped();
		expect(at, 'the leave beat never fired inside 45 s of virtual time').not.toBeNull();
		expect(at?.counter, 'the tap came before the move reached the screen').toBe(start);
		expect(at?.label, 'and the transport read Pause when it was tapped').toBe('Pause');

		// Past the 4000 ms arrival beat: a beat that survived the tap has fired, and a slide the tap started is speaking.
		for (let t = 0; t < 4_500; t += CHUNK_MS) await runAndCommit(page, CHUNK_MS);
		expect(await transport.getAttribute('aria-label'), 'a tap in the hand-off pauses the deck').toBe('Play the presentation');
		// The move the leave beat made still lands: proof the tap came after THAT timer, not some other 700 ms one mid-slide.
		expect(await position(), 'the leave beat had moved the deck on when the tap came').not.toBe(start);
	});

	test('the rail marks the current slide at rest and advances its progress fill during playback', async ({ page }) => {
		// Two things reported broken on the real surface, neither reachable from a unit test.
		//
		// 1. "we don't get playback progress in the rail anymore" — the read-aloud clock pushed a
		//    React state update every frame, saturating the same main thread as audio decode and
		//    starving the very rAF loop driving the bar. Quantizing the update fixed it; this pins
		//    that the fill actually MOVES on a running deck.
		// 2. The current-slide cue. Making the track a flat `--border` for every segment left the
		//    rail with no "you are here" at all before the first word — position was carried only
		//    by a progress fill that is zero-width at rest (independent checker, #1352).
		//
		// Needs no voice: the captions-only rung drives the same reader clock.
		await page.getByRole('button', { name: 'Present', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Present' });
		await expect(dialog).toBeVisible();
		const rail = dialog.getByRole('group', { name: /Deck progress/ });
		await expect(rail).toBeVisible();

		/** Per segment: the track's computed background, and the width of the progress fill. */
		const segments = () =>
			rail.evaluate((el) =>
				Array.from(el.querySelectorAll('button')).map((b) => {
					// Selected by an explicit `data-tier`, never by DOM order or height. Ordinal
					// selection silently mis-identified the tiers — `spans[last]` is the PREFETCH
					// fill whenever prefetch has width and progress does not, so this guard would
					// have passed on an advancing buffer edge with playback progress entirely
					// broken: the exact bug it exists to catch, walking through it (#1352).
					const at = (tier: string) => b.querySelector(`[data-tier="${tier}"]`);
					const track = at('track');
					const progress = at('progress');
					return {
						track: track ? getComputedStyle(track).backgroundColor : '',
						// The played range moves by transform (a full-width pill slid left), so its visible
						// width is the box width plus the x translation, never the computed width alone.
						progress: progress ? Math.max(0, parseFloat(getComputedStyle(progress).width) + new DOMMatrix(getComputedStyle(progress).transform).m41) : 0,
						playhead: !!at('playhead'),
					};
				}),
			);

		const atRest = await segments();
		expect(atRest.length).toBeGreaterThan(2);
		expect(atRest[0].progress, 'nothing has played yet').toBe(0);
		// The PLAYHEAD is the cue, not the track's tone. A tone lift was the old cue and the
		// prefetch fill covers it completely once a slide is cached — so assert the mark, which
		// is painted last and cannot be covered.
		expect(atRest[0].playhead, 'the current slide carries the playhead at rest').toBe(true);
		expect(atRest.slice(1).some((s) => s.playhead), 'and no other slide does').toBe(false);
		expect(new Set(atRest.slice(1).map((s) => s.track)).size, 'every other segment shares one resting track').toBe(1);

		await pauseFrames(page);
		await dialog.getByRole('button', { name: 'Play the presentation' }).click();

		// Two different things, and only ONE of them is pollable.
		//
		// "The fill appeared" is a STATE, so poll it, bounded at the interval the old sleep set.
		//
		// "The fill advances with the clock" is a RATE, and for a rate the SAMPLE POINT carries
		// the power, not the bound. Sampling `early` at the first non-zero value (measured
		// 0.047px at ~110ms) lets a single sub-pixel tick satisfy `later > early` — so a fill
		// that starts and then STALLS, which is the reported #1352 symptom, passes. Verified:
		// with an in-page break pinning the width 500ms after first paint, sampling `early` at
		// first-paint PASSES (early=1.39px, pinned=1.61px) and dwelling first FAILS, correctly.
		// So dwell across the original window before measuring: 1.5 s of virtual time, a
		// MEASUREMENT WINDOW, not a settle — shortening it is what breaks the test.
		const progressPx = async () => (await segments())[0].progress;
		await stepFramesUntil(page, async () => (await progressPx()) > 0, CAP_FRAMES(1_500));
		for (let i = 0; i < CAP_FRAMES(1_500); i++) await stepFrame(page);
		const early = await progressPx();
		await stepFramesUntil(page, async () => (await progressPx()) > early, CAP_FRAMES(3_000));
		const later = await progressPx();

		expect(early, 'the progress fill appeared once playback started').toBeGreaterThan(0);
		expect(later, `the fill advanced with the clock (${early}px → ${later}px)`).toBeGreaterThan(early);
	});
});

// THE DECK'S OWN PACE, on the real overlay (#1399).
//
// This is the register's whole claim — that the author's rhythm travels with the deck and beats
// whatever the recipient's browser happens to hold — and it had only ever been driven in jsdom,
// with the preview, the voice model and the presenter view all mocked. HARD RULE #23 names jsdom
// as not verification, so here it is on the surface a presenter actually uses.
//
// The workspace is set to the FASTEST preset and the deck declares the SLOWEST, so the two
// disagree by ~1.4s and only one of them can be producing the observed hold.
test.describe('Present — a deck carries its own pace', () => {
	test('a `pace: deliberate` deck holds long on a machine set to brisk', async ({ page }) => {
		await page.addInitScript(() => {
			try {
				localStorage.setItem('feybon-present-pace', 'brisk');
				localStorage.removeItem('feybon-present-slide-beat');
				localStorage.removeItem('feybon-present-section-beat');
			} catch {
				/* storage unavailable — the app falls back to its defaults */
			}
		});
		await page.clock.install();
		await gotoStudio(page);
		await setEditorContent(
			page,
			['---', 'marp: true', 'palette: indaco', 'pace: deliberate', '---', '', '# One', '', 'Growth held.', '', '---', '', '# Two', '', 'Spend stayed disciplined.', ''].join('\n'),
		);

		await page.getByRole('button', { name: 'Present', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Present' });
		await expect(dialog).toBeVisible();
		const counter = dialog.locator('span.font-mono').first();
		const position = async () => (await counter.textContent())?.trim() ?? '';

		// Present opens where the editor caret is, which after replacing the document is the LAST
		// slide — with nothing to advance to, and nothing to time. Start at the top.
		await dialog.getByRole('group', { name: /Deck progress/ }).getByRole('button').first().click();
		await expect.poll(position).toBe('1 / 2');

		// Time the hold on ARRIVAL at slide 2, read off the dialog's own published beat state
		// (`data-beat="hold"`) rather than inferred from a control's label — the transport
		// deliberately keeps reading Pause through a hold, which is the #1352 fix. A frame callback
		// in the page times it on the fake clock: from the first frame that shows slide 2 to the
		// first frame that no longer holds. The clock moves in chunks (`runChunksUntil`).
		await dialog.evaluate((el) => {
			const w = window as unknown as { __arrival: { at: number; released: number } };
			w.__arrival = { at: -1, released: -1 };
			const read = () => el.querySelector('span.font-mono')?.textContent ?? '';
			const first = read();
			const tick = (t: number) => {
				const a = w.__arrival;
				if (a.at < 0 && read() !== first) a.at = t;
				else if (a.at >= 0 && a.released < 0 && el.getAttribute('data-beat') !== 'hold') a.released = t;
				if (a.released < 0) requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
		});
		await pauseFrames(page);
		await dialog.getByRole('button', { name: 'Play the presentation' }).click();

		const arrival = () => page.evaluate(() => (window as unknown as { __arrival: { at: number; released: number } }).__arrival);
		await runChunksUntil(page, async () => (await arrival()).released >= 0, 80_000); // 60 s to advance, as before, plus the hold's 20 s
		const { at, released } = await arrival();
		expect(at, 'the deck never advanced to the second slide').toBeGreaterThanOrEqual(0);
		expect(released, 'the arrival hold never ended').toBeGreaterThanOrEqual(0);
		const held = released - at;

		// `deliberate` is ~2.2s and `brisk` ~0.8s. Anything under 1.5s means the workspace preset
		// won and the deck's declaration was thrown away the moment it left its author's machine —
		// which is the entire defect this register exists to close.
		expect(held, `the hold was ${held}ms — the deck asked for deliberate (~2200ms) and the machine holds brisk (~800ms)`).toBeGreaterThan(1500);
	});
});

// THE LEAVE BEAT (2026-09-27). Measured before it on the built Studio: at every handoff the next
// slide appeared on the SAME frame the previous slide's last sentence ended, so a closing line was
// cut off by the flip. The deck now holds the finished slide for the pace's leave beat (natural:
// 700 ms) before it advances, and publishes that hold as `data-beat="hold"`, like the arrival beat.
/** One slide change, as the leave-beat test's frame sampler saw it. */
type Flip = { hold: boolean; heldMs: number; fineMs: number };

test.describe('Present — the beat before the next slide', () => {
	test('every handoff holds the finished slide before the next one appears', async ({ page }) => {
		await page.clock.install();
		await gotoStudio(page);
		await setEditorContent(
			page,
			['---', 'marp: true', 'palette: indaco', 'pace: brisk', '---', '', '# One', '', 'Growth held.', '', '---', '', '# Two', '', 'Spend stayed disciplined.', '', '---', '', '# Three', '', 'The plan holds.', ''].join('\n'),
		);
		await page.getByRole('button', { name: 'Present', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Present' });
		await expect(dialog).toBeVisible();
		const counter = dialog.locator('span.font-mono').first();
		const position = async () => (await counter.textContent())?.trim() ?? '';
		await dialog.getByRole('group', { name: /Deck progress/ }).getByRole('button').first().click();
		await expect.poll(position).toBe('1 / 3');

		// Record every slide change on the page's own frame clock: whether the deck was holding on
		// the frame BEFORE the flip, for how long it had been holding, and how long the test had been
		// stepping frame by frame when the hold began (`fineMs`, see below).
		await dialog.evaluate((el) => {
			const w = window as unknown as { __flips: Flip[]; __fineAt: number };
			w.__flips = [];
			w.__fineAt = -1;
			const read = () => el.querySelector('span.font-mono')?.textContent ?? '';
			let last = read();
			let holdFrom = -1;
			const tick = (t: number) => {
				if (w.__fineAt === -2) w.__fineAt = t; // the test asked for the frame its fine steps began on
				const hold = el.getAttribute('data-beat') === 'hold';
				const now = read();
				if (now !== last) {
					w.__flips.push({
						hold: holdFrom >= 0,
						heldMs: holdFrom >= 0 ? Math.round(t - holdFrom) : 0,
						fineMs: holdFrom >= 0 && w.__fineAt >= 0 ? Math.round(holdFrom - w.__fineAt) : -1,
					});
					last = now;
					w.__fineAt = -1; // each handoff needs its own fine steps: a hold the chunks hid on a later slide fails too
				}
				if (hold && holdFrom < 0) holdFrom = t;
				if (!hold) holdFrom = -1;
				requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
		});
		// Where the current slide's read has got to: the played range's TARGET, the `translateX(p - 100%)` React set on
		// the fill. Never its computed transform: the fill eases there with a 150 ms CSS transition (stage-chrome.js),
		// and a CSS transition runs on the document timeline, which the fake clock does not own. The computed value
		// was wherever that transition had got to in REAL time, so under load it lagged a chunk or more behind the
		// virtual read, the fine steps began late, and a hold began 64 ms into them (2026-11-30).
		const state = () =>
			dialog.evaluate((el) => {
				const at = Number.parseInt(el.querySelector('span.font-mono')?.textContent ?? '', 10) - 1;
				const seg = el.querySelectorAll('[aria-label^="Deck progress"] button')[at];
				const played = seg?.querySelector<HTMLElement>('[data-tier="progress"]');
				const shift = played && /translateX\((-?[\d.]+)%\)/.exec(played.style.transform);
				return { at, read: shift ? (100 + Number(shift[1])) / 100 : 0 };
			});

		// TWO STEP SIZES. Frame by frame the whole run took about 390 steps of two round trips each; under four workers
		// that is ~110 ms a step, and the test ran at a median of 55 s against its 60 s limit and timed out once in 8 with
		// every assertion passing (2026-11-21, HARD RULE #32, F4). Most of those frames are the arrival beat and the start
		// of each read, where nothing is measured, so the clock moves there in 250 ms chunks. A chunk does not hold this
		// test's precision: React can commit a timer's state a frame or two after the timer fired, so a leave beat that
		// began inside a chunk read 368 ms (2 of 10 runs alone). So the test steps one frame at a time over the last stretch
		// of each read and through its flip. If a hold ever began fewer than 5 fine frames after the switch (`fineMs`), the
		// coarse steps may have hidden its start, and the test says so rather than report a short hold.
		//
		// WHERE THE FINE STEPS BEGIN, by the read's own pace. They began at 60% of the read: a hold then began 576 and
		// 880 ms into them, where 80 ms is all the check needs, and under six CPU burners at four workers the test ran
		// 53 to 60 s against its 60 s limit (2026-11-30, F4). Now each chunk measures how fast the read moved, and the
		// test chunks while more than one chunk and FINE_MARGIN_MS of the read are left, so a hold begins at least about
		// FINE_MARGIN_MS into the fine steps. A read that sped up past the prediction trips the `fineMs` check above.
		const FINE_MARGIN_MS = 10 * FRAME_MS;
		await pauseFrames(page);
		await dialog.getByRole('button', { name: 'Play the presentation' }).click();
		let prev = { at: -1, read: 0 };
		for (let virtualMs = 0; virtualMs < 60_000; ) {
			const { at, read } = await state();
			if (at >= 2) break;
			const perMs = prev.at === at && read > prev.read ? (read - prev.read) / CHUNK_MS : 0;
			const leftMs = perMs > 0 ? (1 - read) / perMs : Number.POSITIVE_INFINITY;
			prev = { at, read };
			if (leftMs > CHUNK_MS + FINE_MARGIN_MS) {
				await runAndCommit(page, CHUNK_MS);
				virtualMs += CHUNK_MS;
				continue;
			}
			await page.evaluate(() => {
				(window as unknown as { __fineAt: number }).__fineAt = -2;
			});
			virtualMs += (await stepFramesUntil(page, async () => (await state()).at !== at, CAP_FRAMES(20_000), 4)) * FRAME_MS;
			prev = { at: -1, read: 0 };
		}
		expect(await position()).toBe('3 / 3');
		// The sampler is a frame callback: it sees the flip React just committed on the NEXT frame.
		await stepFrame(page);
		const flips = await page.evaluate(() => (window as unknown as { __flips: Flip[] }).__flips);
		expect(flips.length).toBe(2);
		for (const f of flips) {
			expect(f.fineMs, `the hold began ${f.fineMs} ms into the fine steps: the 250 ms chunks may have hidden its start`).toBeGreaterThanOrEqual(5 * FRAME_MS);
			// brisk's leave beat is 400 ms; a frame of slack for the rAF sampling (virtual frames, on the fake clock).
			expect(f.hold, 'the deck was holding the finished slide when it advanced').toBe(true);
			expect(f.heldMs, `the finished slide held ${f.heldMs} ms before the next appeared`).toBeGreaterThanOrEqual(380);
		}
	});
});
