import { schedulerDrained } from './barriers';
import { expect, expectNotice, gotoStudio, notices, noticeTexts, setEditorContent, slideCount, test } from './studio-fixture';

// ── THE STAGE — the window the ROOM looks at ─────────────────────────────────
//
// Present used to have two presenter cockpits and no audience surface: the overlay
// showed the room an Exit button, a lens picker, four staging pills, a slide counter
// and a progress rail, and the second window duplicated the presenter's role rather
// than serving the audience (2026-08-24-stage-console-split.md §1–2). Architecture C
// splits them — the overlay stays the CONSOLE, and a Stage window carries the deck to
// the projector, chrome-free at rest: its transport is a bar that hides itself until a
// pointer or a key summons it.
//
// These cells drive the real thing, because every claim here is about a REAL second
// window and nothing else can stand in for one (HARD RULE #23): `context.waitForEvent
// ('page')` catches the popup, and the assertions are made inside it.
//
// What makes them oracles rather than formalities is the SINGLE WRITER. Both surfaces
// drive — the presenter stands at the machine the Stage is on, and a projected window
// you cannot operate is not safer, just inert — but only the console owns `idx`. A
// gesture on the Stage posts an ACTION at the console, and the `{pv:i}` that comes back
// is what repaints. So "the room followed the presenter" is measured on the Stage's own
// painted slide, and "a gesture on the Stage moved the deck" is measured on the
// CONSOLE's counter — the writer, not the surface the gesture was made on.

/** Open Present, then the Stage, and hand back both surfaces. */
// ── BARRIERS FOR "AND THEN NOTHING HAPPENED" (HARD RULE #32) ──────────────────────────────────
// Each absence check in this file used to wait a fixed 400 ms or 3000 ms. The events they wait out are all ordered:
//   · a state update in the console renders on React's Scheduler task, which is posted through a MessageChannel, and
//     its effects follow on later tasks of the same kind, so a few MessageChannel round trips queued after it run
//     after the render, its effects and the render those effects ask for;
//   · the Stage talks to the console only by `postMessage`, and messages from one window to another arrive in the
//     order they were posted, so a probe the Stage posts NOW reaches the console after anything it posted before.

const consoleDrained = (page: import('@playwright/test').Page) => schedulerDrained(page);

/** Everything the Stage posted to the console before now has arrived there and been rendered. */
async function relayDrained(page: import('@playwright/test').Page, stage: import('@playwright/test').Page) {
	const count = () => page.evaluate(() => (window as unknown as { __relayProbe?: number }).__relayProbe ?? 0);
	await page.evaluate(() => {
		const w = window as unknown as { __relayProbe?: number };
		if (w.__relayProbe !== undefined) return;
		w.__relayProbe = 0;
		window.addEventListener('message', (e) => {
			if ((e.data as { __relayProbe?: number } | null)?.__relayProbe) w.__relayProbe = (w.__relayProbe ?? 0) + 1;
		});
	});
	const before = await count();
	await stage.evaluate(() => (window.opener as Window).postMessage({ __relayProbe: 1 }, '*'));
	await expect.poll(count, { message: "the Stage's probe never reached the console" }).toBeGreaterThan(before);
	await consoleDrained(page);
}

async function openStage(page: import('@playwright/test').Page, context: import('@playwright/test').BrowserContext) {
	await gotoStudio(page);
	const total = await slideCount(page);
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await expect(dialog).toBeVisible();

	// A ≥ md affordance: the launcher is `hidden … md:inline-flex`, because a phone has no
	// second screen to stage onto. The guard is keyed on the control actually being OFFERED
	// rather than on a width, so it tracks the breakpoint instead of a number copied out of
	// the CSS — and that is what makes tagging a cell onto a narrower project safe: it skips
	// rather than fails. One cell now carries `@webkit-tablet` (1180px, so the launcher is
	// offered) because the hand-close silence rests on a platform timing fact that does not
	// transfer between engines.
	const launcher = dialog.getByRole('button', { name: 'Stage', exact: true });
	test.skip((await launcher.count()) === 0, 'the Stage is not offered below the md breakpoint');

	const popupPromise = context.waitForEvent('page');
	await launcher.click();
	const stage = await popupPromise;
	// The deck really lands — the holding page is replaced and the engine paints.
	await expect(stage.locator('#latt-film .lattice')).not.toBeEmpty();
	// …AND THE STAGE'S OWN SCRIPT HAS RUN. Its key handler and its link guard are installed before its last act, which
	// marks the root `data-stage-ready` (lib/core/frame-agents.mjs, the stage-fit agent). The film can fill first, and a
	// key pressed in that gap reached no handler: under three workers the keyboard cell lost its first ArrowRight and
	// read 2 / 7 for 3 / 7 (followups.d/3101-p4), the gap stage-placement.spec.ts closed for `f`.
	await expect(stage.locator('html')).toHaveAttribute('data-stage-ready', '');
	return { stage, dialog, total, launcher };
}

/**
 * Focus the Stage window and press its `f`, then wait for full screen. Focus first, as the presenter's own click into
 * it would: Chromium 159 (Playwright 1.65.1) refuses requestFullscreen with "not granted" from a window that does not
 * have focus, and in headless a click into a popup does not move the window focus there; Chromium 141 did not ask.
 * Measured: `not granted` without this, filled with it. Chromium only: there the Stage has no pill to take the click.
 */
async function fillByKey(stage: import('@playwright/test').Page) {
	await stage.bringToFront();
	await stage.locator('body').click({ position: { x: 5, y: 5 } });
	await stage.keyboard.press('f');
	await expect.poll(() => stage.evaluate(() => !!document.fullscreenElement), { message: '`f` did not fill the screen' }).toBe(true);
}

/** Which slide the Stage is actually SHOWING — the one section left visible by the fit. */
const shownSlide = (stage: import('@playwright/test').Page) =>
	stage.evaluate(() => {
		const secs = Array.from(document.querySelectorAll('.lattice > section'));
		return secs.findIndex((s) => (s as HTMLElement).style.visibility !== 'hidden');
	});

test('the Stage carries the deck and NONE of the presenter\'s instruments', async ({ page, context }) => {
	const { stage, total } = await openStage(page, context);

	// The audience surface: the deck, the caption host and the rail.
	await expect(stage.locator('#latt-rail')).toHaveCount(1);
	await expect(stage.locator('#latt-cc')).toHaveCount(1);
	// The four things §2 says the room should never have been shown. The SLIDE COUNTER is
	// no longer on this list — it lives in the Stage's own auto-hiding control bar, where
	// it is furniture for whoever is standing at this machine rather than something the
	// room reads over the deck. What matters is that the PRESENTER's instruments are absent.
	await expect(stage.getByRole('button', { name: 'Exit present' })).toHaveCount(0);
	await expect(stage.getByRole('button', { name: 'Slides' })).toHaveCount(0);
	await expect(stage.getByRole('button', { name: 'Rehearse' })).toHaveCount(0);
	await expect(stage.getByRole('button', { name: 'Stage', exact: true })).toHaveCount(0);
	// And the talk track, which is the one thing that must never reach an audience screen.
	await expect(stage.getByText('Speaker notes')).toHaveCount(0);
	// NO CONTROLS AT ALL (owner, 2026-12-05). The only buttons in this document are the rail's
	// seek segments, which the console portals in; nothing else is drawn for anyone to press.
	await expect(stage.locator('button:not(#latt-rail button)')).toHaveCount(0);
	expect(total).toBeGreaterThan(1);
});

test('the console\'s speaker notes take a text selection while nothing else behind Present does', async ({ page, context }) => {
	const { dialog } = await openStage(page, context);
	// The Studio root refuses selection while Present is open (#4352: an iPhone hold selected the caption behind it);
	// the notes opt back in, since a presenter copies from them.
	const label = dialog.getByText('Speaker notes', { exact: true });
	await expect(label).toBeVisible();
	const read = await label.evaluate((el) => {
		const us = (n: Element) => getComputedStyle(n).webkitUserSelect || getComputedStyle(n).userSelect;
		return { notes: el.nextElementSibling ? us(el.nextElementSibling) : null, root: us(el.closest('[data-studio-root]') as Element) };
	});
	expect(read).toEqual({ notes: 'text', root: 'none' });
});

test('EITHER surface drives the deck, and the other follows', async ({ page, context }) => {
	// REVERSED from the first cut, which asserted the room could NOT drive and pressed
	// seven keys on the Stage to prove it. That was the wrong invariant: the case it
	// prevented is not an audience member wandering up to a projector, it is the presenter
	// standing at the machine the Stage is on, unable to advance their own deck.
	//
	// What has to hold instead is that there is ONE writer. A gesture on the Stage posts an
	// ACTION to the console, the console moves `idx`, and the `{pv}` that comes back is what
	// repaints — so the two surfaces cannot disagree about which slide is up, and a keypress
	// on each cannot race to different answers.
	const { stage, dialog, total } = await openStage(page, context);
	expect(await shownSlide(stage)).toBe(0);

	// Console → Stage. Two steps, so a single stale paint cannot pass as a follow.
	await page.keyboard.press('ArrowRight');
	await expect(dialog.getByText(`2 / ${total}`, { exact: true })).toBeVisible();
	await expect.poll(() => shownSlide(stage)).toBe(1);
	await page.keyboard.press('ArrowRight');
	await expect(dialog.getByText(`3 / ${total}`, { exact: true })).toBeVisible();
	await expect.poll(() => shownSlide(stage)).toBe(2);

	// Stage → Console. The console's counter is the oracle: it proves the move went THROUGH
	// the opener rather than the Stage having repainted itself locally and drifted.
	await stage.keyboard.press('ArrowRight');
	await expect(dialog.getByText(`4 / ${total}`, { exact: true })).toBeVisible();
	await expect.poll(() => shownSlide(stage)).toBe(3);
	await stage.keyboard.press('ArrowLeft');
	await expect(dialog.getByText(`3 / ${total}`, { exact: true })).toBeVisible();
	await expect.poll(() => shownSlide(stage)).toBe(2);

	// Home/End travel too — the full shared keymap, not a next/prev subset.
	await stage.keyboard.press('End');
	await expect(dialog.getByText(`${total} / ${total}`, { exact: true })).toBeVisible();
	await stage.keyboard.press('Home');
	await expect(dialog.getByText(`1 / ${total}`, { exact: true })).toBeVisible();
	await expect.poll(() => shownSlide(stage)).toBe(0);

	// And ONE step per gesture — an echo would show up here as a double-advance, which is
	// the failure mode a two-way relay invites and the reason the Stage posts an action
	// rather than an index.
	await stage.keyboard.press('ArrowRight');
	await expect(dialog.getByText(`2 / ${total}`, { exact: true })).toBeVisible();
	// The Stage has applied the console's answer — the handler an echo would post from has run — and
	// whatever it posted has reached the console and rendered.
	await expect.poll(() => shownSlide(stage)).toBe(1);
	await relayDrained(page, stage);
	await expect(dialog.getByText(`2 / ${total}`, { exact: true })).toBeVisible();
});

test('the Stage is the slide alone at rest: the rail comes for a beat, and so does the pointer', async ({ page, context }) => {
	const { stage, dialog, total } = await openStage(page, context);
	const rail = stage.locator('#latt-rail');
	const railOpacity = () => rail.evaluate((el) => getComputedStyle(el).opacity);
	const idle = () => stage.evaluate(() => document.documentElement.classList.contains('latt-idle'));
	// AT REST the rail has faded and the pointer is hidden. POLLED, not slept: the fade is a
	// signal with a name, so waiting for it beats betting on a 2.4s timer on a loaded box.
	await expect.poll(railOpacity, { timeout: 15_000 }).toBe('0');
	await expect.poll(idle).toBe(true);

	// A pointer move at this machine brings both back…
	await stage.mouse.move(400, 300);
	await expect.poll(railOpacity).toBe('1');
	await expect.poll(idle).toBe(false);
	await expect.poll(railOpacity, { timeout: 15_000 }).toBe('0');

	await expect.poll(idle).toBe(true);
	// …and a slide change made at the CONSOLE shows the RAIL, so the room sees the talk move, but not the pointer:
	// nobody touched this machine, and a mouse left over the projection must stay hidden.
	await dialog.getByRole('button', { name: 'Next slide' }).first().click();
	await expect(dialog.getByText(`2 / ${total}`, { exact: true })).toBeVisible();
	await expect.poll(railOpacity).toBe('1');
	expect(await idle(), 'a console slide change showed the pointer on the projection').toBe(true);

	// …and a KEY at this machine, a presentation clicker's press, turns the slide and shows the rail, never the
	// pointer (owner, 2026-12-08: "Keys change slides only").
	await expect.poll(railOpacity, { timeout: 15_000 }).toBe('0');
	await stage.keyboard.press('ArrowRight');
	await expect(dialog.getByText(`3 / ${total}`, { exact: true })).toBeVisible();
	await expect.poll(railOpacity).toBe('1');
	expect(await idle(), 'a clicker key at the Stage showed the pointer on the projection').toBe(true);
});

// EDGE TO EDGE AT THREE WIDTHS, AND THE KEY THAT FILLS THE SCREEN.
//
// The Stage fits the slide with no pad (studio-stage.ts `pad`), so on a display of the deck's
// own aspect the slide IS the window: no band of letterbox on any side. The owner's ask
// (2026-12-05) was a slide that fills the screen; this measures it.
test('the Stage slide meets the window edges, and `f` fills the screen', async ({ page, context }) => {
	const { stage } = await openStage(page, context);

	await fillByKey(stage);
	await stage.keyboard.press('f');
	await expect.poll(() => stage.evaluate(() => !!document.fullscreenElement)).toBe(false);

	// 16:9 windows at three widths: the slide's box is the window's, within a pixel of rounding.
	for (const w of [1440, 820, 390]) {
		const h = Math.round((w * 9) / 16);
		await stage.setViewportSize({ width: w, height: h });
		await expect
			.poll(
				() =>
					stage.evaluate(() => {
						const b = (document.getElementById('latt-fit') as HTMLElement).getBoundingClientRect();
						return Math.max(Math.abs(b.width - window.innerWidth), Math.abs(b.height - window.innerHeight));
					}),
				{ message: `the slide does not meet the window edges at ${w}` },
			)
			.toBeLessThanOrEqual(1);
		expect(await stage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), `the page scrolls sideways at ${w}`).toBe(false);
	}
});

test('the console\'s Fill Stage button follows the Stage, and takes it back to a window', async ({ page, context }) => {
	const { stage, dialog } = await openStage(page, context);
	const fill = dialog.getByRole('button', { name: 'Fill Stage' });
	// Shown because the Stage said its browser can go full screen (`fs` on its ready beat).
	await expect(fill).toHaveAttribute('aria-pressed', 'false');
	// Full screen started ON THE STAGE (its `f`, as in the cell above) still reaches the console: the state comes
	// from the Stage's `fullscreenchange` beat, not from the console's own click.
	await fillByKey(stage);
	await expect(fill).toHaveAttribute('aria-pressed', 'true');
	// Leaving full screen needs no gesture in the Stage window, so the console's press always works.
	await page.bringToFront();
	await fill.click();
	await expect.poll(() => stage.evaluate(() => !!document.fullscreenElement), { message: 'Fill Stage did not take the Stage back to a window' }).toBe(false);
	await expect(fill).toHaveAttribute('aria-pressed', 'false');
});

// Chrome and Edge: the console's click is DELEGATED to the Stage window (Capability Delegation), so one press fills
// the Stage, with no hint on the slide and no notice on the console. FALSIFIABLE: without `delegate` on the console's
// message the Stage's request is refused ("Permissions check failed", measured) and the hint shows.
test('in Chromium one press of Fill Stage fills the Stage, and the Stage shows no pill', async ({ page, context }) => {
	const { stage, dialog } = await openStage(page, context);
	const fill = dialog.getByRole('button', { name: 'Fill Stage' });
	// The button is there because this browser hands the console's click to the Stage, and so the Stage shows no pill.
	await expect(fill).toHaveAttribute('data-stage-fill', 'can');
	await expect(stage.locator('[data-stage-ask]')).toHaveCount(0);
	await page.bringToFront();
	await fill.click();
	await expect.poll(() => stage.evaluate(() => !!document.fullscreenElement), { message: 'one press did not fill the Stage' }).toBe(true);
	await expect(stage.locator('[data-stage-ask]')).toHaveCount(0);
	await expect(fill).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByText(/Tap or click the Stage once/)).toHaveCount(0);
});

/**
 * PILL MODE, as Safari and Firefox get it (owner, 2026-12-18, §16 of the stage-console decision note): no Fill Stage on the
 * console; the Stage's own pill. Forced in every engine by a `postMessage` that never reads the `delegate` option, as a
 * browser without Capability Delegation converts it, so the console's probe finds no delegation and Chromium (desktop,
 * and the touch cell) runs the same path as Firefox and WebKit.
 */
async function forcePillMode(context: import('@playwright/test').BrowserContext) {
	// Installed by the CONSOLE on the window it opens, so the wrapper is the console's own code and a message it sends
	// still comes FROM the console (a wrapper defined in the Stage would make the Stage the message's source, and the
	// Stage takes `{fillMode}` from its opener only).
	await context.addInitScript(() => {
		const realOpen = window.open;
		window.open = function (this: Window, ...args: Parameters<typeof window.open>) {
			const w = realOpen.apply(this, args);
			if (w) {
				const real = w.postMessage as (...args: unknown[]) => void;
				(w as unknown as { postMessage: (m: unknown, o?: unknown, t?: Transferable[]) => void }).postMessage = (m, o, t) => {
					// As a browser without the member converts it: only the members it knows, so `delegate` is never read.
					if (o && typeof o === 'object') {
						const known = o as WindowPostMessageOptions;
						return real.call(w, m, known.transfer ? { targetOrigin: known.targetOrigin, transfer: known.transfer } : { targetOrigin: known.targetOrigin });
					}
					return t ? real.call(w, m, o, t) : real.call(w, m, o);
				};
			}
			return w;
		} as typeof window.open;
	});
}

// Three times: plain for desktop and `@gecko`; `@webkit-tablet`, WebKit at an iPad-landscape viewport (no touch
// emulation, so its click is a mouse click); and `@parity`, a real touch tap in `tablet-touch` (Chromium, 820x1180,
// `hasTouch`). The touch cell stands in for iPadOS, which gives `touchend` no activation (Safari 26.5 refused a request
// made from it, run 50331446485): any request made while a touchend is dispatching is refused, so only the click a tap
// synthesizes can fill the screen. FALSIFIABLE: with the console's button and a hint that waits for its press (the
// design before §16), there is a button and no pill here, and both first checks fail.
for (const tag of ['@gecko', '@webkit-tablet', '@parity']) test(`without click delegation the Stage shows its pill, a tap fills it, and any exit brings it back ${tag}`, async ({ page, context }, info) => {
	const touch = tag === '@parity';
	// `@parity` also reaches `desktop`, which has no touchscreen; the touch cell belongs to the touch projects.
	test.skip(touch && !info.project.use.hasTouch, 'this project models a device with no touchscreen');
	await forcePillMode(context);
	const { stage, dialog } = await openStage(page, context);
	const pill = stage.locator('[data-stage-ask]');
	// The pill shows on its own, as soon as the Stage knows how it fills: no press on the console.
	await expect(pill).toHaveText('Tap or click to fill the screen');
	// And the console has no Fill Stage at all: not dimmed, not disabled, absent.
	await expect(dialog.getByRole('button', { name: 'Fill Stage' })).toHaveCount(0);
	// Idle: where a pointer hovers, the pill fades with the rail and comes back on the next move; on a touch-only screen
	// it stays until it is tapped (owner, event 989119c7). The signal is the idle beat itself: the same timer sets
	// `latt-idle` on the root. FALSIFIABLE: with no fade the hover cells keep "1"; with a fade everywhere the touch cell reads "0".
	await expect.poll(() => stage.evaluate(() => document.documentElement.classList.contains('latt-idle')), { message: 'the idle beat never came', timeout: 8000 }).toBe(true);
	const pillOpacity = () => stage.evaluate(() => (document.querySelector('[data-stage-ask]') as HTMLElement | null)?.style.opacity ?? 'gone');
	if (await stage.evaluate(() => matchMedia('(hover:hover)').matches)) {
		// No mouse has moved over the Stage yet (the presenter's is on the console), so the pill holds through idle
		// (owner, 2026-12-20, event e5063b2a). FALSIFIABLE: a fade from the first beat reads "0" here (desktop Firefox, 3743adf).
		expect(await pillOpacity(), 'the pill faded before a mouse ever reached the Stage').toBe('1');
		await stage.mouse.move(200, 200);
		await stage.mouse.move(220, 210);
		await expect.poll(pillOpacity, { message: 'the pill did not fade once the mouse had reached the Stage and gone idle', timeout: 8000 }).toBe('0');
		await stage.mouse.move(240, 220);
		await expect.poll(pillOpacity, { message: 'a mouse move did not bring the pill back' }).toBe('1');
	} else expect(await pillOpacity(), 'the pill faded on a touch-only screen').not.toBe('0');
	// On a touch-only screen the tap layer reads as clickable even once the pointer has gone idle (iOS sends a tap's click
	// only over something clickable, §15.6); where a pointer hovers, the idle cursor hides as ever, over the layer too.
	// FALSIFIABLE: without the touch-only exemption the touch cell reads `none`; with it everywhere, the others read `pointer`.
	const idle = await stage.evaluate(() => {
		document.documentElement.classList.add('latt-idle');
		const pad = document.querySelector('[data-stage-tap]');
		return { hover: matchMedia('(hover:hover)').matches, cursor: pad ? getComputedStyle(pad).cursor : 'no tap layer' };
	});
	expect(idle.cursor).toBe(idle.hover ? 'none' : 'pointer');
	await stage.evaluate(() => document.documentElement.classList.remove('latt-idle'));
	// Refusals on the Stage root until the cell lifts them, and (touch) a request made during a touchend is refused too.
	await stage.evaluate(() => {
		const root = document.documentElement;
		const w = window as unknown as { __refuse: boolean; __refused: number; __inTouchEnd?: boolean };
		w.__refuse = true;
		w.__refused = 0;
		root.requestFullscreen = function (this: Element, ...a: [FullscreenOptions?]) {
			if (w.__refuse || w.__inTouchEnd) {
				w.__refused++;
				return Promise.reject(new TypeError('declined'));
			}
			return Element.prototype.requestFullscreen.apply(this, a);
		};
	});
	// Exactly the touchend's own dispatch: the window's capture listener runs first and its bubble listener last, so every
	// Stage listener on the way sees the flag, and the click the tap synthesizes after it does not.
	if (touch)
		await stage.evaluate(() => {
			const w = window as unknown as { __inTouchEnd?: boolean };
			window.addEventListener('touchend', () => {
				w.__inTouchEnd = true;
			}, true);
			window.addEventListener('touchend', () => {
				w.__inTouchEnd = false;
			});
		});
	await stage.bringToFront();
	const tapStage = () => (touch ? stage.locator('body').tap({ position: { x: 40, y: 40 }, force: true }) : stage.mouse.click(40, 40));
	await stage.evaluate(() => {
		const rail = document.getElementById('latt-rail');
		rail?.classList.remove('on');
		// Recorded as it happens: a touch that showed the rail could hide it again 2.4 s later, which a late read could miss.
		const w = window as unknown as { __railShown?: boolean | string };
		w.__railShown = rail ? false : 'no rail';
		if (rail) new MutationObserver(() => { if (rail.classList.contains('on')) w.__railShown = true; }).observe(rail, { attributes: true, attributeFilter: ['class'] });
	});
	// A tap the browser refuses keeps the pill up for the next one.
	await tapStage();
	await expect.poll(() => stage.evaluate(() => (window as unknown as { __refused?: number }).__refused ?? 0), { message: 'the refused tap never reached the request' }).toBeGreaterThan(0);
	await expect(pill, 'a refused tap took the pill down').toHaveCount(1);
	// On a touch-only screen the tap made nothing appear: iOS reads a touch that reveals something as a hover and sends
	// no click (§15.7). Where a pointer hovers there is no such rule, and the rail comes for a beat as ever.
	if (!idle.hover) expect(await stage.evaluate(() => (window as unknown as { __railShown?: boolean | string }).__railShown)).toBe(false);
	await stage.evaluate(() => {
		(window as unknown as { __refuse: boolean }).__refuse = false;
	});
	await tapStage();
	await expect.poll(() => stage.evaluate(() => !!document.fullscreenElement), { message: 'the tap did not fill the Stage' }).toBe(true);
	// Filled: the pill and its tap layer are gone, so the slide takes every click again.
	await expect(pill).toHaveCount(0);
	await expect(stage.locator('[data-stage-tap]')).toHaveCount(0);
	// ANY exit brings the pill back, not only Escape: here the page's own exit, as a browser's exit control or a swipe does.
	await stage.evaluate(() => document.exitFullscreen());
	await expect.poll(() => stage.evaluate(() => !!document.fullscreenElement)).toBe(false);
	await expect(pill).toHaveText('Tap or click to fill the screen');
});

// The browser's OWN answer, unforced (§16): Chromium can hand the console's click to the Stage, so the console has Fill
// Stage and the Stage no pill; Firefox and WebKit cannot, so the Stage shows its pill and the console has no button.
// FALSIFIABLE: a probe that answered by anything but the browser's `postMessage` (or a pill that waits for a press, as
// before §16) fails one side.
test('@gecko @webkit-tablet the console and the Stage follow the browser\'s own answer about click delegation', async ({ page, context, browserName }) => {
	const { stage, dialog } = await openStage(page, context);
	const fill = dialog.getByRole('button', { name: 'Fill Stage' });
	const pill = stage.locator('[data-stage-ask]');
	if (browserName === 'chromium') {
		await expect(fill).toBeVisible();
		await expect(pill).toHaveCount(0);
	} else {
		await expect(pill).toHaveText('Tap or click to fill the screen');
		await expect(fill).toHaveCount(0);
	}
});

// A deck can be INTERACTIVE (owner, 2026-12-18: chart popovers, video playback), and filling the Stage must not get in
// its way. Stand-ins on the slide: a button with a click listener (as a chart's popover trigger) and a <video> that
// plays on its own click. Before fill, the one tap that fills is CONSUMED: it does not also reach the slide. Filled,
// every click reaches the slide, and a double-click there is the deck's, not a full-screen toggle.
// FALSIFIABLE: with no pill until the console's press and a double-click toggle (before §16), the first click reaches
// the button and the double-click leaves full screen.
test('@gecko filling the Stage leaves an interactive deck alone: the filling tap is consumed, then clicks reach the slide', async ({ page, context }) => {
	await forcePillMode(context);
	const { stage } = await openStage(page, context);
	await expect(stage.locator('[data-stage-ask]')).toHaveText('Tap or click to fill the screen');
	await stage.evaluate(() => {
		const sec = [...document.querySelectorAll('#latt-film .lattice > section')].find((x) => (x as HTMLElement).style.visibility !== 'hidden') as HTMLElement;
		const w = window as unknown as { __act: number; __played: number };
		w.__act = 0;
		w.__played = 0;
		const b = document.createElement('button');
		b.id = 'deck-act';
		b.textContent = 'Details';
		b.style.cssText = 'position:absolute;left:10%;top:40%;width:20%;height:15%;z-index:5';
		b.addEventListener('click', () => w.__act++);
		const v = document.createElement('video');
		v.id = 'deck-vid';
		v.style.cssText = 'position:absolute;left:60%;top:40%;width:20%;height:15%;z-index:5;background:#000';
		v.addEventListener('click', () => w.__played++);
		sec.append(b, v);
	});
	const centre = async (sel: string) => {
		const r = (await stage.locator(sel).boundingBox())!;
		return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
	};
	const counts = () => stage.evaluate(() => ({ act: (window as unknown as { __act: number }).__act, played: (window as unknown as { __played: number }).__played }));
	await stage.bringToFront();
	// The filling tap lands on the video: it fills the Stage and does not start the video.
	const v = await centre('#deck-vid');
	await stage.mouse.click(v.x, v.y);
	await expect.poll(() => stage.evaluate(() => !!document.fullscreenElement), { message: 'the tap did not fill the Stage' }).toBe(true);
	expect(await counts()).toEqual({ act: 0, played: 0 });
	// Filled: the slide's own controls answer.
	const b = await centre('#deck-act');
	await stage.mouse.click(b.x, b.y);
	const v2 = await centre('#deck-vid');
	await stage.mouse.click(v2.x, v2.y);
	await expect.poll(counts).toEqual({ act: 1, played: 1 });
	// A double-click on the slide is the deck's: the Stage asks for no exit. Counted at the call, which the old toggle made
	// inside the double-click's own dispatch, so the read cannot beat an exit still in flight.
	await stage.evaluate(() => {
		const w = window as unknown as { __exits: number };
		w.__exits = 0;
		const real = document.exitFullscreen.bind(document);
		document.exitFullscreen = () => {
			w.__exits++;
			return real();
		};
	});
	await stage.mouse.dblclick(b.x, b.y);
	await expect.poll(counts).toEqual({ act: 3, played: 1 });
	expect(await stage.evaluate(() => (window as unknown as { __exits: number }).__exits)).toBe(0);
	expect(await stage.evaluate(() => !!document.fullscreenElement)).toBe(true);
});

// A full-screen request can stay PENDING, neither resolving nor rejecting (iOS Simulator run 50353021868: the Stage tab
// sat behind the console, and Fill Stage drew nothing at all). Both waits are bounded: the console counts its own request
// declined after 1 s and asks the Stage, and the Stage draws its hint 1 s into a request of its own that has not answered.
// FALSIFIABLE: with either wait unbounded, no hint and no notice ever appear.
test('a full-screen request that never answers still draws the hint, and the console says so', async ({ page, context }) => {
	const { stage, dialog } = await openStage(page, context);
	await stage.evaluate(() => {
		document.documentElement.requestFullscreen = () => new Promise<void>(() => {});
	});
	await page.bringToFront();
	await dialog.getByRole('button', { name: 'Fill Stage' }).click();
	await expect(stage.locator('[data-stage-ask]')).toHaveText('Tap or click to fill the screen');
	await expectNotice(page, /Tap or click the Stage once to fill its screen/);
});

// A WebKit before 16.4 offers ONLY the `webkit`-prefixed Fullscreen API, and a Stage that read the unprefixed names
// alone would report "no full screen" there (defensive; not the confirmed cause of the owner's 2026-12-09 iPad
// report, decision note §15). This cell takes the
// unprefixed API away in every page of the context and maps the prefixed one onto it, with WebKit's shape:
// `webkitRequestFullscreen` returns nothing, not a promise. Chromium still fires its own `fullscreenchange`, so this
// proves the reads and the request, not the `webkitfullscreenchange` listener.
test('a browser with only the webkit-prefixed Fullscreen API still gets Fill Stage, and one press fills the Stage', async ({ page, context }) => {
	await context.addInitScript(() => {
		const D = Document.prototype;
		const E = Element.prototype;
		const enabled = Object.getOwnPropertyDescriptor(D, 'fullscreenEnabled');
		const element = Object.getOwnPropertyDescriptor(D, 'fullscreenElement');
		const request = E.requestFullscreen;
		const exit = D.exitFullscreen;
		if (!enabled?.get || !element?.get || !request || !exit) return;
		Object.defineProperty(D, 'webkitFullscreenEnabled', { configurable: true, get() { return enabled.get!.call(this); } });
		Object.defineProperty(D, 'webkitFullscreenElement', { configurable: true, get() { return element.get!.call(this); } });
		Object.defineProperty(D, 'fullscreenEnabled', { configurable: true, get: () => undefined });
		Object.defineProperty(D, 'fullscreenElement', { configurable: true, get: () => undefined });
		(E as unknown as { webkitRequestFullscreen: () => void }).webkitRequestFullscreen = function (this: Element) {
			request.call(this).catch(() => {});
		};
		(D as unknown as { webkitExitFullscreen: () => void }).webkitExitFullscreen = function (this: Document) {
			exit.call(this).catch(() => {});
		};
		delete (E as { requestFullscreen?: unknown }).requestFullscreen;
		delete (D as { exitFullscreen?: unknown }).exitFullscreen;
	});
	const { stage, dialog } = await openStage(page, context);
	const prefixedFull = () => stage.evaluate(() => !!(document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement);
	expect(await stage.evaluate(() => 'requestFullscreen' in document.documentElement), 'witness: the unprefixed API is gone in the Stage').toBe(false);
	const fill = dialog.getByRole('button', { name: 'Fill Stage' });
	// Offered, because the Stage read `webkitFullscreenEnabled`.
	await expect(fill).toHaveAttribute('aria-pressed', 'false');
	await page.bringToFront();
	await fill.click();
	// The console's click is delegated to the Stage, whose prefixed request (no promise; read from its change) fills it.
	await expect.poll(prefixedFull, { message: 'Fill Stage did not fill the Stage through the prefixed API' }).toBe(true);
	await expect(stage.locator('[data-stage-ask]')).toHaveCount(0);
	await expect(fill).toHaveAttribute('aria-pressed', 'true');
	// And out again from the console, through `webkitExitFullscreen`.
	await page.bringToFront();
	await fill.click();
	await expect.poll(prefixedFull, { message: 'Fill Stage did not exit through the prefixed API' }).toBe(false);
	await expect(fill).toHaveAttribute('aria-pressed', 'false');
});

// A browser that will not put the Stage full screen gets a DISABLED Fill Stage, never a missing one: a hidden button
// told nobody why it was gone (the owner's first iPad check, 2026-12-09), and a disabled one says the browser refused.
// WHERE THE STAGE CANNOT FILL A PAGE AT ALL, in pill mode (every iPhone browser; an in-app browser on iPad such as
// Firefox, whose WebKit view has full screen off): no pill and no tap layer, since a tap would do nothing, and one line
// that says so, chosen by what the device can do (owner, 2026-12-20, event e5063b2a). Three devices, stubbed in the
// Stage before its script runs: a phone-sized touch screen, a tablet-sized touch screen, and a desktop with a mouse.
// FALSIFIABLE: the Stage before this showed nothing here, so every case fails its first check.
for (const device of [
	{ name: 'a phone', screen: [390, 844], hover: false, touch: 5, text: "This device can't fill the screen." },
	{ name: 'a tablet browser without full screen', screen: [820, 1180], hover: false, touch: 5, text: "This browser can't fill the screen. Open Lattice in Safari." },
	{ name: 'a desktop browser without full screen', screen: [1440, 900], hover: true, touch: 0, text: "This browser can't fill the screen." },
]) test(`@gecko where the Stage cannot fill the screen, ${device.name} reads one line that says so, and nothing to tap`, async ({ page, context }) => {
	await forcePillMode(context);
	await context.addInitScript((d) => {
		for (const name of ['fullscreenEnabled', 'webkitFullscreenEnabled']) Object.defineProperty(Document.prototype, name, { configurable: true, get: () => false });
		Object.defineProperty(Screen.prototype, 'width', { configurable: true, get: () => d.screen[0] });
		Object.defineProperty(Screen.prototype, 'height', { configurable: true, get: () => d.screen[1] });
		Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get: () => d.touch });
		const real = window.matchMedia.bind(window);
		window.matchMedia = (q: string) => (/hover\s*:\s*hover/.test(q) ? ({ ...real(q), matches: d.hover, media: q } as MediaQueryList) : real(q));
	}, device);
	const { stage, dialog } = await openStage(page, context);
	const note = stage.locator('[data-stage-cannot]');
	await expect(note).toHaveText(device.text);
	await expect(note).toHaveCSS('pointer-events', 'none');
	await expect(stage.locator('[data-stage-ask]')).toHaveCount(0);
	await expect(stage.locator('[data-stage-tap]')).toHaveCount(0);
	await expect(dialog.getByRole('button', { name: 'Fill Stage' })).toHaveCount(0);
	// It must not sit on a projected slide: it fades on its own after 10 s, and a move or a touch does not bring it back.
	if (device.hover) {
		await expect.poll(() => note.evaluate((n) => (n as HTMLElement).style.opacity), { message: 'the note never faded', timeout: 14000 }).toBe('0');
		// The move has landed once the Stage's own move handler has run, which clears the idle mark.
		await expect.poll(() => stage.evaluate(() => document.documentElement.classList.contains('latt-idle'))).toBe(true);
		await stage.mouse.move(200, 200);
		await stage.mouse.move(220, 210);
		await expect.poll(() => stage.evaluate(() => document.documentElement.classList.contains('latt-idle')), { message: 'the move never reached the Stage' }).toBe(false);
		expect(await note.evaluate((n) => (n as HTMLElement).style.opacity), 'a mouse move brought the note back').toBe('0');
	}
});

test('where the browser will not go full screen, Fill Stage stays on the bar, disabled, and says why', async ({ page, context }) => {
	// BOTH spellings refuse: Chromium also implements the `webkit`-prefixed alias, and the Stage reads either.
	await context.addInitScript(() => {
		for (const name of ['fullscreenEnabled', 'webkitFullscreenEnabled']) Object.defineProperty(Document.prototype, name, { configurable: true, get: () => false });
	});
	const { dialog, stage } = await openStage(page, context);
	const fill = dialog.getByRole('button', { name: 'Fill Stage' });
	await expect(fill).toHaveAttribute('data-stage-fill', 'cannot');
	await expect(fill).toBeVisible();
	await expect(fill).toBeDisabled();
	// It LOOKS off, too: a touch screen never shows the hint, so the dimmed pill is the only sign it will not act.
	await expect(fill).toHaveCSS('opacity', '0.3');
	// Nor does it answer a hover as a live pill would.
	const ink = await fill.evaluate((e) => getComputedStyle(e).color);
	await fill.hover({ force: true });
	await expect(fill).toHaveCSS('color', ink);
	// The hint opens only on keyboard focus, so a press is how a mouse or a touch learns why: it posts the reason.
	await fill.click({ force: true });
	await expectNotice(page, 'This browser will not put the Stage full screen.');
	await expect.poll(() => stage.evaluate(() => !!document.fullscreenElement)).toBe(false);
});

test('the progress rail lives on whichever surface the room is watching', async ({ page, context }) => {
	// §3's rule, as an observable: the rail is audience furniture, so it follows the deck
	// to the Stage and comes back to the console when there is no Stage — and is never on
	// both at once, which is the duplication the split exists to end.
	const { stage, dialog, launcher } = await openStage(page, context);
	const consoleRail = dialog.getByRole('group', { name: /Deck progress/ });
	const stageRail = stage.locator('#latt-rail [role="group"]');

	await expect.poll(() => stageRail.count()).toBe(1);
	await expect(consoleRail).toHaveCount(0);

	// AND IT IS ACTUALLY DRAWN. "The rail is on the Stage" passed while the rail was
	// twelve pixels wide: the host div shrink-wrapped, so `width:100%` resolved against
	// nothing and the row's own padding pushed it off a 1280px display. A presence check
	// cannot see that, which makes it a vacuous pass on the one surface where an invisible
	// progress bar is unrecoverable. So measure: the rail spans most of the window, its
	// segments have real width, and its track paints an actual color.
	const geom = await stage.evaluate(() => {
		const rail = document.querySelector('#latt-rail [role="group"]') as HTMLElement | null;
		const seg = document.querySelector('.latt-rail-seg') as HTMLElement | null;
		const track = document.querySelector('.latt-rail-fill[data-tier="track"]') as HTMLElement | null;
		return {
			railW: rail ? rail.getBoundingClientRect().width : 0,
			winW: window.innerWidth,
			segW: seg ? seg.getBoundingClientRect().width : 0,
			ink: track ? getComputedStyle(track).backgroundColor : '',
		};
	});
	expect(geom.railW, 'the Stage rail does not span the display').toBeGreaterThan(geom.winW * 0.7);
	expect(geom.segW, 'the Stage rail has zero-width segments').toBeGreaterThan(4);
	expect(geom.ink, 'the Stage rail track paints nothing — the palette tokens never reached the popup').not.toMatch(/rgba\(0, 0, 0, 0\)|transparent|^$/);

	// AND THE TOGGLE GOVERNS IT WHERE IT LIVES. The unit cell that carries this name never
	// opened a Stage, so it proved only the console-dock half — deleting the Stage portal's
	// `railOn` gate left the whole 1611-test suite green. This is the half that was open:
	// the presenter's Rail button has to reach the rail on the surface the ROOM is watching,
	// which is the only surface where it matters.
	const railToggle = dialog.getByRole('button', { name: /Progress rail/ });
	await railToggle.click();
	await expect.poll(() => stageRail.count(), { message: 'Rail off did not clear the Stage rail' }).toBe(0);
	await railToggle.click();
	await expect.poll(() => stageRail.count(), { message: 'Rail on did not restore the Stage rail' }).toBe(1);

	// Closing the Stage hands it back, in the same press.
	await launcher.click();
	await expect(consoleRail).toHaveCount(1);
});

// A PINCH IS NOT A SWIPE, AND A TRACKPAD PINCH IS NOT A WHEEL.
//
// `present-transport.mjs` names this exact pair as the #1294 root cause: every slide surface
// hand-rolled "first touch to last touch is a swipe" and none counted the fingers, and a
// trackpad pinch arrives as ctrl+wheel that no surface read. The Stage shipped both defects
// again — measured on this document before the fix, pinch-out AND pinch-in both turned the
// deck forward, and ctrl+wheel went back a slide. The kernel's own `up()` docblock states the
// contract the Stage was breaking: reading `swipeBlocked` is what a surface must do BEFORE
// calling `swipeAction`. Nothing tested the Stage's wheel or touch path at all.
//
// The oracle is the CONSOLE's counter, because the console is the single writer: if the deck
// moved, it moved there.
test('@parity a pinch on the Stage zooms nothing and turns nothing', async ({ page, context }) => {
	test.skip(!test.info().project.use.hasTouch, 'this project models a device with no touchscreen');
	const { stage, dialog, total } = await openStage(page, context);
	const at = (n: number) => dialog.getByText(`${n} / ${total}`, { exact: true });
	await stage.keyboard.press('ArrowRight');
	await expect(at(2)).toBeVisible();

	const box = await stage.locator('#latt-view').boundingBox();
	if (!box) throw new Error('the Stage view has no box');
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	// Two fingers, spreading — a pinch-out across far more than the 45px swipe threshold.
	await stage.touchscreen.tap(cx, cy); // prime the touch pipeline
	await stage.evaluate(
		({ x, y }) => {
			const t = (id: number, px: number) => new Touch({ identifier: id, target: document.body, clientX: px, clientY: y });
			const fire = (type: string, touches: Touch[]) =>
				document.body.dispatchEvent(new TouchEvent(type, { touches, changedTouches: touches, bubbles: true, cancelable: true }));
			fire('touchstart', [t(1, x - 20), t(2, x + 20)]);
			fire('touchmove', [t(1, x - 200), t(2, x + 200)]);
			// THE FINGERS LIFT ONE AT A TIME, and each touchend REPORTS THE FINGER THAT LIFTED in
			// `changedTouches` while `touches` keeps the ones still down. Ending the gesture with
			// an empty `changedTouches` instead is what made the first draft of this arm vacuous:
			// the hand-rolled reader this cell exists to retire reads `changedTouches[0]`, so it
			// bailed early and the mutation passed. A pinch that ends the way a real one does
			// hands it a 180px horizontal flick — which is exactly the bug.
			const lift = (touches: Touch[], changed: Touch[]) =>
				document.body.dispatchEvent(new TouchEvent('touchend', { touches, changedTouches: changed, bubbles: true, cancelable: true }));
			lift([t(2, x + 200)], [t(1, x - 200)]);
			lift([], [t(2, x + 200)]);
		},
		{ x: cx, y: cy },
	);
	// The Stage's touch handlers are synchronous: a turn would already be posted. Let it arrive and render.
	await relayDrained(page, stage);
	await expect(at(2), 'a pinch turned the deck — the finger count was never read').toBeVisible();

	// And the trackpad form of the same gesture.
	await stage.mouse.move(cx, cy);
	await stage.keyboard.down('Control');
	await stage.mouse.wheel(0, -120);
	await stage.keyboard.up('Control');
	await relayDrained(page, stage);
	await expect(at(2), 'ctrl+wheel (a trackpad pinch) scrubbed the deck').toBeVisible();

	// A REAL one-finger swipe still turns it, which is what makes the guard a fix and not
	// a mute button.
	await stage.evaluate(
		({ x, y }) => {
			const t = (px: number) => new Touch({ identifier: 9, target: document.body, clientX: px, clientY: y });
			const fire = (type: string, touches: Touch[]) =>
				document.body.dispatchEvent(new TouchEvent(type, { touches, changedTouches: touches, bubbles: true, cancelable: true }));
			// ONE touchend, carrying the END point in `changedTouches` — that is where a real
			// touchend reports the finger that lifted, and `touches` is empty because none is
			// left down. (A stray second touchend would clear the start point before the swipe
			// could be measured, which is a way to write this cell so it can never pass.)
			fire('touchstart', [t(x + 150)]);
			document.body.dispatchEvent(
				new TouchEvent('touchend', { touches: [], changedTouches: [t(x - 150)], bubbles: true, cancelable: true }),
			);
		},
		{ x: cx, y: cy },
	);
	await expect(at(3), 'a genuine one-finger swipe stopped turning the deck').toBeVisible();
});

// THE PRESENTER VIEW SURVIVES A SITE PALETTE CHANGE.
//
// Two lenses reasoned from source that it would not: `paint()` fires `onChange(null)` before
// every rewrite, and the presenter view is gated on `stageHost`, so a rewrite should unmount
// the notes aside, its live next-slide frame and the talk clock for the length of an engine
// boot. Neither reproduced it — jsdom makes `write()` a no-op, so `ready` never returns.
//
// Driven on the real popup, it does not happen, and the reason is one line in `update()`:
// `doc === written` refuses a rewrite unless the built document actually DIFFERS. A site
// palette change announces itself, `chromeGen` bumps, the document is rebuilt — and it comes
// back identical, so nothing is repainted and nothing unmounts.
//
// This cell exists to keep it that way. It samples at 16ms rather than checking before and
// after, because the failure it guards against is a FLICKER: a check on either side of the
// change would miss an unmount-and-remount entirely.
test('a site palette change does not blink the presenter view off', async ({ page, context }) => {
	const { stage, dialog } = await openStage(page, context);
	const clock = dialog.getByText(/Talk time/i);
	await expect(clock).toBeVisible();

	// Every DOM state, not a 16 ms sample of them: a blink is a mutation, so a MutationObserver sees each one.
	await page.evaluate(() => {
		const w = window as unknown as { __gone: number };
		w.__gone = 0;
		new MutationObserver(() => {
			if (!document.body.textContent?.match(/Talk time/)) w.__gone++;
		}).observe(document.body, { childList: true, subtree: true, characterData: true });
	});
	// Exactly what `setPalette()` does — set the root attribute, then announce on the event
	// `PresentOverlay`'s rewrite effect listens for.
	for (const palette of ['indaco', 'cuoio']) {
		await page.evaluate((p) => {
			document.documentElement.setAttribute('data-palette', p);
			window.dispatchEvent(new CustomEvent('lattice-chrome-change'));
		}, palette);
		// The announcement's render, the rewrite effect and the render a rewrite would ask for have all run.
		await consoleDrained(page);
	}

	const gone = await page.evaluate(() => (window as unknown as { __gone: number }).__gone);
	expect(gone, 'the presenter view blinked off during a rewrite').toBe(0);
	await expect(clock).toBeVisible();
	await expect(stage.locator('#latt-film .lattice')).not.toBeEmpty();
});

// @webkit-tablet — TAGGED ONTO A SECOND ENGINE, because the silence this cell asserts rests on a
// PLATFORM TIMING FACT and those do not transfer. The classifier reads `window.closed`, which a
// hand-closed window flips only AFTER its own unload beat lands: 10ms on Chromium, 1ms on WebKit,
// measured. A 600ms grace calibrated against one browser is a claim that is true until it is not,
// so the headline behavior is driven on two. (Firefox is not tagged and could not be: the Stage's
// opener handshake never arrives there at all — a pre-existing defect written up in §13 of the
// decision note, which also bounds what this change delivers on that engine.)
test('a Stage the presenter closes by hand reverts the console — and says nothing about it @webkit-tablet', async ({ page, context }) => {
	const { stage, dialog, launcher } = await openStage(page, context);
	await expect(launcher).toHaveAttribute('aria-pressed', 'true');

	// AND NOT A WORD. The presenter closed that window; announcing it back to them is the
	// notice people learn to dismiss unread, which costs the one case it exists for.
	//
	// Read the notice log from BEFORE the close: everything raised since then, whether or not
	// it is still open.
	const before = (await notices(page)).length;
	const seen = async () => (await noticeTexts(page)).slice(before);

	// The `{stage:'closed'}` unload beat, on the real window. Polling `win.closed` would report
	// this up to a poll late — mid-sentence, on the one control a presenter is looking at to
	// know whether the room can still see the deck.
	await stage.close();
	await expect(launcher).toHaveAttribute('aria-pressed', 'false');
	await expect(dialog.getByRole('group', { name: /Deck progress/ })).toHaveCount(1);
	// Whichever tore the Stage down decides it: the goodbye beat runs the loss classification
	// (stage-window.js `announceUnlessClosed`), and the 2 s liveness poll, when it ticks first (closed
	// already, goodbye not yet in: 2 runs in 160 on loaded WebKit, #3155), waits for the goodbye
	// (`awaitGoodbye`). Both publish how they ended on `<html data-stage-loss>`: wait for an end, let a
	// notice it asked for render, and only then read the log. This replaces a 3000 ms wait past both
	// deadlines.
	await expect(page.locator('html'), 'the loss classification never finished').toHaveAttribute('data-stage-loss', /^(closed|cancelled|navigated|gone|unreadable)$/);
	expect(await page.locator('html').getAttribute('data-stage-loss'), 'a hand-closed Stage was classified as lost').not.toMatch(/^(navigated|gone)$/);
	await consoleDrained(page);
	expect(await seen(), 'a Stage the presenter closed by hand must not announce itself').toEqual([]);

	// THE POSITIVE CONTROL, in this same cell and on this same surface. Without it "nothing was
	// ever raised" is satisfied by a Studio that never raises a notice at all. So put the Stage
	// back, take it away in a way NOBODY asked for, and watch the same log fill.
	const secondPopup = context.waitForEvent('page');
	await launcher.click();
	const stage2 = await secondPopup;
	await expect(stage2.locator('#latt-film .lattice')).not.toBeEmpty();
	await stage2.goto('/');
	await expect
		.poll(seen, { timeout: 10_000, message: 'nothing was raised for a loss nobody asked for' })
		.toEqual([expect.stringMatching(/showing the room something else/i)]);
});

test('the caption crawl plays on the Stage, and not in the console', async ({ page, context }) => {
	// Captions are an accessibility feature FOR THE ROOM — they only work on the screen the
	// room is watching (§3). No key and no voice are needed: the reader's cue clock runs on
	// the silent rung exactly as it does on a narrated one.
	test.setTimeout(120_000);
	const { stage, dialog } = await openStage(page, context);
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();

	// The crawl is REAL text from the reader's track, painted in the Stage's own document —
	// which is what proves the portal reached across, not merely that a host div exists.
	const crawl = stage.locator('#latt-cc .latt-cc-line');
	await expect.poll(() => crawl.count(), { timeout: 60_000 }).toBeGreaterThan(0);
	await expect(crawl.first()).not.toBeEmpty();
	// …and the console's dock is not running a second copy at the same time.
	await expect(dialog.locator('.latt-cc-line')).toHaveCount(0);

	// AND IT IS LEGIBLE FROM THE BACK OF THE ROOM. The first version copied the opener's
	// ink across, and the Stage's letterbox is dark in BOTH modes — so a light-mode app
	// painted near-black captions on a near-black surround. "The crawl is present" cannot
	// see that; contrast can. 4.5:1 is the text floor, measured on the spoken line.
	const ink = await stage.evaluate(() => {
		const lin = (c: number) => {
			const x = c / 255;
			return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
		};
		// THE BROWSER RESOLVES THE COLOR, not a parser here. Chromium serializes a plain color as `rgb(…)` (0–255), a
		// `color-mix()` as `color(srgb …)` (0–1), and a relative `oklch(from …)` as `oklch(…)`; a parser that took "the first
		// three numbers" read the second form as near-black (1.12:1 for a legible line) and the third as NaN. Painting the
		// color onto a 1px canvas and reading the pixel back gives sRGB 0–255 and its alpha for every syntax.
		const px = (css: string) => {
			const c = document.createElement('canvas');
			c.width = c.height = 1;
			const g = c.getContext('2d') as CanvasRenderingContext2D;
			g.clearRect(0, 0, 1, 1);
			g.fillStyle = css;
			g.fillRect(0, 0, 1, 1);
			const d = g.getImageData(0, 0, 1, 1).data;
			return { rgb: [d[0], d[1], d[2]], a: d[3] / 255 };
		};
		const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
		// The SPOKEN line specifically. Falling back to "any caption line" would let this pass
		// by measuring a deliberately faded one, which is the opposite of what it is asking.
		const line = document.querySelector('.latt-cc-line[data-state="now"]');
		if (!line) return { ratio: 0, found: false };
		const a = lum(px(getComputedStyle(line).color).rgb);
		// AGAINST ITS OWN PLATE. The captions sit ON the slide (owner, 2026-12-05) as the closed-caption plate, so the
		// letterbox is no longer what the line is read against. The plate is see-through, so it is composited over WHITE:
		// the worst slide a light caption can sit on, which makes this a floor rather than a guess about the deck. A
		// transparent plate reads as white here, so a caption that lost its plate fails.
		const bg = px(getComputedStyle(line).backgroundColor);
		const b = lum(bg.rgb.map((c) => c * bg.a + 255 * (1 - bg.a)));
		return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), found: true };
	});
	expect(ink.found, 'no line was marked as the one being spoken — the oracle had nothing to measure').toBe(true);
	expect(ink.ratio, 'the Stage caption is not legible against its own plate').toBeGreaterThanOrEqual(4.5);
});

test('the Guide cursor is drawn in the Stage document, not on the console', async ({ page, context }) => {
	// Guide aims the ROOM's attention at the text being narrated. Pointing at the console's
	// copy would gesture at a screen only the presenter can see — so the Vetrina stage is
	// mounted in the Stage window, and its cues resolve against that document (`guideCueInDoc`).
	test.setTimeout(120_000);
	const CURSOR = '.vetrina-cursor';
	const { stage, dialog } = await openStage(page, context);
	await expect(page.locator(CURSOR)).toHaveCount(0);

	await dialog.getByRole('button', { name: /^Highlight (on|off)/ }).click();
	await expect(stage.locator(CURSOR)).toHaveCount(1);
	await expect(page.locator(CURSOR)).toHaveCount(0);

	// And it really points: driving the narration moves it onto the slide, away from the
	// spawn point Vetrina puts it at. A stage that resolved nothing leaves it at spawn; one
	// that resolved the wrong document leaves it nowhere at all.
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	const size = await stage.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
	const spawn = { x: size.w / 2, y: size.h * 0.42 };
	await expect
		.poll(
			async () => {
				const box = await stage.locator(CURSOR).boundingBox();
				if (!box) return 0;
				return Math.hypot(box.x + box.width / 2 - spawn.x, box.y + box.height / 2 - spawn.y);
			},
			{ timeout: 60_000, message: 'the Guide cursor never left its spawn point inside the Stage — it resolved no target there' },
		)
		.toBeGreaterThan(40);
});

test('a Stage that is NAVIGATED away is noticed, and does not take the Studio with it', async ({ page, context }) => {
	// THE CELL THAT DID NOT EXIST, and its absence is why this shipped. "A hand-closed Stage
	// is reported" passed while covering ONE of four teardown paths: `window.close()` is the
	// only one where the unload beat keeps its `e.source`, so the guard silently dropped the
	// beat from a link click, an F5 or a Back. The console then held a dead handle — pill
	// lit, captions and rail on NEITHER surface — and kept posting the live slide index at a
	// page it no longer owned. Worse, reading that window during render threw a SecurityError
	// once it was cross-origin, and the next keystroke swapped the whole Studio for its crash
	// card. Measured, both of those, before the fix.
	const { stage, dialog, launcher } = await openStage(page, context);
	await expect(launcher).toHaveAttribute('aria-pressed', 'true');
	await expect(dialog.getByRole('group', { name: /Deck progress/ })).toHaveCount(0);

	// Same-origin is the reachable case here; the cross-origin escalation needs a second
	// origin, which `s1`-style probes cover outside the suite.
	await stage.goto('/');

	await expect(launcher).toHaveAttribute('aria-pressed', 'false');
	// The audience chrome comes HOME rather than vanishing from both surfaces.
	await expect(dialog.getByRole('group', { name: /Deck progress/ })).toHaveCount(1);
	// AND IT IS SAID OUT LOUD, which is the half a hand-close does not get. Everything else
	// about this is visible only if the presenter happens to be looking at the console —
	// meanwhile the projector is showing the room a page that is not the deck, and the
	// wording is what tells them to go and look at it rather than assume a blank screen.
	await expectNotice(page, /showing the room something else/i, { timeout: 10_000 });
	// And the Studio is still standing — this is the crash the render-time deref caused.
	await expect(dialog).toBeVisible();
	await page.keyboard.press('ArrowRight'); // force a re-render, which is what used to kill it
	await expect(dialog).toBeVisible();
});

test('the Stage does not follow links — the room cannot navigate the deck away', async ({ page, context }) => {
	// A deck's own `<a href>` survives sanitizing and is clickable on the projected copy.
	// A click there stranded the console and handed a foreign origin `window.opener` on the
	// origin that holds the user's API key. On the audience surface a link click is always
	// accidental, so it is simply not a gesture.
	const { stage, launcher } = await openStage(page, context);
	const before = stage.url();
	// By the HTML spec a link follows only if its click was NOT cancelled, and the guard is a capture-phase
	// `preventDefault`. So record, at the very end of each click's dispatch (a bubble listener on the window, the last
	// one to run), whether it was cancelled: that is the decision itself, read before any navigation could start,
	// where a fixed 400 ms wait for the URL to change used to stand (HARD RULE #32).
	await stage.evaluate(() => {
		const w = window as unknown as { __clicks: boolean[] };
		w.__clicks = [];
		window.addEventListener('click', (e) => w.__clicks.push(e.defaultPrevented));
	});
	// THREE SHAPES, because the guard's first selector caught only one of them. Measured
	// against `sanitizeSlideHtml`, all three survive it; measured in Chromium, `closest
	// ('a[href]')` is FALSE for the SVG link (an SVG `<a>` carries `xlink:href`, not an
	// `href` attribute) and false for `<area>` (which is not an `<a>` at all) — and a real
	// click on the SVG one navigated the window. A cell that tested only the plain anchor
	// was green the whole time the other two were open.
	for (const shape of ['plain', 'svg', 'area'] as const) {
		await stage.evaluate((which) => {
			for (const n of document.querySelectorAll('.probe-link')) n.remove();
			const box = document.createElement('div');
			box.className = 'probe-link';
			box.style.cssText = 'position:fixed;inset:0;z-index:99999';
			if (which === 'plain') box.innerHTML = '<a id="hit" href="/">link</a>';
			else if (which === 'svg')
				box.innerHTML = '<svg width="200" height="60"><a xlink:href="/"><rect id="hit" width="200" height="60" fill="#888"/></a></svg>';
			else
				// A REAL, decodable 200x60 image — not a 1x1 gif stretched by attributes. Measured:
				// a stretched 1x1 produces no hit region at all, so a click on the map went
				// nowhere with the guard REMOVED, and testing it that way would have been a third
				// vacuous pass hiding inside the cell written to end the first two.
				box.innerHTML =
					'<img id="hit" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMgAAAA8CAYAAAA5jHreAAAAJUlEQVR4nO3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAvgYyAAABlDrDNQAAAABJRU5ErkJggg==" width="200" height="60" usemap="#pm"><map name="pm"><area shape="rect" coords="0,0,200,60" href="/"></map>';
			document.body.appendChild(box);
		}, shape);
		// An `<area>` has no box of its own, so Playwright will not click it — the click has to
		// land on the IMAGE at the hot spot's coordinates, which is also how a person hits one.
		const target = stage.locator('#hit');
		await expect(target).toBeVisible();
		const hitBox = await target.boundingBox();
		if (!hitBox) throw new Error(`the ${shape} probe has no box`);
		const clicksBefore = await stage.evaluate(() => (window as unknown as { __clicks: boolean[] }).__clicks.length);
		await stage.mouse.click(hitBox.x + hitBox.width / 2, hitBox.y + hitBox.height / 2);
		// THIS click's record, not the previous shape's: a guard that also stopped the click's propagation would keep the
		// window listener from recording it, and `.at(-1)` would re-read the last shape's `true`.
		const clicks = await stage.evaluate(() => (window as unknown as { __clicks: boolean[] }).__clicks);
		expect(clicks.length, `the ${shape} link click never reached the end of its dispatch`).toBe(clicksBefore + 1);
		expect(clicks.at(-1), `a ${shape} link click was not cancelled, so it navigates`).toBe(true);
		expect(stage.url(), `a ${shape} link click navigated the Stage`).toBe(before);
	}
	await stage.evaluate(() => {
		for (const n of document.querySelectorAll('.probe-link')) n.remove();
	});
	await expect(launcher).toHaveAttribute('aria-pressed', 'true');
});

// THE NOTE, ON THE SURFACE THE ROOM IS LOOKING AT.
//
// A speaker note is never narrated (2026-08-24). That was fixed in the kernel and pinned
// on the exported `.vtt` — but neither is the surface a presenter actually stands in front
// of, and HARD RULE #23 is explicit that a claim names its surface and carries an artifact
// from THAT one. The independent checker marked exactly this gap: whether the note is
// PAINTED in the live caption crawl before the async projection lands was reasoned from
// source, not measured, because nobody drove the real Studio.
//
// This drives it. A multi-line note on a chart-family slide is the shape that leaked — the
// Studio's own note editor writes multi-line notes, and a chart narrator hands its
// un-consumed lines to the flattener at projection precedence. The Stage is the harshest
// place for it to be wrong: it is the copy projected to the room, so a leak here is the
// private remark on the wall behind the presenter.
test('a multi-line speaker note is never painted in the Stage caption crawl', async ({ page, context }) => {
	test.setTimeout(120_000);
	const SECRET = 'PRIVATEROOMLEAK';
	await gotoStudio(page);
	await setEditorContent(
		page,
		[
			'---', 'palette: indaco', '---', '',
			'# Cover', '', 'Opening body text for the cover slide.', '',
			'---', '<!-- @meta{layout=funnel} -->', '# Signup funnel', '',
			// MULTI-LINE, as an `@note` the author typed across lines.
			'<!-- @note{', `${SECRET} churn is forty percent and legal has not cleared it`, '} -->', '',
			'- Visitors `1000`', '- Signups `500`', '- Paid `100`', '',
		].join('\n'),
	);

	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await expect(dialog).toBeVisible();
	const launcher = dialog.getByRole('button', { name: 'Stage', exact: true });
	test.skip((await launcher.count()) === 0, 'the Stage is not offered below the md breakpoint');
	const popupPromise = context.waitForEvent('page');
	await launcher.click();
	const stage = await popupPromise;
	await expect(stage.locator('#latt-film .lattice')).not.toBeEmpty();

	// Play, and walk onto the noted slide — the crawl only speaks the slide it is on.
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	const crawl = stage.locator('#latt-cc .latt-cc-line');
	await expect.poll(() => crawl.count(), { timeout: 60_000 }).toBeGreaterThan(0);
	await page.keyboard.press('ArrowRight');

	// THE POSITIVE CONTROL FIRST. Without it "the secret never appeared" also passes on a
	// crawl that never rendered anything, which is how the ladder cells certified a live
	// leak. The funnel's computed facts are what this slide should be saying.
	await expect
		.poll(async () => (await crawl.allTextContents()).join(' '), { timeout: 60_000 })
		.toMatch(/one thousand|Visitors/i);

	// …and across the whole run the note is nowhere in the room's copy.
	const seen = (await crawl.allTextContents()).join(' ');
	expect(seen, 'a speaker note reached the audience caption crawl').not.toContain(SECRET);
	expect(seen, 'and neither did any word of its body').not.toMatch(/cleared it/i);
	// Belt and braces: the whole Stage document, not just the crawl nodes.
	const body = await stage.evaluate(() => document.body.innerText);
	expect(body, 'the note is not anywhere on the audience surface').not.toContain(SECRET);
});
