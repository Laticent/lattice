/**
 * THE PRESENT LIFECYCLE PROBE, the page half (PR #4458). run.mjs drives it in Mobile Safari, in an iPad and an iPhone iOS
 * Simulator, with real WebDriver touches: a swipe on the slide turns it, as a finger does. It proves what the place hook
 * (docs/src/components/studio/present/use-present-place.ts) owes a touch user across one lifecycle:
 *
 *   iPad    tap rail slide 3 → Present opens on 3 → swipe left twice → 5 → close → tap rail slide 2 → Present opens on 2
 *   iPhone  Present opens on 1 → swipe left twice → 3 → close → Present opens on 1 again, not on 3
 *
 * The page half only reads state and names where to touch; the driver does every press. Each wait is for a state, with a
 * bound (HARD RULE #32); no step judges a duration. Plain browser JS on purpose: WebDriver's execute-script sends source
 * text, not a module.
 *
 *   feybonLifecycleReady()        the Studio has hydrated; the deck's slide count and whether the rail shows
 *   feybonLifecycleWaitPicked(i, ms) wait for rail thumbnail i (0-based) to be the selected slide
 *   feybonLifecycleState()        { open, at, total }: is Present up, and its counter
 *   feybonLifecycleWaitOpen(ms)   wait for Present with a counter, on through the "Loading Present…" cover; returns the
 *                                 state either way, with `loading` (the cover still shows) and `covered` (it showed)
 *   feybonLifecycleWaitAt(n, ms)  wait for the counter to read n; returns the state either way
 *   feybonLifecycleWaitClosed(ms) wait for Present to go; returns the state either way
 *   feybonLifecycleSwipeAt()      where a left swipe runs: 70% to 20% across the presented slide, at its middle
 *   feybonLifecycleChecks(r, o)   the verdict over the driver's record (Node runs it too: it touches no DOM)
 */

/** The keepalive probe's helpers (run.mjs sends present-keepalive-probe.js first), plus a null-on-timeout wait,
 *  Present's open state and the slide rail. */
function feybonLifecycleHelpers() {
	const k = feybonKeepaliveHelpers();
	const until = (fn, ms) => k.until(fn, ms, '').catch(() => null);
	const visible = (el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
	const state = () => {
		const c = k.counter();
		return { open: visible(k.dialog()), at: c ? c[0] : null, total: c ? c[1] : null };
	};
	const rail = () => [...document.querySelectorAll('nav[aria-label="Slide navigator"] button[data-unit]')].filter(visible);
	return { sleep: k.sleep, until, counter: k.counter, state, rail };
}

async function feybonLifecycleReady() {
	const h = feybonLifecycleHelpers();
	// The Studio has hydrated once its first render has run (present-keepalive-probe.js waits on the same signal). Before
	// that the header is the inert pre-paint skeleton, whose buttons do nothing.
	const rendered = await h.until(() => window.__feybonRenderMetrics, 150000);
	if (!rendered) throw new Error("timed out after 150000 ms waiting for the Studio's first render");
	// The rail fills from the deck's render; on a phone it is not shown at all, so wait only where it will come.
	const rail = innerWidth >= 700 ? await h.until(() => (h.rail().length >= 5 ? h.rail() : null), 60000) : null;
	return { ua: navigator.userAgent, width: innerWidth, rail: rail ? rail.length : h.rail().length };
}

/** Did the rail tap select thumbnail i (0-based)? The rail marks its slide `aria-current="true"`. Waits up to `ms`. */
async function feybonLifecycleWaitPicked(i, ms) {
	const h = feybonLifecycleHelpers();
	return !!(await h.until(() => h.rail()[i]?.getAttribute('aria-current') === 'true', ms));
}

function feybonLifecycleState() {
	return feybonLifecycleHelpers().state();
}

async function feybonLifecycleWaitOpen(ms) {
	const h = feybonLifecycleHelpers();
	// On through the loading cover (present-keepalive-probe.js `untilOpen`): a touch on it cancels the open.
	const { loading, covered } = await feybonKeepaliveHelpers().untilOpen(ms);
	return { ...h.state(), loading, covered };
}

async function feybonLifecycleWaitAt(n, ms) {
	const h = feybonLifecycleHelpers();
	await h.until(() => h.state().at === n, ms);
	return h.state();
}

async function feybonLifecycleWaitClosed(ms) {
	const h = feybonLifecycleHelpers();
	await h.until(() => !h.state().open, ms);
	return h.state();
}

function feybonLifecycleSwipeAt() {
	const s = document.querySelector('[aria-label="Presented slide"]');
	if (!s) throw new Error('no presented slide to swipe');
	const r = s.getBoundingClientRect();
	const y = Math.round(r.top + r.height / 2);
	return { x1: Math.round(r.left + r.width * 0.7), x2: Math.round(r.left + r.width * 0.2), y };
}

/** How a record line reads in a step's detail. */
function feybonLifecycleRead(s) {
	if (!s) return 'not reached';
	return `${s.open ? 'open' : 'closed'} at ${s.at ?? '-'} / ${s.total ?? '-'}`;
}

/** Present is open on slide n. */
function feybonLifecycleOn(s, n) {
	return !!s && s.open && s.at === n;
}

/** The verdict. `r` is run.mjs's record; `o.device` is 'iPad' or 'iPhone'. States reached, never durations. */
function feybonLifecycleChecks(r, o = {}) {
	const read = feybonLifecycleRead;
	const on = feybonLifecycleOn;
	const ipad = o.device === 'iPad';
	const [a, b, c] = ipad ? [3, 5, 2] : [1, 3, 1];
	const pick = (p) => [!!p?.picked, p?.taps || 'not reached'];
	const rows = [
		ipad && ['the rail shows at least five slides', (r.ready?.rail ?? 0) >= 5, `${r.ready?.rail ?? 0} thumbnails at ${r.ready?.width}px`],
		ipad && [`a tap on rail slide ${a} selects it`, ...pick(r.pickFirst)],
		[`Present opens on slide ${a}`, on(r.first, a), `${read(r.first)}; ${r.firstTaps}`],
		['the deck is long enough to swipe twice', (r.first?.total ?? 0) >= b, read(r.first)],
		[`a touch swipe left turns to slide ${a + 1}`, on(r.swipe1, a + 1), read(r.swipe1)],
		[`a second touch swipe left turns to slide ${b}`, on(r.swipe2, b), read(r.swipe2)],
		['Exit present closes it', !!r.closed && !r.closed.open, read(r.closed)],
		ipad && [`a tap on rail slide ${c} selects it`, ...pick(r.pickAgain)],
		[`Present opens again on slide ${c}, not on ${b}`, on(r.reopen, c), `${read(r.reopen)}; ${r.reopenTaps}`],
	];
	return rows.filter(Boolean).map(([name, pass, detail]) => ({ name, pass: !!pass, detail: String(detail) }));
}

Object.assign(globalThis, { feybonLifecycleHelpers, feybonLifecycleReady, feybonLifecycleWaitPicked, feybonLifecycleState, feybonLifecycleWaitOpen, feybonLifecycleWaitAt, feybonLifecycleWaitClosed, feybonLifecycleSwipeAt, feybonLifecycleChecks });
