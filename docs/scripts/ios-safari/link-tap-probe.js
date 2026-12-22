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
	const s = ltDoc()?.querySelectorAll('section[data-lattice-slide]')[n - 1];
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
	const tip = ltDoc()?.querySelector('[data-lat-link-tip]');
	return { counter: ltCounter(), slide1: ltSlideInView(1), top: location.href, frame: frameUrl, log, tip: tip ? tip.textContent : null };
}
