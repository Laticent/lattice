/**
 * THE NEW DECK KEYBOARD PROBE (PROBE=new-deck-keyboard, #4742): on an iPhone, New deck tapped while the open deck is still
 * opening, or could not be read, must bring up the ON-SCREEN KEYBOARD. iOS shows it only when the focus lands inside a
 * real tap. Playwright's WebKit shows where the focus lands and never the keyboard, and a WebDriver touch raises no
 * keyboard in the Simulator (engineering/gotchas/studio-playground.md), so the taps here are XCTest's, real touches
 * (xcui/UITests/NewDeckKeyboard.swift), and the keyboard is the one XCTest finds on the device. Upright and sideways.
 *
 * HOW THE DECK IS KEPT WAITING. A proxy in this process stands between Safari and the served e2e build, one per case, so
 * each case has an origin and storage of its own. It adds one script to the Studio's page (`PAGE_SCRIPT`), ahead of the
 * Studio's own, because the e2e build's shelf hold (deck-shelf-io.ts `shelfHold`) must be set before the page starts. That
 * script saves a deck to the vault, reloads without its start copy, and posts what the page sees back to the proxy.
 *
 * TWO CONTROLS, because "no keyboard" can be the Simulator's fault: a plain field focused inside the tap must raise the
 * keyboard, and one focused two seconds after the tap must not. If either is wrong, every run held
 * that way reads NOT TESTED.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { reachableAddress } from './engine-retry.mjs';

export const TYPED = 'Hi';
/** What the Studio says while a deck opens: the sideways run taps these words, so it cannot tap another page. */
export const OPENING = 'Opening your deck…';
/** Every run: the page (`key`), how the phone is held, whether iOS must show its keyboard, and what is tapped. */
export const RUNS = [
	{ key: 'in-tap', turn: 'upright', control: true, wants: true, says: 'a plain field focused inside the tap raises the keyboard' },
	{ key: 'after-tap', turn: 'upright', control: true, wants: false, says: 'a plain field focused after the tap raises none' },
	{ key: 'held', turn: 'upright', wants: true, says: 'New deck tapped while a deck is opening raises the keyboard' },
	{ key: 'unreadable', turn: 'upright', wants: true, says: 'New deck tapped on a deck that could not be read raises the keyboard' },
	{ key: 'in-tap', turn: 'sideways', control: true, wants: true, says: 'a plain field focused inside the tap raises the keyboard' },
	// A phone held sideways shows the slide alone: no editor and no New deck (2026-07-20-landscape-phone-preview-lock.md).
	{ key: 'held', turn: 'sideways', wants: false, says: 'a deck that is opening offers nothing to type into, and a tap raises no keyboard' },
];

/**
 * Counts the taps in a run of `pointerdown`, `pointerup` and `click` events. A tap usually sends all three, but the page can miss
 * some: on the waiting slide it sent a click alone. So an event starts a new tap unless the tap before it still lacks that event.
 * Taking the larger of the `pointerup` and `click` counts read two taps as one (run 52522087272). A click a script made is no
 * tap. Its text also runs in the page.
 */
export function tapCounter() {
	const order = ['pointerdown', 'pointerup', 'click'];
	let taps = 0;
	let last = null;
	return ({ type, clientX, clientY, isTrusted }) => {
		if (!isTrusted) return taps;
		const same = last && order.indexOf(type) > order.indexOf(last.type) && Math.hypot(clientX - last.clientX, clientY - last.clientY) < 10;
		if (!same) taps++;
		last = { type, clientX, clientY };
		return taps;
	};
}

/** Runs in the Studio's page before any of its scripts. Plain browser JS; `/__nd.js` serves it. */
const PAGE_SCRIPT = String.raw`(() => {
	performance.setResourceTimingBufferSize?.(5000);
	const mode = sessionStorage.getItem('nd-mode') || '';
	const post = (state) => fetch('/__nd-state', { method: 'POST', body: JSON.stringify(state) }).catch(() => {});
	if (mode.startsWith('seed:')) {
		// The Studio moves both decks into the vault; their localStorage keys go once it has.
		const timer = setInterval(() => {
			if (localStorage.getItem('feybon-studio-src-kept-deck') || localStorage.getItem('feybon-studio-src-other-deck')) return;
			clearInterval(timer);
			sessionStorage.setItem('nd-mode', mode.slice(5));
			location.reload();
		}, 200);
		return;
	}
	if (!mode) return;
	// What a deck over 512 KB, or a full localStorage, leaves: no start copy.
	localStorage.removeItem('feybon-studio-boot-src');
	sessionStorage.removeItem('feybon-studio-tab-boot-src');
	if (mode === 'held') window.__feybonShelfHold = true;
	else {
		// Neither storage engine opens: a broken profile.
		Object.defineProperty(StorageManager.prototype, 'getDirectory', { value: () => Promise.reject(new DOMException('no', 'SecurityError')) });
		Object.defineProperty(IDBFactory.prototype, 'open', { value: () => { throw new DOMException('no', 'SecurityError'); } });
	}
	// Where each focus lands: inside one of the tap's own events, or later.
	let during = null;
	const count = (${tapCounter})();
	let taps = 0;
	let ended = false;
	const events = [];
	const focus = [];
	// Told at once, so a page that breaks on the tap has still reported it.
	for (const type of ['pointerdown', 'pointerup', 'click']) addEventListener(type, (e) => { taps = count(e); ended ||= e.isTrusted && type !== 'pointerdown'; events.push(type + '@' + Math.round(e.clientX) + ',' + Math.round(e.clientY)); tick(); }, true);
	for (const type of ['pointerdown', 'touchstart', 'mousedown', 'pointerup', 'touchend', 'mouseup', 'click']) {
		addEventListener(type, () => { during = type; }, true);
		addEventListener(type, () => { during = null; });
	}
	document.addEventListener('focusin', (e) => focus.push((e.target.closest('#studio-pane-editor .ProseMirror') ? 'compose' : e.target.tagName.toLowerCase()) + '@' + (during ?? 'later')), true);
	const seen = (el) => !!el && el.getClientRects().length > 0 && !el.closest('[inert]');
	let compose = 'not asked for';
	const tick = () => {
		// XCTest finds the switcher by its label, and a phone's compact bar gives it none that is stable.
		const switcher = [...document.querySelectorAll('header [data-demo="deck-switcher"]')].find(seen);
		if (switcher && switcher.getAttribute('aria-label') !== 'ND switcher') switcher.setAttribute('aria-label', 'ND switcher');
		const url = compose === 'not asked for' && performance.getEntriesByType('resource').find((r) => /\/ComposeView\.[^/]*\.js$/.test(r.name))?.name;
		if (url) {
			compose = 'loading';
			// Importing it again settles once it has run.
			import(url).then(() => { compose = 'loaded'; }, () => { compose = 'failed'; });
		}
		const wait = document.querySelector('[data-deck-wait]')?.getAttribute('data-deck-wait') ?? '';
		const editor = document.querySelector('#studio-pane-editor .ProseMirror');
		post({
			waiting: mode === 'held' ? window.__feybonShelfHeld === true && wait === 'loading' : wait === 'failed',
			wait,
			switcher: !!switcher,
			compose,
			started: [...document.querySelectorAll('h1,h2,h3')].some((h) => seen(h) && h.textContent.trim() === 'Start your deck'),
			inCompose: !!document.activeElement?.closest('#studio-pane-editor .ProseMirror'),
			text: editor ? editor.textContent.slice(0, 80) : '',
			focus: focus.slice(-12),
			taps,
			ended,
			events: events.slice(-12),
			view: innerWidth + 'x' + innerHeight,
			visible: Math.round(visualViewport ? visualViewport.height : innerHeight),
		});
	};
	setInterval(tick, 250);
})();`;

const SMALL = '# Kept deck\n\n- keep me\n\n---\n\n## Second slide\n\n- keep me too\n';

/** Writes a two-deck shelf the way the Studio stores one, then opens the Studio on it. */
const seedPage = (key) => `<!doctype html><meta charset="utf-8"><title>seed</title><script>
const put = (k, v) => localStorage.setItem(k, JSON.stringify(v));
localStorage.setItem('feybon-deck-storage', 'vault');
put('feybon-studio-settings', { editMode: 'compose', posture: 'craft' });
put('feybon-studio-deck-index', [{ id: 'kept-deck', title: 'Kept deck', builtin: false }, { id: 'other-deck', title: 'Other deck', builtin: false }]);
put('feybon-studio-src-other-deck', '# Other deck\\n');
put('feybon-studio-src-kept-deck', ${JSON.stringify(SMALL)});
put('feybon-studio-active', { deckId: 'kept-deck', slideIndex: 0 });
sessionStorage.setItem('nd-mode', 'seed:${key}');
location.replace('/studio/');
</script>`;

const controlPage = (key) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>control</title>
<button style="font-size:24px;padding:24px" aria-label="ND control">Focus the field</button><p><input id="f" style="font-size:24px" aria-label="ND field"></p><script>
const f = document.getElementById('f');
let taps = 0;
addEventListener('pointerup', () => { taps++; }, true);
document.querySelector('button').addEventListener('click', () => ${key === 'in-tap' ? 'f.focus()' : 'setTimeout(() => f.focus(), 2000)'});
setInterval(() => fetch('/__nd-state', { method: 'POST', body: JSON.stringify({ waiting: true, switcher: true, compose: 'loaded', taps, ended: taps > 0, focused: document.activeElement === f, text: f.value, view: innerWidth + 'x' + innerHeight, visible: Math.round(visualViewport.height) }) }), 250);
</script>`;

/** The Studio's page with the probe's script first in its head. Same origin, so the page's own CSP allows it. */
export function withPageScript(html) {
	const at = html.search(/<head[^>]*>/i);
	if (at < 0) throw new Error('the Studio page has no <head>');
	const end = html.indexOf('>', at) + 1;
	return `${html.slice(0, end)}<script src="/__nd.js"></script>${html.slice(end)}`;
}

/** Take in one report from the page. The tap count is the highest ever heard, so a page that reloads cannot take a tap back,
 *  and `tapped` is the page as it was when its first tap ended: the phone turns upright again before the runner reads it. */
export function heard(at, state) {
	at.state = state;
	at.taps = Math.max(at.taps ?? 0, state.taps ?? 0);
	if (state.ended) at.tapped ??= state;
}

/** Whether the page saw `count` taps and the end of one. A finger that went down and never came up is a touch, so no new try
 *  (`mayTapAgain`), but it is no tap to judge: sideways, "no keyboard" would pass on it. */
export const sawTaps = (at, count) => !!at.tapped && at.taps >= count;

/** Whether a try may be made again: the page was ready and the phone turned, and no tap has ever reached the page. */
export const mayTapAgain = (row) => row.ready && row.turned && row.taps === 0;

/** One case's origin: the served site, with the probe's pages and script on it. `state` is the page's last report. */
export async function startCaseProxy(target, key) {
	const up = new URL(target);
	const port = Number(up.port) || 80;
	const address = await reachableAddress(up.hostname, port);
	const at = { state: null };
	const send = (res, type, body) => {
		res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
		res.end(body);
	};
	const server = http.createServer((req, res) => {
		const url = String(req.url).split('?')[0];
		if (url === '/__nd-state') {
			let body = '';
			req.on('data', (b) => (body += b));
			req.on('end', () => {
				try {
					heard(at, JSON.parse(body));
				} catch {}
				send(res, 'text/plain', 'ok');
			});
			return;
		}
		if (url === '/__nd.js') return send(res, 'text/javascript', PAGE_SCRIPT);
		if (url === '/__nd-seed') return send(res, 'text/html', seedPage(key));
		if (url === '/__nd-control') return send(res, 'text/html', controlPage(key));
		const studio = url === '/studio/';
		const headers = { ...req.headers, host: up.host };
		if (studio) for (const h of ['accept-encoding', 'if-none-match', 'if-modified-since']) delete headers[h];
		// `agent: false`: a fresh upstream socket per request, for the reason engine-retry.mjs gives.
		const fwd = http.request({ hostname: address, port, path: req.url, method: req.method, headers, agent: false }, (r) => {
			if (!studio || r.statusCode !== 200) {
				res.writeHead(r.statusCode || 502, r.headers);
				r.pipe(res);
				return;
			}
			const parts = [];
			r.on('data', (b) => parts.push(b));
			r.on('end', () => {
				const { 'content-length': _length, etag: _etag, 'transfer-encoding': _chunked, ...kept } = r.headers;
				res.writeHead(200, { ...kept, 'cache-control': 'no-store' });
				res.end(withPageScript(Buffer.concat(parts).toString('utf8')));
			});
		});
		fwd.on('error', () => {
			if (!res.headersSent) res.writeHead(502);
			res.end();
		});
		req.pipe(fwd);
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const origin = `http://127.0.0.1:${server.address().port}`;
	return {
		at,
		start: `${origin}${RUNS.find((r) => r.key === key).control ? '/__nd-control' : '/__nd-seed'}`,
		close: () => {
			server.close();
			server.closeAllConnections();
		},
	};
}

/** Wait until the page's report passes `test`, up to `ms`; the last report either way. */
export async function reported(at, test, ms) {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		if (at.state && test(at.state)) return { hit: true, state: at.state };
		await new Promise((r) => setTimeout(r, 200));
	}
	return { hit: false, state: at.state };
}

/** The page is ready for the tap: the deck waits, and Compose's code is here if the Studio asked for it. */
export async function readyToTap(at, { wants, control }) {
	const waiting = await reported(at, (s) => s.waiting && (s.switcher || !(wants || control)), 180000);
	if (!waiting.hit) return waiting;
	// A build that does not load Compose during the wait is tapped as it is: that is the failure this probe must show.
	await reported(at, (s) => s.compose === 'loaded', 30000);
	return { hit: true, state: at.state };
}

/** Why a run says nothing about the Studio, or '' when its tap was made on a page that was ready for it. */
function whyNotRun(got) {
	if (!got) return 'it did not run';
	if (!got.ready) return 'the page never got ready for the tap';
	if (!got.turned) return 'the Simulator did not turn';
	if (!got.clear) return 'a keyboard was up before the tap';
	if (!got.tapped) return 'the tap was not made, or the page never saw it';
	return '';
}

/**
 * Why one run is wrong, or '' when it is right.
 * @param {{ wants: boolean, control?: boolean, turn: string }} run
 * @param {{ ready: boolean, turned: boolean, clear: boolean, tapped: boolean, focused?: boolean, keyboard: boolean, typed: boolean, newDeck?: boolean } | undefined} got
 */
export function whyWrong(run, got) {
	const missed = whyNotRun(got);
	if (missed) return missed;
	if (run.control && !got.focused) return 'the field never took the focus';
	if (got.keyboard !== run.wants) return got.keyboard ? 'the keyboard came up' : 'the keyboard did not come up';
	if (run.wants && !got.typed) return 'the keyboard came up and its text did not reach the page';
	if (run.turn === 'sideways' && !run.control && got.newDeck) return 'the page offers New deck, so this run no longer describes it';
	return '';
}

/**
 * One verdict per run, pure so the unit suite covers it. NOT TESTED is never a pass: the run did not happen, or a control
 * held the same way is wrong, so what the Studio did there proves nothing.
 * @param {Array<{ key: string, turn: string, ready: boolean, turned: boolean, clear: boolean, tapped: boolean, focused?: boolean, keyboard: boolean, typed: boolean, newDeck?: boolean, tries?: number }>} rows
 * @returns {Array<{ run: typeof RUNS[number], verdict: 'PASS' | 'FAIL' | 'NOT TESTED', why: string, tries: number }>}
 */
export function verdicts(rows) {
	const read = RUNS.map((run) => {
		const got = rows.find((r) => r.key === run.key && r.turn === run.turn);
		const why = whyWrong(run, got);
		return { run, why, tries: got?.tries ?? 1, ran: !whyNotRun(got) };
	});
	return read.map(({ run, why, tries, ran }) => {
		const control = read.find((r) => r.run.control && r.run.turn === run.turn && r.why);
		if (control) return { run, tries, verdict: 'NOT TESTED', why: run.control && why ? why : `the control "${control.run.says}" is wrong: ${control.why}` };
		return { run, tries, verdict: !why ? 'PASS' : ran ? 'FAIL' : 'NOT TESTED', why };
	});
}

/** One line per run, for the log. It says when the tap had to be made again. */
export const verdictLine = ({ run, verdict, why, tries }) => `VERDICT ${verdict} | ${run.turn} | ${run.control ? 'control: ' : ''}${run.says}${tries > 1 ? ` | try ${tries}` : ''}${why ? ` | ${why}` : ''}`;

export function keyboardVerdict(rows) {
	const wrong = verdicts(rows).filter((v) => v.verdict !== 'PASS');
	return wrong.length ? { ok: false, error: wrong.map(verdictLine).join('; ') } : { ok: true };
}

/**
 * A tap that is thrown away, before anything is judged: a cold Simulator misses its first one (run 52479041560), so it gets
 * two. When neither reaches the page the Simulator is restarted, once, and two more are made. False when none arrived: then no
 * case can be tapped, and running them all only spends half an hour on NOT TESTED (run 52592965453).
 */
export async function warmUp(tap, restart) {
	for (const again of [false, true]) {
		if (again) await restart();
		for (let n = 1; n <= 2; n++) if ((await tap(`warm-up${again ? '-restarted' : ''}-${n}`)).row.taps > 0) return true;
	}
	return false;
}

/** Run the one UI test against what Safari shows; its report is a file, because xcodebuild may not echo its prints. */
function tapWithXctest({ udid, label, item, turn, out, shot }) {
	fs.rmSync(out, { force: true });
	const env = { ...process.env, TEST_RUNNER_ND_LABEL: label, TEST_RUNNER_ND_ITEM: item, TEST_RUNNER_ND_TURN: turn, TEST_RUNNER_ND_TYPE: TYPED, TEST_RUNNER_ND_OUT: out, TEST_RUNNER_ND_SHOT: shot };
	const args = ['test-without-building', '-xctestrun', process.env.LT_XCTESTRUN, '-destination', `id=${udid}`, '-only-testing:PressUITests/NewDeckKeyboard/testNewDeckKeyboard'];
	return new Promise((resolve) => {
		const child = spawn('xcodebuild', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
		let said = '';
		for (const s of [child.stdout, child.stderr]) s.on('data', (b) => (said = (said + b).slice(-6000)));
		const timer = setTimeout(() => child.kill('SIGKILL'), 240000);
		child.on('close', () => {
			clearTimeout(timer);
			let report = '';
			try {
				report = fs.readFileSync(out, 'utf8');
			} catch {}
			resolve({ report, said });
		});
	});
}

/** The XCTest report's `ND key=value` lines. */
export function readReport(text) {
	const got = {};
	for (const [, key, value] of String(text).matchAll(/^ND (\w+)=(.*)$/gm)) got[key] = value;
	return got;
}

/** Every run on the booted iPhone. The WebDriver session ends first: Safari takes no real touch while one is open. */
export async function runNewDeckKeyboardProbe(wd, id, { BASE, UDID, OUT, LABEL, openUrl, restart }) {
	if (!process.env.LT_XCTESTRUN) throw new Error('PROBE=new-deck-keyboard needs LT_XCTESTRUN (run.sh builds it from xcui/)');
	const ua = await wd('POST', `/session/${id}/execute/sync`, { script: 'return navigator.userAgent', args: [] });
	await wd('DELETE', `/session/${id}`, undefined, { timeoutMs: 30000 }).catch(() => {});
	const rows = [];
	const steps = [];
	let width = 0;
	/** One page, one tap. `row` is what the verdict reads; a tap the page never saw was not made, whatever XCTest says. */
	const once = async (run, name) => {
		const proxy = await startCaseProxy(BASE, run.key);
		try {
			openUrl(proxy.start);
			const ready = await readyToTap(proxy.at, run);
			let row = { key: run.key, turn: run.turn, ready: ready.hit, turned: false, clear: false, taps: 0, tapped: false, keyboard: false, typed: false };
			let got = {};
			if (ready.hit) {
				const [label, item] = run.control ? ['ND control', ''] : run.wants ? ['ND switcher', 'New deck'] : [OPENING, ''];
				const ui = await tapWithXctest({ udid: UDID, label, item, turn: run.turn, out: path.join(OUT, `keyboard-${name}.txt`), shot: path.join(OUT, `keyboard-${name}.png`) });
				got = readReport(ui.report);
				const seen = (await reported(proxy.at, () => sawTaps(proxy.at, item ? 2 : 1), 3000)).hit;
				const typed = got.keyboard === 'true' && (await reported(proxy.at, (s) => String(s.text).includes(TYPED), 15000)).hit;
				row = { ...row, turned: got.turned === 'true', clear: got.before === 'false', taps: proxy.at.taps, focused: proxy.at.state?.focused, tapped: got.tapped === 'true' && seen, keyboard: got.keyboard === 'true', typed, newDeck: proxy.at.tapped?.switcher };
				if (got.done !== 'true') console.log(`${LABEL}: ${name}: the UI test did not finish; xcodebuild said: ${ui.said.split('\n').filter((l) => /error|fail|Test Case/i.test(l)).slice(-10).join(' / ')}`);
			}
			const state = proxy.at.state ?? {};
			return { row, state, detail: `${whyWrong(run, row) || 'right'}; page ${JSON.stringify(state)}; device ${JSON.stringify(got)}` };
		} finally {
			proxy.close();
		}
	};
	const warm = await warmUp(async (name) => {
		const got = await once(RUNS[0], name);
		console.log(`${LABEL}: ${name}, thrown away: ${got.detail}`);
		return got;
	}, () => {
		console.log(`${LABEL}: no tap reached the page: restarting the Simulator once`);
		restart();
	});
	if (!warm) return { ok: false, untested: ['no tap reached Safari, before or after a restart of the Simulator, so no case was run'], steps, rows, width, ua };
	// A ready page that never saw a tap gets another, up to three tries, each logged: nothing was judged yet. Once a page has
	// seen one, or never got ready, the case is not run again, whatever came of it: that would hide the failure this probe
	// looks for (HARD RULE #33).
	const TRIES = 3;
	for (const run of RUNS) {
		const name = `${run.turn}-${run.key}`;
		let last;
		for (let n = 1; n <= TRIES; n++) {
			last = await once(run, `${name}-try${n}`);
			console.log(`${LABEL}: ${name}, try ${n} of ${TRIES}: ${last.detail}`);
			last.row.tries = n;
			if (!mayTapAgain(last.row)) break;
		}
		rows.push(last.row);
		width ||= Number(String(last.state.view).split('x')[0]) || 0;
		steps.push({ name: `${run.turn}, ${run.control ? 'control: ' : ''}${run.says}`, pass: !whyWrong(run, last.row), detail: last.detail });
	}
	for (const v of verdicts(rows)) console.log(verdictLine(v));
	return { ...keyboardVerdict(rows), steps, rows, width, ua };
}
