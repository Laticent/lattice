// The Compose place probe (#4683), in real Mobile Safari: PROBE=compose-place, the iPhone, by hand through the warm harness.
// A phone held sideways shows the slide alone; Compose stays behind it, laid out at the sideways size (#4792). When a turn
// built it anew, it opened 70 px short of the last slide. Here the last slide is picked in the Preview, the phone is turned
// and turned back, and Compose is opened. docs/e2e/compose-width-anchor.spec.ts proves the
// same in three browsers; this says a phone does it too.

const SLIDES = 12;
/** The last slide is a heading alone: on a phone's screen, a taller one reaches the top without the measured room. */
export const DECK = Array.from({ length: SLIDES }, (_, i) => `## Slide ${i + 1}\n\n${i === SLIDES - 1 ? '' : '- one\n- two\n- three\n'}`).join('\n---\n\n');

/** In-page: a phone's Compose, as it stands. `top` is the last slide's top from the pane's, null when there is no such slide. */
const STATE = `const shown = (e) => !!e && e.getClientRects().length > 0 && !e.closest('[inert]');
const host = document.querySelector('#studio-pane-editor .cs-host');
const slides = host ? [...host.querySelectorAll(':scope > .ProseMirror > .cs-slide')] : [];
const button = (label) => [...document.querySelectorAll('button')].find((b) => shown(b) && b.getAttribute('aria-label') === label);
const last = slides.at(-1);
return { w: innerWidth, h: innerHeight, ua: navigator.userAgent, compose: !!button('Compose — rich editor'), slides: slides.length, open: shown(host), alone: !!document.querySelector('[data-cinema-stage]') && !shown(host), top: last && host ? Math.round((last.getBoundingClientRect().top - host.getBoundingClientRect().top) * 10) / 10 : null, picks: [...document.querySelectorAll('button')].filter((b) => shown(b) && /^(Go to )?slide ${SLIDES}\\b/i.test(b.getAttribute('aria-label') ?? '')).length };`;

/** In-page: press the first shown button whose label matches. */
const PRESS = `const re = new RegExp(arguments[0], 'i'); const b = [...document.querySelectorAll('button')].find((e) => e.getClientRects().length && !e.closest('[inert]') && re.test(e.getAttribute('aria-label') ?? '')); if (b) b.click(); return !!b;`;

const SEED = `localStorage.clear(); localStorage.setItem('feybon-studio-welcome-migrated', '1');
localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'place', title: 'Place', builtin: false }]));
localStorage.setItem('feybon-studio-src-place', JSON.stringify(arguments[0]));
localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'place', slideIndex: 0 }));`;

/**
 * @param {(method: string, url: string, body?: unknown) => Promise<any>} wd run.mjs's WebDriver call
 * @param {{ base: string, turn: (to: 'sideways' | 'upright') => Promise<{ by: string, notes: string[] }>, shot: (name: string) => Promise<void> }} at
 */
export async function runComposePlaceProbe(wd, id, { base, turn, shot }) {
	const steps = [];
	let last = {};
	const run = (script, ...args) => wd('POST', `/session/${id}/execute/sync`, { script, args });
	const until = async (want, ms = 60000) => {
		const deadline = Date.now() + ms;
		do {
			last = await run(STATE);
			if (want(last)) return true;
			await new Promise((r) => setTimeout(r, 250));
		} while (Date.now() < deadline);
		return false;
	};
	const step = (name, pass, more = '') => {
		steps.push({ name, pass, detail: [`${last.w}x${last.h}, Compose ${last.open ? 'open' : 'not open'}, ${last.slides} slides, the last at ${last.top}px`, more].filter(Boolean).join('; ') });
		return pass;
	};
	const press = async (label) => {
		if (!(await run(PRESS, label))) throw new Error(`no button "${label}" to press`);
	};
	const turned = async (to) => {
		const { by, notes } = await turn(to);
		await until((s) => (to === 'sideways' ? s.w > s.h : s.h > s.w), 15000);
		return step(`the phone is turned ${to}`, !!by, [by, ...notes].join('; '));
	};
	const done = (untested) => {
		const failed = steps.filter((s) => !s.pass);
		return { ok: !failed.length, ...(untested ? { untested: [untested] } : { error: failed.map((s) => s.name).join('; ') || undefined }), steps, ua: last.ua, width: last.w };
	};
	await wd('POST', `/session/${id}/url`, { url: `${base}/` });
	await run(SEED, DECK);
	await wd('POST', `/session/${id}/url`, { url: `${base}/studio/` });
	if (!step('the Studio opens on the deck', await until((s) => s.compose, 180000))) return done('the Studio did not open');
	await press('^Compose — rich editor$');
	step('Compose opens', await until((s) => s.open && s.slides === SLIDES));
	await press('^Preview$');
	if (!step('the last slide can be picked', await until((s) => s.picks > 0 && !s.open))) return done('the last slide had no button');
	await press(`^(Go to )?slide ${SLIDES}\\b`);
	step('the hidden Compose goes to the slide picked', await until((s) => s.top !== null && Math.abs(s.top - 8) <= 3));
	if (!(await turned('sideways'))) return done('the Simulator did not turn sideways');
	step('sideways, the slide is alone', await until((s) => s.alone));
	if (!(await turned('upright'))) return done('the Simulator did not turn back');
	await until((s) => s.compose);
	await press('^Compose — rich editor$');
	step("Compose opens with the last slide at the pane's top", await until((s) => s.open && s.slides === SLIDES && s.top !== null && Math.abs(s.top - 8) <= 3, 10000));
	await shot('opened');
	return done();
}
