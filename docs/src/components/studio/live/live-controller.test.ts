import 'fake-indexeddb/auto';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { buildDeckIndex } from '@/lib/deck-outline';
import { setFrontMatterTerms, writeFrontMatterLine } from '@/lib/front-matter';
import { unitText } from '@/lib/fuoco/outline';
import { termEntries } from '@/lib/resolve-narration';
import { MAX_MESSAGE } from '@/lib/tavola';
import { yjsAll } from '@/lib/tavola/adapters/yjs';
import { signHello } from '@/lib/tavola/hostkey';
import { toBase64Url } from '@/lib/tavola/link';
import { createMemoryNetwork, type MemoryNetwork } from '@/lib/tavola/memory';
import { encodeControl, PROTOCOL_VERSION, TAG_DOC } from '@/lib/tavola/protocol';
import type { Transport } from '@/lib/tavola/types';
import { seeded } from '@/test/seeded';
import { addAfterAt, deleteAt, deleteSlide, dropAt, duplicateAt, moveAt, setHiddenAt } from '../deck-apply';
import { replaceSlide } from '../deck-ops';
import { keyEntries } from '../deck-reset';
import { MAX_DECK_BYTES } from './deck-size';
import { followBus } from './follow-bus';
import type { Click, LiveDeps, LiveFinish, LiveHost, LiveShell, LiveTheme, Placer } from './live-store';
import { endSaved, HOST_KEY, NO_RECORDS, readSealedJoin, storeSealedJoin, takeLiveIntent } from './live-store';
import { getHostPrivateKey, putHostPrivateKey } from './secret-box';
import { SlideDoc } from './slide-doc';
import { sessionLink } from './slide-editor';

// The Studio's controller over the in-memory network: the real controller, Tavola and Yjs, with
// only the Trystero transport swapped. These pin the second-round trio findings that live in the
// controller rather than in Tavola (checker round 2, findings 2, 4 and 5; red-team round 2, 2).

const net = vi.hoisted(() => ({ current: null as MemoryNetwork | null, joins: 0, leaves: [] as string[], held: new Set<unknown>(), fault: undefined as ((data: Uint8Array, to: string) => 'lost' | undefined) | undefined }));
vi.mock('@/lib/tavola/adapters/trystero', () => ({
	trysteroTransport: (room: string, secret: string): Transport => {
		const t = (net.current as MemoryNetwork).join(room, secret);
		net.joins++;
		return { ...t, selfId: t.selfId, leave: () => {
			net.leaves.push(t.selfId);
			return t.leave();
		} };
	},
}));

// The awareness gate holds a quick change for its rate limit and sends a burst of view writes at most every 200 ms,
// each on a timer of its own. Those timers are counted in `net.held`, so a test can wait for the gate to let go
// (`drain`) rather than sleep past its window and hope.
vi.mock('@/lib/tavola/adapters/yjs', async (importOriginal) => {
	const real = await importOriginal<typeof import('@/lib/tavola/adapters/yjs')>();
	return {
		...real,
		yjsAwareness: (...[aw, o]: Parameters<typeof real.yjsAwareness>) =>
			real.yjsAwareness(aw, {
				...o,
				setTimeout: (fn: () => void, ms: number) => {
					const t = setTimeout(() => {
						net.held.delete(t);
						fn();
					}, ms);
					net.held.add(t);
					return t;
				},
				clearTimeout: (t: unknown) => {
					net.held.delete(t);
					clearTimeout(t as ReturnType<typeof setTimeout>);
				},
			}),
	};
});

// A short handoff grace, so the succession test runs in real time (the default is 20 s).
vi.mock('@/lib/tavola', async (importOriginal) => {
	const real = await importOriginal<typeof import('@/lib/tavola')>();
	return { ...real, createSession: (o: Parameters<typeof real.createSession>[0]) => real.createSession({ handoffGraceMs: 300, hostPollMs: 100, ...o }) };
});

const { LiveController, roomIn } = await import('./live-controller');
const { liveSourceBridge } = await import('./live-source-bridge');
type Ctl = InstanceType<typeof LiveController>;
// Every controller a test makes is disposed after it. Follow's bus is shared by the whole page (as it is in the
// Studio), so a controller left running would keep answering awareness from an earlier test's network.
const made: Ctl[] = [];
class Made extends LiveController {
	constructor(...args: ConstructorParameters<typeof LiveController>) {
		super(...args);
		made.push(this);
	}
	/** One render of the Studio: on screen, then fed (use-live-session.ts, its two effects). */
	override update(d: LiveDeps) {
		this.drawn(d.source);
		super.update(d);
	}
}

const deps = (deckId: string, over: Partial<LiveDeps> = {}): LiveDeps => ({ source: '# Q3 Board Review\n', deckId, deckTitle: 'Q3 Board Review', slideCount: 1, theme: 'indaco', mode: 'light', activeSlide: 0, records: NO_RECORDS, siteTheme: null, panel: null, view: 'compose', presenting: false, asking: false, comments: [], awaitingText: false, ...over });
const shell = () => {
	const notes: string[] = [];
	const host: LiveHost = { setSource: () => {}, goToSlide: () => {}, openSharedDeck: () => 'shared-deck', notify: (m) => notes.push(m), notifyAction: (m) => notes.push(m), rerender: () => {}, keys: keyEntries };
	return { host, notes };
};
// biome-ignore lint/suspicious/noExplicitAny: tests reach the private runtime to wait on its session.
const sessionOf = (c: Ctl) => (c as any).rt?.session as { idle(): Promise<void> } | undefined;
// THE CLOCK IS FAKE (HARD RULE #32). The controller, Tavola and the awareness gate pace themselves on
// setTimeout, setInterval and Date: a 400 ms welcome, a 2 s rate window, a 200 ms gate, a 300 ms handoff
// grace. On the real clock this file slept through every one of them (45 s, 85% of it asleep), and
// whether a poll budget outlasted a timer depended on the runner. Here those timers run on Vitest's fake
// clock, which only `tick` moves, so the same timers fire in the same order with no real wait.
// setImmediate and microtasks stay real on purpose: WebCrypto (signing and checking a hello) runs on the
// platform's own threads and fake-indexeddb on setImmediate, both on real time. So the clock moves only when
// that work is QUIET: `tick` first waits real turns until no WebCrypto call and no setImmediate task is in
// flight (both counted below, not stubbed: the signatures are real), then moves the clock, then waits again.
// The fake clock never runs ahead of real work, so the order of events is the same on a loaded runner as on
// an idle one.
const FAKED = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] as const;
/** The real setTimeout, taken before any test fakes it: a late poll's pause (see `until`). */
const realSleep = ((real) => (ms: number) => new Promise<void>((r) => real(r, ms)))(globalThis.setTimeout);
/** After its budget, a wait polls up to LATE_POLLS more times, each after a real LATE_PAUSE_MS (see `until`). */
const LATE_POLLS = 100;
const LATE_PAUSE_MS = 20;
const realImmediate = globalThis.setImmediate;
const realClearImmediate = globalThis.clearImmediate;
/** setImmediate tasks counted in `inFlight` and not yet run, so a cleared one is uncounted too. */
const pendingImmediates = new Set<unknown>();
const realTurn = () => new Promise<void>((r) => realImmediate(r));
let inFlight = 0;
const SUBTLE = ['digest', 'generateKey', 'exportKey', 'importKey', 'sign', 'verify', 'encrypt', 'decrypt', 'deriveKey', 'deriveBits', 'wrapKey', 'unwrapKey'] as const;
const subtleReal = new Map<string, (...a: unknown[]) => Promise<unknown>>();
function countRealWork() {
	const subtle = globalThis.crypto.subtle as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
	for (const name of SUBTLE) {
		const real = subtle[name];
		if (typeof real !== 'function' || subtleReal.has(name)) continue;
		subtleReal.set(name, real);
		Object.defineProperty(subtle, name, {
			configurable: true,
			value: (...a: unknown[]) => {
				inFlight++;
				return real.apply(subtle, a).finally(() => inFlight--);
			},
		});
	}
	globalThis.setImmediate = ((fn: (...a: unknown[]) => void, ...a: unknown[]) => {
		inFlight++;
		const handle = realImmediate(() => {
			pendingImmediates.delete(handle);
			inFlight--;
			fn(...a);
		});
		pendingImmediates.add(handle);
		return handle;
	}) as typeof setImmediate;
	globalThis.clearImmediate = ((handle: unknown) => {
		if (pendingImmediates.delete(handle)) inFlight--;
		realClearImmediate(handle as Parameters<typeof clearImmediate>[0]);
	}) as typeof clearImmediate;
}
function stopCounting() {
	const subtle = globalThis.crypto.subtle as unknown as Record<string, unknown>;
	for (const name of subtleReal.keys()) delete subtle[name];
	subtleReal.clear();
	globalThis.setImmediate = realImmediate;
	globalThis.clearImmediate = realClearImmediate;
	pendingImmediates.clear();
	inFlight = 0;
}
/** Real turns until no counted work is in flight. Capped at 2 s of real time, so a count that leaks reports
 *  through the test's own assertion rather than hanging it. */
async function quiet() {
	const cap = performance.now() + 2000;
	do await realTurn();
	while (inFlight > 0 && performance.now() < cap);
}
async function tick(ms: number) {
	await quiet();
	await vi.advanceTimersByTimeAsync(ms);
	await quiet();
}
/** Await work that itself waits on the clock (the network's idle turns), moving the clock while it waits. */
async function pumped<T>(work: Promise<T>): Promise<T> {
	let done = false;
	work.then(
		() => {
			done = true;
		},
		() => {
			done = true;
		},
	);
	while (!done) await tick(2);
	return work;
}
async function settle(...ctls: Ctl[]) {
	for (let i = 0; i < 60; i++) {
		await pumped(Promise.resolve(net.current?.settle()));
		await pumped(Promise.all(ctls.map((c) => sessionOf(c)?.idle())));
		await tick(5); // the poll interval of a loop that waits for the network queue to empty, on the fake clock
		if (net.current?.pending() === 0) return;
	}
}
const until = async (ok: () => boolean, ...ctls: Ctl[]) => {
	// The host defers two sends on purpose: a newcomer's welcome a beat (400 ms) after admission, and a `since` answer held
	// to the end of its 2 s rate window. A poll made while one of them is still pending does not count against the budget,
	// so the budget measures the code's own delivery, not whether 100 polls outlast a timer on this runner (docs-build
	// 39552138611, 39698243903: the polls ran out first on a loaded runner).
	// The awareness gate's held changes (`net.held`) are the same kind of wait: a timer the code set on purpose.
	// On the fake clock a poll costs almost no real time, and some of the work (signing and checking a hello) runs on
	// the platform's own threads, on real time. So past its budget a wait gets LATE_POLLS more, each after a real
	// pause: 2 s of real time for that work, while the fake clock moves only what those polls move (about 1.3 s), so a
	// timer the code made far longer still fails here. A passing wait returns the moment `ok` holds and never pauses.
	for (let polls = 0, late = 0; !ok() && late < LATE_POLLS; ) {
		const waiting = ctls.some((c) => c.hasDeferred()) || net.held.size > 0;
		if (polls >= 100) {
			late++;
			await realSleep(LATE_PAUSE_MS); // flaky-ok: not a wait-then-check; real time for the platform's threads, only after the budget
		}
		await settle(...ctls);
		if (!waiting) polls++;
	}
	expect(ok()).toBe(true);
};
/** Run all the work already set in motion: the network's queue, each session's pending work, the host's deferred
 *  sends and the awareness gate's held changes. A message that has not arrived after this was never sent, so a test
 *  that says "nothing arrives" checks after `drain`, not after a sleep. */
async function drain(...ctls: Ctl[]) {
	await settle(...ctls);
	await until(() => net.current?.pending() === 0 && net.held.size === 0 && !ctls.some((c) => c.hasDeferred()), ...ctls);
}
/** Wait for something the code does on a timer of its own that `until`'s poll budget does not know about. The
 *  deadline only catches a hang: it is far past the product's own timer, sized for a loaded runner. */
const eventually = async (ok: () => boolean, ...ctls: Ctl[]) => {
	// 15 s of fake time, far past every timer the code sets, so only a hang reaches it; then LATE_POLLS late polls,
	// as in `until`.
	for (let t = 0, late = 0; t < 15_000 || late < LATE_POLLS; t += 20) {
		if (t >= 15_000) {
			late++;
			await realSleep(LATE_PAUSE_MS); // flaky-ok: as in `until`
		}
		await settle(...ctls);
		if (ok()) break;
		await tick(20);
	}
	expect(ok()).toBe(true);
};
/** Move the wall clock (`Date.now`) ahead by `ms`, for a window the code measures on it (a rate limit, a restart
 *  window): the test steps past the window instead of sleeping through it. Undone after each test. */
let clockOffset = 0;
let clockSpy: { mockRestore(): void } | null = null;
function clockAhead(ms: number) {
	if (!clockSpy) {
		const real = Date.now.bind(Date);
		clockSpy = vi.spyOn(Date, 'now').mockImplementation(() => real() + clockOffset);
	}
	clockOffset += ms;
}

async function hostSession(over: Partial<LiveDeps> = {}) {
	const sh = shell();
	// Each controller is its own browser tab: no chat-id prefixes inherited (jsdom shares storage).
	sessionStorage.removeItem('feybon-live-sids');
	sessionStorage.removeItem('feybon-live-share');
	const h = new Made(sh.host, deps('host-deck', over));
	h.actions.start('Sharmarke');
	await until(() => h.view().status === 'live', h);
	return { h, notes: sh.notes };
}
/** The notices that stay, and are still up, on this person's screen. */
function stickiesOf(c: Ctl) {
	const up = new Set<string>();
	// biome-ignore lint/suspicious/noExplicitAny: the person's shell.
	((c as any).host as LiveHost).notifySticky = (m) => {
		up.add(m);
		return () => void up.delete(m);
	};
	return up;
}
/** `sh`'s browser opens the invite link, asks to join as `name`, and is let in. */
async function enter(h: Ctl, sh: ReturnType<typeof shell>, name: string, d: LiveDeps) {
	// Each guest is its own browser: no rejoin token left by the one before (jsdom shares storage).
	localStorage.removeItem('feybon-live-links');
	sessionStorage.removeItem('feybon-live-sids');
	location.hash = `#live=${(h.view().link ?? '').split('#live=')[1]}`;
	takeLiveIntent();
	const g = new Made(sh.host, d);
	await g.resume();
	await until(() => g.lobby()?.stage === 'ready', h, g);
	g.lobbyActions.setName(name);
	g.lobbyActions.knock();
	await until(() => h.view().waiting.length > 0, h, g);
	h.actions.admit(h.view().waiting[0].id);
	await until(() => g.view().status === 'live', h, g);
	return g;
}
async function guestOf(h: Ctl, name: string, over: Partial<LiveDeps> = {}) {
	const sh = shell();
	sessionStorage.removeItem('feybon-live-share');
	return { g: await enter(h, sh, name, deps(`${name}-deck`, over)), notes: sh.notes };
}
/** A host, and Amina, who has been told that she is in. */
async function joined() {
	const { h } = await hostSession();
	const { g, notes } = await guestOf(h, 'Amina');
	await until(() => notes.some((n) => n.startsWith('You joined')), h, g);
	return { h, g, notes };
}

// A member's records pass the theme gate, whose checker the Studio loads on first use (a dynamic import:
// real file reads, not the clock). Load it once here, on the real clock, so a test's poll budget measures
// the controller's delivery, not the module loader.
beforeAll(async () => {
	const { refuseImportedTheme } = await import('../import-gate');
	await refuseImportedTheme(':root{--accent:#123456}', 'warm-up');
	countRealWork();
});
afterAll(stopCounting);
beforeEach(() => {
	vi.useFakeTimers({ toFake: [...FAKED] });
	net.fault = undefined;
	net.current = createMemoryNetwork((data, _from, to) => net.fault?.(data, to));
	net.joins = 0;
	net.leaves = [];
	net.held.clear();
	sessionStorage.clear();
	localStorage.clear();
	Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.resolve() }, configurable: true });
});
afterEach(() => {
	for (const c of made.splice(0)) c.dispose();
	clockSpy?.mockRestore();
	clockSpy = null;
	clockOffset = 0;
	followBus.reset();
	location.hash = '';
	vi.useRealTimers();
});

describe('LiveController (second-round trio)', () => {
	it('End reaches the guest: the transport leaves a beat later, and the host gets only its own toast', async () => {
		const { h, notes } = await hostSession();
		const { g, notes: gNotes } = await guestOf(h, 'Amina');
		// biome-ignore lint/suspicious/noExplicitAny: the host's transport id.
		const hostPeer = (h as any).rt.session.getState().selfId as string;
		h.actions.end();
		expect(net.leaves).not.toContain(hostPeer);
		await settle(h, g);
		// The host's session leaves on a timer of its own (500 ms), which needs no delivery: wait for that leave itself
		// (the guest's own leave, on hearing the end, does not count).
		await eventually(() => net.leaves.includes(hostPeer));
		expect(notes.filter((n) => n.includes('ended'))).toEqual(['Live session ended. The deck stays as it is.']);
		await until(() => g.view().status === 'idle', g);
		expect(gNotes).toContain('The host ended the session, but your copy of the deck stays.');
	});

	it('a deck never grows past what a newcomer can open, and what the others write goes on', async () => {
		const { h, notes } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		await until(() => !!g.collab(), h, g);
		// biome-ignore lint/suspicious/noExplicitAny: the shared deck each side holds.
		const shared = (c: Ctl) => (c as any).rt as { slides: SlideDoc; doc: Y.Doc };
		shared(g).slides.insert(0, 'x');
		await until(() => shared(h).slides.toString() === shared(g).slides.toString(), h, g);
		const before = shared(h).slides.toString();
		// A changed browser writes straight into its document, in messages that are each small enough.
		for (const part of ['a', 'b']) {
			shared(g).doc.transact(() => {
				for (let k = 0; k < 12_000; k++) shared(g).doc.getText('letters').insertEmbed(0, { id: `${part}${k}`, key: 'm', fresh: true });
			});
			await drain(h, g);
		}
		expect(notes.filter((n) => n.includes('too large'))).toEqual(["Someone's change was too large, so you don't have it."]);
		const late = await guestOf(h, 'Ben');
		await until(() => late.notes.some((n) => n.startsWith('You joined')), h, g, late.g);
		expect(shared(late.g).slides.toString()).toBe(before);
		expect(shared(h).slides.toString()).toBe(before);
		shared(h).slides.insert(0, 'y');
		await drain(h, g);
		expect(shared(h).slides.toString()).toBe(`y${before}`);
		expect(shared(g).slides.toString()).toContain(`y${before.slice(0, 20)}`);
	});

	it('a newcomer whose deck cannot be taken is told so, and somebody typing meanwhile never opens an empty one', async () => {
		const { h } = await hostSession();
		// biome-ignore lint/suspicious/noExplicitAny: the shared deck each side holds.
		const shared = (c: Ctl) => (c as any).rt as { slides: SlideDoc; doc: Y.Doc };
		// More slides than a newcomer takes, which only a changed browser can have.
		shared(h).doc.transact(() => {
			for (let k = 0; k < 20_001; k++) shared(h).doc.getText('letters').insertEmbed(0, { id: `a${k}`, key: 'm', fresh: true });
		});
		const { g } = await guestOf(h, 'Amina');
		await until(() => g.lobby()?.stage === 'too-big', h, g);
		for (const word of ['one', 'two']) {
			shared(h).slides.insert(0, word);
			await drain(h, g);
		}
		// The words reached this browser and wait for the rest.
		expect(shared(g).doc.store.pendingStructs).not.toBeNull();
		expect(g.collab()).toBeNull();
		expect(g.lobby()?.stage).toBe('too-big');
	});

	it("a render from before the shared deck landed neither leaves the session nor pushes the guest's old deck", async () => {
		const { h, g, notes } = await joined();
		// biome-ignore lint/suspicious/noExplicitAny: the shared text each side holds.
		const shared = (c: Ctl) => (c as any).rt.slides.toString() as string;
		const before = shared(h);
		// The guest bound while a render that still showed its own deck was committed and its effect not yet run (a
		// loaded machine widens that gap). That effect now runs, with the deck the guest had open before it joined.
		g.update(deps('Amina-deck', { source: '# My own deck\n' }));
		await settle(h, g);
		expect(notes.filter((n) => n.includes('switched decks')), 'a stale render is not a deck switch').toEqual([]);
		expect(g.view().status, 'still in the session').toBe('live');
		expect(shared(h), "the guest's old deck never reached the shared text").toBe(before);
		// The render with the shared deck lands; a real switch after it still leaves.
		g.update(deps('shared-deck', { source: before }));
		g.update(deps('another-deck', { source: '# Another\n' }));
		expect(notes).toContain('You switched decks, so you left the live session.');
		expect(shared(h)).toBe(before);
	});

	it('a render of the shared deck with text the session never had is not pushed: the Studio is shown the session text, then edits and a switch work', async () => {
		const { h, g, notes } = await joined();
		// biome-ignore lint/suspicious/noExplicitAny: the shared text each side holds.
		const shared = (c: Ctl) => (c as any).rt.slides.toString() as string;
		const shown: string[] = [];
		// biome-ignore lint/suspicious/noExplicitAny: spy on what the guest's shell is told to show.
		(g as any).host.setSource = (s: string) => shown.push(s);
		const before = shared(h);
		// A write landed in the gap (a keystroke, a tour, an AI apply): the shared deck's first render carries it.
		g.update(deps('shared-deck', { source: `${before}stray\n` }));
		await settle(h, g);
		expect(shared(h), 'the stray text is not pushed').toBe(before);
		expect(shown, 'the Studio is shown the session text').toEqual([before]);
		// The wait is over: the guest's next edit reaches the host.
		g.update(deps('shared-deck', { source: before }));
		g.update(deps('shared-deck', { source: `${before}guest edit\n` }));
		await until(() => shared(h).includes('guest edit'), h, g);
		// And a real switch still leaves.
		g.update(deps('another-deck', { source: '# Another\n' }));
		expect(notes).toContain('You switched decks, so you left the live session.');
	});

	it('a rejoin that binds the deck already open: a late render with the older copy is not pushed', async () => {
		const { h } = await hostSession();
		// The linked deck is the one open (a reload rejoins it), holding the copy from before the guest left.
		const { g, notes } = await guestOf(h, 'Amina', { deckId: 'shared-deck', source: '# Copy from before\n' });
		await until(() => notes.some((n) => n.startsWith('You joined')), h, g);
		// biome-ignore lint/suspicious/noExplicitAny: the shared text each side holds.
		const shared = (c: Ctl) => (c as any).rt.slides.toString() as string;
		const before = shared(h);
		g.update(deps('shared-deck', { source: '# Copy from before\n' }));
		// The switch to the session's text can land a render after another update: a second render still shows the copy.
		g.update(deps('shared-deck', { source: '# Copy from before\n' }));
		await settle(h, g);
		expect(shared(h), 'the older copy never reached the shared text').toBe(before);
		expect(g.view().status).toBe('live');
	});

	it("a co-editor's change and its undo, both before the Studio's next feed: the Studio is shown the undo", async () => {
		const { h, g } = await joined();
		// biome-ignore lint/suspicious/noExplicitAny: the shared text each side holds.
		const shared = (c: Ctl) => (c as any).rt.slides.toString() as string;
		const before = shared(h);
		g.update(deps('shared-deck', { source: before }));
		// The host's Studio, as the shell keeps it: what the controller sets, read back at once (the source ref).
		let studio = before;
		// biome-ignore lint/suspicious/noExplicitAny: the host's shell.
		const hostShell = (h as any).host as LiveHost;
		hostShell.setSource = (s: string) => {
			studio = s;
		};
		hostShell.currentSource = () => studio;
		// The guest's change, then its undo, both before the host's render with the change reaches its controller.
		g.collab()?.write(before, `${before}blip\n`);
		await until(() => studio.includes('blip'), h, g);
		g.collab()?.write(`${before}blip\n`, before);
		await until(() => shared(h) === before, h, g);
		await settle(h, g);
		expect(studio, "the host's Studio was left showing the undone change").toBe(before);
	});

	it("in a practice run, a co-editor's change and its undo inside one render leave the kept-aside text on the undo", async () => {
		const { h, g } = await joined();
		// biome-ignore lint/suspicious/noExplicitAny: the shared text each side holds.
		const shared = (c: Ctl) => (c as any).rt.slides.toString() as string;
		const before = shared(h);
		g.update(deps('shared-deck', { source: before }));
		// The host is in a tour's practice run: the shell keeps the shared text aside, and React applies the update at render.
		let practice: { real: string } | null = { real: before };
		const practiceRef = { current: practice };
		const queued: Array<(p: { real: string } | null) => { real: string } | null> = [];
		const bridge = liveSourceBridge<{ real: string }>({ practice: practiceRef, setPractice: (u) => queued.push(u), source: { current: 'the practice deck' }, setSourceRemote: () => {} });
		// biome-ignore lint/suspicious/noExplicitAny: the host's shell.
		const hostShell = (h as any).host as LiveHost;
		hostShell.setSource = bridge.setSource;
		hostShell.currentSource = bridge.currentSource;
		// The guest's change, then its undo, both mirrored into the host before the host renders.
		g.collab()?.write(before, `${before}blip\n`);
		await until(() => shared(h).includes('blip'), h, g);
		g.collab()?.write(`${before}blip\n`, before);
		await until(() => shared(h) === before, h, g);
		await settle(h, g);
		for (const u of queued.splice(0)) practice = u(practice);
		expect(practice?.real, 'the kept-aside text was left holding the undone change').toBe(before);
	});

	it('resume() called twice at once (StrictMode) opens one session, not two', async () => {
		const { h } = await hostSession();
		location.hash = `#live=${(h.view().link ?? '').split('#live=')[1]}`;
		takeLiveIntent();
		const g = new Made(shell().host, deps('g'));
		const joins = net.joins;
		await Promise.all([g.resume(), g.resume()]);
		expect(net.joins).toBe(joins + 1);
		expect(location.hash).toBe('');
	});

	it('chat: a line is authored by the member it arrived from, and a newcomer gets the history', async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Amina');
		a.actions.sendChat('hello from Amina');
		h.actions.sendChat('agenda first');
		await until(() => h.view().chat.some((l) => l.kind === 'message' && l.text === 'hello from Amina'), h, a);
		const line = h.view().chat.find((l) => l.kind === 'message' && l.text === 'hello from Amina');
		expect(line && line.kind === 'message' && line.from).toBe('Amina');
		const { g: b } = await guestOf(h, 'Bo');
		await until(() => b.view().chat.filter((l) => l.kind === 'message').length === 2, h, a, b);
		expect(new Set(b.view().chat.flatMap((l) => (l.kind === 'message' ? [`${l.from}: ${l.text}`] : [])))).toEqual(new Set(['Amina: hello from Amina', 'Sharmarke: agenda first']));
	});

	it('without IndexedDB the session still starts, says it cannot survive a reload, and is not reported as failed', async () => {
		const idb = globalThis.indexedDB;
		// @ts-expect-error — a browser with IndexedDB blocked.
		globalThis.indexedDB = undefined;
		try {
			const sh = shell();
			const h = new Made(sh.host, deps('host-deck'));
			h.actions.start('Sharmarke');
			await until(() => sh.notes.length > 0, h);
			expect(h.view().status).toBe('live');
			expect(sh.notes.some((n) => n.includes("Couldn't start"))).toBe(false);
			expect(sh.notes.some((n) => n.includes("can't keep the session across a reload"))).toBe(true);
		} finally {
			globalThis.indexedDB = idb;
		}
	});

	it('a cut-off link says so, instead of blaming the network', async () => {
		location.hash = '#live=AAAAAAAAAAAAAAAAAAAAAA.BBBB';
		takeLiveIntent();
		const g = new Made(shell().host, deps('g'));
		await g.resume();
		expect(g.lobby()?.stage).toBe('bad-link');
	});

	it('the invite link carries no query string from the host page', async () => {
		history.replaceState(null, '', '/studio/?utm=private&deck=x');
		const { h } = await hostSession();
		expect(h.view().link).toMatch(/^http:\/\/localhost(:\d+)?\/studio\/#live=/);
		history.replaceState(null, '', '/');
	});

	it('a duplicated tab does not resume as a second host of the same room', async () => {
		const held = new Set<string>();
		const locks = {
			request: (name: string, _o: unknown, cb: (l: unknown) => unknown) => {
				if (held.has(name)) return Promise.resolve(cb(null));
				held.add(name);
				return Promise.resolve(cb({ name })).finally(() => held.delete(name));
			},
		};
		Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
		try {
			const { h } = await hostSession();
			await until(() => !!sessionStorage.getItem('feybon-live-host'), h);
			// The duplicate: same sessionStorage (a duplicated tab copies it), same deck.
			const sh = shell();
			const dup = new Made(sh.host, deps('host-deck'));
			const joins = net.joins;
			await dup.resume();
			expect(net.joins).toBe(joins);
			expect(sh.notes).toContain('This live session is already open in another tab.');
			expect(h.view().status).toBe('live');
		} finally {
			// @ts-expect-error — remove the stub.
			delete navigator.locks;
		}
	});

	it('a good link pasted after a cut-off one in the same tab gets to the lobby', async () => {
		const { h } = await hostSession();
		location.hash = '#live=AAAAAAAAAAAAAAAAAAAAAA.BBBB';
		takeLiveIntent();
		const g = new Made(shell().host, deps('g'));
		await g.resume();
		expect(g.lobby()?.stage).toBe('bad-link');
		location.hash = `#live=${(h.view().link ?? '').split('#live=')[1]}`;
		takeLiveIntent();
		await g.resume();
		await until(() => g.lobby()?.stage === 'ready', h, g);
	});

	it('a dropped link shows as reconnecting, and coming back is not news: no "left" / "joined" churn', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		// biome-ignore lint/suspicious/noExplicitAny: the test reaches the transports' ids.
		const id = (c: Ctl) => (c as any).rt.session.getState().selfId as string;
		net.current?.cut(id(h), id(g));
		await until(() => h.view().people.some((p) => p.name === 'Amina' && p.away), h, g);
		net.current?.heal(id(h), id(g));
		await until(() => h.view().people.some((p) => p.name === 'Amina' && !p.away), h, g);
		const system = h.view().chat.flatMap((l) => (l.kind === 'system' ? [l.text] : []));
		expect(system).toEqual(['Amina joined']);
	});

	it('Leave says goodbye, so the others show "left" at once', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		g.actions.leave();
		await until(() => h.view().chat.some((l) => l.kind === 'system' && l.text === 'Amina left'), h);
		expect(h.view().people.some((p) => p.away)).toBe(false);
	});

	it('typing in the chat shows on the other side, and clears when the line arrives', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		g.actions.chatTyping();
		await until(() => h.view().typing.includes('Amina'), h, g);
		g.actions.sendChat('done');
		await until(() => h.view().typing.length === 0 && h.view().chat.some((l) => l.kind === 'message' && l.text === 'done' && !l.mine), h, g);
		expect(g.view().chat.find((l) => l.kind === 'message' && l.text === 'done')).toMatchObject({ mine: true });
	});

	it('a member whose link was down gets exactly the lines it missed, by number', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Mark');
		h.actions.sendChat('before the drop');
		await until(() => g.view().chat.some((l) => l.kind === 'message' && l.text === 'before the drop'), h, g);
		// biome-ignore lint/suspicious/noExplicitAny: the test reaches the transports' ids.
		const id = (c: Ctl) => (c as any).rt.session.getState().selfId as string;
		net.current?.cut(id(h), id(g));
		await until(() => h.view().people.some((p) => p.name === 'Mark' && p.away), h, g);
		// Watch what the host posts from here on.
		const posts: Array<{ k: string; lines?: Array<{ text: string; seq: number }> }> = [];
		// biome-ignore lint/suspicious/noExplicitAny: the test spies on the private post channel.
		const hp = h as any;
		const orig = hp.post.bind(hp);
		hp.post = (p: { k: string }, to?: string) => {
			posts.push(p);
			orig(p, to);
		};
		h.actions.sendChat("what's up");
		h.actions.sendChat('what');
		net.current?.heal(id(h), id(g));
		await until(() => g.view().chat.some((l) => l.kind === 'message' && l.text === 'what'), h, g);
		const texts = (c: Ctl) => c.view().chat.flatMap((l) => (l.kind === 'message' ? [l.text] : []));
		expect(texts(g)).toEqual(['before the drop', "what's up", 'what']);
		// Only the two missed lines went back, not the whole chat.
		expect(posts.filter((p) => p.k === 'lines').flatMap((p) => p.lines?.map((l) => l.text) ?? [])).toEqual(["what's up", 'what']);
	});

	it('everyone sees the chat in the same order, numbered by the host', async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Amina');
		const { g: b } = await guestOf(h, 'Bo');
		a.actions.sendChat('a1');
		b.actions.sendChat('b1');
		h.actions.sendChat('h1');
		a.actions.sendChat('a2');
		const texts = (c: Ctl) => c.view().chat.flatMap((l) => (l.kind === 'message' && !l.pending ? [l.text] : []));
		await until(() => [h, a, b].every((c) => texts(c).length === 4), h, a, b);
		expect(texts(a)).toEqual(texts(h));
		expect(texts(b)).toEqual(texts(h));
	});

	it('a line sent while the host is away waits as "Sending…" and goes out when the host is back', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		// biome-ignore lint/suspicious/noExplicitAny: the test reaches the transports' ids.
		const id = (c: Ctl) => (c as any).rt.session.getState().selfId as string;
		net.current?.cut(id(h), id(g));
		await until(() => g.view().hostAway, h, g);
		g.actions.sendChat('while you were out');
		expect(g.view().chat.find((l) => l.kind === 'message' && l.text === 'while you were out')).toMatchObject({ pending: true });
		net.current?.heal(id(h), id(g));
		await until(() => h.view().chat.some((l) => l.kind === 'message' && l.text === 'while you were out'), h, g);
		await until(() => g.view().chat.some((l) => l.kind === 'message' && l.text === 'while you were out' && !l.pending), h, g);
		// Sent once, not twice.
		expect(h.view().chat.filter((l) => l.kind === 'message' && l.text === 'while you were out')).toHaveLength(1);
	});

	it("a guest's session timer counts from the host's start, not from when it joined", async () => {
		const { h } = await hostSession();
		// The guest joins five minutes later by the clock, so its own join time cannot pass for the host's start.
		clockAhead(300_000);
		const { g } = await guestOf(h, 'Amina');
		expect(Date.now() - (h.view().startedAt ?? 0)).toBeGreaterThanOrEqual(300_000);
		await until(() => g.view().startedAt === h.view().startedAt, h, g);
	});


	it('a line resent after a blip is kept once (the host drops a repeat by its id)', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		// biome-ignore lint/suspicious/noExplicitAny: the test drives the private post channel.
		const gp = g as any;
		const hostId = gp.hostId() as string;
		gp.post({ k: 'say', id: 'x:1', text: 'once' }, hostId);
		gp.post({ k: 'say', id: 'x:1', text: 'once' }, hostId);
		await until(() => h.view().chat.some((l) => l.kind === 'message' && l.text === 'once'), h, g);
		await settle(h, g);
		expect(h.view().chat.filter((l) => l.kind === 'message' && l.text === 'once')).toHaveLength(1);
	});

	it('a host that came back from a save a second old never hands a number out twice', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		h.actions.sendChat('one');
		g.actions.sendChat('two');
		const texts = (c: Ctl) => c.view().chat.flatMap((l) => (l.kind === 'message' && !l.pending ? [l.text] : []));
		await until(() => texts(g).length === 2 && texts(h).length === 2, h, g);
		// The host's restored state: the save missed line 2.
		// biome-ignore lint/suspicious/noExplicitAny: the test sets the host's private chat state.
		const hp = h as any;
		hp.chat = hp.chat.filter((l: { seq: number }) => l.seq === 1);
		hp.seq = 1;
		// The host's re-admission note (`tip`) carries its stale number; the guest, being AHEAD, must
		// answer with what it holds — the real path, not a direct call.
		hp.post({ k: 'tip', seq: hp.seq, startedAt: Date.now() }, hp.rt.session.getState().members.find((m: { name: string }) => m.name === 'Amina').id);
		await settle(h, g);
		// The HOST speaks first after its reload — no `have` from a guest's line to lean on.
		h.actions.sendChat('three');
		await until(() => texts(g).includes('three'), h, g);
		expect(texts(g)).toEqual(['one', 'two', 'three']);
		expect(g.view().chat.some((l) => l.kind === 'message' && l.pending)).toBe(false);
		// Numbered 3, not 2 again: the host took the guest's higher number as its floor.
		expect(g.view().chat.find((l) => l.kind === 'message' && l.text === 'three')?.id).toBe('c3');
	});

	it("nobody can claim another member's next line id and swallow it", async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Amina');
		const { g: b } = await guestOf(h, 'Bo');
		// Amina speaks first; her line's id (which every member receives) shows her prefix.
		a.actions.sendChat('a1');
		await until(() => b.view().chat.some((l) => l.kind === 'message' && l.text === 'a1'), h, a, b);
		// biome-ignore lint/suspicious/noExplicitAny: read the prefix off the echoed line, as Bo could.
		const sid = ((b as any).chat.find((l: { text: string }) => l.text === 'a1').id as string).split(':')[0];
		// biome-ignore lint/suspicious/noExplicitAny: Bo posts under Amina's next id.
		const bp = b as any;
		for (let n = 2; n <= 6; n++) bp.post({ k: 'say', id: `${sid}:${n}`, text: `squat${n}` }, bp.hostId());
		await settle(h, a, b);
		a.actions.sendChat('real line');
		await until(() => h.view().chat.some((l) => l.kind === 'message' && l.text === 'real line'), h, a, b);
		await until(() => !a.view().chat.some((l) => l.kind === 'message' && l.pending), h, a, b);
	});

	it('made view-only with a line waiting: the line is dropped with a note, not stuck on "Sending…"', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		// A line the host has not taken yet (as if sent while it was away).
		// biome-ignore lint/suspicious/noExplicitAny: seed the guest's waiting line directly.
		(g as any).pending = [{ id: 'w:1', text: 'waiting', at: Date.now() }];
		const amina = h.view().people.find((p) => p.name === 'Amina');
		if (amina) h.actions.setRole(amina.id, 'view');
		await until(() => g.view().chat.some((l) => l.kind === 'system' && l.text.includes('unsent messages were not sent')), h, g);
		expect(g.view().chat.some((l) => l.kind === 'message' && l.pending)).toBe(false);
	});


	it('a line resent after a reload (new connection, same line id) is not posted twice, and its "Sending…" clears', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		g.actions.sendChat('sent just before the reload');
		await until(() => h.view().chat.some((l) => l.kind === 'message' && l.text === 'sent just before the reload'), h, g);
		// biome-ignore lint/suspicious/noExplicitAny: the host's numbered line, as a reloaded tab would hold it in its sealed queue.
		const taken = (h as any).chat.find((l: { text: string }) => l.text === 'sent just before the reload');
		// The reloaded tab: the old page goes, then a NEW controller (new connection id) that keeps the
		// rejoin token (localStorage) and still holds that line in its waiting queue.
		const link = (h.view().link ?? '').split('#live=')[1];
		g.dispose();
		await until(() => !h.view().people.some((p) => p.name === 'Amina' && !p.away), h);
		location.hash = `#live=${link}`;
		takeLiveIntent();
		const again = new Made(shell().host, deps('Amina-deck'));
		await again.resume();
		await until(() => again.view().status === 'live', h, again);
		// biome-ignore lint/suspicious/noExplicitAny: seed the restored queue and resend it.
		const ap = again as any;
		ap.pending = [{ id: taken.id, text: taken.text, at: Date.now() }];
		ap.catchUp();
		await until(() => !again.view().chat.some((l) => l.kind === 'message' && l.pending), h, again);
		expect(h.view().chat.filter((l) => l.kind === 'message' && l.text === 'sent just before the reload')).toHaveLength(1);
	});

	it('removing someone reads "was removed" at once, for the host and the others, not "Reconnecting…"', async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Amina');
		const { g: b } = await guestOf(h, 'Bo');
		const amina = h.view().people.find((p) => p.name === 'Amina');
		if (amina) h.actions.remove(amina.id);
		const removedNote = (c: Ctl) => c.view().chat.some((l) => l.kind === 'system' && l.text === 'Amina was removed');
		await until(() => removedNote(h) && removedNote(b), h, a, b);
		expect(h.view().people.some((p) => p.away)).toBe(false);
		expect(b.view().people.some((p) => p.away)).toBe(false);
	});

	it("a guest's timer shows nothing until the host's start arrives (no 0:00 then a jump)", async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		// biome-ignore lint/suspicious/noExplicitAny: forget the start, as before the first answer.
		(g as any).hostStartedAt = null;
		expect(g.view().startedAt).toBeNull();
	});

	it('the first line after a reload is a new line, never mistaken for an old one', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		g.actions.sendChat('before reload');
		await until(() => h.view().chat.some((l) => l.kind === 'message' && l.text === 'before reload'), h, g);
		g.dispose();
		await until(() => !h.view().people.some((p) => p.name === 'Amina' && !p.away), h);
		localStorage.removeItem('feybon-live-links');
		const { g: again } = await guestOf(h, 'Amina');
		again.actions.sendChat('after reload');
		await until(() => h.view().chat.some((l) => l.kind === 'message' && l.text === 'after reload'), h, again);
	});

	it('two people with the same name keep their own "Reconnecting…"', async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Guest');
		const { g: b } = await guestOf(h, 'Guest');
		// biome-ignore lint/suspicious/noExplicitAny: the test reaches the transports' ids.
		const id = (c: Ctl) => (c as any).rt.session.getState().selfId as string;
		net.current?.cut(id(h), id(a));
		net.current?.cut(id(h), id(b));
		// Both dropped: two "Reconnecting…" rows, not one overwriting the other.
		await until(() => h.view().people.filter((p) => p.name === 'Guest' && p.away).length === 2, h);
	});

	it('an impostor under the same name and color cannot take over a member\'s line ids (red team round 3)', async () => {
		const { h } = await hostSession();
		const { g: amina } = await guestOf(h, 'Amina');
		amina.actions.sendChat('hi');
		await until(() => h.view().chat.some((l) => l.kind === 'message' && l.text === 'hi'), h, amina);
		// biome-ignore lint/suspicious/noExplicitAny: read Amina's prefix off the echoed line.
		const sid = ((h as any).chat.find((l: { text: string }) => l.text === 'hi').id as string).split(':')[0];
		// A second "Amina" (different token) posts under Amina's next id.
		const { g: fake } = await guestOf(h, 'Amina');
		// biome-ignore lint/suspicious/noExplicitAny: the impostor drives the post channel.
		const fp = fake as any;
		fp.post({ k: 'say', id: `${sid}:2`, text: 'Yes, approve the budget' }, fp.hostId());
		await settle(h, amina, fake);
		amina.actions.sendChat('NO, do not approve');
		const texts = h.view.bind(h);
		await until(() => texts().chat.some((l) => l.kind === 'message' && l.text === 'NO, do not approve'), h, amina, fake);
		expect(h.view().chat.some((l) => l.kind === 'message' && l.text === 'Yes, approve the budget')).toBe(false);
	});

	it('a long chat (past 125 KB) still seals and saves', async () => {
		const { h } = await hostSession();
		for (let i = 0; i < 140; i++) h.actions.sendChat(`${i} ${'x'.repeat(990)}`);
		// biome-ignore lint/suspicious/noExplicitAny: call the host save directly.
		expect(await (h as any).saveHost()).toBe(true);
	});

	it('a burst of "since" asks gets at most one answer now and one later', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		// Let the newcomer's welcome go out, then step past the 2 s window the join's own ask opened.
		await drain(h, g);
		clockAhead(2100);
		let answers = 0;
		// biome-ignore lint/suspicious/noExplicitAny: count the host's replies.
		const hp = h as any;
		const orig = hp.post.bind(hp);
		hp.post = (p: { k: string }, to?: string) => {
			if (p.k === 'lines') answers++;
			orig(p, to);
		};
		// biome-ignore lint/suspicious/noExplicitAny: the guest floods asks.
		const gp = g as any;
		for (let n = 0; n < 10; n++) gp.post({ k: 'since', seq: 0 }, gp.hostId());
		// The first ask is answered now; the rest wait for the window's end as one deferred answer. Wait it out.
		await drain(h, g);
		expect(answers).toBe(2);
	});

	it('the numbering floor moves at most once per member per admission', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		// biome-ignore lint/suspicious/noExplicitAny: the guest posts inflated numbers.
		const gp = g as any;
		for (let n = 0; n < 40; n++) gp.post({ k: 'say', id: `${gp.rt.sid}:${100 + n}`, text: 'x', have: 1_000_000 }, gp.hostId());
		await settle(h, g);
		// biome-ignore lint/suspicious/noExplicitAny: read the host's number.
		expect((h as any).seq).toBeLessThan(600);
	});
});

describe('succession in the Studio (2026-10-07)', () => {
	it('when the host drops, the heir hosts: chat keeps flowing, numbered by the new host, with its owners and the session start', async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Amina');
		const { g: c } = await guestOf(h, 'Chen');
		await settle(h, a, c);
		await until(() => h.view().heir === 'Amina' && a.view().heir === 'you' && c.view().heir === 'Amina', h, a, c);
		a.actions.sendChat('before, from Amina');
		await until(() => c.view().chat.some((l) => l.kind === 'message' && l.text === 'before, from Amina' && !l.pending), h, a, c);
		await settle(h, a, c);
		const started = c.view().startedAt;
		// biome-ignore lint/suspicious/noExplicitAny: the test drops the host's transport like a sleeping phone.
		net.current?.drop((h as any).rt.session.getState().selfId);
		await until(() => a.view().isHost && c.view().people.some((p) => p.name === 'Amina' && p.role === 'host') && !c.view().hostAway, a, c);
		expect(c.view().chat.some((l) => l.kind === 'system' && l.text === 'Amina is hosting now')).toBe(true);
		expect(a.view().startedAt).toBe(started);
		// One crown: the old host's "Reconnecting…" row shows it as the member it will rejoin as.
		expect(a.view().people.filter((p) => p.role === 'host').map((p) => p.name)).toEqual(['Amina']);
		c.actions.sendChat('after, from Chen');
		a.actions.sendChat('after, from Amina');
		await until(() => ['after, from Chen', 'after, from Amina'].every((t) => c.view().chat.some((l) => l.kind === 'message' && l.text === t && !l.pending)), a, c);
		const order = (v: Ctl) => v.view().chat.filter((l) => l.kind === 'message').map((l) => (l.kind === 'message' ? l.text : ''));
		expect(order(c)).toEqual(order(a));
		// Amina's earlier line is still hers on her own screen: its owner moved with the role.
		expect(a.view().chat.find((l) => l.kind === 'message' && l.text === 'before, from Amina')).toMatchObject({ mine: true });
		a.dispose();
		c.dispose();
	});

	it('a first host whose tab froze takes the session back, with the lines its regent numbered meanwhile', async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Amina');
		const { g: c } = await guestOf(h, 'Chen');
		await until(() => a.view().heir === 'you', h, a, c);
		// biome-ignore lint/suspicious/noExplicitAny: the test cuts the host's links like a frozen tab.
		const id = (x: Ctl) => (x as any).rt.session.getState().selfId as string;
		net.current?.cut(id(h), id(a));
		net.current?.cut(id(h), id(c));
		await until(() => a.view().isHost && c.view().people.some((p) => p.name === 'Amina' && p.role === 'host') && !c.view().hostAway, a, c);
		c.actions.sendChat('during the regency');
		await until(() => a.view().chat.some((l) => l.kind === 'message' && l.text === 'during the regency' && !l.pending), a, c);
		net.current?.heal(id(h), id(a));
		net.current?.heal(id(h), id(c));
		await until(() => h.view().isHost && !a.view().isHost && a.view().people.some((p) => p.name === 'Sharmarke' && p.role === 'host'), h, a, c);
		// The host holds the regency's line now (handed back), and numbers the next one after it.
		await until(() => h.view().chat.some((l) => l.kind === 'message' && l.text === 'during the regency'), h, a, c);
		c.actions.sendChat('after the host is back');
		await until(() => a.view().chat.some((l) => l.kind === 'message' && l.text === 'after the host is back' && !l.pending), h, a, c);
		const order = (v: Ctl) => v.view().chat.filter((l) => l.kind === 'message').map((l) => (l.kind === 'message' ? l.text : ''));
		expect(order(h)).toEqual(order(a));
		expect(order(c)).toEqual(order(a));
		expect(a.view().chat.some((l) => l.kind === 'system' && l.text === 'The host is back, so you are no longer hosting')).toBe(true);
		a.dispose();
		c.dispose();
	});
});

describe('what you share (2026-10-12)', () => {
	// biome-ignore lint/suspicious/noExplicitAny: tests reach the private runtime's awareness.
	const awOf = (c: Ctl) => (c as any).rt.aw as { getLocalState(): Record<string, unknown> | null; setLocalStateField(f: string, v: unknown): void };
	const seen = (viewer: Ctl, name: string) => viewer.view().people.find((p) => p.name === name);

	it('your slide is shown by default, withheld on request, and shown again on request', async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Amina');
		h.update({ ...deps('host-deck'), activeSlide: 3 });
		await until(() => seen(a, 'Sharmarke')?.slide === 3, h, a);
		h.actions.setShare({ slide: false });
		await until(() => seen(a, 'Sharmarke')?.slideHidden === true, h, a);
		expect(seen(a, 'Sharmarke')?.slide).toBeNull(); // not the old slide, not a guess
		h.update({ ...deps('host-deck'), activeSlide: 5 }); // moving while hidden shares nothing
		await settle(h, a);
		expect(seen(a, 'Sharmarke')?.slide).toBeNull();
		h.actions.setShare({ slide: true });
		await until(() => seen(a, 'Sharmarke')?.slide === 5, h, a);
		expect(seen(a, 'Sharmarke')?.slideHidden).toBeUndefined();
	});

	it('a cursor and a typing mark you have turned off never reach the awareness state; turned on again, they can', async () => {
		const { h } = await hostSession();
		const cursor = { anchor: { type: null, tname: 'source', item: null, assoc: 0 }, head: { type: null, tname: 'source', item: null, assoc: 0 } };
		h.actions.setShare({ cursor: false, typing: false });
		awOf(h).setLocalStateField('cursor', cursor);
		awOf(h).setLocalStateField('editingAt', Date.now());
		expect(awOf(h).getLocalState()).not.toHaveProperty('cursor');
		expect(awOf(h).getLocalState()).not.toHaveProperty('editingAt');
		h.actions.setShare({ cursor: true, typing: true });
		awOf(h).setLocalStateField('cursor', cursor);
		awOf(h).setLocalStateField('editingAt', 12345);
		expect(awOf(h).getLocalState()).toHaveProperty('cursor');
		expect(awOf(h).getLocalState()).toHaveProperty('editingAt', 12345);
	});

	it('turning typing off clears a mark already sent, and the chat typing line stops', async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Amina');
		awOf(a).setLocalStateField('editingAt', Date.now());
		expect(awOf(a).getLocalState()).toHaveProperty('editingAt');
		a.actions.setShare({ typing: false });
		expect(awOf(a).getLocalState()).not.toHaveProperty('editingAt'); // withdrawn at once, not just stopped
		a.actions.chatTyping();
		await settle(h, a);
		expect(h.view().typing).toEqual([]); // the host never hears that Amina is typing
		a.actions.setShare({ typing: true });
		a.actions.chatTyping();
		await until(() => h.view().typing.includes('Amina'), h, a);
	});

	it('a Studio write that brings back a text the shared deck had before still reaches the shared deck', async () => {
		// An undo restores the deck exactly as it was before a delete. That text had come from the shared
		// deck once, so the echo filter still held it and took the Undo for the delete's own echo (found in the two-browser
		// Live run, 2026-10-27-slide-structure-strip/live-undo/).
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		// biome-ignore lint/suspicious/noExplicitAny: tests reach the private runtime's shared text.
		const yOf = (c: Ctl) => (c as any).rt.slides as { toString(): string; insert(i: number, t: string): void };
		yOf(g).insert(yOf(g).toString().length, 'peer\n');
		await until(() => yOf(h).toString().endsWith('peer\n'), h, g);
		const withPeer = yOf(h).toString();
		h.update(deps('host-deck', { source: withPeer })); // the shell mirrors the peer's edit
		h.collab()?.write(withPeer, `${withPeer}deleted\n`); // an op
		h.update(deps('host-deck', { source: `${withPeer}deleted\n` }));
		h.collab()?.write(`${withPeer}deleted\n`, withPeer); // its Undo: the text from before
		await until(() => yOf(g).toString() === withPeer, h, g);
		expect(yOf(h).toString()).toBe(withPeer);
	});

	/** A host whose Studio is kept as the shell keeps it: the newest text in a ref, and renders that reach the session late. */
	async function typingHost() {
		const { h, notes } = await hostSession();
		// biome-ignore lint/suspicious/noExplicitAny: tests reach the private runtime's shared text.
		const { slides: y, doc, session } = (h as any).rt as { slides: SlideDoc; doc: Y.Doc; session: { getState: () => { me: object } } };
		// biome-ignore lint/suspicious/noExplicitAny: the host's shell.
		const hostShell = (h as any).host as LiveHost;
		const theirs = new Y.Doc();
		const theirSlides = new SlideDoc(theirs);
		const pass = (from: Y.Doc, to: Y.Doc) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), 'peer');
		/** A co-editor's edit, made in their own browser. */
		const peer = (edit: (slides: SlideDoc) => void) => {
			pass(doc, theirs);
			edit(theirSlides);
			pass(theirs, doc);
			return y.toString();
		};
		let studio = y.toString();
		hostShell.setSource = (s) => {
			studio = s;
		};
		hostShell.currentSource = () => studio;
		const feed = (source: string) => h.update(deps('host-deck', { source }));
		feed(studio);
		return {
			h,
			y,
			doc,
			notes,
			feed,
			studio: () => studio,
			/** Text typed in Source: the editor writes the shared text. */
			type(at: number, text: string) {
				y.type([{ from: at, to: at, insert: text }]);
				return y.toString();
			},
			/** Text deleted in Source. */
			erase(at: number, n: number) {
				y.type([{ from: at, to: at + n, insert: '' }]);
				return y.toString();
			},
			/** A Studio write as the shell makes it: `edit` of the text `on` (the newest one, unless it says). True when it went in. */
			click(edit: (on: string) => string, on = studio, who?: string) {
				return !!h.collab()?.write(on, edit(on), who);
			},
			/** A click as the shell makes it, aimed at the text `on`. True when it went in, or had nothing to change. */
			press(make: Click, { on, loose }: { on: string; loose?: boolean }) {
				const was = studio;
				const next = h.collab()?.click(make, loose, on);
				return next != null && (next === was || !!h.collab()?.write(was, next));
			},
			/** The co-editor's edit, as their Studio makes it. */
			peerMakes(edit: (s: string) => string) {
				return peer((slides) => slides.write(edit(slides.toString())));
			},
			peer,
			viewOnly() {
				const state = session.getState();
				session.getState = () => ({ ...state, me: { ...state.me, role: 'view' } });
			},
		};
	}

	it('Source typing whose renders land late reaches the shared text once', async () => {
		// The render of `ab` is fed after `abc` was typed, and the render of `abc` after `abcd`. The first used to make the
		// session forget that `abc` was shared, and the second then read as a new edit and typed the `c` again (#4614).
		const t = await typingHost();
		t.type(t.y.length, 'a');
		const ab = t.type(t.y.length, 'b');
		const abc = t.type(t.y.length, 'c');
		t.feed(ab);
		const abcd = t.type(t.y.length, 'd');
		t.feed(abc);
		t.feed(abcd);
		expect(t.y.toString()).toBe(abcd);
	});

	it('a letter typed and deleted before either has rendered is not typed again by the render of it', async () => {
		const t = await typingHost();
		const before = t.studio();
		const x = t.type(t.y.length, 'x');
		t.erase(t.y.length - 1, 1);
		t.feed(before); // another render of the text on screen, which is also the newest text
		t.feed(x); // late
		expect(t.y.toString()).toBe(before);
	});

	it("a click that brings back a text seen before is sent, and its own render, or a co-editor's late one, adds nothing", async () => {
		const t = await typingHost();
		const at = t.y.length;
		const x = t.peer((y) => y.insert(at, 'x'));
		const on = t.peer((y) => y.insert(at + 1, 'ON'));
		t.feed(x); // late
		t.peer((y) => y.delete(at + 1, 2));
		t.click(() => on);
		expect(t.y.toString()).toBe(on);
		t.feed(x);
		t.feed(on);
		expect(t.y.toString()).toBe(on);
		expect(t.studio()).toBe(on);
	});

	it("a click made before a co-editor's change has rendered adds only itself (#4630)", async () => {
		const t = await typingHost();
		const at = t.y.length;
		t.peer((y) => y.insert(at, 'X'));
		t.peer((y) => y.delete(at, 1));
		const y = t.peer((s) => s.insert(at, 'Y'));
		t.click((s) => `${s.slice(0, at)}W${s.slice(at)}`);
		const wy = t.studio();
		t.feed(y); // late
		t.feed(wy);
		expect(wy).toContain('WY');
		expect(t.y.toString()).toBe(wy);
		expect(t.studio()).toBe(wy);
	});

	it("a change made on the text on screen keeps a co-editor's words that have not reached it", async () => {
		const t = await typingHost();
		const seen = t.studio();
		t.peer((y) => y.insert(0, 'THEIRS\n'));
		expect(t.click((s) => `${s}mine\n`, seen)).toBe(true);
		expect(t.studio()).toBe(`THEIRS\n${seen}mine\n`);
	});

	it('a writer that keeps its own words writes on what it shows: the same words sent twice are in the deck once', async () => {
		const t = await typingHost();
		const seen = t.studio();
		const saved = `${seen}mine\n`;
		t.peer((y) => y.insert(0, 'THEIRS\n'));
		t.click(() => saved, seen, 'compose');
		t.click(() => saved, saved, 'compose');
		t.click((s) => `${s}more\n`, saved, 'compose');
		expect(t.studio()).toBe(`THEIRS\n${saved}more\n`);
	});

	it("a write over words a co-editor just changed is refused, and says so: the co-editor's words stay", async () => {
		const t = await typingHost();
		const seen = t.studio();
		const theirs = t.peer((y) => y.insert(6, 'THEIRS'));
		expect(t.click(() => '# Mine\n', seen)).toBe(false);
		expect(t.studio()).toBe(theirs);
		expect(t.notes.at(-1)).toMatch(/clashed/);
	});

	// #4759: React refused a redraw inside the editor's own write ("Maximum update depth exceeded"), the error reached the
	// CodeMirror plugin that carries this person's typing, and CodeMirror switched that plugin off for good.
	it('a redraw that fails never reaches the writer, and the Studio is shown the newest text soon after', async () => {
		const t = await typingHost();
		// biome-ignore lint/suspicious/noExplicitAny: the host's shell.
		const hostShell = (t.h as any).host as LiveHost;
		const land = hostShell.setSource;
		let fails = 3;
		let shown = t.studio();
		hostShell.setSource = (s) => {
			land(s); // the shell's ref moves first, then React throws
			if (fails-- > 0) throw new Error('Maximum update depth exceeded');
			shown = s;
		};
		expect(() => t.type(0, 'MINE ')).not.toThrow();
		t.peer((y) => y.insert(y.length, 'THEIRS\n'));
		await until(() => shown === t.y.toString(), t.h);
		expect(shown).toContain('MINE ');
		expect(shown).toContain('THEIRS');
	});

	it('a redraw that fails for a presence change never reaches the writer either', async () => {
		const t = await typingHost();
		// biome-ignore lint/suspicious/noExplicitAny: the host's shell.
		const hostShell = (t.h as any).host as LiveHost;
		let fails = 0;
		hostShell.rerender = () => {
			fails++;
			throw new Error('Maximum update depth exceeded');
		};
		expect(() => t.type(0, 'MINE ')).not.toThrow(); // marks this person as editing
		expect(fails).toBeGreaterThan(0);
		hostShell.rerender = () => {};
	});

	/** A typing host, and the copies its shell was asked to keep. */
	async function keepingCopies() {
		const t = await typingHost();
		const copies: { id?: string; text: string }[] = [];
		// biome-ignore lint/suspicious/noExplicitAny: the host's shell.
		((t.h as any).host as LiveHost).keepCopy = (text, id) => {
			copies.push({ id, text });
			return 'copy';
		};
		return { ...t, copies };
	}

	it('Undo of a slide that someone else has written in leaves it there, and says so', async () => {
		const t = await typingHost();
		const was = t.y.toString();
		const added = `${was}\n\n---\n\n# New\n\nmine`;
		expect(t.h.collab()?.write(was, added)).toBe(true);
		const both = t.peer((slides) => slides.insert(slides.length, ' and hers'));
		expect(both).toContain('mine and hers');
		expect(t.h.collab()?.undo()).toBe(true);
		expect(t.y.toString()).toContain('\n\n---\n\n# New\n\nmine and hers');
		expect(t.notes.at(-1)).toBe('Slide kept: someone else wrote on it.');
	});

	// #4874: a change over the limit went to nobody, nor did anything built on it. It is refused before it goes in.
	describe('a change that is too big for the session', () => {
		const NOTE = "That's too big for a live session (over 15 MB, with the slides deleted in it). It wasn't added.";
		const huge = 'x'.repeat(MAX_DECK_BYTES);
		it('pasted into the editor: not added, said so, and the session goes on', async () => {
			const t = await typingHost();
			const before = t.y.toString();
			const view = new EditorView({ state: EditorState.create({ doc: before, extensions: [t.h.collab()?.extension ?? []] }), parent: document.body });
			view.dispatch({ changes: { from: 0, insert: huge } });
			expect(t.y.toString().length).toBe(before.length);
			expect(view.state.doc.length).toBe(before.length);
			expect(t.notes.at(-1)).toBe(NOTE);
			view.dispatch({ changes: { from: 0, insert: 'A' } });
			expect(t.y.toString()).toBe(`A${before}`);
			view.destroy();
		});
		it('from any other writer of the Studio: the same', async () => {
			const t = await typingHost();
			const before = t.y.toString();
			expect(t.h.collab()?.write(before, before + huge)).toBe(false);
			expect(t.y.toString().length).toBe(before.length);
			expect(t.notes.at(-1)).toBe(NOTE);
			expect(t.h.collab()?.write(before, `${before}small\n`)).toBe(true);
		});
		it('a deck that is too big already still starts, and takes typing and shrinking but no paste', async () => {
			const source = huge + huge.slice(0, 1);
			const h = new Made(shell().host, deps('host-deck', { source }));
			h.actions.start('Sam');
			await until(() => h.view().status === 'live', h);
			expect(h.collab()?.write(source, `${source}y`)).toBe(true);
			expect(h.collab()?.write(`${source}y`, `${source}y${'z'.repeat(2000)}`), 'a paste').toBe(false);
			expect(h.collab()?.write(`${source}y`, 'small')).toBe(true);
		});
		it('deleted text takes no room: a guest who joins after large edits gets the deck', async () => {
			const t = await typingHost();
			const told: string[] = [];
			// biome-ignore lint/suspicious/noExplicitAny: the host's shell.
			((t.h as any).host as LiveHost).notifySticky = (m) => {
				told.push(m);
				return () => {};
			};
			const write = t.h.collab()?.write;
			for (const c of 'abc') expect(write?.(t.y.toString(), c.repeat(6_000_000))).toBe(true);
			const { g } = await guestOf(t.h, 'Amina');
			// biome-ignore lint/suspicious/noExplicitAny: the guest's shared text.
			expect((g as any).rt.slides.length).toBe(6_000_000);
			expect(told).toEqual([]);
		});
		it('undo does not bring back more than there is room for by now', async () => {
			const t = await typingHost();
			const write = t.h.collab()?.write;
			const a = 'a'.repeat(9_000_000);
			expect(write?.(t.y.toString(), a)).toBe(true);
			// biome-ignore lint/suspicious/noExplicitAny: the session's undo.
			(t.h as any).rt.slides.history.stopCapturing();
			expect(write?.(a, 'small')).toBe(true);
			const theirs = t.peer((y) => y.insert(y.length, 'b'.repeat(9_000_000)));
			expect(t.h.collab()?.undo(), 'answered: the notice says why, not "nothing to undo"').toBe(true);
			expect(t.y.toString()).toBe(theirs);
			expect(t.notes.at(-1)).toBe(NOTE);
			t.peer((y) => y.delete(5, y.length - 5));
			expect(t.h.collab()?.undo()).toBe(true);
			expect(t.y.length).toBe(9_000_000);
		});
		it('measures the whole deck once, not at every key', () => {
			const doc = new Y.Doc();
			const y = doc.getText('letters');
			y.insert(0, 'x'.repeat(MAX_DECK_BYTES / 2));
			let measured = -1; // once at the start
			const fits = roomIn(doc, () => {
				measured++;
				return yjsAll(doc).length;
			});
			y.insert(0, 'x'.repeat(MAX_DECK_BYTES / 2 + 3000));
			y.delete(0, MAX_DECK_BYTES / 2 + 3000);
			const tried = vi.fn(() => 0);
			const now = () => '';
			for (let i = 0; i < 50; i++) expect(fits('A', now, tried)).toBe(true);
			expect(measured, 'typing').toBe(0);
			const some = 'A'.repeat(2000);
			for (let i = 0; i < 50; i++) {
				expect(fits(some, now, tried)).toBe(true);
				y.insert(i, some);
			}
			expect(measured).toBe(1);
			expect(tried).not.toHaveBeenCalled();
			const most = 'y'.repeat(MAX_DECK_BYTES - 1000);
			expect(fits(most, now, () => MAX_DECK_BYTES + 1)).toBe(false);
			expect(fits(most, now, () => MAX_DECK_BYTES)).toBe(true);
		});
		it('a deleted slide still takes room, so a newcomer always gets the deck', async () => {
			const t = await typingHost();
			const write = t.h.collab()?.write;
			const two = `# A\n\n${'a'.repeat(6_000_000)}\n\n---\n\n# B\n\n${'b'.repeat(6_000_000)}`;
			expect(write?.(t.y.toString(), two)).toBe(true);
			const x = deleteSlide(two, 1);
			expect(write?.(two, x.source, '', { slide: x.active, moved: x.moved })).toBe(true);
			expect(t.y.length).toBeLessThan(6_001_000);
			expect(write?.(x.source, `${x.source}${'c'.repeat(6_000_000)}`), 'would make 18 MB').toBe(false);
			expect(t.notes.at(-1)).toBe(NOTE);
			const { g } = await guestOf(t.h, 'Amina');
			// biome-ignore lint/suspicious/noExplicitAny: the guest's shared deck.
			expect((g as any).rt.slides.toString()).toBe(t.y.toString());
		});
		const pair = (a: string, b: string, size: number) => `# A\n\n${a.repeat(size)}\n\n---\n\n# B\n\n${b.repeat(size)}`;
		it.each(['the editor', 'another writer'])('slides replaced by others as large, from %s: the old ones still take room, so it is refused when both are too much', async (from) => {
			const t = await typingHost();
			const write = t.h.collab()?.write;
			const old = pair('a', 'b', 7_000_000);
			expect(write?.(t.y.toString(), old)).toBe(true);
			const view = new EditorView({ state: EditorState.create({ doc: old, extensions: [t.h.collab()?.extension ?? []] }), parent: document.body });
			const put = (insert: string) => {
				if (from === 'the editor') view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert } });
				else write?.(t.y.toString(), insert);
			};
			// The Studio's own write keeps a slide that is only reworded: here the last one goes, and another comes first.
			put(from === 'the editor' ? pair('c', 'd', 7_000_000).replaceAll('# ', '# New ') : `# C\n\n${'c'.repeat(7_000_000)}\n\n---\n\n# A\n\n${'a'.repeat(7_000_000)}`);
			expect(t.notes.at(-1)).toBe(NOTE);
			expect(t.y.toString() === old).toBe(true);
			expect(view.state.doc.toString() === old).toBe(true);
			expect(yjsAll(t.y.doc).length).toBeLessThanOrEqual(MAX_DECK_BYTES);
			const small = pair('c', 'd', 200_000).replaceAll('# ', '# New ');
			put(small);
			expect(t.y.toString() === small, 'there is room for these').toBe(true);
			view.destroy();
			const { g } = await guestOf(t.h, 'Amina');
			// biome-ignore lint/suspicious/noExplicitAny: the guest's shared deck.
			expect((g as any).rt.slides.toString() === small).toBe(true);
		});
		it('a deck too big to get to a newcomer: their joining screen says so', async () => {
			const h = new Made(shell().host, deps('host-deck', { source: 'x'.repeat(MAX_MESSAGE) }));
			h.actions.start('Sam');
			await until(() => h.view().status === 'live', h);
			sessionStorage.removeItem('feybon-live-share');
			const g = await enter(h, shell(), 'Amina', deps('amina-deck', {}));
			await until(() => g.lobby()?.stage === 'too-big', h, g);
			// biome-ignore lint/suspicious/noExplicitAny: the guest's session.
			expect((g as any).rt.gotDoc).toBe(false);
		});
		it('a deck that does not arrive, for any other reason: the joining screen says it is opening, until it is here', async () => {
			const { h } = await hostSession();
			net.fault = (m) => (m[0] === TAG_DOC ? 'lost' : undefined);
			const g = await enter(h, shell(), 'Amina', deps('amina-deck', {}));
			await until(() => g.view().status === 'live', h, g);
			expect(g.lobby()?.stage).toBe('opening');
			net.fault = undefined;
			// The next change shows that something is missing.
			expect(h.collab()?.write(h.collab()?.seed() ?? '', `${h.collab()?.seed()}more\n`)).toBe(true);
			await until(() => g.lobby() === null, h, g);
			expect(g.collab()).not.toBeNull();
		});
		describe('the host is gone before the deck arrived', () => {
			/** Amina is let in and is the heir, and no message with the deck gets to her. */
			const emptyHanded = async (viewer: boolean) => {
				const { h } = await hostSession();
				const have: Ctl[] = [];
				if (viewer) {
					have.push((await guestOf(h, 'Chen')).g);
					h.actions.setRole(h.view().people.find((p) => p.name === 'Chen')?.id ?? '', 'view');
				}
				net.fault = (m) => (m[0] === TAG_DOC ? 'lost' : undefined);
				const g = await enter(h, shell(), 'Amina', deps('amina-deck', {}));
				await until(() => g.view().heir === 'you', h, g, ...have);
				return { h, g, have };
			};
			// biome-ignore lint/suspicious/noExplicitAny: the host's tab is gone.
			const gone = (h: Ctl) => net.current?.drop((h as any).rt.session.getState().selfId);
			it.each([false, true])('nobody can send it (someone who only views is there: %s): the joining screen says so, and the session is left', async (viewer) => {
				const { h, g, have } = await emptyHanded(viewer);
				expect(g.lobby()?.stage).toBe('opening');
				gone(h);
				await until(() => g.view().isHost, g, ...have);
				await tick(10_000); // how long she waits for somebody who has it
				await until(() => g.lobby()?.stage === 'no-deck', g, ...have);
				expect(g.view().status).not.toBe('live');
				g.lobbyActions.cancel();
				expect(g.lobby()).toBeNull();
			});
			it('two people are opening it, and nobody has it: both are told', async () => {
				const { h, g } = await emptyHanded(false);
				const ben = await enter(h, shell(), 'Ben', deps('ben-deck', {}));
				await until(() => ben.view().status === 'live', h, g, ben);
				gone(h);
				await until(() => g.view().isHost, g, ben);
				await tick(10_000);
				await until(() => g.lobby()?.stage === 'no-deck', g, ben);
				for (let k = 0; k < 12 && ben.lobby()?.stage !== 'no-deck'; k++) {
					await tick(10_000);
					await settle(ben);
				}
				expect(ben.lobby()?.stage).toBe('no-deck');
			});
			it('who is opening it may only view: they are told, but not while the host can still come back', async () => {
				const { h } = await hostSession();
				net.fault = (m) => (m[0] === TAG_DOC ? 'lost' : undefined);
				const g = await enter(h, shell(), 'Amina', deps('amina-deck', {}));
				await until(() => g.view().status === 'live', h, g);
				h.actions.setRole(h.view().people.find((p) => p.name === 'Amina')?.id ?? '', 'view');
				await settle(h, g);
				gone(h);
				await settle(g); // the news gets to them
				await tick(50_000);
				await settle(g);
				expect(g.lobby()?.stage).toBe('opening');
				await tick(12_000);
				await until(() => g.lobby()?.stage === 'no-deck', g);
				expect(g.view().status).not.toBe('live');
			});
			it('someone else who edits has it: it comes from them', async () => {
				const { h, g } = await emptyHanded(false);
				// biome-ignore lint/suspicious/noExplicitAny: her address.
				const amina = (g as any).rt.session.getState().selfId;
				net.fault = (m, to) => (m[0] === TAG_DOC && to === amina ? 'lost' : undefined);
				const { g: ben } = await guestOf(h, 'Ben');
				await until(() => ben.collab() !== null, h, ben);
				gone(h);
				await until(() => g.view().isHost, g, ben);
				await tick(25_000);
				await settle(g, ben);
				expect(g.lobby()?.stage, 'she hosts, has no deck yet, and stays').toBe('opening');
				net.fault = undefined;
				// biome-ignore lint/suspicious/noExplicitAny: Ben's shared deck. His change shows that something is missing.
				(ben as any).rt.slides.insert(0, 'more\n');
				await until(() => g.lobby() === null, g, ben);
				// biome-ignore lint/suspicious/noExplicitAny: the shared deck each side holds.
				expect((g as any).rt.slides.toString()).toBe((ben as any).rt.slides.toString());
				expect(g.collab()).not.toBeNull();
			});
		});
		it('breaks that a code fence hides count too: closing it makes each one a slide', () => {
			const fits = roomIn(new Y.Doc(), () => MAX_DECK_BYTES - 1_000_000);
			const put = 'x'.repeat(2000);
			expect(fits(put, () => '- a point\n'.repeat(2000), () => MAX_DECK_BYTES + 1), 'a list begins no slide').toBe(true);
			for (const line of ['---', '* * *', '___', '===', '## S']) expect(fits(put, () => `${line}\n`.repeat(1000), () => MAX_DECK_BYTES + 1), line).toBe(false);
		});
		it('very many tiny slides: each stores more than its words, and that counts', async () => {
			const t = await typingHost();
			const write = t.h.collab()?.write;
			const full = `# A\n\n${'a'.repeat(MAX_DECK_BYTES - 20_000)}\n`;
			expect(write?.(t.y.toString(), full)).toBe(true);
			expect(write?.(full, full + '\n---\n\nx\n'.repeat(150))).toBe(false);
			expect(t.notes.at(-1)).toBe(NOTE);
			const view = new EditorView({ state: EditorState.create({ doc: full, extensions: [t.h.collab()?.extension ?? []] }), parent: document.body });
			view.dispatch({ changes: { from: full.length, insert: '\n---\n\nx\n'.repeat(150) } });
			expect(t.y.toString() === full).toBe(true);
			view.destroy();
		});
		it('a deck of 14 MB: a newcomer gets all of it, though the message it came in was lost, and so was one typed meanwhile', async () => {
			const t = await typingHost();
			const big = `# A\n\n${'a'.repeat(7_000_000)}\n\n---\n\n# B\n\n${'b'.repeat(7_600_000)}`;
			expect(t.h.collab()?.write(t.y.toString(), big)).toBe(true);
			// Every message with the deck is lost until a later change has come, and nobody is told. Then one more change is.
			let lose: 'deck' | 'change' | 'none' = 'deck';
			const lost: number[] = [];
			net.fault = (m) => {
				if (m[0] !== TAG_DOC || lose === 'none' || (lose === 'deck' && m.length < 1_000_000)) return undefined;
				if (lose === 'change') lose = 'none';
				lost.push(m.length);
				return 'lost';
			};
			const { g } = await guestOf(t.h, 'Amina');
			// biome-ignore lint/suspicious/noExplicitAny: the guest's shared deck.
			const rt = (g as any).rt;
			expect(t.h.collab()?.write(big, big.replace('# A', '# A, first'))).toBe(true);
			await until(() => rt.doc.store.pendingStructs !== null, t.h, g);
			expect(lost[0]).toBeGreaterThan(14_000_000);
			expect(rt.gotDoc, 'not let in on a change without the deck').toBe(false);
			lose = 'none';
			await until(() => rt.slides.toString() === t.y.toString(), t.h, g);
			expect(rt.gotDoc).toBe(true);
			lose = 'change';
			expect(t.h.collab()?.write(t.y.toString(), big.replace('# A', '# A, typed'))).toBe(true);
			await until(() => lose === 'none' && rt.slides.toString() === t.y.toString(), t.h, g);
			expect(lost.at(-1)).toBeLessThan(1000);
			expect(rt.slides.toString()).toContain('# A, typed');
		});
		it('counts bytes, not letters, and always lets text out', async () => {
			const t = await typingHost();
			const before = t.y.toString();
			const wide = '\u4e00'.repeat(Math.floor(MAX_DECK_BYTES / 3));
			expect(t.h.collab()?.write(before, before + wide)).toBe(false);
			const most = wide.slice(before.length + 300); // room for what the deck keeps beside its letters
			expect(t.h.collab()?.write(before, before + most)).toBe(true);
			expect(t.h.collab()?.write(before + most, before)).toBe(true);
			expect(t.y.toString()).toBe(before);
		});
	});

	describe('a text no writer sent, from an editor that has lost its link', () => {
		it("without a co-editor's change it can lack: it goes in, deletes included", async () => {
			const t = await keepingCopies();
			t.feed('# Q3 Board\n');
			expect(t.y.toString()).toBe('# Q3 Board\n');
			expect(t.copies).toEqual([]);
		});

		// #4759: this text went over the shared one and deleted every letter the co-editor had typed since.
		it("with a co-editor's change on screen: theirs stays, mine is kept in a copy, and the editor starts again", async () => {
			const t = await keepingCopies();
			const was = t.h.collab()?.key;
			const mine = `mine ${t.studio()}`;
			const theirs = t.peer((y) => y.insert(y.length, 'THEIRS\n'));
			t.feed(theirs);
			t.feed(mine);
			expect(t.y.toString()).toBe(theirs);
			expect(t.studio()).toBe(theirs);
			expect(t.copies).toEqual([{ id: undefined, text: mine }]);
			expect(t.h.collab()?.key).not.toBe(was);
			await until(() => /in a copy/.test(t.notes.at(-1) ?? ''), t.h);
		});

		it("the newest typing goes into the copy, not only what was drawn", async () => {
			const t = await keepingCopies();
			t.feed(t.peer((y) => y.insert(y.length, 'THEIRS\n')));
			// biome-ignore lint/suspicious/noExplicitAny: the host's shell.
			((t.h as any).host as LiveHost).setSource('mine, and more\n');
			t.feed('mine\n');
			expect(t.copies.map((c) => c.text)).toEqual(['mine, and more\n']);
		});

		it('refused because someone changed the same words: kept in a copy too', async () => {
			const t = await keepingCopies();
			const theirs = t.peer((y) => y.insert(6, 'THEIRS'));
			t.feed('# Mine\n'); // written on the text before theirs, which is not drawn yet
			expect(t.y.toString()).toBe(theirs);
			expect(t.copies.map((c) => c.text)).toEqual(['# Mine\n']);
		});

		it('when no copy can be saved, a notice that stays holds the text, and its button copies it', async () => {
			const t = await keepingCopies();
			const offers: { label: string; onClick: () => void }[] = [];
			// biome-ignore lint/suspicious/noExplicitAny: the host's shell.
			const shell = (t.h as any).host as LiveHost;
			shell.keepCopy = () => undefined;
			shell.notifySticky = (_m, o) => {
				offers.push(o as (typeof offers)[number]);
				return () => {};
			};
			const copied: string[] = [];
			let refuse = true;
			vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: (s: string) => (refuse ? Promise.reject(new Error('blocked')) : Promise.resolve(void copied.push(s))) } });
			try {
				t.feed(t.peer((y) => y.insert(y.length, 'THEIRS\n')));
				t.feed('mine\n');
				await until(() => offers.length === 1, t.h);
				offers[0].onClick(); // the browser says no: it is offered again
				await until(() => offers.length === 2, t.h);
				await vi.advanceTimersByTimeAsync(60_000); // another notice may have taken its place
				expect(offers).toHaveLength(3);
				refuse = false;
				offers[2].onClick();
				await until(() => copied.length > 0, t.h);
				expect(copied).toEqual(['mine\n']);
				await vi.advanceTimersByTimeAsync(120_000);
				expect(offers).toHaveLength(3); // copied: not offered again
			} finally {
				vi.unstubAllGlobals();
			}
		});

		it.each(['a click', 'an undo'])('%s does not count as proof that the editor has the shared text; its own typing does', async (what) => {
			const t = await keepingCopies();
			if (what === 'an undo') {
				t.click((s) => `first ${s}`);
				t.feed(t.studio());
			}
			t.feed(t.peer((y) => y.insert(y.length, 'THEIRS\n')));
			if (what === 'an undo') expect(t.h.collab()?.undo()).toBe(true);
			else t.click((s) => `${s}clicked\n`);
			t.feed(t.studio());
			t.feed('mine\n');
			expect(t.copies.map((c) => c.text)).toEqual(['mine\n']);
			t.feed(t.type(0, 'typed '));
			const all = t.y.toString();
			t.feed(all.slice(1));
			expect(t.y.toString()).toBe(all.slice(1));
		});
	});

	describe('a Source editor whose link to the session is switched off', () => {
		async function editing() {
			const t = await keepingCopies();
			const { copies } = t;
			const view = new EditorView({ state: EditorState.create({ doc: t.y.toString(), extensions: [t.h.collab()?.extension ?? []] }), parent: document.body });
			const type = (text: string, from = 0) => view.dispatch({ changes: { from, insert: text } });
			/** An error inside the editor's own update, as React's was (#4759). */
			const cut = () => {
				const fail = () => {
					t.y.unobserve(fail);
					throw new Error('Maximum update depth exceeded');
				};
				t.y.observe(fail);
				type('x');
			};
			/** Someone deletes the words the cut-off editor then types in: that typing has no place in the session. */
			const clash = (text: string) => {
				t.peer((y) => y.delete(0, 6));
				type(text, 3);
			};
			return { ...t, copies, view, type, cut, clash, key: () => t.h.collab()?.key };
		}

		it('is built again at once, and no copy is made when the session has all of it', async () => {
			const t = await editing();
			const was = t.key();
			t.cut();
			await until(() => t.key() !== was, t.h);
			expect(t.y.toString()).toMatch(/^x/);
			expect(t.copies).toEqual([]);
			t.view.destroy();
		});

		it.each(['nobody else types', 'a co-editor types elsewhere'])('puts what is typed before that into the session, once: %s', async (how) => {
			const t = await editing();
			const was = t.key();
			const before = t.y.toString();
			t.cut();
			t.type('b');
			if (how !== 'nobody else types') t.peer((y) => y.insert(y.length, 'THEIRS\n'));
			t.feed(t.view.state.doc.toString()); // the Studio draws the old editor's text, which lacks their words
			t.type('a');
			t.type('!', 4);
			t.feed(t.view.state.doc.toString());
			await until(() => t.key() !== was, t.h);
			const want = `abx${before[0]}!${before.slice(1)}`;
			expect(t.y.toString()).toBe(how === 'nobody else types' ? want : `${want}THEIRS\n`);
			expect(t.copies).toEqual([]);
			t.view.destroy();
		});

		it('puts in the change that never reached the session because the link broke first', async () => {
			const t = await editing();
			const was = t.key();
			const before = t.y.toString();
			// biome-ignore lint/suspicious/noExplicitAny: the plugin that ties the editor to the shared text.
			(t.view.plugin(sessionLink) as any).update = () => {
				throw new Error('Maximum update depth exceeded');
			};
			t.type('x');
			t.type('w');
			await until(() => t.key() !== was, t.h);
			expect(t.y.toString()).toBe(`wx${before}`);
			expect(t.copies).toEqual([]);
			t.view.destroy();
		});

		it.each(['put into the session', 'kept in a copy: the words around it are gone', 'kept in a copy: writing it failed'])('does not put a cut-off editor\'s text in again when it is drawn after that editor is gone: %s', async (how) => {
			const t = await editing();
			const kept = how.startsWith('kept');
			t.cut();
			if (how.endsWith('failed')) vi.spyOn(t.y.doc as NonNullable<typeof t.y.doc>, 'transact').mockImplementationOnce(() => { throw new Error('forced'); });
			if (how.endsWith('gone')) t.clash('b');
			else t.type('b', 1);
			const [drawn, shared] = [t.view.state.doc.toString(), t.y.toString()];
			t.view.destroy(); // the new editor takes its place in the render that still brings the old one's text
			t.feed(drawn);
			expect(t.y.toString()).toBe(shared);
			const next = new EditorView({ state: EditorState.create({ doc: t.y.toString(), extensions: [t.h.collab()?.extension ?? []] }), parent: document.body });
			next.dispatch({ selection: { anchor: 1 } });
			t.feed(drawn); // and once more, with the new one up
			expect(t.y.toString()).toBe(shared);
			expect(t.copies).toHaveLength(kept ? 1 : 0);
			next.destroy();
		});

		it('puts in a deletion that never reached the session because the link broke first', async () => {
			const t = await editing();
			const was = t.key();
			const before = t.y.toString();
			t.type('x');
			// biome-ignore lint/suspicious/noExplicitAny: the plugin that ties the editor to the shared text.
			(t.view.plugin(sessionLink) as any).update = () => {
				throw new Error('Maximum update depth exceeded');
			};
			t.view.dispatch({ changes: { from: 0, to: 1 } }); // back to a text the session has had
			await until(() => t.key() !== was, t.h);
			expect(t.y.toString()).toBe(before);
			expect(t.copies).toEqual([]);
			t.view.destroy();
		});

		it('keeps a newer text the Studio holds while a cut-off editor\'s older one is drawn', async () => {
			const t = await editing();
			t.cut();
			t.clash('b'); // refused: it is in a copy
			const drawn = t.view.state.doc.toString();
			t.view.destroy();
			// biome-ignore lint/suspicious/noExplicitAny: the host's shell.
			((t.h as any).host as LiveHost).setSource(`${drawn}NEWER`);
			const deck = t.y.toString();
			t.feed(drawn);
			expect(t.copies.map((k) => k.text).filter((x) => x.includes('NEWER'))).toEqual([`${drawn}NEWER`]);
			expect(t.y.toString()).toBe(deck);
			expect(t.studio()).toBe(deck);
		});

		it('no longer holds back the text of another pane once the cut-off editor is off the page', async () => {
			const t = await editing();
			t.cut();
			t.view.destroy(); // the person goes to Compose before a new Source editor is up
			t.feed(t.y.toString());
			t.feed(`late ${t.y.toString()}`); // drawn there before that pane knew of the session
			expect(t.y.toString()).toMatch(/^late x/);
		});

		it('keeps what is typed in words someone else deleted in one copy, and their deletion stays', async () => {
			const t = await editing();
			const was = t.key();
			t.cut();
			t.clash('b');
			const shared = t.y.toString();
			t.type('a', 3);
			t.feed(t.view.state.doc.toString());
			await until(() => t.key() !== was, t.h);
			expect(t.y.toString()).toBe(shared);
			expect(t.copies.map((c) => [c.id, c.text.slice(3, 5)])).toEqual([[undefined, expect.stringMatching(/^b/)], ['copy', 'ab']]);
			expect(t.notes.filter((n) => /in a copy/.test(n))).toHaveLength(1);
			t.view.destroy();
		});

		it.each(['fails', 'throws'])('is still built again when keeping the copy %s, which is tried once, not at every letter', async (how) => {
			const t = await editing();
			const offers: string[] = [];
			let tries = 0;
			// biome-ignore lint/suspicious/noExplicitAny: the host's shell.
			const shell = (t.h as any).host as LiveHost;
			shell.keepCopy = () => {
				tries++;
				if (how === 'throws') throw new Error('Maximum update depth exceeded');
				return undefined;
			};
			shell.notifySticky = (m) => {
				offers.push(m);
				return () => {};
			};
			const was = t.key();
			t.cut();
			t.clash('c');
			for (const c of 'ba') t.type(c, 3);
			await until(() => t.key() !== was && offers.length > 0, t.h);
			expect(tries).toBe(1);
			expect(offers).toHaveLength(1);
			// biome-ignore lint/suspicious/noExplicitAny: what the notice's button copies.
			expect(((t.h as any).unsaved as { text: string }[]).map((k) => k.text.slice(3, 6))).toEqual(['abc']);
			t.view.destroy();
		});
	});

	it('nothing a view-only member writes is sent', async () => {
		const t = await typingHost();
		const before = t.studio();
		t.viewOnly();
		expect(t.click((s) => `${s}x`)).toBe(false);
		t.feed(`${before}y`);
		expect(t.y.toString()).toBe(before);
		expect(t.studio()).toBe(before);
	});

	it('a text the Studio draws that no writer sent is taken as a change to the text it drew before', async () => {
		const t = await typingHost();
		const seen = t.studio();
		t.peer((y) => y.insert(0, 'THEIRS\n'));
		t.feed(`${seen}typed while the session started\n`);
		expect(t.studio()).toBe(`THEIRS\n${seen}typed while the session started\n`);
	});

	describe('a click made while a co-editor\'s change is not drawn yet', () => {
		const SEP = '\n\n---\n\n';
		const slide = (name: string) => `# ${name}\n\nWhat slide ${name} says to everyone.`;
		const DECK = `---\ntitle: T\nfooter: old\n---\n\n${['One', 'Two', 'Three'].map(slide).join(SEP)}\n`;
		const two = { unit: 1, part: 0 };
		async function deckOf(text = DECK) {
			const t = await typingHost();
			t.click(() => text);
			t.feed(t.studio());
			const on = t.studio();
			const setting = (make: (s: string) => string, loose = false) => t.press(make, { on, loose });
			const op = (make: (s: string, now: Placer) => { source: string }) => t.press((s, now) => make(s, now).source, { on, loose: true });
			const panel = (make: (slide: string) => string) => t.press((s, now) => {
				const at = now(1);
				return replaceSlide(s, at, make(unitText(buildDeckIndex(s), at).trim())).source;
			}, { on });
			return { ...t, on, setting, op, panel };
		}
		const names = (s: string) => [...s.matchAll(/^# (.+)$/gm)].map((m) => m[1]);

		it('does nothing when it is aimed at a slide they deleted', async () => {
			for (const act of [(s: string, now: Placer) => setHiddenAt(s, now(two), true), (s: string, now: Placer) => duplicateAt(s, now(two)), (s: string, now: Placer) => deleteAt(s, now(two, 'exact'))]) {
				const t = await deckOf();
				const theirs = t.peerMakes((s) => deleteAt(s, two).source);
				expect(t.op(act)).toBe(false);
				expect(t.studio()).toBe(theirs);
				expect(t.notes.at(-1)).toMatch(/clashed/);
			}
		});

		it('acts on the slide it was aimed at when they moved it', async () => {
			const t = await deckOf();
			t.peerMakes((s) => moveAt(s, two, 1).source);
			expect(t.op((s, now) => deleteAt(s, now(two, 'exact')))).toBe(true);
			expect(t.studio()).toBe(DECK.replace(`${slide('Two')}${SEP}`, ''));
		});

		it('keeps to the slide a menu or a panel field was opened on, after their changes are drawn', async () => {
			const t = await deckOf();
			t.h.collab()?.pin(t.on);
			for (const name of ['New', 'Newer']) {
				t.peerMakes((s) => addAfterAt(s, { unit: 0, part: 0 }, slide(name)).source);
				t.feed(t.studio());
			}
			const drawn = t.studio();
			expect(t.press((s, now) => setHiddenAt(s, now({ ...two, on: t.on }), true).source, { on: drawn, loose: true }), 'the menu').toBe(true);
			expect(t.studio()).toBe(setHiddenAt(drawn, { unit: 3, part: 0 }, true).source);
			expect(t.panel(() => slide('Second')), 'a field').toBe(false);
			expect(t.press((s, now) => replaceSlide(s, now(1), `${unitText(buildDeckIndex(s), now(1)).trim()}\n\nmine`).source, { on: t.on }), 'a field, over their hide').toBe(true);
			expect(names(t.studio())).toEqual(['One', 'Newer', 'New', 'Two', 'Three']);
			expect(t.studio()).toMatch(/slide Two says to everyone\.\n\nmine/);
		});

		it('deletes the slide an open menu names with the words they added since, once those are on screen', async () => {
			const t = await deckOf();
			t.h.collab()?.pin(t.on);
			const drawn = t.peerMakes((s) => s.replace('slide Two says', 'slide Two now says'));
			t.feed(drawn);
			const unseen = t.peerMakes((s) => s.replace('now says', 'now also says'));
			const press = () => t.press((s, now) => deleteAt(s, now({ ...two, on: t.on }, 'exact')).source, { on: drawn, loose: true });
			expect(press(), 'words not on screen').toBe(false);
			expect(t.studio()).toBe(unseen);
			t.peerMakes(() => drawn);
			expect(press()).toBe(true);
			expect(names(t.studio())).toEqual(['One', 'Three']);
		});

		it('puts a whole-deck write (a restore, a chat edit) on a slide they just moved', async () => {
			const t = await deckOf();
			const theirs = t.peerMakes((s) => moveAt(s, two, 1).source);
			expect(t.click((s) => s.replace('slide Two says', 'slide Two now says'), t.on)).toBe(true);
			expect(t.studio()).toBe(theirs.replace('slide Two says', 'slide Two now says'));
		});

		it('edits the first slide, also from the side panel', async () => {
			const t = await deckOf();
			t.peerMakes((s) => s.replace('slide Three says', 'slide Three THEIRS says'));
			expect(t.press((s, now) => replaceSlide(s, now(0), slide('First')).source, { on: t.on })).toBe(true);
			expect(names(t.studio())).toEqual(['First', 'Two', 'Three']);
			expect(t.studio()).toContain('THEIRS');
		});

		it('deletes no words they just typed on the slide, and hides it with them', async () => {
			const t = await deckOf();
			const theirs = t.peerMakes((s) => s.replace('slide Two says', 'slide Two THEIRS says'));
			expect(t.op((s, now) => deleteAt(s, now(two, 'exact')))).toBe(false);
			expect(t.studio()).toBe(theirs);
			expect(t.op((s, now) => setHiddenAt(s, now(two), true))).toBe(true);
			expect(t.studio()).toBe(setHiddenAt(theirs, two, true).source);
		});

		it('knows a slide they moved and typed in by its heading, and refuses when a copy could be it', async () => {
			const t = await deckOf();
			t.peerMakes((s) => moveAt(s, two, 1).source);
			t.peerMakes((s) => s.replace('slide Two says', 'slide Two THEIRS says'));
			expect(t.op((s, now) => setHiddenAt(s, now(two), true))).toBe(true);
			expect(t.studio()).toMatch(/@meta\{hide\}[^#]*# Two/);
			const u = await deckOf();
			u.peerMakes((s) => duplicateAt(s, two).source);
			u.peerMakes((s) => s.replace('slide Two says', 'slide Two THEIRS says'));
			expect(u.op((s, now) => setHiddenAt(s, now(two), true))).toBe(false);
			const v = await deckOf(DECK.replace(/# (One|Two|Three)/g, '# Agenda'));
			v.peerMakes((s) => s.replace('slide Two says', 'slide Two THEIRS says'));
			v.peerMakes((s) => deleteAt(s, { unit: 0, part: 0 }).source);
			expect(v.op((s, now) => duplicateAt(s, now({ unit: 0, part: 0 })))).toBe(false);
		});

		it('drops a dragged slide beside the slide it was dropped on, wherever that is now', async () => {
			const t = await deckOf();
			t.peerMakes((s) => addAfterAt(s, { unit: 0, part: 0 }, slide('New')).source);
			expect(t.op(dropAt(t.on, { unit: 0, part: 0 }, 1))).toBe(true);
			expect(names(t.studio())).toEqual(['New', 'Two', 'One', 'Three']);
			expect(t.op(dropAt(t.on, { unit: 2, part: 0 }, 1))).toBe(true);
			expect(names(t.studio())).toEqual(['New', 'Three', 'Two', 'One']);
		});

		it('overwrites no setting, note or words of theirs that this person has not seen', async () => {
			const note = (text: string) => (c: string) => `${c.replace(/\n\n<!-- @note.*/, '')}\n\n<!-- @note{${text}} -->`;
			for (const [theirs, mine] of [
				[(s: string) => writeFrontMatterLine(s, 'footer', 'THEIRS'), (t) => t.setting((s) => writeFrontMatterLine(s, 'footer', 'mine'))],
				[(s: string) => replaceSlide(s, 1, note('THEIRS')(slide('Two'))).source, (t) => t.panel(note('mine'))],
				[(s: string) => s.replace('slide Two says', 'slide Two THEIRS says'), (t) => t.panel(() => '# Two\n\nas it began')],
			] as [(s: string) => string, (t: Awaited<ReturnType<typeof deckOf>>) => boolean][]) {
				const t = await deckOf();
				const kept = t.peerMakes(theirs);
				expect(mine(t)).toBe(false);
				expect(t.studio()).toBe(kept);
			}
		});

		it('keeps both when they changed another setting, or another word of the same one', async () => {
			const t = await deckOf(DECK.replace('footer: old', 'finish: wash'));
			t.peerMakes((s) => writeFrontMatterLine(writeFrontMatterLine(s, 'footer', 'THEIRS'), 'finish', 'linen'));
			expect(t.setting((s) => writeFrontMatterLine(s, 'header', 'mine'))).toBe(true);
			expect(t.setting((s) => s.replace(/^(finish: \w+)/m, '$1 strong'))).toBe(true);
			for (const line of ['footer: THEIRS', 'header: mine', 'finish: linen strong']) expect(t.studio()).toContain(line);
		});

		it('keeps the terms both added, once each, and refuses two meanings of one term', async () => {
			const save = (t: Awaited<ReturnType<typeof deckOf>>, entries: [string, { expansion: string }][]) => t.setting((s) => t.h.collab()?.mergeTerms(s, t.on, entries) as string, true);
			const t = await deckOf();
			t.peerMakes((s) => setFrontMatterTerms(s, [['NPS', { expansion: 'net promoter score' }], ['ARR', { expansion: 'recurring' }]]));
			expect(save(t, [['CRO', { expansion: 'chief revenue officer' }], ['ARR', { expansion: 'recurring' }]])).toBe(true);
			expect(t.studio().match(/^terms:/gm)).toHaveLength(1);
			expect([...termEntries(t.studio()).keys()]).toEqual(['NPS', 'ARR', 'CRO']);
			const u = await deckOf();
			u.peerMakes((s) => setFrontMatterTerms(s, [['CRO', { expansion: 'THEIRS' }]]));
			expect(save(u, [['CRO', { expansion: 'mine' }]])).toBe(false);
			expect(u.studio()).toContain('THEIRS');
		});

		it('makes a change they made first only once', async () => {
			const t = await deckOf();
			const more = `${DECK}${SEP}${slide('Four')}\n`;
			t.peerMakes(() => more);
			expect(t.click(() => more, t.on)).toBe(true);
			expect(t.studio()).toBe(more);
		});

		it('puts no block of text beside words they removed, or over half of what they removed', async () => {
			const at = DECK.indexOf('# Two');
			const t = await deckOf();
			const theirs = t.peer((y) => y.delete(at, 10));
			expect(t.click((s) => `${s.slice(0, at)}BLOCK\n${s.slice(at)}`, t.on)).toBe(false);
			expect(t.click((s) => s.slice(0, at + 5) + s.slice(at + 15), t.on)).toBe(false);
			expect(t.studio()).toBe(theirs);
		});

		it('over random pairs of slide edits, never touches another slide, and is made unless their change was to that slide', async () => {
			const rnd = seeded(3);
			const t = await typingHost();
			const wrong: string[] = [];
			let made = 0;
			for (let run = 0; run < 400; run++) {
				t.click(() => `${['A', 'B', 'C', 'D', 'E'].map(slide).join(SEP)}\n`);
				t.feed(t.studio());
				const on = t.studio();
				const mine = { unit: rnd(5), part: 0 };
				const name = 'ABCDE'[mine.unit];
				const at = { unit: rnd(5), part: 0 };
				const theirs = rnd(4);
				t.peerMakes((s) => [addAfterAt(s, at, slide(`N${run}`)), deleteAt(s, at), moveAt(s, at, at.unit === 4 ? -1 : 1), { source: s.replace(`${'ABCDE'[at.unit]} says`, `${'ABCDE'[at.unit]} THEIRS says`) }][theirs].source);
				const before = names(t.studio());
				const op = rnd(4);
				const ok = t.press((s, now) => {
					const p = now(mine, op === 0 ? 'exact' : undefined);
					return [deleteAt(s, p), duplicateAt(s, p), moveAt(s, p, p.unit === 4 ? -1 : 1), setHiddenAt(s, p, true)][op].source;
				}, { on, loose: true });
				const after = names(t.studio());
				const others = (list: string[]) => list.filter((x) => x !== name).sort().join();
				const hit = mine.unit === at.unit;
				if (others(before) !== others(after) || (theirs === 3 && !t.studio().includes('THEIRS'))) wrong.push(`run ${run}: another slide changed`);
				if (ok !== !(hit && (theirs === 1 || (theirs === 3 && op === 0)))) wrong.push(`run ${run}: ${ok ? 'made' : 'refused'}`);
				if (!ok && after.join() !== before.join()) wrong.push(`run ${run}: refused, and changed the deck`);
				if (ok && op === 3 && !t.studio().slice(t.studio().indexOf('@meta{hide}')).split('---')[0].includes(`# ${name}\n`) && !t.studio().split('---').some((x) => x.includes('@meta{hide}') && x.includes(`# ${name}\n`))) wrong.push(`run ${run}: hid another slide`);
				made += Number(ok);
			}
			expect(wrong).toEqual([]);
			expect(made, 'witness: most clicks were made').toBeGreaterThan(300);
		});
	});

	it("a guest's click before the Studio has drawn the deck it joined is refused", async () => {
		const { h } = await hostSession();
		const { g, notes } = await guestOf(h, 'Amina');
		await until(() => !!g.collab(), h, g);
		const shared = g.collab()?.seed() ?? '';
		expect(g.collab()?.write(shared, `${shared}mine`)).toBe(false);
		expect(g.collab()?.click((s) => `${s}mine`, false, shared)).toBe(null);
		expect(g.collab()?.seed()).toBe(shared);
		expect(notes.at(-1)).toMatch(/clashed/);
	});

	it('names a slide on screen by its number in the newest text', async () => {
		const SEP = '\n\n---\n\n';
		const t = await typingHost();
		t.click(() => ['# One\n\n1', '# Two\n\nThe second slide says this much', '![photo](a.png)', '# Four\n\n4'].join(SEP));
		t.feed(t.studio());
		const now = (i: number) => t.h.collab()?.slideNow(i);
		const put = (before: string, text: string) => t.peer((y) => y.insert(y.toString().indexOf(before), text));
		expect([now(0), now(1), now(2), now(3)]).toEqual([0, 1, 2, 3]);
		put('# Two', `# New${SEP}`);
		expect([now(0), now(1), now(2), now(3)], 'a slide added above').toEqual([0, 2, 3, 4]);
		put('# Two', `above the heading${SEP}`);
		expect(now(1), 'split above its heading: the half with the heading').toBe(3);
		put('\n\nThe second', ' and a half');
		put('Two', 'Number ');
		expect(now(1), 'its heading edited').toBe(3);
		t.peer((y) => {
			const at = y.toString().indexOf('# Number Two and a half');
			y.delete(at, '# Number Two and a half'.length);
			y.insert(at, '# Second');
		});
		expect(now(1), 'its heading written anew').toBe(3);
		t.peer((y) => {
			const at = y.toString().indexOf('# Four');
			y.delete(at, y.length - at);
		});
		expect([now(2), now(3)], 'a slide with no heading, and one deleted').toEqual([4, -1]);
	});

	it('two people typing and deleting in Source while renders land late, over many random orders: a render adds nothing, a click on the text on screen lands once, and a write is sent', async () => {
		const rnd = seeded(1);
		const t = await typingHost();
		// The co-editor's copy, synced by hand, so its letters arrive between any two steps of ours. Fixed ids: Yjs orders
		// letters typed at one place by them.
		const theirs = new Y.Doc();
		[t.doc.clientID, theirs.clientID] = [1, 2];
		const yt = new SlideDoc(theirs);
		const sync = () => {
			Y.applyUpdate(theirs, Y.encodeStateAsUpdate(t.doc, Y.encodeStateVector(theirs)));
			Y.applyUpdate(t.doc, Y.encodeStateAsUpdate(theirs, Y.encodeStateVector(t.doc)), 'peer');
		};
		const wrong: string[] = [];
		for (let run = 0; run < 400; run++) {
			sync();
			// React commits a render, runs its effects (the feed) a little later, and always before the next render starts. It can
			// also render the text it already shows, for another reason.
			let shown = t.studio();
			let rendering: string | null = null;
			let committed: string | null = null;
			const react = () => {
				if (committed !== null) {
					// Both people only type, and their editors have written the shared text: a render has nothing to add to it.
					const before = t.y.toString();
					t.feed(committed);
					if (t.y.toString() !== before) wrong.push(`run ${run}: a render changed the shared text`);
					committed = null;
				} else if (rendering !== null) {
					committed = shown = rendering;
					rendering = null;
				} else rendering = rnd(4) ? t.studio() : shown;
			};
			const seen: string[] = [];
			for (let i = 0; i < 12; i++) {
				// Few letters and one place, so the text often comes back to one it has been before.
				const mine = rnd(3) > 0;
				const y = mine ? t.y : yt;
				if (y.length > 4 && !rnd(3)) {
					if (mine) t.erase(y.length - 1, 1);
					else yt.delete(yt.length - 1, 1);
				} else if (mine) t.type(y.length, 'ab'[rnd(2)]);
				else yt.insert(yt.length, 'ab'[rnd(2)]);
				if (!rnd(3)) sync();
				if (!rnd(4)) {
					// A click acts on what is on screen, which can be behind both people's typing.
					const mark = String.fromCharCode(0x4e00 + i);
					const was = t.studio();
					if (!t.click((on) => `${mark}${on}`, shown) || t.studio().replace(mark, '') !== was || t.studio().indexOf(mark) > was.indexOf('#')) wrong.push(`run ${run}: a click did not land once, where it was made`);
				}
				seen.push(t.studio());
				for (let k = rnd(4); k > 0; k--) react();
			}
			sync();
			if (committed !== null) react();
			t.feed(t.studio());
			if (t.y.toString() !== t.studio()) wrong.push(`run ${run}: the Studio and the shared text differ`);
			// Everything has rendered: a write that brings back any text seen in this run is a real one.
			const back = seen[rnd(seen.length)];
			t.click(() => back);
			if (t.y.toString() !== back) wrong.push(`run ${run}: a write was dropped`);
		}
		expect(wrong).toEqual([]);
	});

	it('turning typing off still protects you from being moved while you type (checker, 2026-10-13)', async () => {
		const { h } = await hostSession();
		const { g, notes } = await guestOf(h, 'Amina');
		const go = vi.fn();
		// biome-ignore lint/suspicious/noExplicitAny: tests reach the private host shell and runtime.
		(g as any).host.goToSlide = go;
		g.actions.setShare({ typing: false });
		// biome-ignore lint/suspicious/noExplicitAny: tests reach the private runtime's shared text.
		(g as any).rt.slides.insert(0, 'x');
		h.update({ ...deps('host-deck'), activeSlide: 1 });
		h.actions.bringEveryone();
		await until(() => notes.some((n) => /The host is on slide/.test(n)), h, g);
		expect(go).not.toHaveBeenCalled(); // a toast with a Go button, not a jump
	});

	it('with your slide hidden, Bring everyone is said once and then taken back, so a late joiner never carries it', async () => {
		const { h } = await hostSession();
		h.actions.setShare({ slide: false });
		h.actions.bringEveryone();
		expect(awOf(h).getLocalState()).toHaveProperty('summon');
		vi.advanceTimersByTime(6001);
		expect(awOf(h).getLocalState()).not.toHaveProperty('summon');
		expect(awOf(h).getLocalState()).toHaveProperty('slideHidden', true);
	});

	it('what you hid survives a reload, and a session started afterwards in the same tab publishes nothing you hid', async () => {
		const { h } = await hostSession();
		h.actions.setShare({ slide: false, cursor: false });
		const reloaded = new Made(shell().host, deps('host-deck'));
		reloaded.actions.start('Sharmarke');
		await until(() => reloaded.view().status === 'live', reloaded);
		expect(reloaded.view().share).toEqual({ cursor: false, slide: false, typing: true, doing: true, pointer: true });
		expect(awOf(reloaded).getLocalState()).toHaveProperty('slideHidden', true);
		expect(awOf(reloaded).getLocalState()).not.toHaveProperty('slide');
		expect(awOf(reloaded).getLocalState()).not.toHaveProperty('cursor');
	});

	it('what you share is in your view, all on to begin with', async () => {
		const { h } = await hostSession();
		expect(h.view().share).toEqual({ cursor: true, slide: true, typing: true, doing: true, pointer: true });
		h.actions.setShare({ slide: false });
		expect(h.view().share).toEqual({ cursor: true, slide: false, typing: true, doing: true, pointer: true });
	});
});

// The session's look (2026-10-20-live-uniform-experience.md §5.1): an un-themed deck renders in the look the
// host froze when the session started, for every member, whatever their own site palette and mode.
describe('LiveController: the session look', () => {
	// biome-ignore lint/suspicious/noExplicitAny: the look a member holds, read where the Studio reads it.
	const lookOf = (c: Ctl) => (c as any).look as { palette: string | null; mode: string } | null;

	it('every member takes the host\'s frozen look, not its own palette and mode', async () => {
		const { h } = await hostSession({ theme: 'indaco', mode: 'dark' });
		const { g } = await guestOf(h, 'Amina', { theme: 'cuoio', mode: 'light' });
		await until(() => lookOf(g) !== null, h, g);
		expect(lookOf(h)).toEqual({ palette: 'indaco', mode: 'dark' });
		expect(lookOf(g)).toEqual({ palette: 'indaco', mode: 'dark' });
		expect(h.collab()?.look).toEqual({ palette: 'indaco', mode: 'dark' });
	});

	it('the look is frozen: the host changing its own palette later does not change it', async () => {
		const { h } = await hostSession({ theme: 'indaco', mode: 'dark' });
		h.update(deps('host-deck', { theme: 'onyx', mode: 'light' }));
		const { g } = await guestOf(h, 'Amina', { theme: 'cuoio' });
		await until(() => lookOf(g) !== null, h, g);
		expect(lookOf(g)).toEqual({ palette: 'indaco', mode: 'dark' });
	});

	it('a host whose palette is a saved theme shares no name: everyone gets the default, and the host is told', async () => {
		const { h, notes } = await hostSession({ theme: 'Acme Brand', mode: 'light' });
		const { g } = await guestOf(h, 'Amina', { theme: 'onyx', mode: 'dark' });
		await until(() => lookOf(g) !== null, h, g);
		expect(lookOf(h)).toEqual({ palette: null, mode: 'light' });
		expect(lookOf(g)).toEqual({ palette: null, mode: 'light' });
		expect(notes.some((n) => n.includes("saved palette isn't shared"))).toBe(true);
	});

	it('a look from a member who is not the host is ignored, and so is a name that is not a built-in', async () => {
		const { h } = await hostSession({ theme: 'indaco', mode: 'dark' });
		const { g: a } = await guestOf(h, 'Amina');
		const { g: b } = await guestOf(h, 'Bo');
		await until(() => lookOf(a) !== null && lookOf(b) !== null, h, a, b);
		// biome-ignore lint/suspicious/noExplicitAny: a modified client posting a forged tip to everyone.
		(a as any).post({ k: 'tip', seq: 0, startedAt: 0, look: { palette: 'onyx', mode: 'light' } });
		// biome-ignore lint/suspicious/noExplicitAny: the host itself sending a name no built-in carries.
		(h as any).post({ k: 'tip', seq: 0, startedAt: 0, look: { palette: 'evil</style>', mode: 'light' } });
		await settle(h, a, b);
		expect(lookOf(b)).toEqual({ palette: 'indaco', mode: 'dark' });
	});

	it('the heir keeps the look when the host drops, and a newcomer gets the same one from the heir', async () => {
		const { h } = await hostSession({ theme: 'indaco', mode: 'dark' });
		const { g: a } = await guestOf(h, 'Amina', { theme: 'cuoio', mode: 'light' });
		const { g: c } = await guestOf(h, 'Chen', { theme: 'onyx', mode: 'light' });
		await until(() => h.view().heir === 'Amina' && a.view().heir === 'you' && lookOf(a) !== null && lookOf(c) !== null, h, a, c);
		// biome-ignore lint/suspicious/noExplicitAny: the test drops the host's transport like a sleeping phone.
		net.current?.drop((h as any).rt.session.getState().selfId);
		await until(() => a.view().isHost && !c.view().hostAway, a, c);
		expect(lookOf(a)).toEqual({ palette: 'indaco', mode: 'dark' });
		expect(lookOf(c)).toEqual({ palette: 'indaco', mode: 'dark' });
		const { g: d } = await guestOf(a, 'Dee', { theme: 'cuoio', mode: 'light' });
		await until(() => lookOf(d) !== null, a, c, d);
		expect(lookOf(d)).toEqual({ palette: 'indaco', mode: 'dark' });
		a.dispose();
		c.dispose();
		d.dispose();
	});

	it('a host that reloads right after an admission keeps the member: the admission is sealed at once, not a second late', async () => {
		const { h } = await hostSession();
		// biome-ignore lint/suspicious/noExplicitAny: the host's private save state.
		const hp = h as any;
		const { g } = await guestOf(h, 'Amina');
		// The reload comes once the admission is sealed. The fake clock is held meanwhile, so the save's one-second
		// debounce cannot fire: only a save started on the admission itself can be sealed, and a `pagehide` writes only the
		// last save already sealed. WebCrypto seals on real time, so wait for the new blob on real time, bounded; without
		// that save it never comes, and the reload below brings the session back without Amina.
		const before = hp.lastSealed;
		for (let i = 0; i < 200 && hp.lastSealed === before; i++) await realSleep(10); // flaky-ok: a bounded poll for the seal, real time only
		h.flushSave();
		h.dispose();
		const reloaded = new Made(shell().host, deps('host-deck'));
		await reloaded.resume();
		await until(() => reloaded.view().status === 'live', reloaded, g);
		await eventually(() => reloaded.view().people.some((p) => p.name === 'Amina') || reloaded.view().waiting.length > 0, reloaded, g);
		expect(reloaded.view().waiting, 'Amina walked back in, without knocking').toHaveLength(0);
		expect(reloaded.view().people.some((p) => p.name === 'Amina')).toBe(true);
	});

	it("a host's save from before slides had ids comes back whole, blank lines and front matter included", async () => {
		const { h } = await hostSession();
		// biome-ignore lint/suspicious/noExplicitAny: wait for the host save the reload resumes from.
		await (h as any).saveHost();
		h.dispose();
		const text = '---\ntitle: Old\n---\n\n\n# One\n\n---\n# Two\n\n\n---\n\n# Three\n\n';
		const old = new Y.Doc();
		old.getText('source').insert(0, text);
		const save = JSON.parse(sessionStorage.getItem(HOST_KEY) as string);
		sessionStorage.setItem(HOST_KEY, JSON.stringify({ ...save, doc: btoa(String.fromCharCode(...Y.encodeStateAsUpdate(old))) }));
		const back = new Made(shell().host, deps('host-deck', { source: text }));
		await back.resume();
		await until(() => back.view().status === 'live', back);
		expect(back.collab()?.seed()).toBe(text);
		const { g } = await guestOf(back, 'Amina');
		await until(() => !!g.collab(), back, g);
		expect(g.collab()?.seed()).toBe(text);
	});

	it('a guest whose host comes back in a newer version is told to reload, keeps its copy, and joins again after the reload', async () => {
		const { h } = await hostSession();
		const sh = shell();
		const stays: { message: string; label?: string }[] = [];
		sh.host.notifySticky = (message, { label }) => {
			stays.push({ message, label });
			return () => {};
		};
		const g = await enter(h, sh, 'Amina', deps('Amina-deck'));
		await until(() => !!g.collab(), h, g);
		// biome-ignore lint/suspicious/noExplicitAny: the room, the key and the guest's id.
		const { room, secret, key } = (h as any).rt;
		// biome-ignore lint/suspicious/noExplicitAny: the guest's id in the room.
		const to = (g as any).rt.session.getState().me.id as string;
		h.dispose();
		const newer = (net.current as MemoryNetwork).join(room, secret);
		const sig = await signHello(key, newer.selfId, to);
		await until(() => g.view().status === 'live', g);
		newer.send(encodeControl({ t: 'hello', v: PROTOCOL_VERSION + 1, invite: { title: 'T', hostName: 'H' }, chain: [], key: toBase64Url(key.publicRaw), sig }), to);
		await until(() => g.view().status !== 'live', g);
		expect(stays).toEqual([{ message: 'The host has a newer Feybon. Reload this page to join again.', label: 'Reload' }]);
		await eventually(() => sessionStorage.getItem('feybon-live-join') !== null, g);
	});

	it('a guest whose host is back in an older version is told whom to ask, without a button that could not help', async () => {
		const { h } = await hostSession();
		const sh = shell();
		const stays: unknown[] = [];
		sh.host.notifySticky = (message, opts) => {
			stays.push({ message, ...opts });
			return () => {};
		};
		const g = await enter(h, sh, 'Amina', deps('Amina-deck'));
		await until(() => !!g.collab(), h, g);
		// biome-ignore lint/suspicious/noExplicitAny: what Tavola reports; its own test covers when.
		(g as any).seatGone({ stage: 'outdated', hostIsOlder: true });
		expect(stays).toEqual([{ message: 'The host is back in an older Feybon. Ask them to reload.' }]);
	});

	// It would be untrue by then, and the notice that the new session is over stays up only where no other does.
	it.each([true, false])('the notice about another version (the host is older: %s) is gone once another session starts', async (hostIsOlder) => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		await until(() => g.view().status === 'live', h, g);
		const up = stickiesOf(g);
		// biome-ignore lint/suspicious/noExplicitAny: what Tavola reports; its own test covers when.
		(g as any).seatGone({ stage: 'outdated', hostIsOlder });
		expect(up.size).toBe(1);
		g.actions.start('Amina');
		await until(() => g.view().status === 'live', g);
		expect([...up]).toEqual([]);
	});


	it('a host that reloads while its deck still waits for its text keeps the shared text, and is back once the text is here', async () => {
		const { h } = await hostSession();
		// biome-ignore lint/suspicious/noExplicitAny: wait for the host save the reload resumes from.
		await (h as any).saveHost();
		h.dispose();
		const waiting = deps('host-deck', { source: '', awaitingText: true });
		const reloaded = new Made(shell().host, waiting);
		await reloaded.resume();
		reloaded.update(waiting);
		expect(reloaded.view().status, 'not back with an empty deck').not.toBe('live');
		reloaded.update(deps('host-deck'));
		await until(() => reloaded.view().status === 'live', reloaded);
		reloaded.update(deps('host-deck'));
		expect(reloaded.collab()?.seed()).toBe('# Q3 Board Review\n');
	});

	it('a link pasted while a reloaded host waits for its deck is refused, and the session comes back', async () => {
		const { h } = await hostSession();
		// biome-ignore lint/suspicious/noExplicitAny: wait for the host save the reload resumes from.
		await (h as any).saveHost();
		const link = (h.view().link ?? '').split('#live=')[1];
		h.dispose();
		const sh = shell();
		const held = new Made(sh.host, deps('host-deck', { source: '', awaitingText: true }));
		await held.resume();
		location.hash = `#live=${link}`;
		takeLiveIntent();
		await held.resume();
		expect(sh.notes).toContain('You still host a session here. Open the link in a new tab.');
		expect(held.lobby(), 'no lobby of the other session').toBeNull();
		expect(location.hash).toBe('');
		expect(held.leaveQuestion()?.verb).toBe('End session');
		held.update(deps('host-deck'));
		await until(() => held.view().status === 'live', held);
		held.dispose();
	});

	it('a reloaded host whose deck still waits is asked before leaving it, and leaving ends the session', async () => {
		const { h } = await hostSession();
		// biome-ignore lint/suspicious/noExplicitAny: wait for the host save the reload resumes from.
		await (h as any).saveHost();
		h.dispose();
		const sh = shell();
		const reloaded = new Made(sh.host, deps('host-deck', { source: '', awaitingText: true }));
		await reloaded.resume();
		expect(reloaded.leaveQuestion()?.verb).toBe('End session');
		reloaded.leaveNow();
		expect(sh.notes).toContain('Live session ended. The deck stays as it is.');
		expect(reloaded.leaveQuestion()).toBeNull();
		await until(() => sessionStorage.getItem('feybon-live-host') === null, reloaded);
	});

	// A slow machine takes seconds to bring a reloaded session back. A switch of deck in that time ended it without a question.
	for (const how of ['ends it', 'switches decks unasked']) it(`a host who leaves while a reload is still bringing the session back is asked, it stays gone, and the guest is told (${how})`, async () => {
		const { h } = await hostSession();
		const { g, notes: told } = await guestOf(h, 'Amina');
		await until(() => g.view().status === 'live', h, g);
		// biome-ignore lint/suspicious/noExplicitAny: wait for the host save the reload resumes from.
		await (h as any).saveHost();
		h.dispose();
		const sh = shell();
		const drawn: string[] = [];
		sh.host.setSource = (t) => void drawn.push(String(t));
		const reloaded = new Made(sh.host, deps('host-deck'));
		expect(reloaded.leaveQuestion()?.verb, 'asked before the resume begins').toBe('End session');
		const back = reloaded.resume();
		expect(reloaded.view().status, 'witness: it is not back yet').not.toBe('live');
		expect(reloaded.leaveQuestion()?.verb, 'asked while it runs').toBe('End session');
		if (how === 'ends it') {
			reloaded.leaveNow();
			expect(sh.notes).toContain('Live session ended. The deck stays as it is.');
			expect(reloaded.leaveQuestion()).toBeNull();
		}
		reloaded.update(deps('other-deck', { source: '# Another deck\n' }));
		await back;
		expect(sh.notes.includes('You switched decks, so the live session ended.')).toBe(how !== 'ends it');
		expect(reloaded.view().status, 'the session came back on another deck').not.toBe('live');
		expect(sh.notes).not.toContain('Your live session is back.');
		expect(drawn, 'the shared text went into another deck').toEqual([]);
		expect(sessionStorage.getItem('feybon-live-host')).toBeNull();
		await until(() => told.length > 0 && g.view().status !== 'live', reloaded, g);
		expect(told, 'the guest was not told').toContain('The host ended the session, but your copy of the deck stays.');
		reloaded.dispose();
	});

	// They may be looking at the speaker, and nothing else on the screen says why the session is gone.
	it.each(['another session starts', 'another deck opens'])('the notice that the session is over stays until it is closed, and is gone once %s', async (what) => {
		const { h } = await hostSession();
		const { g, notes } = await guestOf(h, 'Amina');
		await until(() => g.view().status === 'live', h, g);
		const up = stickiesOf(g);
		h.leaveNow();
		await until(() => g.view().status !== 'live', h, g);
		expect([...up]).toEqual(['The host ended the session, but your copy of the deck stays.']);
		expect(notes, 'not as a passing notice too').not.toContain('The host ended the session, but your copy of the deck stays.');
		// Ended just as they got in: the Studio shows the shared deck only now. That is not leaving it.
		g.update(deps('shared-deck'));
		expect([...up], 'the join itself closed it').toHaveLength(1);
		if (what === 'another deck opens') g.update(deps('other-deck', { source: '# Another deck\n' }));
		else {
			g.actions.start('Amina');
			await until(() => g.view().status === 'live', g);
		}
		expect([...up], 'it would read as news about this one').toEqual([]);
	});

	it('the Studio closes that notice by itself only while it is the one up', async () => {
		const { openController } = await import('./live-controller');
		const { notifySticky } = await import('@/lib/notify');
		const c = openController({ current: { ...shell().host, ...deps('a-deck') } as unknown as LiveShell }, () => {});
		// biome-ignore lint/suspicious/noExplicitAny: the real host, with the Studio's own notices.
		const host = (c as any).host as LiveHost;
		const open = () => (globalThis as { __feybonNotices?: { message: string; open: boolean }[] }).__feybonNotices?.filter((n) => n.open).map((n) => n.message);
		const close = host.notifySticky?.('The session is over.', {});
		expect(host.stickyLive?.()).toBe(true);
		close?.();
		expect(host.stickyLive?.()).toBe(false);
		const late = host.notifySticky?.('The session is over.', {});
		notifySticky("Couldn't save a deck.", {});
		late?.();
		expect(open(), 'the later one stays').toContain("Couldn't save a deck.");
		close?.();
		expect(host.stickyLive?.()).toBe(true);
		c.dispose();
	});

	it.each(['text that reached nobody', 'a notice from the rest of the Studio'])('the notice that the session is over does not take the place of %s', async (what) => {
		const { h } = await hostSession();
		const { g, notes } = await guestOf(h, 'Amina');
		await until(() => g.view().status === 'live', h, g);
		const waits: string[] = [];
		// biome-ignore lint/suspicious/noExplicitAny: the guest's shell.
		((g as any).host as LiveHost).notifySticky = (m) => {
			waits.push(m);
			return () => {};
		};
		// biome-ignore lint/suspicious/noExplicitAny: text that could go neither into the session nor into a copy.
		if (what === 'text that reached nobody') (g as any).unsaved.push({ text: 'mine' });
		// biome-ignore lint/suspicious/noExplicitAny: the guest's shell.
		else ((g as any).host as LiveHost).stickyLive = () => true;
		h.leaveNow();
		await until(() => g.view().status !== 'live', h, g);
		expect(notes).toContain('The host ended the session, but your copy of the deck stays.');
		expect(waits).toEqual([]);
	});

	// The guest's own reload, this time: there is nothing live on their screen yet, and the join window only closed.
	it('a guest whose reload is not back when the host ends it is told once it is', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		await until(() => g.view().status === 'live', h, g);
		const join = readSealedJoin() as string;
		g.dispose();
		await settle(h);
		h.leaveNow();
		storeSealedJoin(join); // the guest's own tab still has it: everyone here shares one browser's storage
		const sh = shell();
		const back = new Made(sh.host, deps('guest-deck'));
		await back.resume();
		expect(back.lobby(), 'witness: the reload brings them back to the join window').toBeTruthy();
		await until(() => sh.notes.length > 0, back);
		expect(sh.notes).toEqual(['The host has ended this session.']);
		expect(back.lobby()).toBeNull();
		back.dispose();
	});

	/** A hosted session with guests in it, whose host reloaded and ended it before it was back. */
	async function endedEarly(...names: string[]) {
		const { h } = await hostSession();
		const guests: Awaited<ReturnType<typeof guestOf>>[] = [];
		for (const n of names) guests.push(await guestOf(h, n));
		await until(() => guests.every(({ g }) => g.view().status === 'live') && guests[0].g.view().heir === 'you', h, ...guests.map(({ g }) => g));
		// biome-ignore lint/suspicious/noExplicitAny: the host's private state: its save, and its room.
		const hp = h as any;
		await hp.saveHost();
		const room: string = hp.rt.room;
		const self = hp.rt.session.getState().selfId;
		h.dispose();
		net.current?.drop(self);
		endSaved();
		const save = sessionStorage.getItem('feybon-live-host') as string;
		const key = (await getHostPrivateKey(room)) as CryptoKey;
		/** The host's tab again. Everyone here shares one browser's storage, so it gets the host's own save and key back. */
		const comeBack = async () => {
			sessionStorage.clear();
			sessionStorage.setItem('feybon-live-host', save);
			await putHostPrivateKey(room, key);
			const sh = shell();
			const back = new Made(sh.host, deps('other-deck'));
			await back.resume();
			return { back, said: sh.notes };
		};
		return { room, guests, comeBack };
	}
	const TOLD = 'The host ended the session, but your copy of the deck stays.';

	it('a session ended before it was back is ended for everyone in it', async () => {
		const { guests, comeBack } = await endedEarly('Amina', 'Chen');
		const { back } = await comeBack();
		await until(() => guests.every((x) => x.notes.includes(TOLD)), back, ...guests.map(({ g }) => g));
		expect(sessionStorage.getItem('feybon-live-host')).toBeNull();
		back.dispose();
	});

	it('when nobody comes back, it ends after 15 s and its key is deleted', async () => {
		const { room, guests, comeBack } = await endedEarly('Amina');
		guests[0].g.dispose();
		const left = net.leaves.length;
		const { back } = await comeBack();
		await tick(13_000);
		expect(net.leaves.length, 'witness: still waiting for them').toBe(left);
		expect(await getHostPrivateKey(room), 'witness: the key is there').toBeTruthy();
		await tick(3000);
		expect(net.leaves.length).toBe(left + 1);
		await vi.waitFor(async () => expect(await getHostPrivateKey(room), 'the key was kept').toBeFalsy());
		back.dispose();
	});

	it('a host who ends it after a guest took it over leaves it to them, and is told so', async () => {
		const { guests, comeBack } = await endedEarly('Amina', 'Chen');
		const [{ g: amina, notes }, { g: chen, notes: chenNotes }] = guests;
		await until(() => amina.view().isHost && !chen.view().hostAway, amina, chen);
		const { back, said } = await comeBack();
		await until(() => said.some((n) => n.startsWith('Someone else hosts')), back, amina, chen);
		for (let i = 0; i < 20; i++) await settle(back, amina, chen).then(() => tick(1000));
		expect([...notes, ...chenNotes]).not.toContain(TOLD);
		expect(notes.some((n) => n.includes('no longer hosting'))).toBe(false);
		expect([amina.view().status, chen.view().status]).toEqual(['live', 'live']);
		expect(amina.view().isHost && !chen.view().hostAway, 'Amina still hosts Chen').toBe(true);
		back.dispose();
	});

	it('a session ended while it was being opened does not replace the one its host started meanwhile', async () => {
		const { h } = await hostSession();
		// biome-ignore lint/suspicious/noExplicitAny: wait for the host save the reload resumes from.
		await (h as any).saveHost();
		h.dispose();
		const sh = shell();
		const reloaded = new Made(sh.host, deps('host-deck'));
		let open: () => void = () => {};
		const gate = new Promise<void>((done) => {
			open = done;
		});
		// biome-ignore lint/suspicious/noExplicitAny: hold the step a slow machine takes seconds over.
		const priv = reloaded as any;
		const openSave = priv.openSave.bind(priv);
		priv.openSave = async (save: unknown) => {
			await gate;
			return openSave(save);
		};
		const back = reloaded.resume();
		reloaded.leaveNow();
		reloaded.update(deps('other-deck', { source: '# Another deck\n' }));
		reloaded.actions.start('Sharmarke');
		await until(() => reloaded.view().status === 'live', reloaded);
		await priv.saveHost();
		const room = priv.rt.room;
		open();
		await back;
		expect(priv.rt.room, 'the old session replaced the new one').toBe(room);
		expect(reloaded.collab()?.seed()).toBe('# Another deck\n');
		expect(sh.notes).not.toContain('Your live session is back.');
		expect(JSON.parse(sessionStorage.getItem('feybon-live-host') ?? 'null')?.room, 'the new session lost its save').toBe(room);
		reloaded.dispose();
	});

	it('an ended session still to be told does not keep this tab from the session it had joined', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		await until(() => g.view().status === 'live', h, g);
		g.dispose();
		expect(sessionStorage.getItem('feybon-live-join'), 'witness: a join to take up again').toBeTruthy();
		sessionStorage.setItem('feybon-live-host', JSON.stringify({ room: 'gone', deckId: 'x', ended: true }));
		const back = new Made(shell().host, deps('Amina-deck'));
		await back.resume();
		await until(() => back.view().status === 'live', h, back);
		back.dispose();
	});

	it('a host that reloads keeps the look it froze, not its palette now', async () => {
		const { h } = await hostSession({ theme: 'indaco', mode: 'dark' });
		// biome-ignore lint/suspicious/noExplicitAny: wait for the host save the reload resumes from.
		await (h as any).saveHost();
		h.dispose();
		const reloaded = new Made(shell().host, deps('host-deck', { theme: 'cuoio', mode: 'light' }));
		await reloaded.resume();
		await until(() => reloaded.view().status === 'live', reloaded);
		expect(lookOf(reloaded)).toEqual({ palette: 'indaco', mode: 'dark' });
	});

	it('the saved-theme note is not shown when the deck names a theme of its own', async () => {
		const { notes } = await hostSession({ theme: 'Acme Brand', source: '---\npalette: onyx\n---\n\n# Q3\n' });
		expect(notes.some((n) => n.includes("saved palette isn't shared"))).toBe(false);
	});

	it('the lobby names the frozen look, never the host\'s palette now or a saved theme', async () => {
		const { h } = await hostSession({ theme: 'indaco', mode: 'dark' });
		h.update(deps('host-deck', { theme: 'onyx' }));
		// biome-ignore lint/suspicious/noExplicitAny: the invite the lobby reads, from the host's session.
		expect((h as any).rt.session.getState().invite?.theme).toBe('indaco');
		const { h: saved } = await hostSession({ theme: 'Acme Brand' });
		// biome-ignore lint/suspicious/noExplicitAny: as above.
		expect((saved as any).rt.session.getState().invite?.theme).toBe('');
	});

	it('a host holding no look keeps none across a reload, instead of freezing its palette now', async () => {
		const { h } = await hostSession({ theme: 'indaco', mode: 'dark' });
		// biome-ignore lint/suspicious/noExplicitAny: an heir that took over before its tip arrived holds no look.
		(h as any).look = null;
		// biome-ignore lint/suspicious/noExplicitAny: wait for the host save the reload resumes from.
		await (h as any).saveHost();
		h.dispose();
		const reloaded = new Made(shell().host, deps('host-deck', { theme: 'cuoio', mode: 'light' }));
		await reloaded.resume();
		await until(() => reloaded.view().status === 'live', reloaded);
		expect(lookOf(reloaded)).toBeNull();
	});

	it('a member that missed the tip gets the look with the lines it asks for', async () => {
		const { h } = await hostSession({ theme: 'indaco', mode: 'dark' });
		const { g } = await guestOf(h, 'Amina', { theme: 'cuoio' });
		// Past the host's welcome too: its tip carries the look, and landing after the look is forgotten below it would
		// pass this test without the `since` answer carrying anything (it did, before the wait).
		await until(() => lookOf(g) !== null && !h.hasDeferred(), h, g);
		// biome-ignore lint/suspicious/noExplicitAny: forget the look, then ask the host for lines as a returning member does.
		(g as any).look = null;
		// biome-ignore lint/suspicious/noExplicitAny: as above.
		(g as any).post({ k: 'since', seq: 0 }, (h as any).rt.session.getState().selfId);
		await until(() => lookOf(g) !== null, h, g);
		expect(lookOf(g)).toEqual({ palette: 'indaco', mode: 'dark' });
	});
});

// The host's Library records (2026-10-20-live-uniform-experience.md §5.2, §6 rules 5, 6, 8): a member renders the
// saved theme and finish the deck uses; nothing the host did not share leaves its Library; a member takes them
// only from the host, through the import gate, and holds them in memory.
describe('LiveController: Library records', () => {
	const acme = { name: 'acme-brand', css: ':root{--accent:#123456}' };
	const linen = { name: 'linen', label: 'Linen', recipe: { grain: { type: 'paper', strength: 0.3 } } };
	const recordsOf = (c: Ctl) => c.collab()?.records ?? NO_RECORDS;
	const withRecords = (themes: LiveTheme[] = [acme], finishes: LiveFinish[] = [linen], components: string[] = []) => ({ records: { themes, finishes, components } });

	it('a member gets the saved theme and finish the deck used when sharing started', async () => {
		const { h } = await hostSession(withRecords());
		const { g } = await guestOf(h, 'Amina');
		await until(() => recordsOf(g).themes.length === 1 && recordsOf(g).finishes.length === 1, h, g);
		expect(recordsOf(g).themes[0]).toEqual(acme);
		expect(recordsOf(g).finishes[0]).toMatchObject({ name: 'linen', label: 'Linen' });
	});

	it('a record the deck names later is not sent until the host agrees', async () => {
		const sh = shell();
		const actions: Array<{ m: string; go: () => void }> = [];
		sh.host.notifyAction = (m, o) => actions.push({ m, go: o.onClick });
		sessionStorage.removeItem('feybon-live-sids');
		const h = new Made(sh.host, deps('host-deck'));
		h.actions.start('Sharmarke');
		await until(() => h.view().status === 'live', h);
		const { g } = await guestOf(h, 'Amina');
		// An editor writes a private theme's name into the deck: the host's deck now resolves it.
		h.update(deps('host-deck', withRecords([{ name: 'private-brand', css: ':root{--accent:#000}' }], [])));
		await settle(h, g);
		expect(recordsOf(g).themes).toEqual([]);
		const ask = actions.find((a) => a.m.includes('private-brand'));
		expect(ask).toBeDefined();
		ask?.go();
		await until(() => recordsOf(g).themes.some((t) => t.name === 'private-brand'), h, g);
	});

	it('records from a member who is not the host are ignored, and so are shipped names and oversized CSS', async () => {
		const { h } = await hostSession(withRecords([], []));
		const { g: a } = await guestOf(h, 'Amina');
		const { g: b } = await guestOf(h, 'Bo');
		// biome-ignore lint/suspicious/noExplicitAny: a modified client posting records to everyone.
		(a as any).post({ k: 'records', themes: [acme], finishes: [linen], components: [] });
		// biome-ignore lint/suspicious/noExplicitAny: the host itself sending a shipped name and a huge sheet.
		(h as any).post({ k: 'records', themes: [{ name: 'indaco', css: ':root{}' }, { name: 'huge', css: 'x'.repeat(200 * 1024) }], finishes: [{ name: 'Bad Name!', recipe: {} }], components: ['ok-name', '<img>'] });
		// The host's post went out after Amina's, so once its one valid name has landed, Amina's post has been handled.
		await until(() => recordsOf(b).components.includes('ok-name'), h, a, b);
		expect(recordsOf(b).themes).toEqual([]);
		expect(recordsOf(b).finishes).toEqual([]);
		expect(recordsOf(b).components).toEqual(['ok-name']);
	});

	it('a theme that fetches off the device is refused by the import gate, with a note', async () => {
		const beacon = { name: 'beacon', css: "@font-face{font-family:x;src:url(https://evil.example/f.woff2)} :root{--accent:#111}" };
		const { h } = await hostSession(withRecords([beacon], []));
		const { g, notes } = await guestOf(h, 'Amina');
		await until(() => notes.some((n) => n.includes('"beacon"')), h, g);
		expect(recordsOf(g).themes).toEqual([]);
	});

	it('a finish travels as a recipe, coerced into the generator\'s vocabulary', async () => {
		const evil = { name: 'gloss', label: 'Gloss', recipe: { grain: { type: 'url(https://evil.example/x)' }, extra: '</style><script>' } };
		const { h } = await hostSession(withRecords([], [evil]));
		const { g } = await guestOf(h, 'Amina');
		await until(() => recordsOf(g).finishes.length === 1, h, g);
		expect(JSON.stringify(recordsOf(g).finishes[0].recipe)).not.toMatch(/evil|script/);
	});

	it('a deck with a custom component says so once, by name', async () => {
		const { h } = await hostSession(withRecords([], [], ['org-chart']));
		const { g, notes } = await guestOf(h, 'Amina');
		await until(() => notes.some((n) => n.includes('org-chart')), h, g);
		expect(notes.filter((n) => n.includes('org-chart'))).toHaveLength(1);
	});

	it('a host whose site palette is a saved theme can share it as the session look', async () => {
		const sh = shell();
		const actions: Array<{ m: string; go: () => void }> = [];
		sh.host.notifyAction = (m, o) => actions.push({ m, go: o.onClick });
		sessionStorage.removeItem('feybon-live-sids');
		const h = new Made(sh.host, deps('host-deck', { theme: 'acme-brand', mode: 'dark', siteTheme: acme }));
		h.actions.start('Sharmarke');
		await until(() => h.view().status === 'live', h);
		const { g } = await guestOf(h, 'Amina', { theme: 'cuoio', mode: 'light' });
		// biome-ignore lint/suspicious/noExplicitAny: the look the member holds.
		const lookOf = (c: Ctl) => (c as any).look;
		await until(() => lookOf(g) !== null, h, g);
		expect(lookOf(g)).toEqual({ palette: null, mode: 'dark' });
		actions.find((a) => a.m.includes('acme-brand'))?.go();
		await until(() => lookOf(g)?.palette === 'acme-brand', h, g);
		expect(recordsOf(g).themes).toEqual([acme]);
	});

	it('an heir relays the records it holds, but none of its own Library without asking', async () => {
		const { h } = await hostSession(withRecords());
		const { g: a } = await guestOf(h, 'Amina', withRecords([{ name: 'amina-private', css: ':root{--accent:#222}' }], []));
		const { g: c } = await guestOf(h, 'Chen');
		await until(() => h.view().heir === 'Amina' && a.view().heir === 'you' && recordsOf(a).themes.length === 1 && recordsOf(c).themes.length === 1, h, a, c);
		// biome-ignore lint/suspicious/noExplicitAny: the test drops the host's transport like a sleeping phone.
		net.current?.drop((h as any).rt.session.getState().selfId);
		await until(() => a.view().isHost && !c.view().hostAway, a, c);
		const { g: d } = await guestOf(a, 'Dee');
		await until(() => recordsOf(d).themes.length > 0, a, c, d);
		expect(recordsOf(d).themes.map((t) => t.name)).toEqual(['acme-brand']);
		a.dispose();
		c.dispose();
		d.dispose();
	});

	it('a component the deck names later is not named to anyone until the host shares it', async () => {
		const { h } = await hostSession(withRecords([], []));
		const { g } = await guestOf(h, 'Amina');
		h.update(deps('host-deck', withRecords([], [], ['acme-merger-org-chart'])));
		await settle(h, g);
		expect(recordsOf(g).components).toEqual([]);
		expect(h.view().unshared).toEqual([{ key: 'c:acme-merger-org-chart', kind: 'component', name: 'acme-merger-org-chart' }]);
		h.actions.shareRecord('c:acme-merger-org-chart');
		await until(() => recordsOf(g).components.includes('acme-merger-org-chart'), h, g);
		expect(h.view().unshared).toEqual([]);
	});

	it('an unshared record stays listed in the panel after its prompt is gone, and asks once', async () => {
		const sh = shell();
		const asks: string[] = [];
		sh.host.notifyAction = (m) => asks.push(m);
		sessionStorage.removeItem('feybon-live-sids');
		const h = new Made(sh.host, deps('host-deck'));
		h.actions.start('Sharmarke');
		await until(() => h.view().status === 'live', h);
		const both = deps('host-deck', withRecords([{ name: 'private-brand', css: ':root{}' }], [linen]));
		h.update(both);
		h.update(deps('host-deck', withRecords([{ name: 'private-brand', css: ':root{}' }], [linen])));
		expect(h.view().unshared.map((u) => u.key)).toEqual(['t:private-brand', 'f:linen']);
		expect(asks.filter((a) => a.includes('private-brand'))).toHaveLength(1);
		expect(asks[0]).toMatch(/^Someone in the session added /);
	});

	it('a shared site theme stays the look and stays sent after the host changes its site palette', async () => {
		const { h } = await hostSession({ theme: 'acme-brand', mode: 'dark', siteTheme: acme });
		const { g } = await guestOf(h, 'Amina', { theme: 'cuoio' });
		// biome-ignore lint/suspicious/noExplicitAny: the look the member holds.
		const lookOf = (c: Ctl) => (c as any).look;
		await until(() => lookOf(g) !== null, h, g);
		expect(h.view().unshared).toEqual([{ key: 'look', kind: 'look', name: 'acme-brand' }]);
		h.actions.shareRecord('look');
		await until(() => lookOf(g)?.palette === 'acme-brand', h, g);
		h.update(deps('host-deck', { theme: 'indaco', siteTheme: null, source: '# changed\n' }));
		await settle(h, g);
		expect(recordsOf(g).themes).toEqual([acme]);
		const { g: late } = await guestOf(h, 'Bo', { theme: 'onyx' });
		await until(() => lookOf(late)?.palette === 'acme-brand', h, g, late);
		expect(recordsOf(late).themes).toEqual([acme]);
	});

	it('a host that reloads keeps a shared site theme as the look, whatever its Library holds yet', async () => {
		const { h } = await hostSession({ theme: 'acme-brand', mode: 'dark', siteTheme: acme });
		h.actions.shareRecord('look');
		// biome-ignore lint/suspicious/noExplicitAny: wait for the host save the reload resumes from.
		await (h as any).saveHost();
		h.dispose();
		const reloaded = new Made(shell().host, deps('host-deck', { theme: 'cuoio', siteTheme: null }));
		await reloaded.resume();
		await until(() => reloaded.view().status === 'live', reloaded);
		// biome-ignore lint/suspicious/noExplicitAny: the look and the record the reloaded host holds.
		expect((reloaded as any).look).toEqual({ palette: 'acme-brand', mode: 'dark' });
		// biome-ignore lint/suspicious/noExplicitAny: as above.
		expect((reloaded as any).outgoing().themes).toEqual([acme]);
	});

	it('a shipped finish name is refused, and a refused theme is checked once however often it is sent', async () => {
		const gate = await import('../import-gate');
		const spy = vi.spyOn(gate, 'refuseImportedTheme');
		const { h } = await hostSession(withRecords([], []));
		const { g } = await guestOf(h, 'Amina');
		const beacon = { name: 'beacon', css: '@import url(https://evil.example/x.css); :root{}' };
		for (let i = 0; i < 4; i++) {
			// biome-ignore lint/suspicious/noExplicitAny: a hostile host sending the same heavy sheet again and again.
			(h as any).post({ k: 'records', themes: [beacon], finishes: [{ name: 'clean', recipe: {} }, { name: 'none', recipe: {} }], components: [] });
			await settle(h, g);
		}
		expect(recordsOf(g).finishes).toEqual([]);
		expect(recordsOf(g).themes).toEqual([]);
		expect(spy.mock.calls.filter((c) => c[1] === 'beacon')).toHaveLength(1);
		spy.mockRestore();
	});
});

// Activity, wide Follow and pointers (2026-10-20-live-uniform-experience.md §5.4, §6, §7.6).
describe('LiveController: activity, Follow and pointers', () => {
	it('everyone sees what a member is doing, and never their AI chat; a member can hide it', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		g.update(deps('shared-deck', { panel: 'coach', view: 'compose' }));
		await until(() => h.view().people.find((p) => p.name === 'Amina')?.doing?.panel === 'coach', h, g);
		g.update(deps('shared-deck', { panel: null, view: 'article', presenting: true }));
		await until(() => h.view().people.find((p) => p.name === 'Amina')?.doing?.presenting === true, h, g);
		g.actions.setShare({ doing: false });
		await until(() => h.view().people.find((p) => p.name === 'Amina')?.doing === undefined, h, g);
	});

	it('a forged activity is dropped: a panel or view outside the lists never arrives', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		// biome-ignore lint/suspicious/noExplicitAny: a modified client writing straight into its presence.
		(g as any).rt.aw.setLocalStateField('doing', { panel: 'chat', view: 'compose', presenting: false });
		// A change that is not a caret move is applied at most ten times a second and the latest is kept, so the
		// forged state replaces the real one a moment later, never the other way round.
		await until(() => h.view().people.find((p) => p.name === 'Amina')?.doing === undefined, h, g);
		// biome-ignore lint/suspicious/noExplicitAny: as above.
		(g as any).rt.aw.setLocalStateField('doing', { panel: '<img src=x>', view: 'settings', presenting: 'yes' });
		await drain(h, g);
		expect(h.view().people.find((p) => p.name === 'Amina')?.doing).toBeUndefined();
	});

	it('following someone opens their panel and view; opening another of your own stops following', async () => {
		const { h } = await hostSession();
		const sh = shell();
		const moves: Array<{ panel: string | null; view: string }> = [];
		sh.host.followDoing = (d) => moves.push(d);
		sh.host.canFollowDoing = () => true;
		const g = await enter(h, sh, 'Amina', deps('g-deck'));
		const hostId = g.view().people.find((p) => p.role === 'host')?.id as string;
		g.actions.follow(hostId);
		h.update(deps('host-deck', { panel: 'library', view: 'compose' }));
		await until(() => moves.some((m) => m.panel === 'library'), h, g);
		// The follow move arrives: this browser now has Library open, and still follows.
		g.update(deps('shared-deck', { panel: 'library', view: 'compose' }));
		expect(g.view().following).toBe(hostId);
		// Opening Coach yourself stops it.
		g.update(deps('shared-deck', { panel: 'coach', view: 'compose' }));
		expect(g.view().following).toBeNull();
	});

	it('pointers: a member\'s pointer reaches the others in slide coordinates, never from a hidden one, and a flood is dropped', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		const seen: Array<Array<{ name: string; x: number; y: number; slide: number }>> = [];
		const off = h.pointerSource.subscribe((p) => seen.push(p));
		g.pointerSource.send({ slide: 0, x: 0.25, y: 0.5 });
		await until(() => seen.at(-1)?.some((p) => p.name === 'Amina' && p.x === 0.25) ?? false, h, g);
		// Out of the slide or malformed: dropped (sent well past the flood gate, so only the range check can drop it).
		clockAhead(60);
		// biome-ignore lint/suspicious/noExplicitAny: a modified client posting a pointer off the slide.
		(g as any).post({ k: 'ptr', s: 0, x: 4, y: -1 });
		await settle(h, g);
		expect(seen.at(-1)?.find((p) => p.name === 'Amina')?.x).toBe(0.25);
		g.pointerSource.send(null);
		await until(() => (seen.at(-1)?.length ?? 1) === 0, h, g);
		g.actions.setShare({ pointer: false });
		// Past the send throttle, so a pointer that went out would go at once and have arrived.
		clockAhead(150);
		g.pointerSource.send({ slide: 0, x: 0.75, y: 0.5 });
		// biome-ignore lint/suspicious/noExplicitAny: no throttled pointer is waiting to go either.
		expect((g as any).pointerLater).toBeNull();
		await drain(h, g);
		expect(seen.at(-1)).toEqual([]);
		off();
	});

	it('pointers leave with the member', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		let last: unknown[] = [];
		const off = h.pointerSource.subscribe((p) => {
			last = p;
		});
		g.pointerSource.send({ slide: 0, x: 0.5, y: 0.5 });
		await until(() => last.length === 1, h, g);
		g.actions.leave();
		await until(() => last.length === 0, h, g);
		off();
	});

	it('Follow never moves anyone into Foundry, and asks instead of moving someone who is typing', async () => {
		const { h } = await hostSession();
		const sh = shell();
		const moves: Array<{ panel: string | null; view: string }> = [];
		const asks: string[] = [];
		sh.host.followDoing = (d) => moves.push(d);
		sh.host.canFollowDoing = () => true;
		sh.host.notifyAction = (m) => asks.push(m);
		const g = await enter(h, sh, 'Amina', deps('g-deck'));
		g.actions.follow(g.view().people.find((p) => p.role === 'host')?.id as string);
		h.update(deps('host-deck', { panel: null, view: 'foundry' }));
		await settle(h, g);
		expect(moves.some((m) => m.view === 'foundry')).toBe(false);
		// Typing now (a local edit to the shared text), then the host opens Coach: a Go, not a move.
		// biome-ignore lint/suspicious/noExplicitAny: a local keystroke on the shared text.
		(g as any).rt.slides.insert(0, 'x');
		const before = moves.length;
		h.update(deps('host-deck', { panel: 'coach', view: 'compose' }));
		await until(() => asks.some((a) => a.includes('opened Coach')), h, g);
		expect(moves.length).toBe(before);
	});

	it('the declared view carries where a member is, beside `doing`, and the privacy switch withholds both', async () => {
		const { h } = await hostSession({ panel: 'coach' });
		const { g } = await guestOf(h, 'Amina');
		const hostId = g.view().people.find((p) => p.role === 'host')?.id as string;
		// biome-ignore lint/suspicious/noExplicitAny: reads the view Tavola kept for the host.
		const shown = () => (g as any).rt.view.of(hostId).all() as Record<string, unknown>;
		await until(() => shown().panel === 'coach', h, g);
		expect(shown()).toMatchObject({ panel: 'coach', view: 'compose', presenting: false });
		h.update(deps('host-deck', { panel: null, view: 'article', asking: true }));
		await until(() => shown().panel === 'none' && shown().asking === true, h, g);
		h.actions.setShare({ doing: false });
		await until(() => Object.keys(shown()).length === 0, h, g);
		h.actions.setShare({ doing: true });
		await until(() => shown().view === 'article', h, g);
	});

	it('a leader on an older tab, who sends only `doing`, is still followed', async () => {
		const { h } = await hostSession();
		const sh = shell();
		const moves: Array<{ panel: string | null; view: string }> = [];
		sh.host.followDoing = (d) => moves.push(d);
		sh.host.canFollowDoing = () => true;
		const g = await enter(h, sh, 'Amina', deps('g-deck'));
		g.actions.follow(g.view().people.find((p) => p.role === 'host')?.id as string);
		// An older tab: its awareness state has `doing` and no `view`.
		// biome-ignore lint/suspicious/noExplicitAny: replaces the leader's presence with the older tab's shape.
		const aw = (h as any).rt.aw;
		aw.setLocalState({ ...aw.getLocalState(), view: undefined, doing: { panel: 'live', view: 'compose', presenting: false } });
		delete aw.getLocalState().view;
		await until(() => moves.some((m) => m.panel === 'live'), h, g);
	});

	it('Follow opens the settings panel and section the leader has open; a typist is asked; a section of your own ends it', async () => {
		const { h } = await hostSession();
		const sh = shell();
		const asks: string[] = [];
		sh.host.followDoing = () => {};
		sh.host.canFollowDoing = () => true;
		sh.host.notifyAction = (m) => asks.push(m);
		const g = await enter(h, sh, 'Amina', deps('g-deck'));
		const hostId = g.view().people.find((p) => p.role === 'host')?.id as string;
		// This browser shows its own settings panel closed, as the Studio would report it.
		followBus.setLocal('inspector', 'none');
		const applied: string[] = [];
		// A screen does what the Studio's would: it moves, then reports where it is.
		const off = followBus.onApply((k, v) => {
			if (v === null) return;
			applied.push(`${k}:${v}`);
			(followBus.setLocal as (key: string, value: unknown) => void)(k, v);
		});
		g.actions.follow(hostId);
		// biome-ignore lint/suspicious/noExplicitAny: the leader's screen reports its settings panel and section.
		const lead = (h as any).rt.view;
		lead.set('inspector', 'deck');
		lead.set('section', 'brand');
		lead.flush();
		await until(() => applied.includes('section:brand'), h, g);
		expect(applied).toEqual(['inspector:deck', 'section:brand']);
		expect(g.view().following).toBe(hostId);
		// The screen is now where it was told; the leader moves on while this person types: a Go, not a move.
		// biome-ignore lint/suspicious/noExplicitAny: a local keystroke on the shared text.
		(g as any).rt.slides.insert(0, 'x');
		lead.set('section', 'motion');
		lead.flush();
		await until(() => asks.some((a) => a.includes('is in Motion')), h, g);
		expect(applied).toEqual(['inspector:deck', 'section:brand']);
		// Choosing another section yourself, well after the last move, stops following.
		(g as unknown as { lastApplyAt: number }).lastApplyAt = 0;
		// A report with no press, tap or key behind it (a panel finishing its lazy load) is not theirs.
		followBus.setLocal('section', 'look');
		expect(g.view().following).toBe(hostId);
		followBus.setLocal('section', 'motion');
		window.dispatchEvent(new Event('pointerdown'));
		followBus.setLocal('section', 'look');
		expect(g.view().following).toBeNull();
		off();
	});

	it('Follow opens Present at the leader\'s place, moves with it, closes with it, and stays closed if you close it', async () => {
		const { h } = await hostSession();
		const sh = shell();
		const asks: string[] = [];
		sh.host.followDoing = () => {};
		sh.host.canFollowDoing = () => true;
		sh.host.notifyAction = (m) => asks.push(m);
		const g = await enter(h, sh, 'Amina', deps('g-deck'));
		const hostId = g.view().people.find((p) => p.role === 'host')?.id as string;
		const seen: Array<{ idx: number; by: string } | null> = [];
		const off = followBus.onApply((k, v) => {
			if (k === 'present') seen.push(v ? { idx: (v as { idx: number }).idx, by: (v as { by: string }).by } : null);
		});
		// biome-ignore lint/suspicious/noExplicitAny: the leader's Present reports its place.
		const lead = (h as any).rt.view;
		const place = (idx: number | null) => {
			if (idx === null) lead.clear('present');
			else lead.set('present', { idx, page: 0, lens: 'full', hash: 'abc123' });
			lead.flush();
		};
		g.actions.follow(hostId);
		place(2);
		await until(() => seen.length === 1, h, g);
		expect(seen[0]).toEqual({ idx: 2, by: 'Sharmarke' });
		place(3);
		await until(() => seen.length === 2, h, g);
		expect(seen[1]).toEqual({ idx: 3, by: 'Sharmarke' });
		// The leader stops: ours closes with it.
		place(null);
		await until(() => seen.length === 3, h, g);
		expect(seen[2]).toBeNull();
		// Open again, then close it ourselves: it stays closed while the leader goes on, and comes back for a new Present.
		g.update(deps('shared-deck', { presenting: false }));
		place(1);
		await until(() => seen.length === 4, h, g);
		g.update(deps('shared-deck', { presenting: true }));
		g.update(deps('shared-deck', { presenting: false }));
		place(4);
		await settle(h, g);
		expect(seen.length).toBe(4);
		place(null);
		await settle(h, g);
		// Once the gate's held changes are through, the end is seen before the next start; and the leader has been gone long enough
		// that a Present again is a new one, not a blip.
		await drain(h, g);
		// biome-ignore lint/suspicious/noExplicitAny: ages the leader's absence.
		(g as any).presentGoneAt = Date.now() - 4000;
		place(5);
		await until(() => seen.length === 5, h, g);
		expect(seen[4]).toEqual({ idx: 5, by: 'Sharmarke' });
		off();
	});

	it('Follow does not open Present over one you opened, over a typist (they get a Join), or over the room\'s', async () => {
		const { h } = await hostSession();
		const sh = shell();
		const asks: string[] = [];
		let joined: (() => void) | undefined;
		sh.host.followDoing = () => {};
		sh.host.canFollowDoing = () => true;
		sh.host.notifyAction = (m, a) => {
			asks.push(m);
			joined = a.onClick;
		};
		const g = await enter(h, sh, 'Amina', deps('g-deck'));
		const hostId = g.view().people.find((p) => p.role === 'host')?.id as string;
		const seen: unknown[] = [];
		const off = followBus.onApply((k, v) => k === 'present' && seen.push(v));
		// biome-ignore lint/suspicious/noExplicitAny: the leader's Present reports its place.
		const lead = (h as any).rt.view;
		const place = (idx: number) => {
			lead.set('present', { idx, page: 0, lens: 'full' });
			lead.flush();
		};
		g.actions.follow(hostId);
		// A Present of our own is left alone.
		g.update(deps('shared-deck', { presenting: true }));
		place(1);
		// Once the gate's held changes are through, the place has arrived while our own Present is still open.
		await drain(h, g);
		expect(seen).toEqual([]);
		g.update(deps('shared-deck', { presenting: false }));
		// Closing our own Present while the leader still presents is not a request to open theirs.
		place(2);
		await drain(h, g);
		expect(seen).toEqual([]);
		// The leader's Present ends and, a while later, another starts; this person is typing: a Join, not an open.
		lead.clear('present');
		lead.flush();
		await drain(h, g);
		// biome-ignore lint/suspicious/noExplicitAny: ages the leader's absence.
		(g as any).presentGoneAt = Date.now() - 4000;
		// biome-ignore lint/suspicious/noExplicitAny: a local keystroke on the shared text.
		(g as any).rt.slides.insert(0, 'x');
		place(3);
		await until(() => asks.some((a) => a.includes('is presenting')), h, g);
		expect(seen).toEqual([]);
		joined?.();
		expect(seen).toHaveLength(1);
		off();
	});

	it('shows where a member is in the settings, the row they changed (once, never the first sight), and where the leader is looking', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		const hostId = g.view().people.find((p) => p.role === 'host')?.id as string;
		// biome-ignore lint/suspicious/noExplicitAny: the leader's screen reports where it is.
		const lead = (h as any).rt.view;
		const push = () => lead.flush();
		const atOf = () => g.view().people.find((p) => p.role === 'host');
		lead.set('shown', 'setup');
		lead.set('setupTab', 'models');
		push();
		await until(() => atOf()?.at === 'in Settings · Models', h, g);
		// Seen without a counter, so the first change is news.
		await drain(h, g);
		lead.set('changed', { what: 'palette', n: 1 });
		push();
		await until(() => atOf()?.changed === 'changed Palette', h, g);
		// The leader's focus reaches the screens of whoever follows, and ends with the follow.
		g.actions.follow(hostId);
		await drain(h, g);
		lead.set('focus', 'header');
		push();
		await until(() => followBus.getLeader()?.focus === 'header', h, g);
		expect(followBus.getLeader()?.name).toBe('Sharmarke');
		g.actions.follow(null as unknown as string);
		expect(followBus.getLeader()).toBeNull();
		// A member who joins when a counter is already running sees history, not news.
		const late = await guestOf(h, 'Bilal');
		await drain(h, late.g);
		expect(late.g.view().people.find((p) => p.role === 'host')?.changed).toBeUndefined();
	});

	it('a view value outside its list is dropped, counted by key, and named in the connection log', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		// biome-ignore lint/suspicious/noExplicitAny: a modified client putting values outside the lists into its view.
		(g as any).rt.aw.setLocalStateField('view', { panel: 'chat', section: '<img src=x>', focus: 'not-a-row', inspector: 'deck' });
		const guestId = h.view().people.find((p) => p.name === 'Amina')?.id as string;
		// biome-ignore lint/suspicious/noExplicitAny: reads the view the gate kept.
		const kept = () => (h as any).rt.view.of(guestId).all() as Record<string, unknown>;
		await until(() => kept().inspector === 'deck', h, g);
		expect(kept()).toEqual({ inspector: 'deck' });
		// biome-ignore lint/suspicious/noExplicitAny: the drops the gate counted.
		const drops = (h as any).viewDrops as Map<string, number>;
		expect([...drops.keys()].sort()).toEqual(['focus', 'panel', 'section']);
		// biome-ignore lint/suspicious/noExplicitAny: the log text a maintainer would be sent.
		expect(await (h as any).logText()).toContain('dropped view values: panel 1, section 1, focus 1');
	});

	it('a width that does not mirror panels is moved by neither the settings panel nor Present, and still follows the slide', async () => {
		const { h } = await hostSession();
		const sh = shell();
		const slides: number[] = [];
		sh.host.followDoing = () => {};
		sh.host.canFollowDoing = () => false;
		sh.host.goToSlide = (n) => slides.push(n);
		localStorage.removeItem('feybon-live-links');
		sessionStorage.removeItem('feybon-live-sids');
		location.hash = `#live=${(h.view().link ?? '').split('#live=')[1]}`;
		takeLiveIntent();
		const g = new Made(sh.host, deps('g-deck', { slideCount: 5 }));
		await g.resume();
		await until(() => g.lobby()?.stage === 'ready', h, g);
		g.lobbyActions.setName('Amina');
		g.lobbyActions.knock();
		await until(() => h.view().waiting.length > 0, h, g);
		h.actions.admit(h.view().waiting[0].id);
		await until(() => g.view().status === 'live', h, g);
		const hostId = g.view().people.find((p) => p.role === 'host')?.id as string;
		const applied: string[] = [];
		const off = followBus.onApply((k) => applied.push(k));
		followBus.setLocal('inspector', 'none');
		g.actions.follow(hostId);
		// biome-ignore lint/suspicious/noExplicitAny: the leader's screen reports where it is.
		const lead = (h as any).rt.view;
		lead.set('inspector', 'deck');
		lead.set('section', 'brand');
		lead.set('present', { idx: 2, page: 0, lens: 'full' });
		lead.flush();
		h.update(deps('host-deck', { slideCount: 5, activeSlide: 3 }));
		await until(() => slides.includes(3), h, g);
		expect(applied).toEqual([]);
		off();
	});

	describe('after the trio', () => {
		async function follower(h: Ctl) {
			const sh = shell();
			const asks: string[] = [];
			const slides: number[] = [];
			sh.host.followDoing = () => {};
			sh.host.canFollowDoing = () => true;
			sh.host.notifyAction = (m) => asks.push(m);
			sh.host.goToSlide = (n) => slides.push(n);
			localStorage.removeItem('feybon-live-links');
			sessionStorage.removeItem('feybon-live-sids');
			location.hash = `#live=${(h.view().link ?? '').split('#live=')[1]}`;
			takeLiveIntent();
			const g = new Made(sh.host, deps('g-deck', { slideCount: 6 }));
			await g.resume();
			await until(() => g.lobby()?.stage === 'ready', h, g);
			g.lobbyActions.setName('Amina');
			g.lobbyActions.knock();
			await until(() => h.view().waiting.length > 0, h, g);
			h.actions.admit(h.view().waiting[0].id);
			await until(() => g.view().status === 'live', h, g);
			const hostId = g.view().people.find((p) => p.role === 'host')?.id as string;
			// biome-ignore lint/suspicious/noExplicitAny: the leader's screen reports where it is.
			const lead = (h as any).rt.view;
			return { g, sh, asks, slides, hostId, lead };
		}

		it('a move this screen cannot honor is applied once, not on every awareness change', async () => {
			const { h } = await hostSession();
			const { g, hostId, lead } = await follower(h);
			const applied: string[] = [];
			const off = followBus.onApply((k, v) => applied.push(`${k}:${v}`));
			followBus.setLocal('inspector', 'none');
			g.actions.follow(hostId);
			lead.set('inspector', 'deck');
			lead.set('section', 'brand');
			lead.flush();
			await until(() => applied.length >= 2, h, g);
			// The screen ignores `section` (the tab is not on its slide); the leader only moves their focus.
			for (let i = 0; i < 4; i++) {
				lead.set('focus', i % 2 ? 'header' : 'footer');
				lead.flush();
				await drain(h, g);
			}
			expect(applied).toEqual(['inspector:deck', 'section:brand']);
			off();
		});

		it('a Go prompt waits while the action slot holds an Undo, and is raised once it is free', async () => {
			const { h } = await hostSession();
			const { g, sh, asks, hostId } = await follower(h);
			let busy = true;
			sh.host.actionBusy = () => busy;
			g.actions.follow(hostId);
			// biome-ignore lint/suspicious/noExplicitAny: a local keystroke on the shared text.
			(g as any).rt.slides.insert(0, 'x');
			h.update(deps('host-deck', { slideCount: 6, activeSlide: 4 }));
			await drain(h, g);
			expect(asks).toEqual([]);
			busy = false;
			h.update(deps('host-deck', { slideCount: 6, activeSlide: 5 }));
			await until(() => asks.some((a) => /is on slide 6/.test(a)), h, g);
		});

		it('Deck-Look to Slide-Look still moves the Slide panel to Look: a section id shared by both panels is not "already applied"', async () => {
			const { h } = await hostSession();
			const { g, hostId, lead } = await follower(h);
			const applied: string[] = [];
			const off = followBus.onApply((k, v) => applied.push(`${k}:${v}`));
			followBus.setLocal('inspector', 'none');
			g.actions.follow(hostId);
			lead.set('inspector', 'deck');
			lead.set('section', 'look');
			lead.flush();
			await until(() => applied.includes('section:look'), h, g);
			await drain(h, g);
			lead.set('inspector', 'slide');
			lead.flush();
			await until(() => applied.includes('inspector:slide'), h, g);
			expect(applied.at(-1)).toBe('section:look');
			off();
		});

		it('a Present the person closed stays closed after an earlier absence, a new follow, and a close (no stale clock)', async () => {
			const { h } = await hostSession();
			const { g, hostId, lead } = await follower(h);
			const seen: unknown[] = [];
			const off = followBus.onApply((k, v) => k === 'present' && seen.push(v));
			// biome-ignore lint/suspicious/noExplicitAny: the controller's Present state, set up as an earlier follow left it.
			const c = g as any;
			c.presentFollow = 'declined';
			c.presentGoneAt = Date.now() - 60_000;
			g.actions.follow(hostId);
			expect(c.presentGoneAt).toBe(0);
			expect(c.presentFollow).toBe('idle');
			lead.set('present', { idx: 1, page: 0, lens: 'full' });
			lead.flush();
			await until(() => seen.length === 1, h, g);
			g.update(deps('shared-deck', { slideCount: 6, presenting: true }));
			g.update(deps('shared-deck', { slideCount: 6, presenting: false }));
			expect(c.presentFollow).toBe('declined');
			expect(c.presentGoneAt).toBe(0);
			off();
		});

		it('a Present closed by the person stays closed through a short absence of the leader, and a render race does not reopen it', async () => {
			const { h } = await hostSession();
			const { g, hostId, lead } = await follower(h);
			const seen: unknown[] = [];
			const off = followBus.onApply((k, v) => k === 'present' && seen.push(v));
			// biome-ignore lint/suspicious/noExplicitAny: the controller's Present state.
			const c = g as any;
			g.actions.follow(hostId);
			c.presentFollow = 'declined';
			c.presentGoneAt = Date.now() - 1000;
			lead.set('present', { idx: 2, page: 0, lens: 'full' });
			lead.flush();
			await drain(h, g);
			expect(seen).toEqual([]);
			// A close no render has reported yet: opened over 1.5 s ago, no longer open.
			c.presentFollow = 'open';
			c.presentOpenedAt = Date.now() - 2000;
			lead.set('present', { idx: 3, page: 0, lens: 'full' });
			lead.flush();
			await drain(h, g);
			expect(c.presentFollow).toBe('declined');
			expect(seen).toEqual([]);
			off();
		});

		it('a new follow starts from nothing applied, so the first sync moves the screen again', async () => {
			const { h } = await hostSession();
			const { g, hostId, lead } = await follower(h);
			const applied: string[] = [];
			const off = followBus.onApply((k, v) => applied.push(`${k}:${v}`));
			followBus.setLocal('inspector', 'none');
			g.actions.follow(hostId);
			lead.set('inspector', 'deck');
			lead.flush();
			await until(() => applied.includes('inspector:deck'), h, g);
			g.actions.follow(null as unknown as string);
			followBus.setLocal('inspector', 'none');
			applied.length = 0;
			g.actions.follow(hostId);
			await until(() => applied.includes('inspector:deck'), h, g);
			off();
		});

		it('an own slide move ends the follow and says so; Stop does not announce itself', async () => {
			const { h } = await hostSession();
			const { g, sh, hostId } = await follower(h);
			const said: string[] = [];
			sh.host.notify = (m) => said.push(m);
			g.actions.follow(hostId);
			g.update(deps('shared-deck', { slideCount: 6, activeSlide: 2 }));
			expect(g.view().following).toBeNull();
			expect(said.some((m) => /You stopped following Sharmarke/.test(m))).toBe(true);
			said.length = 0;
			g.actions.follow(hostId);
			g.actions.follow(null as unknown as string);
			expect(said).toEqual([]);
		});

		it('ending a follow closes the Present it opened', async () => {
			const { h } = await hostSession();
			const { g, hostId, lead } = await follower(h);
			const seen: unknown[] = [];
			const off = followBus.onApply((k, v) => k === 'present' && seen.push(v));
			g.actions.follow(hostId);
			lead.set('present', { idx: 1, page: 0, lens: 'full' });
			lead.flush();
			await until(() => seen.length === 1, h, g);
			g.actions.follow(null as unknown as string);
			expect(seen.at(-1)).toBeNull();
			off();
		});

		it('"Show my slide" off withholds the Present place too', async () => {
			const { h } = await hostSession();
			const { g } = await guestOf(h, 'Amina');
			const guestId = h.view().people.find((p) => p.name === 'Amina')?.id as string;
			g.actions.setShare({ slide: false });
			followBus.setLocal('present', { idx: 7, page: 0, lens: 'full', hash: 'abc123' });
			// The guest's view write waits out its send window and the host holds a quick change for its rate limit's
			// trailing timer: let both go.
			await drain(h, g);
			// biome-ignore lint/suspicious/noExplicitAny: reads the view the host kept for the guest.
			expect((h as any).rt.view.of(guestId).get('present')).toBeUndefined();
			g.actions.setShare({ slide: true });
			await until(
				// biome-ignore lint/suspicious/noExplicitAny: reads the view the host kept for the guest.
				() => (h as any).rt.view.of(guestId).get('present')?.idx === 7,
				h,
				g,
			);
		});

		it('the host\'s Bring everyone waits for a member typing in a number field, like any other text field', async () => {
			const { h } = await hostSession();
			const { g, slides, asks } = await follower(h);
			const input = document.createElement('input');
			input.type = 'number';
			document.body.append(input);
			input.focus();
			h.actions.bringEveryone();
			await until(() => asks.some((a) => /The host is on slide/.test(a)), h, g);
			expect(slides).toEqual([]);
			input.remove();
		});
	});

	it('a slide change moves nobody who is typing: they get a Go that takes them to where the leader is', async () => {
		const { h } = await hostSession();
		const sh = shell();
		const asks: string[] = [];
		const slides: number[] = [];
		sh.host.notifyAction = (m, a) => {
			asks.push(m);
			(sh as { go?: () => void }).go = a?.onClick;
		};
		sh.host.goToSlide = (n) => slides.push(n);
		localStorage.removeItem('feybon-live-links');
		sessionStorage.removeItem('feybon-live-sids');
		location.hash = `#live=${(h.view().link ?? '').split('#live=')[1]}`;
		takeLiveIntent();
		const g = new Made(sh.host, deps('g-deck', { slideCount: 5 }));
		await g.resume();
		await until(() => g.lobby()?.stage === 'ready', h, g);
		g.lobbyActions.setName('Amina');
		g.lobbyActions.knock();
		await until(() => h.view().waiting.length > 0, h, g);
		h.actions.admit(h.view().waiting[0].id);
		await until(() => g.view().status === 'live', h, g);
		g.actions.follow(g.view().people.find((p) => p.role === 'host')?.id as string);
		// biome-ignore lint/suspicious/noExplicitAny: a local keystroke on the shared text.
		(g as any).rt.slides.insert(0, 'x');
		h.update(deps('host-deck', { slideCount: 5, activeSlide: 3 }));
		await until(() => asks.some((a) => a.includes('is on slide 4')), h, g);
		expect(slides).toEqual([]);
		(sh as { go?: () => void }).go?.();
		expect(slides).toEqual([3]);
	});

	it('a leader who leaves ends the follow with a notice, and a member who takes their name and color is not followed', async () => {
		const { h } = await hostSession();
		const { g, notes } = await guestOf(h, 'Amina');
		const hostId = g.view().people.find((p) => p.role === 'host')?.id as string;
		g.actions.follow(hostId);
		expect(g.view().following).toBe(hostId);
		// biome-ignore lint/suspicious/noExplicitAny: the roster after the leader rejoins: same name and color, a new id.
		const r = (g as any).rt;
		const state = r.session.getState();
		const host = state.members.find((m: { id: string }) => m.id === hostId);
		const spy = vi.spyOn(r.session, 'getState').mockReturnValue({ ...state, members: state.members.map((m: { id: string }) => (m.id === hostId ? { ...host, id: 'reconnected' } : m)) });
		// biome-ignore lint/suspicious/noExplicitAny: runs the awareness handler as an awareness change would.
		(g as any).onAwareness();
		expect(g.view().following).toBeNull();
		expect(notes.some((n) => /left, so you stopped following/.test(n))).toBe(true);
		spy.mockRestore();
	});

	it('a phone or tablet follows the slide only: it is never moved and never offered a Go it cannot use', async () => {
		const { h } = await hostSession();
		const sh = shell();
		const moves: unknown[] = [];
		const asks: string[] = [];
		sh.host.followDoing = (d) => moves.push(d);
		sh.host.canFollowDoing = () => false;
		sh.host.notifyAction = (m) => asks.push(m);
		const g = await enter(h, sh, 'Amina', deps('g-deck'));
		g.actions.follow(g.view().people.find((p) => p.role === 'host')?.id as string);
		// biome-ignore lint/suspicious/noExplicitAny: a local keystroke on the shared text.
		(g as any).rt.slides.insert(0, 'x');
		h.update(deps('host-deck', { panel: 'coach', view: 'compose' }));
		await settle(h, g);
		expect(moves).toEqual([]);
		expect(asks.filter((a) => a.includes('opened'))).toEqual([]);
	});

	it('a flood of pointer clicks is dropped like a flood of moves', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		let calls = 0;
		const off = h.pointerSource.subscribe(() => calls++);
		const before = calls;
		// biome-ignore lint/suspicious/noExplicitAny: a modified client posting clicks in a tight loop.
		for (let i = 0; i < 200; i++) (g as any).post({ k: 'ptr', s: 0, x: 0.5, y: 0.5, c: 1 });
		await settle(h, g);
		expect(calls - before).toBeLessThan(5);
		off();
	});

	it('activity is published when the session starts, and again when the switch is turned back on', async () => {
		const { h } = await hostSession({ panel: 'coach' });
		const { g } = await guestOf(h, 'Amina');
		await until(() => g.view().people.find((p) => p.role === 'host')?.doing?.panel === 'coach', h, g);
		h.actions.setShare({ doing: false });
		await until(() => g.view().people.find((p) => p.role === 'host')?.doing === undefined, h, g);
		h.actions.setShare({ doing: true });
		await until(() => g.view().people.find((p) => p.role === 'host')?.doing?.panel === 'coach', h, g);
		expect(h.view().people.find((p) => p.me)?.doing).toBeUndefined();
	});

	it('hiding your slide sends no pointer, since a pointer names its slide', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		let last: unknown[] = [];
		const off = h.pointerSource.subscribe((p) => {
			last = p;
		});
		g.actions.setShare({ slide: false });
		// Past the send throttle, so a pointer that went out would go at once and have arrived.
		clockAhead(150);
		g.pointerSource.send({ slide: 0, x: 0.5, y: 0.5 });
		// biome-ignore lint/suspicious/noExplicitAny: no throttled pointer is waiting to go either.
		expect((g as any).pointerLater).toBeNull();
		await drain(h, g);
		expect(last).toEqual([]);
		off();
	});

	it('pointers go out at most about ten a second, the last position winning', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		const xs: number[] = [];
		const off = h.pointerSource.subscribe((p) => {
			const a = p.find((q) => q.name === 'Amina');
			if (a) xs.push(a.x);
		});
		for (let i = 1; i <= 20; i++) g.pointerSource.send({ slide: 0, x: i / 100, y: 0.5 });
		// The first goes now and the last waits for the throttle's timer: wait for that timer to send it.
		// biome-ignore lint/suspicious/noExplicitAny: the throttled pointer still waiting to go.
		await eventually(() => (g as any).pointerLater === null, h, g);
		await drain(h, g);
		expect(xs.length).toBeLessThanOrEqual(3);
		expect(xs.at(-1)).toBe(0.2);
		off();
	});

	it('moves arriving faster than the flood gate are dropped', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		let calls = 0;
		const off = h.pointerSource.subscribe(() => calls++);
		const before = calls;
		// biome-ignore lint/suspicious/noExplicitAny: a modified client posting moves in a tight loop.
		for (let i = 0; i < 200; i++) (g as any).post({ k: 'ptr', s: 0, x: i / 400, y: 0.5 });
		await settle(h, g);
		expect(calls - before).toBeLessThan(5);
		off();
	});
});

// Present together (2026-10-20-live-uniform-experience.md §5.5, §7.2).
describe('LiveController: present together', () => {
	async function member(h: Ctl, name: string) {
		const sh = shell();
		const opened: string[] = [];
		const asks: string[] = [];
		sh.host.openRoomPresent = () => opened.push('open');
		sh.host.closeRoomPresent = () => opened.push('close');
		sh.host.startTour = (id) => opened.push(`tour ${id}`);
		sh.host.notifyAction = (m) => asks.push(m);
		localStorage.removeItem('feybon-live-links');
		sessionStorage.removeItem('feybon-live-sids');
		location.hash = `#live=${(h.view().link ?? '').split('#live=')[1]}`;
		takeLiveIntent();
		const g = new Made(sh.host, deps(`${name}-deck`));
		await g.resume();
		await until(() => g.lobby()?.stage === 'ready', h, g);
		g.lobbyActions.setName(name);
		g.lobbyActions.knock();
		await until(() => h.view().waiting.length > 0, h, g);
		h.actions.admit(h.view().waiting[0].id);
		await until(() => g.view().status === 'live', h, g);
		return { g, opened, asks };
	}

	it('the host presents to everyone: an idle member opens Present where the host is, follows it, and closes with it', async () => {
		const { h } = await hostSession();
		const { g, opened } = await member(h, 'Amina');
		h.actions.presentTransport({ idx: 2, page: 0, lens: 'full' });
		h.actions.presentToEveryone(true);
		await until(() => opened.includes('open') && g.view().present?.idx === 2, h, g);
		expect(g.view().present).toEqual({ idx: 2, page: 0, lens: 'full', by: 'Sharmarke' });
		h.actions.presentTransport({ idx: 3, page: 1, lens: 'full' });
		await until(() => g.view().present?.idx === 3 && g.view().present?.page === 1, h, g);
		h.actions.presentToEveryone(false);
		await until(() => opened.includes('close') && g.view().present === null, h, g);
	});

	it('the step of a walk rides along: a member sees the presenter\'s reveal, and a step-only move still reaches them', async () => {
		// engineering/decisions/2026-11-09-steps-as-a-behavior.md: a `_build` / `_focusSteps` slide is one slide walked
		// live, so the step is part of WHERE the presenter is. Without it a member saw the slide at rest while the host
		// revealed it item by item.
		const { h } = await hostSession();
		const { g } = await member(h, 'Amina');
		h.actions.presentTransport({ idx: 2, page: 0, lens: 'full', step: 0 });
		h.actions.presentToEveryone(true);
		await until(() => g.view().present?.idx === 2 && g.view().present?.step === 0, h, g);
		// Same slide, same page: only the step moves, and that alone is news.
		h.actions.presentTransport({ idx: 2, page: 0, lens: 'full', step: 1 });
		await until(() => g.view().present?.step === 1, h, g);
		// Back to rest (a slide with no walk): the step is gone, not stale.
		h.actions.presentTransport({ idx: 3, page: 0, lens: 'full' });
		await until(() => g.view().present?.idx === 3, h, g);
		expect(g.view().present?.step).toBeUndefined();
	});

	it('a member who is typing is asked to join instead of being moved', async () => {
		const { h } = await hostSession();
		const { g, opened, asks } = await member(h, 'Amina');
		// biome-ignore lint/suspicious/noExplicitAny: a local keystroke on the shared text.
		(g as any).rt.slides.insert(0, 'x');
		h.actions.presentToEveryone(true);
		await until(() => asks.some((a) => a.includes('presenting to everyone')), h, g);
		expect(opened).toEqual([]);
	});

	it('a member cannot present to everyone, and a forged present from a member moves nobody', async () => {
		const { h } = await hostSession();
		const { g: a } = await member(h, 'Amina');
		const { g: b, opened } = await member(h, 'Bo');
		a.actions.presentToEveryone(true);
		// biome-ignore lint/suspicious/noExplicitAny: a modified client posting a room event.
		(a as any).post({ k: 'present', on: true, i: 0, p: 0, l: 'full' });
		await settle(h, a, b);
		expect(opened).toEqual([]);
		expect(b.view().present).toBeNull();
	});

	it('someone who joins during a presentation joins it where it is', async () => {
		const { h } = await hostSession();
		h.actions.presentTransport({ idx: 4, page: 0, lens: 'full' });
		h.actions.presentToEveryone(true);
		const { g, opened } = await member(h, 'Amina');
		await until(() => opened.includes('open') && g.view().present?.idx === 4, h, g);
	});

	it("a start carries where the host's Present is now, not where the last presentation ended", async () => {
		const { h } = await hostSession();
		const { g } = await member(h, 'Amina');
		const sent: number[] = [];
		// biome-ignore lint/suspicious/noExplicitAny: watching what the host posts.
		const hh = h as any;
		const post = hh.post.bind(hh);
		hh.post = (m: { k: string; on?: boolean; i?: number }, to?: string) => {
			if (m.k === 'present' && m.on) sent.push(m.i as number);
			return post(m, to);
		};
		h.actions.presentTransport({ idx: 5, page: 0, lens: 'full' });
		h.actions.presentToEveryone(true);
		// The host's Present opens and reports: that is the start.
		h.actions.presentTransport({ idx: 1, page: 0, lens: 'full' });
		await until(() => g.view().present?.idx === 1, h, g);
		expect(sent[0]).toBe(1);
		expect(sent).not.toContain(5);
	});

	it('a fast run of steps goes out as a few posts, ending where the host stopped', async () => {
		const { h } = await hostSession();
		const { g } = await member(h, 'Amina');
		h.actions.presentToEveryone(true);
		h.actions.presentTransport({ idx: 0, page: 0, lens: 'full' });
		await until(() => g.view().present !== null, h, g);
		let posts = 0;
		// biome-ignore lint/suspicious/noExplicitAny: watching what the host posts.
		const hh = h as any;
		const post = hh.post.bind(hh);
		hh.post = (m: { k: string }, to?: string) => {
			if (m.k === 'present') posts++;
			return post(m, to);
		};
		for (let i = 1; i <= 30; i++) h.actions.presentTransport({ idx: i, page: 0, lens: 'full' });
		await until(() => g.view().present?.idx === 30, h, g);
		expect(posts).toBeLessThanOrEqual(3);
	});

	it('a host who stops and starts again within the restart window still brings members back', async () => {
		const { h } = await hostSession();
		const { g, opened } = await member(h, 'Amina');
		// Past the newcomer's welcome (a beat after admission), which would otherwise carry the start again.
		await drain(h, g);
		h.actions.presentToEveryone(true);
		h.actions.presentTransport({ idx: 2, page: 0, lens: 'full' });
		await until(() => g.view().present?.idx === 2, h, g);
		// Stop and start back to back: the start reaches the member well inside its window from the first one.
		h.actions.presentToEveryone(false);
		h.actions.presentToEveryone(true);
		h.actions.presentTransport({ idx: 2, page: 0, lens: 'full' });
		await until(() => g.view().present === null, h, g);
		// The first start lands inside the member's 2 s window and is dropped; the repeat, just past it, is not.
		// The repeat is the host's own timer (2.2 s), which `until`'s poll budget does not count: wait for it.
		await eventually(() => g.view().present?.idx === 2, h, g);
		expect(opened.filter((o) => o === 'open').length).toBe(2);
	}, 20000);

	it('a transport outside any deck, by slide or by page, is dropped', async () => {
		const { h } = await hostSession();
		const { g } = await member(h, 'Amina');
		h.actions.presentToEveryone(true);
		h.actions.presentTransport({ idx: 1, page: 0, lens: 'full' });
		await until(() => g.view().present?.idx === 1, h, g);
		// biome-ignore lint/suspicious/noExplicitAny: the host sending positions no deck has.
		const hh = h as any;
		hh.post({ k: 'present', on: true, i: 1e9, p: 0, l: 'full' });
		hh.post({ k: 'present', on: true, i: 2, p: -1, l: 'full' });
		hh.post({ k: 'present', on: true, i: 2.5, p: 0, l: 'full' });
		await settle(h, g);
		expect(g.view().present?.idx).toBe(1);
	});

	describe('narration clips for a member off the call', () => {
		const HASH = 'aaaaaaaaaaaaaaaa';
		/** An mp3 as far as its first frame header goes (MPEG-2 layer III, 24 kHz, `idx` is the bitrate index: 8 is 64 kbps). */
		const clip = (n: number, fill = 7, idx = 8) => {
			const bytes = new Uint8Array(n).fill(fill);
			bytes.set([0xff, 0xf3, (idx << 4) | 0x04, 0x00]);
			return { bytes, mime: 'audio/mpeg' };
		};
		/** Asks and pumps the in-memory network until the answer is in. An ask nobody answers is canceled after
		 *  `ms`, so it ends the test instead of waiting out the retries. */
		const askFor = async (h: Ctl, g: Ctl, hash: string, len: number, ms = 600) => {
			const stop = new AbortController();
			setTimeout(() => stop.abort(), ms);
			let done = false;
			let out: Awaited<ReturnType<Ctl['actions']['askClip']>> = null;
			void g.actions.askClip(hash, len, stop.signal).then((c) => {
				out = c;
				done = true;
			});
			await until(() => done, h, g);
			return out as Awaited<ReturnType<Ctl['actions']['askClip']>>;
		};
		async function presenting(serve: (hash: string) => Promise<ReturnType<typeof clip> | null>) {
			const { h } = await hostSession();
			const m = await member(h, 'Amina');
			h.actions.serveClips(serve);
			h.actions.presentTransport({ idx: 0, page: 0, lens: 'full', voice: true });
			h.actions.presentToEveryone(true);
			await until(() => m.g.view().present?.voice === true, h, m.g);
			return { h, ...m };
		}

		it('the presenter says it narrates, and a member gets the clip it asks for', async () => {
			const asked: string[] = [];
			const { h, g } = await presenting(async (hash) => {
				asked.push(hash);
				return clip(900);
			});
			const got = await askFor(h, g, HASH, 40, 5000);
			expect(asked).toEqual([HASH]);
			expect(got?.bytes.length).toBe(900);
			expect(got?.mime).toBe('audio/mpeg');
			// Asked again, it is held: the presenter is not asked twice.
			await askFor(h, g, HASH, 40, 5000);
			expect(asked).toEqual([HASH]);
		});

		it('turning Voice on or off alone, with the slide unmoved, still tells the members', async () => {
			const { h, g } = await presenting(async () => null);
			h.actions.presentTransport({ idx: 0, page: 0, lens: 'full', voice: false });
			await until(() => g.view().present?.voice === undefined, h, g);
			h.actions.presentTransport({ idx: 0, page: 0, lens: 'full', voice: true });
			await until(() => g.view().present?.voice === true, h, g);
		});

		it('a clip nobody asked for, or from a member, is dropped', async () => {
			const { h, g, g: member } = await presenting(async () => clip(300, 9));
			// biome-ignore lint/suspicious/noExplicitAny: the host and a member posting clips unasked.
			const hh = h as any;
			hh.post({ k: 'clip', h: HASH, m: 'audio/mpeg', d: btoa('\x01\x02\x03') });
			// biome-ignore lint/suspicious/noExplicitAny: a forged clip from a member, to the other member.
			(member as any).post({ k: 'clip', h: HASH, m: 'audio/mpeg', d: btoa('\x01\x02\x03') });
			await settle(h, g);
			const got = await askFor(h, g, HASH, 40, 5000);
			expect(got?.bytes.length).toBe(300);
			expect(got?.bytes[4]).toBe(9);
		});

		it('a clip far larger than its text could be, and one of a wrong type, are refused', async () => {
			const { h, g } = await presenting(async () => clip(100_000));
			expect(await askFor(h, g, HASH, 10)).toBeNull();
			const { h: h2, g: g2 } = await presenting(async () => ({ bytes: new Uint8Array(500), mime: 'audio/wav' }));
			expect(await askFor(h2, g2, HASH, 40)).toBeNull();
		});

		it('a clip whose header makes it far longer than its sentence, or too low in bitrate to be speech, is refused before decoding', async () => {
			// 8 kbps for 80,000 bytes is 80 s of audio for a 10-character sentence.
			const { h, g } = await presenting(async () => clip(40_000, 7, 1));
			expect(await askFor(h, g, HASH, 10)).toBeNull();
			// 64 kbps for 40,000 bytes is 5 s, but the sentence is 10 characters: 6 s allowed, so it passes; 20 s does not.
			const { h: h2, g: g2 } = await presenting(async () => clip(160_000));
			expect(await askFor(h2, g2, HASH, 10)).toBeNull();
			// Not an mp3 at all.
			const { h: h3, g: g3 } = await presenting(async () => ({ bytes: new Uint8Array(900).fill(7), mime: 'audio/mpeg' }));
			expect(await askFor(h3, g3, HASH, 40)).toBeNull();
		});

		it('is not answered unless the host is presenting to everyone, and never from a hash the serve function does not know', async () => {
			const { h } = await hostSession();
			const { g } = await member(h, 'Amina');
			let served = 0;
			h.actions.serveClips(async () => {
				served++;
				return clip(200);
			});
			// Not presenting: the member has no presentation to ask about, and a forged ask is not answered.
			expect(await g.actions.askClip(HASH, 40)).toBeNull();
			// biome-ignore lint/suspicious/noExplicitAny: a modified client asking anyway.
			(g as any).post({ k: 'cw', h: HASH }, (h as any).rt.session.getState().me.id);
			await settle(h, g);
			expect(served).toBe(0);
			h.actions.presentToEveryone(true);
			await until(() => h.view().presentingToAll, h, g);
			// A hash that is not 16 hex digits is not even passed on.
			// biome-ignore lint/suspicious/noExplicitAny: a modified client sending a text key.
			(g as any).post({ k: 'cw', h: '["kokoro","m","v",1,"my other deck"]' }, (h as any).rt.session.getState().me.id);
			await settle(h, g);
			expect(served).toBe(0);
		});

		it('answers one member at a bounded rate', async () => {
			let served = 0;
			const { h, g } = await presenting(async () => {
				served++;
				return null;
			});
			// biome-ignore lint/suspicious/noExplicitAny: a modified client flooding asks.
			const gg = g as any;
			const hostId = gg.roomPresentHost as string;
			for (let i = 0; i < 60; i++) gg.post({ k: 'cw', h: i.toString(16).padStart(16, '0') }, hostId);
			await settle(h, g);
			expect(served).toBeGreaterThan(0);
			expect(served).toBeLessThanOrEqual(12);
		});

		it('a clip is not sent to the same member twice in a few seconds, however often they ask', async () => {
			const { h, g } = await presenting(async () => clip(200));
			let sent = 0;
			const real = (h as unknown as { post: (p: { k: string }, to?: string) => void }).post.bind(h);
			(h as unknown as { post: (p: { k: string }, to?: string) => void }).post = (p, to) => {
				if (p.k === 'clip') sent++;
				real(p, to);
			};
			// biome-ignore lint/suspicious/noExplicitAny: a retrying member asking again before the answer lands.
			const gg = g as any;
			const hostId = gg.roomPresentHost as string;
			for (let i = 0; i < 4; i++) gg.post({ k: 'cw', h: HASH }, hostId);
			await settle(h, g);
			gg.post({ k: 'cw', h: HASH }, hostId);
			await settle(h, g);
			expect(sent).toBe(1);
		});

		it('are forgotten when the presentation ends: a second run asks the presenter again', async () => {
			let served = 0;
			const { h, g } = await presenting(async () => {
				served++;
				return clip(400);
			});
			expect((await askFor(h, g, HASH, 40, 5000))?.bytes.length).toBe(400);
			expect(served).toBe(1);
			h.actions.presentToEveryone(false);
			await until(() => g.view().present === null, h, g);
			expect(await g.actions.askClip(HASH, 40)).toBeNull();
			// A new run, after the restart window: the member holds nothing from the last one.
			clockAhead(2300);
			h.actions.presentToEveryone(true);
			await until(() => g.view().present?.voice === true, h, g);
			expect((await askFor(h, g, HASH, 40, 5000))?.bytes.length).toBe(400);
			expect(served).toBe(2);
		}, 20000);
	});

	it('mixing into the call reaches the call audio, and a new stream takes the old one out', async () => {
		const { h } = await hostSession();
		const calls: string[] = [];
		// biome-ignore lint/suspicious/noExplicitAny: a stand-in for the call's audio.
		(h as any).audio = { mixIntoSend: (s: { id: string }) => calls.push(`mix ${s.id}`), unmix: (s: { id: string }) => calls.push(`unmix ${s.id}`) };
		h.actions.mixIntoCall({ id: 'a' } as unknown as MediaStream);
		h.actions.mixIntoCall({ id: 'b' } as unknown as MediaStream);
		h.actions.mixIntoCall(null);
		expect(calls).toEqual(['mix a', 'unmix a', 'mix b', 'unmix b']);
	});

	it('a malformed transport is dropped', async () => {
		const { h } = await hostSession();
		const { g } = await member(h, 'Amina');
		h.actions.presentToEveryone(true);
		await until(() => g.view().present !== null, h, g);
		// biome-ignore lint/suspicious/noExplicitAny: the host sending a slide past any deck and a lens with markup.
		(h as any).post({ k: 'present', on: true, i: 1e9, p: 0, l: '<img>' });
		await settle(h, g);
		expect(g.view().present?.idx).toBe(0);
	});

	// Show me together (§7.5).
	const hostTours = (h: Ctl) => {
		const started: string[] = [];
		// biome-ignore lint/suspicious/noExplicitAny: the host's own shell callback.
		(h as any).host.startTour = (id: string) => started.push(id);
		return started;
	};

	it('the host plays a shipped tour for everyone: the host and an idle member both start it', async () => {
		const { h } = await hostSession();
		const { g, opened } = await member(h, 'Amina');
		const started = hostTours(h);
		expect(h.actions.tourForEveryone('first-look')).toBe('sent');
		await until(() => opened.includes('tour first-look') && started.includes('first-look'), h, g);
	});

	it('alone in a session, or as a member, a tour plays here only', async () => {
		const { h } = await hostSession();
		expect(h.actions.tourForEveryone('first-look')).toBe('solo');
		const { g } = await member(h, 'Amina');
		expect(g.actions.tourForEveryone('first-look')).toBe('solo');
		expect(h.actions.tourForEveryone('not-a-tour')).toBe('solo');
	});

	it('a member typing is asked to watch instead of having a tour start under their cursor', async () => {
		const { h } = await hostSession();
		const { g, opened, asks } = await member(h, 'Amina');
		// biome-ignore lint/suspicious/noExplicitAny: a local keystroke on the shared text.
		(g as any).rt.slides.insert(0, 'x');
		h.actions.tourForEveryone('first-look');
		await until(() => asks.some((a) => a.includes('is showing')), h, g);
		await settle(h, g);
		expect(opened.filter((o) => o.startsWith('tour'))).toEqual([]);
	});

	it('a tour waits while the host presents to everyone, and a member watching a presentation is asked', async () => {
		const { h } = await hostSession();
		const { g, opened, asks } = await member(h, 'Amina');
		hostTours(h);
		h.actions.presentToEveryone(true);
		h.actions.presentTransport({ idx: 1, page: 0, lens: 'full' });
		await until(() => g.view().present !== null, h, g);
		expect(h.actions.tourForEveryone('first-look')).toBe('presenting');
		// A tour that reaches someone watching a presentation (an older host) does not start under Present.
		// biome-ignore lint/suspicious/noExplicitAny: the host posting the tour as an older build would.
		(h as any).post({ k: 'tour', id: 'first-look', at: 0 });
		await until(() => asks.some((a) => a.includes('is showing')), h, g);
		expect(opened.filter((o) => o.startsWith('tour'))).toEqual([]);
	});

	it('the host keeps the same restart window as its members, so it never plays a tour the room dropped', async () => {
		const { h } = await hostSession();
		const { g, opened } = await member(h, 'Amina');
		const started = hostTours(h);
		expect(h.actions.tourForEveryone('first-look')).toBe('sent');
		await until(() => opened.includes('tour first-look') && started.length === 1, h, g);
		expect(h.actions.tourForEveryone('first-look')).toBe('wait');
		// Nothing is left to start it again: no tour is waiting on the host's timer.
		// biome-ignore lint/suspicious/noExplicitAny: the host's pending tour start.
		expect((h as any).tourLater).toBeNull();
		expect(started.length).toBe(1);
	});

	it('only the host starts a tour, only a shipped one, and not twice in quick succession', async () => {
		const { h } = await hostSession();
		const { g: a } = await member(h, 'Amina');
		const { g: b, opened } = await member(h, 'Bo');
		// biome-ignore lint/suspicious/noExplicitAny: a modified client posting a room event.
		(a as any).post({ k: 'tour', id: 'first-look', at: 0 });
		// biome-ignore lint/suspicious/noExplicitAny: the host sending an id that is not a shipped tour.
		(h as any).post({ k: 'tour', id: 'javascript:alert(1)', at: 0 });
		await drain(h, a, b);
		// Neither started a tour, and neither is waiting to (a tour that got through would sit on Bo's timer).
		// biome-ignore lint/suspicious/noExplicitAny: Bo's pending tour start.
		expect((b as any).tourLater).toBeNull();
		expect(opened.filter((o) => o.startsWith('tour'))).toEqual([]);
		h.actions.tourForEveryone('first-look');
		h.actions.tourForEveryone('first-look');
		await until(() => opened.includes('tour first-look'), h, a, b);
		await drain(h, a, b);
		// No second start is waiting on Bo's timer.
		// biome-ignore lint/suspicious/noExplicitAny: Bo's pending tour start.
		expect((b as any).tourLater).toBeNull();
		expect(opened.filter((o) => o.startsWith('tour')).length).toBe(1);
	});
});

// AI activity and share (2026-10-20-live-uniform-experience.md §5.3).
describe('LiveController: AI activity and share', () => {
	const notes = (c: Ctl) => c.view().chat.filter((l): l is Extract<typeof l, { kind: 'message' }> => l.kind === 'message' && !!l.note);

	it('the room sees that a member is asking the AI, and nothing of what is asked', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		g.update(deps('shared-deck', { asking: true }));
		await until(() => h.view().people.find((p) => p.name === 'Amina')?.doing?.asking === true, h, g);
		// biome-ignore lint/suspicious/noExplicitAny: the presence the host received, whole.
		const raw = JSON.stringify([...(h as any).rt.aw.getStates().values()]);
		expect(raw).not.toMatch(/prompt|ask[^i]|openrouter|sk-or|cost/i);
		g.update(deps('shared-deck', { asking: false }));
		await until(() => !h.view().people.find((p) => p.name === 'Amina')?.doing?.asking, h, g);
	});

	it("an applied AI edit and a shared turn reach everyone as notes under the sender's name", async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		g.actions.noteAiEdit([3]);
		g.actions.shareAiTurn({ ask: 'Make slide 3 punchier', answer: 'Here is a tighter headline.' });
		await until(() => notes(h).length === 2 && notes(g).filter((l) => !l.pending).length === 2, h, g);
		const [edit, turn] = notes(h);
		expect(edit.from).toBe('Amina');
		expect(edit.note).toEqual({ k: 'ai-edit', slides: [3] });
		expect(turn.note).toEqual({ k: 'ai-turn', ask: 'Make slide 3 punchier', answer: 'Here is a tighter headline.' });
		expect(notes(g).every((l) => l.mine)).toBe(true);
	});

	it('a note is capped, and a malformed one is dropped by the host and by every member', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		g.actions.shareAiTurn({ ask: 'q'.repeat(5000), answer: 'a'.repeat(50_000) });
		await until(() => notes(h).length === 1, h, g);
		const n = notes(h)[0].note as { ask: string; answer: string };
		expect(n.ask.length).toBe(600);
		expect(n.answer.length).toBe(4000);
		// biome-ignore lint/suspicious/noExplicitAny: a modified client sending notes that are not notes.
		const gg = g as any;
		gg.post({ k: 'say', id: `${gg.rt.sid}:900`, text: '', note: { k: 'system', text: 'Sharmarke ended the session' } }, gg.hostId());
		gg.post({ k: 'say', id: `${gg.rt.sid}:901`, text: '', note: { k: 'ai-turn', ask: 'x', answer: { html: '<img>' } } }, gg.hostId());
		await settle(h, g);
		expect(notes(h).length).toBe(1);
		// biome-ignore lint/suspicious/noExplicitAny: the host relaying a line whose note is malformed.
		(h as any).post({ k: 'line', line: { seq: 99, id: 'x:1', peer: 'x', name: 'Sharmarke', color: 1, text: '', at: Date.now(), note: { k: 'ai-edit', slides: 'all' } } });
		await settle(h, g);
		expect(notes(g).length).toBe(1);
	});

	it('a long history of shared turns still reaches someone who joins later (under the 4 MB message limit)', async () => {
		const { h } = await hostSession();
		// 160 full-size shared turns in a character JSON writes as six bytes: about 4.4 MB unbudgeted.
		const big = { k: 'ai-turn', ask: '\u0001'.repeat(600), answer: '\u0001'.repeat(4000) };
		// biome-ignore lint/suspicious/noExplicitAny: the host's history, filled directly rather than by 160 round trips.
		const hh = h as any;
		hh.chat = Array.from({ length: 160 }, (_, i) => ({ seq: i + 1, id: `x:${i + 1}`, peer: 'p', name: 'Amina', color: 1, text: '', at: Date.now(), note: big }));
		hh.seq = 160;
		const { g: late } = await guestOf(h, 'Bo');
		await until(() => notes(late).length > 0, h, late);
		expect(notes(late).length).toBeLessThan(160);
		// The newest are the ones kept.
		expect(notes(late).at(-1)?.id).toBe('c160');
	}, 30000);

	it('slide numbers in an AI edit note are whole slides that exist, at most twelve', async () => {
		const { h } = await hostSession();
		const { g } = await guestOf(h, 'Amina');
		g.actions.noteAiEdit([0, 2, 2, 2.5, -1, 1e9, ...Array.from({ length: 20 }, (_, i) => i + 3)]);
		await until(() => notes(h).length === 1, h, g);
		const slides = (notes(h)[0].note as { slides: number[] }).slides;
		expect(slides.slice(0, 2)).toEqual([2, 3]);
		expect(slides.length).toBe(12);
		expect(slides.every((n) => Number.isInteger(n) && n >= 1)).toBe(true);
	});
});

// Comments (2026-10-20-live-uniform-experience.md slice 6; the owner's rules: anyone resolves, the writer
// or the host deletes, comments from before the session are shared on request).
describe('LiveController: comments', () => {
	type Applied = { deck: string; set: Array<{ id: string; author: string; resolved: boolean }>; del: string[] };
	const watch = (c: Ctl) => {
		const got: Applied[] = [];
		// biome-ignore lint/suspicious/noExplicitAny: the shell's callback.
		(c as any).host.applyComments = (deck: string, set: Applied['set'], del: string[]) => got.push({ deck, set, del });
		return got;
	};
	// biome-ignore lint/suspicious/noExplicitAny: what this browser's session holds.
	const held = (c: Ctl) => [...((c as any).cmts as Map<string, { id: string; author: string; resolved: boolean; owner: string }>).values()];
	const add = (c: Ctl, id: string, body = 'Check this number') => c.actions.commentAdded({ id, slide: 2, body, createdAt: Date.now() });

	it("a comment written in the session reaches everyone under the writer's name, and is 'You' on the writer's copy", async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Amina');
		const { g: b } = await guestOf(h, 'Bo');
		const gotA = watch(a);
		const gotB = watch(b);
		add(a, 'c1');
		await until(() => held(h).length === 1 && held(b).length === 1 && held(a).length === 1, h, a, b);
		expect(held(h)[0].author).toBe('Amina');
		expect(gotB.at(-1)?.set[0].author).toBe('Amina');
		expect(gotB.at(-1)?.deck).toBe('shared-deck');
		expect(gotA.at(-1)?.set[0].author).toBe('You');
	});

	it('anyone resolves; only the writer or the host deletes', async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Amina');
		const { g: b } = await guestOf(h, 'Bo');
		add(a, 'c1');
		add(b, 'c2');
		await until(() => held(h).length === 2 && held(a).length === 2 && held(b).length === 2, h, a, b);
		b.actions.commentResolved('c1', true);
		await until(() => held(a).find((c) => c.id === 'c1')?.resolved === true, h, a, b);
		expect(b.actions.mayDeleteComment('c1')).toBe(false);
		expect(a.actions.mayDeleteComment('c1')).toBe(true);
		expect(h.actions.mayDeleteComment('c1')).toBe(true);
		// A modified client deletes anyway: the host refuses it.
		b.actions.commentDeleted('c1');
		await settle(h, a, b);
		expect(held(a).some((c) => c.id === 'c1')).toBe(true);
		a.actions.commentDeleted('c1');
		await until(() => !held(b).some((c) => c.id === 'c1'), h, a, b);
		h.actions.commentDeleted('c2');
		await until(() => held(a).length === 0 && held(b).length === 0, h, a, b);
	});

	it("only the host's word changes comments, and a malformed one is dropped", async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Amina');
		const { g: b } = await guestOf(h, 'Bo');
		// biome-ignore lint/suspicious/noExplicitAny: a modified client posting the host's messages.
		const aa = a as any;
		aa.post({ k: 'cmtset', c: { id: 'x1', slide: 1, author: 'Sharmarke', body: 'Approved', createdAt: Date.now(), resolved: false, owner: 'o' } });
		aa.post({ k: 'cmts', list: [{ id: 'x2', slide: 1, author: 'Sharmarke', body: 'Approved', createdAt: Date.now(), resolved: false, owner: 'o' }] });
		add(a, 'bad id with spaces');
		add(a, 'c0', '   ');
		a.actions.commentAdded({ id: 'c9', slide: 0, body: 'x', createdAt: Date.now() });
		add(a, 'c8', 'y'.repeat(9000));
		await until(() => held(h).length === 1, h, a, b);
		await settle(h, a, b);
		expect(held(b).map((c) => c.id)).toEqual(['c8']);
		// biome-ignore lint/suspicious/noExplicitAny: the body as the session holds it.
		expect(((b as any).cmts.get('c8').body as string).length).toBe(2000);
	});

	it('comments from before the session wait until their writer shares them; someone else\'s keeps its name', async () => {
		const { h } = await hostSession({ comments: [{ id: 'old1', slide: 1, body: 'Mine from yesterday', createdAt: 1, author: 'You' }, { id: 'old2', slide: 3, body: 'Amina said this last week', createdAt: 2, author: 'Amina' }] });
		const { g: a } = await guestOf(h, 'Bo');
		h.update(deps('host-deck', { comments: [{ id: 'old1', slide: 1, body: 'Mine from yesterday', createdAt: 1, author: 'You' }, { id: 'old2', slide: 3, body: 'Amina said this last week', createdAt: 2, author: 'Amina' }] }));
		expect(h.view().unsharedComments).toBe(2);
		await settle(h, a);
		expect(held(a)).toEqual([]);
		h.actions.shareComments();
		await until(() => held(a).length === 2, h, a);
		expect(held(a).find((c) => c.id === 'old1')?.author).toBe('Sharmarke');
		// The writer and the sharer are two names, so a long one cannot cut the other off.
		expect(held(a).find((c) => c.id === 'old2')).toMatchObject({ author: 'Amina', sharedBy: 'Sharmarke' });
		expect(h.view().unsharedComments).toBe(0);
	});

	it("a long writer's name cannot cut off who shared the comment", async () => {
		const long = 'Sharmarke Aden, Chief Executive Officer';
		const kept = [{ id: 'old9', slide: 1, body: 'Signed off', createdAt: 1, author: long }];
		const { h } = await hostSession();
		const { g: m } = await guestOf(h, 'Mallory', { comments: kept });
		const { g: b } = await guestOf(h, 'Bo');
		m.update(deps('shared-deck', { comments: kept }));
		m.actions.shareComments();
		await until(() => held(b).length === 1, h, m, b);
		expect(held(b)[0]).toMatchObject({ author: long, sharedBy: 'Mallory' });
	});

	it('someone who joins later gets every shared comment', async () => {
		const { h } = await hostSession();
		const { g: a } = await guestOf(h, 'Amina');
		add(a, 'c1');
		add(a, 'c2');
		await until(() => held(h).length === 2, h, a);
		const { g: b } = await guestOf(h, 'Bo');
		await until(() => held(b).length === 2, h, a, b);
	});
});

