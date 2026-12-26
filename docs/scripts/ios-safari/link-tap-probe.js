/**
 * THE PLAYGROUND LINK PROBE (PROBE=link-tap, run.mjs `runLinkTapProbe`): the in-page half of "on an iPhone, a tap on a
 * deck link in the Playground preview opens it the one safe way, and a press-and-hold shows its real address" (#4352,
 * claim 14; lib/core/link-open.mjs). run.mjs seeds the deck, sends each REAL WebDriver touch, counts Safari's tabs and
 * captures the device screen; this file finds what to touch and reads the page before and after:
 *
 *   ltPrepare()          wait for the Playground editor, open Explore the way a phone reader does (the eye button),
 *                        wait for the five slides in the preview, and start the frame's event log;
 *   ltGo(n)              walk to slide n with Prev and Next;
 *   ltTarget(what)       where to touch, in the top page's CSS pixels: 'web', 'phone', 'slide' (a link, by its href)
 *                        or 'http' (the refused address, a text run), and what the link element carries;
 *   ltState()            the slide counter, both addresses, the address bubble a hold shows (frame-agents.mjs
 *                        `linkGuardAgent`), and the frame's log since the last read.
 *
 * Plain browser JS: WebDriver's execute-script sends source text, not a module.
 */

const ltSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ltFrame = () => document.getElementById('preview');
const ltDoc = () => {
	try {
		return ltFrame()?.contentDocument ?? null;
	} catch {
		return null;
	}
};

/** Poll `fn` every 100 ms until it returns something truthy; throw naming `what` once `ms` pass. */
async function ltUntil(fn, ms, what) {
	const deadline = Date.now() + ms;
	let v = fn();
	while (!v) {
		if (Date.now() > deadline) throw new Error(`no ${what} after ${ms} ms`);
		await ltSleep(100);
		v = fn();
	}
	return v;
}

/** A bubble's address without its Open button's word, and whether it carries Open. */
function ltTipText(tip) {
	if (!tip) return null;
	return tip.querySelector('[data-link-open]') ? (tip.firstChild?.textContent ?? '') : tip.textContent;
}

/** The deck's addresses, and the slide each sits on. One link a slide, as a heading: at a phone's width a list line is
 *  about 7 px tall, and a touch on one line landed on the link next to it (WebKit's touch adjustment), so one target a
 *  slide is the only layout where a touch means one link. run.mjs seeds `LT_DECK` before the Playground loads. */
const LT_HREF = { web: 'https://example.com/docs', phone: 'tel:+15550100', slide: '#1', http: 'http://example.com/plain' };
// biome-ignore lint/correctness/noUnusedVariables: read by run.mjs through execute-script
const LT_SLIDE = { web: 2, phone: 3, slide: 4, http: 5 };
// biome-ignore lint/correctness/noUnusedVariables: read by run.mjs through execute-script
const LT_DECK = [
	'# Link test',
	'',
	'One link a slide, next.',
	'',
	'---',
	'',
	`## [A web page](${LT_HREF.web})`,
	'',
	'---',
	'',
	`## [A phone number](${LT_HREF.phone})`,
	'',
	'---',
	'',
	`## [Back to the first slide](${LT_HREF.slide})`,
	'',
	'---',
	'',
	`## [An http page](${LT_HREF.http})`,
	'',
].join('\n');

/** The walk bar's "n / m", read from the text around the Next button. */
function ltCounter() {
	const next = [...document.querySelectorAll('button')].find((b) => /^Next/.test(b.textContent.trim()) && b.getBoundingClientRect().width);
	const m = next?.parentElement?.textContent.match(/(\d+)\s*\/\s*(\d+)/);
	return m ? { at: Number(m[1]), of: Number(m[2]) } : null;
}

/** Every touch, click and default the frame saw, with its own timestamps: run.mjs reads the hold a tap became. */
function ltWatch() {
	const doc = ltDoc();
	const win = ltFrame().contentWindow;
	if (win.__ltLog) return;
	win.__ltLog = [];
	for (const type of ['touchstart', 'touchend', 'touchcancel', 'click', 'contextmenu']) {
		doc.addEventListener(
			type,
			(e) => {
				const a = e.target?.closest?.('a,area');
				// Read after every listener has run: the link rule calls preventDefault in the capture phase.
				win.setTimeout(() => win.__ltLog.push({ type, t: Math.round(e.timeStamp), trusted: e.isTrusted, href: a?.getAttribute('href') ?? null, prevented: e.defaultPrevented }), 0);
			},
			true,
		);
	}
}

// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
async function ltPrepare() {
	await ltUntil(() => document.querySelector('.cm-content'), 150000, 'the Playground editor');
	const explore = await ltUntil(() => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent).trim() === 'Explore'), 30000, 'the Explore button');
	explore.click();
	await ltUntil(() => ltDoc()?.querySelector(`a[href="${LT_HREF.phone}"]`) && ltFrame().getBoundingClientRect().height > 0 && ltCounter()?.of === 5, 90000, 'the five slides in the preview');
	ltWatch();
	return { width: innerWidth, counter: ltCounter() };
}

/** Walk to slide `n` with Prev and Next, as a reader does, and let the frame settle. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
async function ltGo(n) {
	for (let i = 0; i < 8 && ltCounter()?.at !== n; i++) {
		const name = ltCounter().at < n ? 'Next' : 'Prev';
		[...document.querySelectorAll('button')].find((b) => b.textContent.trim().includes(name))?.click();
		await ltSleep(700);
	}
	await ltUntil(() => ltCounter()?.at === n, 15000, `slide ${n} in the walk bar`);
	await ltSleep(800);
	return { counter: ltCounter(), slide1: ltSlideInView(1) };
}

/** How much of slide `n` the frame shows, 0 to 1. */
function ltSlideInView(n) {
	const s = ltDoc()?.querySelectorAll('section[data-feybon-slide]')[n - 1];
	if (!s) return 0;
	const r = s.getBoundingClientRect();
	const vh = ltFrame().contentWindow.innerHeight;
	return Math.max(0, Math.round(((Math.min(r.bottom, vh) - Math.max(r.top, 0)) / r.height) * 100) / 100);
}

// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltTarget(what) {
	const doc = ltDoc();
	const frame = ltFrame().getBoundingClientRect();
	let r;
	let link = null;
	if (what === 'http') {
		// The refused address is a text run: touch the middle of its words.
		const li = [...doc.querySelectorAll('h2')].find((x) => x.textContent.trim() === 'An http page');
		if (!li) return { error: 'no "An http page" heading in the preview' };
		const range = doc.createRange();
		range.selectNodeContents(li);
		r = range.getBoundingClientRect();
		link = { links: [...doc.querySelectorAll('a,area')].filter((a) => /^\s*http:/i.test(a.getAttribute('href') || '')).length };
	} else {
		const a = doc.querySelector(`a[href="${LT_HREF[what]}"]`);
		if (!a) return { error: `no ${what} link in the preview` };
		r = a.getBoundingClientRect();
		link = { href: a.getAttribute('href'), title: a.getAttribute('title'), target: a.getAttribute('target'), rel: a.getAttribute('rel') };
	}
	// Inside the text, not at its edge; the frame is not transformed, so its rect plus the link's is the page's.
	return { x: Math.round(frame.left + r.left + Math.min(r.width * 0.4, 30)), y: Math.round(frame.top + r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height), link };
}

// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltState() {
	const win = ltFrame()?.contentWindow;
	const log = win?.__ltLog ? win.__ltLog.splice(0) : null;
	let frameUrl = null;
	try {
		frameUrl = win.location.href;
	} catch {}
	// The page draws the bubble (docs/src/playground/link-tip.js); a frame bubble means the page's never loaded.
	const pageTip = document.querySelector('[data-fey-link-tip]');
	const tip = pageTip ?? ltDoc()?.querySelector('[data-fey-link-tip]');
	return { counter: ltCounter(), slide1: ltSlideInView(1), top: location.href, frame: frameUrl, log, tip: ltTipText(tip), tipIn: pageTip ? 'page' : tip ? 'frame' : null, open: !!pageTip?.querySelector('[data-link-open]') };
}

/** Where the bubble's Open button is, in the page's CSS pixels (a tap in a preview shows the address with Open, #4533). */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltOpenTarget() {
	const b = document.querySelector('[data-fey-link-tip] [data-link-open]');
	if (!b) return { error: 'no Open button in the bubble' };
	const r = b.getBoundingClientRect();
	return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
}

/* ── THE STUDIO HALF (LT_STUDIO): the Studio's preview and Present, whose slide box ignores the pointer, so a hold
 *    is caught by the holder and the bubble is drawn in the page (docs/src/playground/link-hold-host.js). The owner's
 *    iPhone selected the whole slide there (2026-12-23). ─────────────────────────────────────────────────────────── */

const LT_STUDIO_DECK = ['---', 'marp: true', '---', '', `## [A web page](${LT_HREF.web})`, '', '---', '', `## [The second slide](${LT_HREF.web})`, ''].join('\n');

/** The frame a Studio surface shows: the editor's preview, or Present's card. */
function ltStudioFrame(where) {
	const sel = where === 'present' ? '[aria-label="Presented slide"] iframe.live' : '[data-slide-frame] iframe.live';
	return [...document.querySelectorAll(sel)].find((f) => f.getBoundingClientRect().width > 0) || null;
}

/** Put the deck in the Studio's editor through its own view, then show the preview pane (a phone keeps it apart). */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
async function ltStudioPrepare() {
	await feybonShowDeckEditor();
	const view = await ltUntil(() => document.querySelector('[aria-label="Deck source"]')?.cmTile?.root?.view ?? document.querySelector('.cm-content')?.cmTile?.root?.view, 30000, 'the deck editor view');
	view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: LT_STUDIO_DECK } });
	const linked = () => ltStudioFrame('preview')?.contentDocument?.querySelector(`a[href="${LT_HREF.web}"]`);
	await ltUntil(linked, 5000, 'the link in an open preview').catch(() => {
		// A phone shows one pane at a time: open the preview.
		[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Preview' && !b.closest('[inert]') && b.getBoundingClientRect().width)?.click();
	});
	await ltUntil(() => ltStudioFrame('preview')?.contentDocument?.querySelector(`a[href="${LT_HREF.web}"]`), 120000, 'the link in the Studio preview');
	return { width: innerWidth };
}

/** Open Present on the deck the editor holds. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
async function ltStudioPresent() {
	const btn = await ltUntil(() => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent.trim()) === 'Present' && !b.closest('[inert]') && b.getBoundingClientRect().width), 30000, 'the Present button');
	btn.click();
	// The preview's bubble from the hold before goes on its own clock (a script click is no press): wait it out.
	await ltUntil(() => !document.querySelector('[data-fey-link-tip]'), 10000, 'the preview bubble to go');
	await ltUntil(() => ltStudioFrame('present')?.contentDocument?.querySelector(`a[href="${LT_HREF.web}"]`), 90000, 'the link in Present');
	await ltSleep(1500);
	return true;
}

/** Where to touch the web link on a Studio surface, in the page's CSS pixels, through the frame's scale. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltStudioTarget(where) {
	const f = ltStudioFrame(where);
	const a = f?.contentDocument?.querySelector(`a[href="${LT_HREF.web}"]`);
	if (!a) return { error: `no web link on the ${where}` };
	const fr = f.getBoundingClientRect();
	const S = fr.width / f.offsetWidth;
	const r = a.getBoundingClientRect();
	return { x: Math.round(fr.left + (r.left + Math.min(r.width / 2, 40)) * S), y: Math.round(fr.top + (r.top + r.height / 2) * S), scale: Math.round(S * 100) / 100, title: a.getAttribute('title') };
}

/**
 * A point on the slide with no link and no text: low on the slide box, in its middle, kept inside the viewport. The
 * owner's iPhone selected the status bar's "Live" on a hold over a zoomed preview (event cd7cd6da): iOS selects the
 * NEAREST text, so a hold low on the slide, near the bar, is where that search reaches outside the slide.
 */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltStudioBlank(where) {
	const f = ltStudioFrame(where);
	if (!f) return { error: `no frame on the ${where}` };
	const fr = f.getBoundingClientRect();
	getSelection()?.removeAllRanges();
	return { x: Math.round(fr.left + fr.width / 2), y: Math.round(Math.min(fr.bottom, innerHeight) - Math.max(6, fr.height * 0.06)) };
}

/** LT_HID calibration: record the client point of the next press the page sees (run.mjs `hidOffset`). */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltCalArm() {
	window.__ltCal = null;
	window.addEventListener('pointerdown', (e) => (window.__ltCal ??= { x: e.clientX, y: e.clientY }), { capture: true, once: true });
	return true;
}
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltCalRead() {
	return window.__ltCal;
}

/**
 * Latch the Studio bubble the moment it is added: WebDriver's round trips after the lift can outlast its 4 s, so a read
 * after the press would miss a bubble that showed (harness run 51337143524, job 2). ltStudioState reports the latch.
 */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltStudioWatch() {
	window.__ltTipObs?.disconnect();
	window.__ltTipSeen = null;
	// Each press the page saw, down to up, so run.mjs can tell a tap the simulator stretched into a hold (tap-guard.mjs).
	window.__ltPresses = [];
	if (!window.__ltPressHook) {
		window.__ltPressHook = true;
		addEventListener('pointerdown', (e) => window.__ltPresses?.push({ down: e.timeStamp, up: null, id: e.pointerId }), true);
		addEventListener('pointerup', (e) => {
			const p = window.__ltPresses?.findLast((q) => q.id === e.pointerId && q.up === null);
			if (p) p.up = e.timeStamp;
		}, true);
	}
	window.__ltTipObs = new MutationObserver((recs) => {
		for (const r of recs) for (const n of r.addedNodes) if (n.nodeType === 1 && n.hasAttribute('data-fey-link-tip') && window.__ltTipSeen === null) window.__ltTipSeen = { text: ltTipText(n), open: !!n.querySelector('[data-link-open]') };
	});
	window.__ltTipObs.observe(document.body, { childList: true });
	return true;
}

/** Where a selection sits: run 51337143524 found Present's hold selecting the preview caption behind it. */
function ltSelectedIn(frameSel) {
	const sel = getSelection();
	const n = String(sel ?? '') ? sel.anchorNode : null;
	const at = n && (n.nodeType === 1 ? n : n.parentElement);
	if (at) return `${at.tagName.toLowerCase()}.${String(at.className).split(' ', 3).join('.')}`;
	return frameSel ? 'the slide frame' : '';
}

/** What the page shows after a hold: the bubble's text, any text selection, and the slide box's selection rule. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltStudioState(where) {
	const f = ltStudioFrame(where);
	const box = f?.closest('[data-slide-frame]');
	const cs = box ? getComputedStyle(box) : null;
	let frameSel = '';
	try {
		frameSel = f?.contentWindow?.getSelection()?.toString() ?? '';
	} catch {}
	window.__ltTipObs?.disconnect();
	const live = document.querySelector('[data-fey-link-tip]');
	const seen = window.__ltTipSeen ?? (live ? { text: ltTipText(live), open: !!live.querySelector('[data-link-open]') } : null);
	return { tip: seen?.text ?? null, tipOpen: !!seen?.open, slide: ltStudioHeading(where), zoomed: !!ltZoomBadge(), presses: ltPresses(), selected: String(getSelection() ?? '') + frameSel, selectedIn: ltSelectedIn(frameSel), userSelect: cs ? cs.webkitUserSelect || cs.userSelect : null, top: location.href };
}

/** The heading the Studio surface's frame shows: which slide it is on. */
function ltStudioHeading(where) {
	try {
		return ltStudioFrame(where)?.contentDocument?.querySelector('h2')?.textContent.trim() ?? null;
	} catch {
		return null;
	}
}

/** The zoom badge a pinch raises (StudioShell and PresentOverlay `paintZoomBadge`). */
function ltZoomBadge() {
	return [...document.querySelectorAll('button[aria-label^="Reset zoom to fit"]')].find((b) => b.getBoundingClientRect().width) || null;
}

/** Each press since ltStudioWatch, as its length in ms (null while the finger is down). */
function ltPresses() {
	return (window.__ltPresses ?? []).map((p) => (p.up === null ? null : Math.round(p.up - p.down)));
}

/** Present's controls: whether the floating dock takes input (it does while it shows), and whether Present is immersive. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltPresentChrome() {
	const d = document.querySelector('[role="dialog"][aria-label="Present"]');
	const dock = d?.querySelector('[data-present-chrome="dock"]');
	return { immersive: !!d?.querySelector('[data-present-immersive]'), shown: dock ? dock.classList.contains('pointer-events-auto') || !d.querySelector('[data-present-immersive]') : null, width: innerWidth, height: innerHeight };
}

/** Close any bubble and reset any zoom, so the next step starts clean. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
async function ltStudioClear() {
	document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
	ltZoomBadge()?.click();
	await ltUntil(() => !document.querySelector('[data-fey-link-tip]') && !ltZoomBadge(), 10000, 'the bubble and the zoom to clear');
	return true;
}

/** Back to the first slide in the Studio preview (a swipe moved it), through the editor's own slide rail or the Prev key. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
async function ltStudioFirst() {
	for (let i = 0; i < 4 && ltStudioHeading('preview') !== 'A web page'; i++) {
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
		await ltSleep(800);
	}
	await ltUntil(() => ltStudioHeading('preview') === 'A web page', 15000, 'the first slide back in the preview');
	await ltSleep(800);
	return true;
}

/** Leave Present by its own Exit button. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
async function ltPresentClose() {
	[...document.querySelectorAll('button[aria-label="Exit present"]')].find((b) => b.getBoundingClientRect().width)?.click();
	await ltUntil(() => !document.querySelector('[role="dialog"][aria-label="Present"]'), 15000, 'Present to close');
	// The preview draws its slide again after Present closes: wait for the link, not a clock (harness run 51741349058
	// read it 2 s after the close and found none).
	await ltUntil(() => ltStudioFrame('preview')?.contentDocument?.querySelector(`a[href="${LT_HREF.web}"]`), 30000, 'the link back in the preview');
	await ltSleep(800);
	return true;
}

/** Count the page's hand-off marks (link-open.mjs `handOffLink` sets `__linkHandingOff`): a mail or phone link went to
 *  the browser from the page, the one way that works from a sandboxed slide. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltHandOffWatch() {
	window.__ltHandOffs = 0;
	if (window.__ltHandOffHook) return true;
	window.__ltHandOffHook = true;
	let v = window.__linkHandingOff;
	Object.defineProperty(window, '__linkHandingOff', {
		configurable: true,
		get: () => v,
		set: (x) => {
			if (x === true) window.__ltHandOffs++;
			v = x;
		},
	});
	return true;
}
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltHandOffs() {
	return window.__ltHandOffs ?? 0;
}

/** The Studio preview's Next button, where a finger taps it. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltPreviewNextAt() {
	const b = [...document.querySelectorAll('button')].find((x) => /^Next slide/i.test(x.getAttribute('aria-label') || '') && x.getBoundingClientRect().width && !x.closest('[inert]') && !x.closest('[role="dialog"]'));
	if (!b) return { error: 'no Next slide button by the preview' };
	const r = b.getBoundingClientRect();
	return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
}

/** What sits under a point, and every touch, pointer and click the page sees from now on, with its target. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltEventsArm(x, y) {
	const name = (el) => (el ? `${el.tagName.toLowerCase()}${el.getAttribute?.('aria-label') ? `[${el.getAttribute('aria-label')}]` : ''}${el.dataset?.presentChrome ? `{${el.dataset.presentChrome}}` : ''}` : '-');
	window.__ltEv = [];
	if (!window.__ltEvHook) {
		window.__ltEvHook = true;
		for (const type of ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'click']) addEventListener(type, (e) => window.__ltEv?.push(`${type}@${Math.round(e.timeStamp)}:${name(e.target)}>${name(e.target?.closest?.('button'))}`), true);
	}
	const at = document.elementFromPoint(x, y);
	const top = document.querySelector('[data-present-chrome="top"]');
	return { at: name(at), button: name(at?.closest('button')), topPE: top ? getComputedStyle(top).pointerEvents : null, topOpacity: top ? getComputedStyle(top).opacity : null };
}
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltEvents() {
	const overview = !!document.querySelector('button[aria-label="Slides"][aria-pressed="true"]');
	return { overview, events: window.__ltEv ?? [] };
}

/* ── THE READING VIEW HALF (LT_READ): the Studio's Reading view draws the deck in the page itself, with no frame, so
 *    a link inside a diagram (a Mermaid `click … href`, an SVG <a>) opens through the page's own click rule
 *    (docs/src/components/studio/read-article-link.mjs, #4553). The link's address is LT_HREF.web, so run.mjs reads the
 *    tab it opens the way the Playground's web tap does. ─────────────────────────────────────────────────────────── */

const LT_READ_DECK = ['# A diagram with a link', '', '```mermaid', 'flowchart LR', '  A[Open the docs] --> B[Done]', `  click A href "${LT_HREF.web}"`, '```', ''].join('\n');

/** A visible, enabled button by its accessible name (an icon-only button on a phone keeps its aria-label). */
function ltButton(name) {
	return [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent.trim()) === name && !b.closest('[inert]') && b.getBoundingClientRect().width);
}

/** Every touch and click the page saw, read after every listener ran (the click rule prevents in React's capture). */
function ltReadWatch() {
	if (window.__ltLog) return;
	window.__ltLog = [];
	for (const type of ['touchstart', 'touchend', 'touchcancel', 'click', 'contextmenu']) {
		document.addEventListener(
			type,
			(e) => {
				const a = e.target?.closest?.('a,area');
				const href = a ? (a.getAttribute('href') ?? a.getAttributeNS('http://www.w3.org/1999/xlink', 'href')) : null;
				setTimeout(() => window.__ltLog.push({ type, t: Math.round(e.timeStamp), trusted: e.isTrusted, href, prevented: e.defaultPrevented }), 0);
			},
			true,
		);
	}
}

/** Write the diagram deck and allow its web reference (the diagram is held back until then), then save the Read
 *  posture: a phone has no posture dial, so it reaches the Reading view when the Studio opens at Read (where a reader
 *  lands; the phone's edit buttons are the way out of it). run.mjs reloads the Studio after this. Script clicks are only
 *  the way there; the tap on the link is a real touch. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
async function ltReadPrepare() {
	await feybonShowDeckEditor();
	const view = await ltUntil(() => document.querySelector('[aria-label="Deck source"]')?.cmTile?.root?.view ?? document.querySelector('.cm-content')?.cmTile?.root?.view, 30000, 'the deck editor view');
	view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: LT_READ_DECK } });
	const blocked = () => document.querySelector('[data-slot="web-images"][data-state="blocked"]');
	await ltUntil(blocked, 10000, 'the web-reference notice').catch(() => ltButton('Preview')?.click());
	const notice = await ltUntil(blocked, 120000, 'the web-reference notice');
	const allow = await ltUntil(() => [...notice.querySelectorAll('button')].find((b) => /^Import \d+ pictures? from/.test(b.getAttribute('aria-label') || b.textContent.trim())), 10000, 'the Import button');
	allow.click();
	await ltUntil(() => document.querySelector('[data-slot="web-images"][data-state="loaded"]'), 60000, 'the diagram allowed');
	// The source the reload boots from (studio-store.ts, the boot copy): the reload must open this deck, not the sample.
	await ltUntil(() => (localStorage.getItem('feybon-studio-boot-src') || '').includes('click A href'), 20000, 'the deck saved');
	const k = 'feybon-studio-settings';
	localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), posture: 'read' }));
	localStorage.removeItem('feybon-studio-phone-pane');
	return { width: innerWidth };
}

/** After the reload: open the preview if the phone shows another pane, then Read as an article, and bring the
 *  diagram's link into view. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
async function ltReadOpen() {
	await ltUntil(() => ltButton('Read as an article'), 10000, 'Read as an article').catch(() => ltButton('Preview')?.click());
	(await ltUntil(() => ltButton('Read as an article'), 60000, 'Read as an article (the Studio at Read)')).click();
	const link = await ltUntil(() => document.querySelector('article.st-read-article svg a'), 120000, 'the diagram link in the article');
	link.scrollIntoView({ block: 'center' });
	await ltSleep(1000);
	ltReadWatch();
	return { width: innerWidth };
}

/** Where to touch the diagram's link, in the page's CSS pixels, and the address it carries. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltReadTarget() {
	const a = document.querySelector('article.st-read-article svg a');
	if (!a) return { error: 'no diagram link in the article' };
	const r = a.getBoundingClientRect();
	return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), href: a.getAttribute('href') ?? a.getAttributeNS('http://www.w3.org/1999/xlink', 'href') };
}

/** The page's address, whether the article is still open, and the events since the last read. */
// biome-ignore lint/correctness/noUnusedVariables: called by run.mjs through execute-script
function ltReadState() {
	const article = document.querySelector('article.st-read-article');
	return { top: location.href, article: !!article && article.getBoundingClientRect().height > 0, log: window.__ltLog ? window.__ltLog.splice(0) : null };
}
