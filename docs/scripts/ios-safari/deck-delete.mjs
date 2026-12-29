/**
 * THE DECK-DELETE PROBE (PROBE=deck-delete, PR #4457): deleting a deck from the deck switcher, and the Deleted list, on
 * Mobile Safari in the iOS Simulator, by real touch taps (WebDriver touch actions, not script clicks). Run through the warm
 * harness (`/harness sh`), not a registered suite. It answers, in order:
 *
 *   1. every deck row in the switcher shows its trash (a touch screen has no hover);
 *   2. a tap on a row's trash deletes that deck and no other;
 *   3. Deleted, open while a deck is deleted, lists it at once, and keeps it after its Undo window ends;
 *   4. Restore on a row in the Trash finishes, and the deck is back in the switcher;
 *   5. Delete now ends a deck for good;
 *   6. a deleted built-in deck (never edited) reaches Deleted: steps 2-4 use the built-in "Q3 Board Review";
 *   7. a second Safari tab that holds the vault's lock keeps holding it while it is in the background (iOS suspends it),
 *      so a Restore in the tab in front waits; the row then says so, and finishes once the other tab is opened again;
 *   8. what the Studio itself holds as its tab goes to the background mid-edit: the library locks another tab sees held.
 *   0. first: the owner's real-iPhone run (2026-12-22) on a first visit, default settings, one quick tap on a deck's trash.
 *      The first tap opened Deleted instead of deleting. Every pointer, touch, mouse and click event is logged with its
 *      target, and the menu's and the trash's boxes each frame, so the timeline names what took the tap.
 *
 * Steps 7 and 8 are the owner's "it hangs on restore" (2026-12-21). Every wait is on a page signal, with a ceiling.
 */
import fs from 'node:fs';
import path from 'node:path';
import { WIPE_STORAGE } from './wipe-storage.mjs';

/** Page-side helpers, prepended to every script this probe runs in the page. Plain browser JS. */
const PAGE = String.raw`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test, ms = 20000) => {
	const t0 = performance.now();
	for (;;) {
		const v = await test();
		if (v) return v;
		if (performance.now() - t0 > ms) throw new Error('timed out waiting for ' + what);
		await sleep(100);
	}
};
const live = (el) => !!el && !el.closest('[inert],[aria-hidden="true"]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const center = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; };
const switcher = () => [...document.querySelectorAll('[data-demo="deck-switcher"]')].find(live);
const menuOpen = () => [...document.querySelectorAll('[role="menu"]')].some(live);
const item = (name) => [...document.querySelectorAll('[role="menuitem"]')].find((m) => live(m) && m.textContent.trim().startsWith(name));
const trash = (name) => [...document.querySelectorAll('button[aria-label="Delete ' + name + '"]')].find((b) => b.getClientRects().length);
const deletedList = () => document.querySelector('[aria-label="Deleted items"]');
const row = (name) => [...(deletedList()?.querySelectorAll('li') ?? [])].find((li) => li.textContent.includes(name));
const said = (text) => document.body.innerText.includes(text);
const newPage = !window.__touches;
if (newPage) {
	const seen = window.__touches = [];
	const name = (el) => { const b = el?.closest?.('button,[role=menuitem],[data-demo],[role=dialog]') ?? el; return (b?.getAttribute?.('aria-label') ?? b?.textContent?.trim().slice(0, 30) ?? '') || b?.nodeName; };
	addEventListener('pointerdown', (e) => seen.push({ down: performance.now(), on: name(e.target) }), true);
	for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { const last = seen.at(-1); if (last) last.up ??= performance.now(); }, true);
	addEventListener('click', (e) => { const last = seen.at(-1); if (last) last.click = name(e.target); }, true);
}
`;

// Step 0's scripts, run in the page: wipe the site's storage; log every pointer, touch, mouse and click event with its target,
// and per frame the menu's box, the trash, the Deleted item's top and whether the vault's code has loaded; find the trash; read
// what the tap did.
const WIPE = `async () => { await ${WIPE_STORAGE}(); for (const k of (await caches?.keys?.()) ?? []) await caches.delete(k); return {}; }`;
const LOG_TAPS = 'async () => { await until("the switcher", () => switcher(), 150000); window.__tapLog = []; window.__deletedNotice = false; const t0 = performance.now(); let up = false; const notice = () => { const now = [...document.querySelectorAll("[data-sonner-toast]")].some((n) => n.innerText.includes("Deleted “Q3 Board Review”") && live(n) && n.checkVisibility({ opacityProperty: true, visibilityProperty: true })); if (now !== up) { up = now; if (now) window.__deletedNotice = true; window.__tapLog.push(Math.round(performance.now() - t0) + (now ? " notice shown" : " notice gone")); } requestAnimationFrame(notice); }; requestAnimationFrame(notice); const name = (el) => { if (!el || !el.closest) return String(el); const b = el.closest("button,[role=menuitem],[data-demo]"); return (el.tagName + " " + (b ? (b.getAttribute("aria-label") || b.getAttribute("data-demo") || b.textContent.trim().slice(0, 30)) : "")).slice(0, 70); }; for (const t of ["pointerdown","pointermove","pointerup","pointercancel","touchstart","touchend","touchcancel","mousedown","mouseup","click","scroll"]) window.addEventListener(t, (e) => { if (t === "pointermove" && window.__tapLog.filter((l) => l.includes("pointermove")).length > 20) return; window.__tapLog.push(Math.round(performance.now() - t0) + " " + t + (e.pointerType ? "/" + e.pointerType + " " + Math.round(e.width ?? 0) + "x" + Math.round(e.height ?? 0) : "") + " @" + Math.round(e.clientX ?? e.changedTouches?.[0]?.clientX ?? -1) + "," + Math.round(e.clientY ?? e.changedTouches?.[0]?.clientY ?? -1) + " " + name(e.target)); }, true); const vault = () => performance.getEntriesByType("resource").some((r) => /deck-vault\./.test(r.name)) ? "vault-code" : "no-vault-code"; let last = ""; const frame = () => { const m = [...document.querySelectorAll("[role=menu]")].find(live); if (m) { const tr = trash("Q3 Board Review"); const del = item("Deleted"); const line = "menu " + Math.round(m.getBoundingClientRect().top) + "+" + Math.round(m.getBoundingClientRect().height) + " scroll " + Math.round(m.scrollTop) + (tr ? " trash " + JSON.stringify(center(tr)) : " no-trash") + (del ? " deleted-top " + Math.round(del.getBoundingClientRect().top) : "") + " rows " + [...document.querySelectorAll("[role=menu] button[aria-label]")].filter((b) => b.getAttribute("aria-label").startsWith("Delete ")).length + " " + vault(); if (line !== last) { window.__tapLog.push(Math.round(performance.now() - t0) + " frame " + line); last = line; } } if (performance.now() - t0 < 60000 && window.__tapLog.length < 400) requestAnimationFrame(frame); }; requestAnimationFrame(frame); return {}; }';
const Q3_TRASH = 'async () => { const el = await until("the trash of Q3 Board Review", () => { const e = trash("Q3 Board Review"); return e && live(e) ? e : null; }, 20000); return center(el); }';
const TAP_RESULT = 'async () => { await sleep(2500); await until("the notice", () => window.__deletedNotice, 10000).catch(() => {}); return { deleted: window.__deletedNotice, deletedTab: !!deletedList(), menu: menuOpen(), log: window.__tapLog.slice(0, 120) }; }';

/** Run in the page after a tap: what the page heard of it within 15 s. `reloaded`: the tap's point was read in a page that is gone. */
const HEARD = String.raw`async (click) => {
	if (newPage) return { reloaded: true };
	const next = () => window.__touches.find((x) => !x.used);
	const t = (await until('the touch to end', () => (next()?.up ? next() : null), 15000).catch(() => null)) ?? next();
	if (!t) return { lost: true };
	t.used = true;
	if (!t.up) return { open: true };
	if (click) await until('its click', () => t.click, 1000).catch(() => {});
	return { held: Math.round(t.up - t.down), on: t.on, click: t.click };
}`;

/** A touch held longer than this with no click counts as a long press. In the Simulator a touch of 1,148 ms still sent its click
 *  and one of 2,312 ms did not, so a shorter one with no click is the Studio's to explain. */
const LONG_PRESS_MS = 1200;

/** The Simulator did not give the Studio a tap to answer, so the step says nothing about the Studio. */
class NotTested extends Error {}

/**
 * Send one tap, and read what the page heard. The hosted Simulator loses some taps whole, and a slow Mac holds the finger down
 * for seconds, which Safari can read as a long press (#4715). Neither is a tap a person made, so the step is NOT TESTED: no pass,
 * no fail and no second try. A short touch that reached the page counts, whatever the Studio did with it, and a page that
 * reloaded on the tap is a failure. `click` is false for the deck switcher, whose menu opens on the touch itself. A
 * tap that lands on another item counts too: a menu that moves under the finger is the fault the first visit is here to catch.
 */
async function deliver(send, page, note, what, click = true) {
	await send();
	const r = await page(HEARD, click);
	if (r?.error) throw new Error(r.error);
	if (r.reloaded) throw new Error(`the page reloaded on the tap on ${what}`);
	if (r.lost) throw new NotTested(`the tap on ${what} never reached the page`);
	if (r.open) throw new NotTested(`the tap on ${what} reached the page but its touch never ended`);
	note(`the tap on ${what} landed on "${r.on}", was held ${r.held} ms${click ? (r.click ? `, and its click came on "${r.click}"` : ', and no click came') : ''}`);
	if (click && !r.click && r.held > LONG_PRESS_MS) throw new NotTested(`the tap on ${what} was held ${r.held} ms and sent no click, as a long press does`);
}

/** Run in the page before a tap that may fail: keeps what the tap did, because a notice leaves the screen after 6 s and a wait
 *  that times out sees only the end. Records each touch and click with its target, every notice, each change of the row's
 *  Restore button, and each console error. */
const RECORD = String.raw`async (name) => {
	const t0 = performance.now();
	const out = [];
	const add = (line) => { if (out.length < 80) out.push(Math.round(performance.now() - t0) + ' ' + line); };
	const what = (el) => { const b = el?.closest?.('button,[role=menuitem],li'); return el?.tagName + ' ' + (b?.getAttribute('aria-label') ?? b?.textContent.trim().slice(0, 40) ?? ''); };
	const types = ['pointerdown', 'pointercancel', 'touchstart', 'touchend', 'touchcancel', 'click'];
	const heard = (e) => add(e.type + ' ' + what(e.target));
	for (const t of types) window.addEventListener(t, heard, true);
	const error = console.error;
	console.error = (...a) => { add('console.error ' + a.map((x) => (x instanceof Error ? x.name + ' ' + (x.code ?? '') + ' ' + x.message : String(x))).join(' ').slice(0, 300)); error.apply(console, a); };
	let last = '';
	const look = () => {
		const r = row(name);
		const now = JSON.stringify({ row: r ? (r.dataset.staged === undefined ? 'in the Trash' : 'in its Undo window') : 'gone', button: r?.querySelector('[data-control=restore]')?.textContent, wait: r?.dataset.lockWait, notices: [...document.querySelectorAll('[data-sonner-toast]')].map((n) => n.textContent.trim().slice(0, 120)) });
		if (now !== last) add(now);
		last = now;
	};
	look();
	const timer = setInterval(look, 50);
	window.__stopRecord = () => { clearInterval(timer); console.error = error; for (const t of types) window.removeEventListener(t, heard, true); return out; };
	return {};
}`;

/** One touch at (x, y), `finger` px wide when it is not 0; a driver that refuses a touch's size still gets the tap, as a point. */
async function touchAt(wd, id, { x, y }, finger, refused) {
	const send = (extra) => wd('POST', `/session/${id}/actions`, { actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x, y, ...extra }, { type: 'pointerDown', button: 0, ...extra }, { type: 'pointerUp', button: 0 }] }] });
	if (!finger) await send({});
	else await send({ width: finger, height: finger }).catch(async (e) => { refused(String(e.message ?? e).slice(0, 80)); await send({}); });
	await wd('DELETE', `/session/${id}/actions`).catch(() => {});
}

/**
 * 0. The owner's first visit (2026-12-22): no storage, no settings, one quick tap on the trash as soon as it shows. Three runs on
 * fresh storage: a point tap; a finger-sized touch; a finger-sized touch the moment the switcher shows, before the first load ends.
 */
async function replayFirstTaps(wd, id, { BASE, page, note, shot, closeSheet }) {
	const wipe = async () => {
		const r = await page(WIPE);
		if (r?.error) throw new Error(`the storage was not wiped: ${r.error}`);
	};
	const runs = [];
	for (const [label, finger, early] of [['point tap', 0, false], ['finger tap', 40, false], ['finger tap during the first load', 40, true]]) {
		await wd('POST', `/session/${id}/url`, { url: `${BASE}/` });
		await wipe();
		await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` });
		await page(LOG_TAPS);
		if (!early) await page('async () => { await until("the Studio first render", () => window.__feybonRenderMetrics && switcher(), 150000); return {}; }');
		note(`first visit (${label}): tapping the switcher, then the trash at once`);
		const refused = (why) => note(`${label}: the driver refused a ${finger} px touch (${why}); tapping a point`);
		let quick;
		let notTested;
		try {
			const at = await page('async () => center(switcher())');
			await deliver(() => touchAt(wd, id, at, finger, refused), page, note, 'the deck switcher', false);
			quick = await page(Q3_TRASH);
			if (quick?.error) throw new Error(quick.error);
			await deliver(() => touchAt(wd, id, quick, finger, refused), page, note, 'the trash of Q3 Board Review');
		} catch (e) {
			if (!(e instanceof NotTested)) throw e;
			notTested = e.message;
		}
		const r = await page(TAP_RESULT);
		for (const l of r?.log ?? []) note(`${label}: ${l}`);
		await shot(`first-tap-${runs.length + 1}`);
		runs.push({ label, tappedAt: quick, deleted: r?.deleted, deletedTab: r?.deletedTab, ...(notTested ? { notTested } : {}) });
		note(`first visit (${label}): ${JSON.stringify(runs.at(-1))}`);
		await closeSheet();
	}
	// The rest of the probe starts from the seeded settings, with Q3 Board Review back. Wiped off the Studio, so the last
	// pass's purge, still in its Undo window, cannot write Q3 back into the Trash after the wipe.
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/` });
	await wipe();
	return runs;
}

export async function runDeckDeleteProbe(wd, id, { BASE, here, OUT, LABEL }) {
	const steps = [];
	const timeline = [];
	const untested = [];
	const t0 = Date.now();
	const note = (s) => timeline.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`);
	const step = (name, pass, detail = '') => {
		steps.push({ name, pass: !!pass, detail: String(detail) });
		note(`${pass ? 'ok' : 'FAIL'} ${name} ${detail}`);
		if (!pass) throw new Error(`${name}: ${detail}`);
	};
	/** Run `body` (an async function's source, taking `args`) in the page; it resolves to JSON. */
	const page = (body, ...args) =>
		wd('POST', `/session/${id}/execute/async`, {
			script: `${PAGE}\nconst done = arguments[arguments.length - 1];\n(${body})(...Array.from(arguments).slice(0, -1)).then(done, (e) => done({ error: String(e) }));`,
			args,
		});
	const tap = (point) => deliver(() => touchAt(wd, id, point, 0, () => {}), page, note, point.what, point.what !== 'the deck switcher');
	const shot = async (name) => {
		try {
			fs.writeFileSync(path.join(OUT, `deck-delete-${LABEL}-${name}.png`), Buffer.from(await wd('GET', `/session/${id}/screenshot`), 'base64'));
		} catch (e) {
			note(`no screenshot ${name} (${e.message})`);
		}
	};
	/** Where to tap, read in the page: `pick` is an expression over the PAGE helpers that yields an element. Read once nothing
	 *  around it is animating and a touch at its center would land on it. A menu still opening, or a sheet still closing over
	 *  it, would take the tap instead. */
	const at = async (what, pick, ms = 20000) => {
		const r = await page(`async (ms, what) => {
			const settled = (el) => { for (let e = el; e; e = e.parentElement) if (e.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity)) return false; return true; };
			return await until(what, () => {
				const el = ${pick};
				if (!el || !live(el)) return null;
				el.scrollIntoView({ block: 'nearest' });
				if (!settled(el)) return null;
				const c = center(el);
				return el.contains(document.elementFromPoint(c.x, c.y)) ? c : null;
			}, ms);
		}`, ms, what);
		if (r?.error) throw new Error(r.error);
		return { ...r, what };
	};
	const wait = async (what, test, ms = 20000) => {
		const r = await page(`async (ms, what) => { await until(what, () => ${test}, ms); return { ok: true }; }`, ms, what);
		return r?.ok ? true : r?.error;
	};
	const openSwitcher = async () => {
		await tap(await at('the deck switcher', 'switcher()', 150000));
		const w = await wait('the deck menu', 'menuOpen()');
		if (w !== true) throw new Error(w);
	};
	// Escape on the focused element, which is where Radix's menu hears it; the step fails if the menu stays open, so the next
	// tap on the switcher never closes a menu instead of opening one.
	const closeMenu = async () => {
		const r = await page('async () => { if (menuOpen()) (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await until("the deck menu to close", () => !menuOpen(), 20000).catch((e) => { throw new Error(e.message + ", now " + [...document.querySelectorAll("[role=menu]")].map((m) => m.dataset.state)); }); return { ok: true }; }');
		if (!r?.ok) throw new Error(r?.error ?? 'the deck menu stayed open');
	};
	/** What is on screen, for the timeline when a step fails. */
	const scene = () => page('async () => ({ menu: menuOpen(), dialogs: [...document.querySelectorAll("[role=dialog]")].filter(live).map((d) => d.textContent.trim().slice(0, 60)), deleted: !!deletedList() })');
	const openDeleted = async () => {
		await openSwitcher();
		await tap(await at('the Deleted item', 'item("Deleted")'));
		const w = await wait('the Deleted list', 'deletedList()', 30000);
		if (w !== true) {
			note(`after the tap on Deleted: ${JSON.stringify(await scene())}`);
			throw new Error(w);
		}
	};
	const closeSheet = () => page('async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await until("the sheet to close", () => !deletedList(), 5000).catch(() => {}); return {}; }');

	let ua = '';
	let width = 0;
	try {
		const firstRuns = await replayFirstTaps(wd, id, { BASE, page, note, shot, closeSheet });
		const heard = firstRuns.filter((r) => !r.notTested);
		untested.push(...firstRuns.filter((r) => r.notTested).map((r) => `first visit, ${r.label}: ${r.notTested}`));
		if (heard.length) step(`the first tap on a first visit deletes the deck, ${heard.length} of 3 ways tested (owner, 2026-12-22)`, heard.every((r) => r.deleted && !r.deletedTab), JSON.stringify(firstRuns));
		await wd('POST', `/session/${id}/url`, { url: `${BASE}/` });
		await wd('POST', `/session/${id}/execute/sync`, { script: fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8'), args: [] });
		await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` });
		const first = await page('async () => { await until("the Studio first render", () => window.__feybonRenderMetrics && switcher(), 150000); return { ua: navigator.userAgent, width: innerWidth, coarse: matchMedia("(pointer: coarse)").matches }; }');
		if (first?.error) throw new Error(first.error);
		({ ua, width } = first);
		note(`studio up at ${width}px, pointer coarse ${first.coarse}`);

		// 1. Every row's trash shows.
		await openSwitcher();
		const rows = await page('async () => [...document.querySelectorAll("[role=menuitem]")].map((m) => ({ text: m.textContent.trim().slice(0, 40), trash: !!m.querySelector("button[aria-label^=\\"Delete \\"]"), shown: live(m.querySelector("button[aria-label^=\\"Delete \\"]")) })).filter((r) => r.trash)');
		await shot('switcher');
		step('every deck row shows its trash', rows.length >= 2 && rows.every((r) => r.shown), JSON.stringify(rows));
		const others = rows.map((r) => r.text).filter((t) => !t.startsWith('Q3 Board Review'));

		// 2 and 6. A tap on the built-in Q3 Board Review's trash deletes it, and only it.
		await tap(await at('the trash of Q3 Board Review', 'trash("Q3 Board Review")'));
		step('the delete notice names the deck', (await wait('the notice', 'said("Deleted “Q3 Board Review”")', 10000)) === true);
		await closeMenu();
		await openSwitcher();
		const left = await page('async () => [...document.querySelectorAll("[role=menuitem]")].filter((m) => m.querySelector("button[aria-label^=\\"Delete \\"]")).map((m) => m.textContent.trim().slice(0, 40))');
		step('only that deck left the switcher', !left.some((t) => t.startsWith('Q3 Board Review')) && others.every((t) => left.includes(t)), JSON.stringify(left));
		await closeMenu();

		// 3. Deleted, opened inside the Undo window, lists it; it stays after the window ends.
		await openDeleted();
		step('Deleted lists the deck inside its Undo window', (await wait('its row', 'row("Q3 Board Review")', 3000)) === true);
		await shot('deleted-at-once');
		const kept = await page('async () => { await sleep(12000); return { there: !!row("Q3 Board Review") }; }');
		step('the row stays after the window ends', kept.there);

		// 4. Restore finishes.
		await page(RECORD, 'Q3 Board Review');
		const tr = Date.now();
		const restoreAt = await at('Restore on the row', 'row("Q3 Board Review")?.querySelector("[data-control=restore]")');
		let restored;
		try {
			await tap(restoreAt);
			restored = await wait('the restore notice', 'said("Restored “Q3 Board Review”") && !row("Q3 Board Review")', 20000);
		} finally {
			const seen = await page('async () => ({ lines: window.__stopRecord?.() ?? ["the page reloaded, so its record is gone"] })');
			for (const l of seen.lines ?? []) note(`Restore, tapped at ${restoreAt.x},${restoreAt.y}: ${l}`);
		}
		step('Restore finishes', restored === true, restored === true ? `${Date.now() - tr} ms` : restored);
		await closeSheet();
		await openSwitcher();
		step('the deck is back in the switcher', (await wait('Q3 in the menu', 'item("Q3 Board Review")', 10000)) === true);
		await closeMenu();

		// 5. Delete now.
		await openSwitcher();
		await tap(await at('the trash of FY27 Product Strategy', 'trash("FY27 Product Strategy")'));
		await closeMenu();
		await openDeleted();
		await tap(await at('Delete now on the row', 'row("FY27 Product Strategy")?.querySelector("[data-control=delete]")'));
		await tap(await at('Delete for good', 'row("FY27 Product Strategy")?.querySelector("[data-control=delete-for-good]")'));
		const gone = await wait('the row to leave', 'said("for good") && !row("FY27 Product Strategy")', 20000);
		step('Delete now ends the deck', gone === true, gone === true ? '' : gone);
		await closeSheet();

		// 7. A background tab that holds the vault's lock. The first tab takes it shared, as a save does, and lets go only on
		// a BroadcastChannel message: a suspended tab cannot hear one.
		const front = await wd('GET', `/session/${id}/window`);
		await page('async () => { const bc = new BroadcastChannel("deck-delete-probe"); await new Promise((held) => { navigator.locks.request("feybon-vault", { mode: "shared" }, () => { held(); return new Promise((go) => { bc.onmessage = () => go(); }); }); }); return {}; }');
		await openSwitcher();
		await tap(await at('the trash of Q3 Board Review', 'trash("Q3 Board Review")'));
		await closeMenu();
		await page('async () => { await sleep(9000); return {}; }'); // its window ends while this tab is still in front
		const second = await wd('POST', `/session/${id}/window/new`, { type: 'tab' });
		await wd('POST', `/session/${id}/window`, { handle: second.handle });
		await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` });
		await page('async () => { await until("the Studio first render", () => window.__feybonRenderMetrics && switcher(), 150000); return {}; }');
		note('second tab up; the first is in the background');
		const held = await page('async () => { await sleep(15000); new BroadcastChannel("deck-delete-probe").postMessage("go"); await sleep(3000); const q = await navigator.locks.query(); return { held: q.held.filter((l) => /^feybon-(vault|deck-doc)/.test(l.name)).map((l) => l.name + ":" + l.mode) }; }');
		step('library locks held 15 s after the background tab was told to let go', true, JSON.stringify(held));
		const stillHeld = held.held?.includes('feybon-vault:shared');
		note(`the background tab ${stillHeld ? 'still holds' : 'let go of'} the vault lock`);
		await openDeleted();
		await page(RECORD, 'Q3 Board Review');
		let after;
		try {
			await tap(await at('Restore on the row', 'row("Q3 Board Review")?.querySelector("[data-control=restore]")'));
			if (stillHeld) {
				const says = await wait('the waiting line', 'said("Waiting for another Feybon tab")', 15000);
				await shot('waiting');
				step('the row says it waits on another tab', says === true, says === true ? '' : says);
				await wd('POST', `/session/${id}/window`, { handle: front });
				await page('async () => { await sleep(4000); return {}; }');
				await wd('POST', `/session/${id}/window`, { handle: second.handle });
			}
			after = await wait('the restore notice', 'said("Restored “Q3 Board Review”") && !row("Q3 Board Review")', 30000);
		} finally {
			for (const l of (await page('async () => ({ lines: window.__stopRecord?.() ?? [] })')).lines ?? []) note(`Restore, second tab: ${l}`);
		}
		step('Restore finishes once the other tab is opened', after === true, after === true ? '' : after);
		await closeSheet();

		// 8. What the Studio holds as its tab goes to the background mid-edit: edit in this tab, switch to the first, and read
		// the library locks from there for 20 s.
		await page('async () => { const ed = await until("the Source editor", () => [...document.querySelectorAll(".cm-content")].find(live), 20000); ed.focus(); document.execCommand("insertText", false, " probe edit"); return {}; }');
		await wd('POST', `/session/${id}/window`, { handle: front });
		const seen = await page('async () => { const out = []; for (let i = 0; i < 20; i++) { const q = await navigator.locks.query(); out.push(q.held.filter((l) => /^feybon-(vault|deck-doc)/.test(l.name)).map((l) => l.name + ":" + l.mode).join(",") || "-"); await sleep(1000); } return out; }');
		step('library locks seen held after a background edit, by second', true, JSON.stringify(seen));
		return { ok: !untested.length, untested, ua, width, steps, timeline };
	} catch (e) {
		note(`failed: ${e.message ?? e}; on screen ${JSON.stringify(await scene().catch(() => null))}`);
		await shot('failed');
		if (!(e instanceof NotTested)) return { ok: false, error: String(e.message ?? e), untested, ua, width, steps, timeline };
		untested.push(`${e.message}, so the steps after it did not run`);
		return { ok: false, untested, ua, width, steps, timeline };
	} finally {
		for (const t of timeline) console.log(`  ${t}`);
	}
}
