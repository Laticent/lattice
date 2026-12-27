import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The eager gate (device-capability-tiers §6): it reads the attribute and loads the decline screen on demand. The screen
// module is stubbed; the tier is set by hand, so the runner's machine never decides (HARD RULE #32).

const screen = { showDecline: vi.fn(), hideDecline: vi.fn(), showLiteBanner: vi.fn(), hideLiteBanner: vi.fn() };
vi.mock('./decline-screen', () => screen);
const ensure = vi.fn();
vi.mock('./device-tier', () => ({ ensureDeviceTier: ensure }));

const { startDeviceGate } = await import('./device-gate');
const { OVERRIDE_KEY } = await import('./device-tier-keys');
const root = document.documentElement;

beforeEach(() => {
	// jsdom has no idle callback; the gate's fallback is a 1.5 s timer.
	vi.stubGlobal('requestIdleCallback', (fn: () => void) => fn());
	root.removeAttribute('data-device-tier');
	sessionStorage.clear();
	localStorage.clear();
	for (const f of [...Object.values(screen), ensure]) f.mockReset();
});
/** Every gate a test starts, stopped after it, so none answers a later test's attribute or event. */
const gates: (() => void)[] = [];
const start = (o?: Parameters<typeof startDeviceGate>[0]) => {
	const stop = startDeviceGate(o);
	gates.push(stop);
	return stop;
};

afterEach(async () => {
	// Let any screen module a test asked for settle before the next one starts (a signal, not a duration).
	await vi.dynamicImportSettled();
	for (const stop of gates.splice(0)) stop();
	root.removeAttribute('data-device-tier');
	root.removeAttribute('data-old-browser');
});

describe('startDeviceGate', () => {
	it('shows the decline when the tier reads unsupported, and hides it when the tier moves off', async () => {
		start();
		expect(screen.showDecline).not.toHaveBeenCalled();
		// The observer reports on a microtask and the screen module loads on demand: wait for the calls, not a duration.
		root.setAttribute('data-device-tier', 'unsupported');
		await vi.waitFor(() => expect(screen.showDecline).toHaveBeenCalledTimes(1));
		root.setAttribute('data-device-tier', 'lite');
		await vi.waitFor(() => expect(screen.hideDecline).toHaveBeenCalledTimes(1));
	});

	it('a session that continued past the decline turns it to LITE at once and keeps the banner, with no screen', async () => {
		sessionStorage.setItem('feybon-device-continue', '1');
		root.setAttribute('data-device-tier', 'unsupported');
		start();
		// The flip to LITE is synchronous; the banner arrives with its module.
		expect(root.getAttribute('data-device-tier')).toBe('lite');
		await vi.waitFor(() => expect(screen.showLiteBanner).toHaveBeenCalled());
		expect(screen.showDecline).not.toHaveBeenCalled();
	});

	it('leaves a missing feature to the site-wide old-browser notice: no second screen over it', async () => {
		// The <head> check marked the page and showed its notice (old-browser-check.es5.js); the tier says unsupported too.
		root.setAttribute('data-old-browser', '');
		root.setAttribute('data-device-tier', 'unsupported');
		start();
		// A decline would arrive through a dynamic import: wait until every import has settled (a signal, not a duration).
		await vi.dynamicImportSettled();
		expect(screen.showDecline).not.toHaveBeenCalled();
		expect(root.getAttribute('data-device-tier')).toBe('unsupported');
	});

	it("the notice's Continue anyway runs the app as LITE under its banner, on the notice's event", async () => {
		root.setAttribute('data-old-browser', '');
		root.setAttribute('data-device-tier', 'unsupported');
		start();
		// What the notice does on Continue anyway: set the tier's own continue key, then fire the event.
		sessionStorage.setItem('feybon-device-continue', '1');
		document.dispatchEvent(new Event('feybon-old-browser-continue'));
		expect(root.getAttribute('data-device-tier')).toBe('lite');
		await vi.waitFor(() => expect(screen.showLiteBanner).toHaveBeenCalled());
		expect(screen.showDecline).not.toHaveBeenCalled();
	});

	it('when the notice could not load ("failed"), the gate shows its own screen: never no screen at all', async () => {
		root.setAttribute('data-old-browser', 'failed');
		root.setAttribute('data-device-tier', 'unsupported');
		start();
		await vi.waitFor(() => expect(screen.showDecline).toHaveBeenCalledTimes(1));
	});

	it('a notice that arrives after the gate showed its screen (the mark leaves "failed") takes that screen down', async () => {
		root.setAttribute('data-old-browser', 'failed');
		root.setAttribute('data-device-tier', 'unsupported');
		start();
		await vi.waitFor(() => expect(screen.showDecline).toHaveBeenCalledTimes(1));
		root.setAttribute('data-old-browser', '');
		await vi.waitFor(() => expect(screen.hideDecline).toHaveBeenCalledTimes(1));
	});

	it('a page the notice marked "continued" runs as LITE even when session storage holds nothing', async () => {
		root.setAttribute('data-old-browser', 'continued');
		root.setAttribute('data-device-tier', 'unsupported');
		start();
		expect(root.getAttribute('data-device-tier')).toBe('lite');
		await vi.waitFor(() => expect(screen.showLiteBanner).toHaveBeenCalled());
	});

	it('without the old-browser mark, a hardware decline still gets its own screen', async () => {
		root.setAttribute('data-device-tier', 'unsupported');
		start();
		await vi.waitFor(() => expect(screen.showDecline).toHaveBeenCalledTimes(1));
	});

	it('with decide, applies a pin, else the saved tier, before the app runs; a value that is not a tier is ignored', async () => {
		localStorage.setItem('feybon-device-tier', 'lite');
		start({ decide: true });
		expect(root.getAttribute('data-device-tier')).toBe('lite');
		root.removeAttribute('data-device-tier');
		localStorage.setItem('feybon-device-tier', 'turbo');
		start({ decide: true });
		expect(root.hasAttribute('data-device-tier')).toBe(false);
		// Each gate then starts the decision once the page is idle. Seen here, so it cannot land in a later test.
		await vi.waitFor(() => expect(ensure).toHaveBeenCalledTimes(2));
	});

	// The slide frames ask this before they bake a finish glow (lib/runtime/glow-bake-lazy.mjs `hostAllows`), #4590.
	const ask = () => (window as unknown as { __feybonGlowGate: () => boolean | Promise<boolean> }).__feybonGlowGate();

	it('answers the glow bake at once from a tier on the page before the gate: FULL only, and a later drop to LITE counts', () => {
		root.setAttribute('data-device-tier', 'full');
		start();
		for (const [tier, may] of [['full', true], ['lite', false]] as const) {
			root.setAttribute('data-device-tier', tier);
			expect(ask()).toBe(may);
		}
		expect(ensure).not.toHaveBeenCalled();
	});

	it.each([['lite', false], ['full', true]] as const)('on a first visit the glow bake waits for the first slide, then for the GPU rank: %s', async (tier, may) => {
		let slideShown = () => {};
		let rank = () => {};
		const ranked = new Promise<void>((r) => (rank = r));
		// As the real run does: FULL from the signals at once, the final tier once the rank is in.
		ensure.mockImplementation(() => {
			root.setAttribute('data-device-tier', 'full');
			return { ranked: ranked.then(() => root.setAttribute('data-device-tier', tier)) };
		});
		const probeAfter = () => Promise.resolve();
		start({ firstSlide: new Promise<void>((r) => (slideShown = r)), probeAfter });
		const answer = ask();
		expect(answer).toBeInstanceOf(Promise);
		expect(ensure).not.toHaveBeenCalled();
		slideShown();
		await vi.waitFor(() => expect(ensure).toHaveBeenCalledWith(window, { probeAfter }));
		expect(ask()).toBe(answer); // the interim FULL is not an answer
		rank();
		expect(await answer).toBe(may);
		expect(ask()).toBe(may);
		expect(ensure).toHaveBeenCalledTimes(1);
	});

	it('a choice of Lite newer than the saved tier waits for the decision, which reads it', async () => {
		localStorage.setItem(OVERRIDE_KEY, 'lite');
		try {
			root.setAttribute('data-device-tier', 'full');
			ensure.mockImplementation(() => {
				root.setAttribute('data-device-tier', 'lite');
				return { ranked: Promise.resolve() };
			});
			start({ firstSlide: Promise.resolve() });
			expect(await ask()).toBe(false);
		} finally {
			localStorage.removeItem(OVERRIDE_KEY);
		}
	});

	it('with no idle callback (Safari), a glow asks after 50 ms and the page decides on its own after 1.5 s', async () => {
		vi.stubGlobal('requestIdleCallback', undefined);
		vi.useFakeTimers({ toFake: ['setTimeout'] }); // by default it fakes an idle callback too
		try {
			ensure.mockImplementation(() => ({ ranked: Promise.resolve() }));
			start({ firstSlide: Promise.resolve() });
			void ask();
			await vi.advanceTimersByTimeAsync(49);
			expect(ensure).not.toHaveBeenCalled();
			await vi.advanceTimersByTimeAsync(1);
			await vi.dynamicImportSettled();
			expect(ensure).toHaveBeenCalledTimes(1);

			start({ decide: true });
			await vi.advanceTimersByTimeAsync(1499);
			await vi.dynamicImportSettled();
			expect(ensure).toHaveBeenCalledTimes(1);
			await vi.advanceTimersByTimeAsync(1);
			await vi.dynamicImportSettled();
			expect(ensure).toHaveBeenCalledTimes(2);
		} finally {
			vi.useRealTimers();
		}
	});

	it('does not take a tier another caller showed first as the answer: it is interim until the GPU rank is in', async () => {
		ensure.mockImplementation(() => ({ ranked: Promise.resolve().then(() => root.setAttribute('data-device-tier', 'lite')) }));
		start({ firstSlide: Promise.resolve() });
		root.setAttribute('data-device-tier', 'full');
		expect(await ask()).toBe(false);
	});

	it('a decision that fails to load bakes nothing, and the next slide asks again', async () => {
		ensure.mockImplementationOnce(() => {
			throw new Error('chunk');
		});
		start({ firstSlide: Promise.resolve() });
		await expect(ask()).rejects.toThrow('chunk');
		ensure.mockImplementation(() => ({ ranked: Promise.resolve().then(() => root.setAttribute('data-device-tier', 'full')) }));
		expect(await ask()).toBe(true);
	});
});
