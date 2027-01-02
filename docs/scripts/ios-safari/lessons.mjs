// The lessons probe, in real Mobile Safari: PROBE=lessons, the iPad and the iPhone, by hand through the warm harness.
// It takes each of the Studio's lessons as a person does: it reads the caption, waits for the lesson's cursor to rest and
// taps the screen where it points. A lesson passes when it marks itself done and never had to take a step by itself.
// docs/e2e/lessons-every-device.spec.ts also checks what each lesson taught, in three browsers; this says a real iOS screen
// gets to the end too. The iPhone then starts three lessons sideways, where the Studio shows the slide alone, and turns back.
import { isTurn } from '../../e2e/lesson-turns.ts';
import { LESSON_LINES, SHARED_LINES } from '../../src/components/studio/lessons/lines.ts';

/** Started sideways on a phone: one that leaves the deck alone, one the person types in, one that opens the gallery. */
const SIDEWAYS = ['present', 'write-slide', 'add-slide'];
/** A lesson with no new line for this long is stuck; the longest wait inside one is its 20 s for the phone to be turned. */
const STUCK_MS = 60000;
const DONE = 'feybon-studio-lessons-done';
/** One finding for Fix all to repair (the cards' inline titles), as the spec seeds it. */
const FIXABLE = '<!-- @meta{layout=cards-grid} -->\n\n# Bets\n\n- **Speed.** Ship weekly\n- **Trust.** Keep promises\n- **Reach.** Two markets\n';

/** In-page: a new visitor's Studio, with something to fix for the lesson that fixes. */
const SEED = `localStorage.clear(); if (arguments[0]) localStorage.setItem('feybon-studio-src-welcome', JSON.stringify(arguments[0]));`;

/** In-page: the line on screen, where the cursor's tip is, how the lesson stands, and how long the page has spent drawing. Safari stands still for
 *  seconds while the slide gallery draws, and the cursor cannot set off in that time either. */
const STATE = `if (!window.feybonDrawn) { let was = performance.now(); window.feybonDrawn = 1; requestAnimationFrame(function tick() { const at = performance.now(); window.feybonDrawn += Math.min(at - was, 50); was = at; requestAnimationFrame(tick); }); }
const stage = document.querySelector('.vetrina-stage'); const r = stage && stage.querySelector('.vetrina-cursor') ? stage.querySelector('.vetrina-cursor').getBoundingClientRect() : null;
const line = stage && stage.querySelector('.vetrina-narration');
return { drawn: window.feybonDrawn, w: innerWidth, h: innerHeight, ua: navigator.userAgent, on: !!stage, line: line ? line.textContent : '', x: r ? Math.round(r.left + r.width / 2) : -1, y: r ? Math.round(r.top + r.height / 2) : -1, done: localStorage.getItem('${DONE}') || '' };`;

/**
 * @param {(method: string, url: string, body?: unknown) => Promise<any>} wd run.mjs's WebDriver call
 * @param {{ base: string, only?: string[], turn: (to: 'sideways' | 'upright') => Promise<{ by: string, notes: string[] }>, tap: (at: { x: number, y: number }) => Promise<unknown>, type: (text: string) => Promise<unknown>, shot: (name: string) => Promise<void> }} at
 */
export async function runLessonsProbe(wd, id, { base, only, turn, tap, type, shot }) {
	const ids = only?.length ? only : Object.keys(LESSON_LINES);
	const steps = [];
	let last = {};
	const pause = (ms) => new Promise((r) => setTimeout(r, ms));
	const state = async () => {
		last = await wd('POST', `/session/${id}/execute/sync`, { script: STATE, args: [] });
		return last;
	};
	const until = async (want, ms) => {
		const deadline = Date.now() + ms;
		do {
			if (want(await state())) return true;
			await pause(150);
		} while (Date.now() < deadline);
		return false;
	};
	/** The cursor at rest: it moved after the line went up, and has stopped; or 3 s of drawing passed without a move. Null when the line moved on first. */
	const rest = async (line) => {
		const first = last;
		let was = last;
		for (let since = last.drawn, at = Date.now(); ; ) {
			const moved = was.x !== first.x || was.y !== first.y;
			if (moved ? Date.now() - at > 400 : was.drawn - since > 3000) return was;
			await pause(100);
			const s = await state();
			if (!s.on || s.line !== line) return null;
			if (s.x !== was.x || s.y !== was.y) {
				since = s.drawn;
				at = Date.now();
			}
			was = s;
		}
	};
	const open = async (lesson) => {
		await wd('POST', `/session/${id}/url`, { url: `${base}/` });
		await wd('POST', `/session/${id}/execute/sync`, { script: SEED, args: [lesson === 'fix-all' ? FIXABLE : null] });
		await wd('POST', `/session/${id}/url`, { url: `${base}/studio/?lesson=${lesson}` });
		return until((s) => s.on, 180000);
	};
	const take = async (lesson, name) => {
		const said = [];
		let taps = 0;
		while (last.on) {
			const line = last.line;
			if (line && line !== said.at(-1)) {
				said.push(line);
				const at = isTurn(line) ? await rest(line) : null;
				if (at) {
					await tap(at);
					taps++;
					if (line === LESSON_LINES['write-slide'].turn) await type('Zebra ');
				}
			}
			if (!(await until((s) => !s.on || s.line !== line, STUCK_MS))) break;
		}
		const done = last.done.includes(lesson);
		const pass = done && taps > 0 && !said.includes(SHARED_LINES.takeover);
		if (!pass) await shot(name.replace(/\W+/g, '-'));
		steps.push({ name, pass, detail: `${last.w}x${last.h}, ${taps} taps, ${done ? 'done' : 'not done'}${pass ? '' : `; it said: ${said.join(' / ')}`}` });
	};
	const result = (untested) => {
		const failed = steps.filter((s) => !s.pass);
		return { ok: !failed.length && !untested, ...(untested ? { untested: [untested] } : {}), error: failed.map((s) => s.name).join('; ') || undefined, steps, ua: last.ua, width: last.w };
	};

	for (const lesson of ids) {
		if (await open(lesson)) await take(lesson, lesson);
		else steps.push({ name: lesson, pass: false, detail: 'the lesson did not start' });
	}
	if (Math.min(last.w, last.h) >= 700) return result();
	for (const lesson of ids.filter((l) => SIDEWAYS.includes(l))) {
		const name = `${lesson}, started sideways`;
		const there = await turn('sideways');
		if (!there.by) return result(`the Simulator did not turn sideways: ${there.notes.join('; ')}`);
		if (!(await open(lesson)) || !(await until((s) => s.line === SHARED_LINES.upright, 30000))) {
			steps.push({ name, pass: false, detail: `it did not ask for the phone to be turned: ${last.line || 'no line'}` });
			continue;
		}
		await shot(`${lesson}-sideways`);
		const back = await turn('upright');
		if (!back.by) return result(`the Simulator did not turn back: ${back.notes.join('; ')}`);
		await take(lesson, name);
	}
	return result();
}
