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
 *   latticeLifecycleReady()        the Studio has hydrated; the deck's slide count and whether the rail shows
 *   latticeLifecycleRailAt(i)      the middle of rail thumbnail i (0-based), scrolled into view
 *   latticeLifecycleState()        { open, at, total }: is Present up, and its counter
 *   latticeLifecycleWaitOpen(ms)   wait for Present with a counter; returns the state either way
 *   latticeLifecycleWaitAt(n, ms)  wait for the counter to read n; returns the state either way
 *   latticeLifecycleWaitClosed(ms) wait for Present to go; returns the state either way
 *   latticeLifecycleSwipeAt()      where a left swipe runs: 70% to 20% across the presented slide, at its middle
 *   latticeLifecycleChecks(r, o)   the verdict over the driver's record (Node runs it too: it touches no DOM)
 */

function latticeLifecycleHelpers() {
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const until = async (fn, ms) => {
		const t0 = Date.now();
		for (;;) {
			const v = fn();
			if (v) return v;
			if (Date.now() - t0 > ms) return null;
			await sleep(50);
		}
	};
	const visible = (el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
	const dialog = () => document.querySelector('[role="dialog"][aria-label="Present"]');
	const counter = () => {
		const m = /(\d+) \/ (\d+)/.exec(dialog()?.textContent || '');
		return m ? [Number(m[1]), Number(m[2])] : null;
	};
	const state = () => {
		const c = counter();
		return { open: !!dialog() && visible(dialog()), at: c ? c[0] : null, total: c ? c[1] : null };
	};
	const rail = () => [...document.querySelectorAll('nav[aria-label="Slide navigator"] button[data-unit]')].filter(visible);
	return { sleep, until, visible, dialog, counter, state, rail };
}

async function latticeLifecycleReady() {
	const h = latticeLifecycleHelpers();
	// The Studio has hydrated once its first render has run (present-keepalive-probe.js waits on the same signal). Before
	// that the header is the inert pre-paint skeleton, whose buttons do nothing.
	const rendered = await h.until(() => window.__latticeRenderMetrics, 150000);
	if (!rendered) throw new Error("timed out after 150000 ms waiting for the Studio's first render");
	// The rail fills from the deck's render; on a phone it is not shown at all, so wait only where it will come.
	const rail = innerWidth >= 700 ? await h.until(() => (h.rail().length >= 5 ? h.rail() : null), 60000) : null;
	return { ua: navigator.userAgent, width: innerWidth, rail: rail ? rail.length : h.rail().length };
}

function latticeLifecycleRailAt(i) {
	const b = latticeLifecycleHelpers().rail()[i];
	if (!b) throw new Error(`no rail thumbnail ${i + 1}`);
	b.scrollIntoView({ block: 'center' });
	const r = b.getBoundingClientRect();
	return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
}

function latticeLifecycleState() {
	return latticeLifecycleHelpers().state();
}

async function latticeLifecycleWaitOpen(ms) {
	const h = latticeLifecycleHelpers();
	await h.until(() => h.state().open && h.counter(), ms);
	return h.state();
}

async function latticeLifecycleWaitAt(n, ms) {
	const h = latticeLifecycleHelpers();
	await h.until(() => h.state().at === n, ms);
	return h.state();
}

async function latticeLifecycleWaitClosed(ms) {
	const h = latticeLifecycleHelpers();
	await h.until(() => !h.state().open, ms);
	return h.state();
}

function latticeLifecycleSwipeAt() {
	const s = document.querySelector('[aria-label="Presented slide"]');
	if (!s) throw new Error('no presented slide to swipe');
	const r = s.getBoundingClientRect();
	const y = Math.round(r.top + r.height / 2);
	return { x1: Math.round(r.left + r.width * 0.7), x2: Math.round(r.left + r.width * 0.2), y };
}

/** The verdict. `r` is run.mjs's record; `o.device` is 'iPad' or 'iPhone'. States reached, never durations. */
function latticeLifecycleChecks(r, o = {}) {
	const steps = [];
	const step = (name, pass, detail = '') => steps.push({ name, pass: !!pass, detail: String(detail) });
	const read = (s) => (s ? `${s.open ? 'open' : 'closed'} at ${s.at ?? '-'} / ${s.total ?? '-'}` : 'not reached');
	const ipad = o.device === 'iPad';
	const [a, b, c] = ipad ? [3, 5, 2] : [1, 3, 1];
	if (ipad) step('the rail shows at least five slides', (r.ready?.rail ?? 0) >= 5, `${r.ready?.rail ?? 0} thumbnails at ${r.ready?.width ?? '?'}px`);
	step(`Present opens on slide ${a}`, r.first?.open && r.first.at === a, `${read(r.first)}; ${r.firstTaps || ''}`);
	step('the deck is long enough to swipe twice', (r.first?.total ?? 0) >= b, read(r.first));
	step(`a touch swipe left turns to slide ${a + 1}`, r.swipe1?.open && r.swipe1.at === a + 1, read(r.swipe1));
	step(`a second touch swipe left turns to slide ${b}`, r.swipe2?.open && r.swipe2.at === b, read(r.swipe2));
	step('Exit present closes it', r.closed && !r.closed.open, read(r.closed));
	step(`Present opens again on slide ${c}, not on ${b}`, r.reopen?.open && r.reopen.at === c, `${read(r.reopen)}; ${r.reopenTaps || ''}`);
	return steps;
}

Object.assign(globalThis, { latticeLifecycleHelpers, latticeLifecycleReady, latticeLifecycleRailAt, latticeLifecycleState, latticeLifecycleWaitOpen, latticeLifecycleWaitAt, latticeLifecycleWaitClosed, latticeLifecycleSwipeAt, latticeLifecycleChecks });
