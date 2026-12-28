import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGENTS_MARK, inlineAgents } from '../../../../../lib/core/frame-agents.mjs';
import { slideBox } from '../../../playground/frame-css.js';
import { buildStageDoc as buildStageDocTags, canDelegateFullscreen, createStageController } from './stage-window.js';

// The Stage's agents ride in a same-origin file (frame-agents.mjs): the document names them with
// data-carrying tags. These cells read and run the agents' code, so they see the document with each
// tag replaced by exactly what it runs.
// biome-ignore lint/suspicious/noExplicitAny: the wrapper passes buildStageDoc's own options through untouched.
const buildStageDoc = (opts: any): string => inlineAgents(buildStageDocTags(opts));

describe('stage-window — buildStageDoc', () => {
	it('wraps the deck HTML into a self-contained, postMessage-driven stage', () => {
		const doc = buildStageDoc({ html: '<article class="feybon"><section>A</section></article>', width: 1280, height: 720, bg: '#111', css: '.k{color:red}', runtimeUrl: '/runtime.js', a11yDefs: '<svg id="a11y"></svg>' });
		expect(doc).toContain('<section>A</section>');
		expect(doc).toContain('.k{color:red}');
		expect(doc).toContain('/runtime.js');
		// No diagram library tag, ever: the runtime's plugin host loads Mermaid beside the runtime.
		expect(doc).not.toMatch(/<script[^>]+mermaid/i);
		expect(doc).toContain('<svg id="a11y"></svg>');
		// The pv-driven show() contract the console postMessages to.
		expect(doc).toContain('e.data.pv');
		expect(doc).toContain('background:#111');
	});
	it('seals the stage with a nonce script-src, and stamps every script it writes (3048-p10)', () => {
		// A drawn fence and a state-chart model, so the preload and the dagre tag are written too.
		const html = '<pre><code class="language-mermaid">flowchart LR</code></pre><div data-sc-model="{}"></div>';
		const doc = buildStageDoc({ html, width: 100, height: 100, bg: '#000', css: '', runtimeUrl: '/r.js', dagreUrl: '/dagre.js', standalone: true });
		const nonce = /script-src 'nonce-([^']+)'/.exec(doc)?.[1];
		expect(nonce, 'the policy names a nonce').toBeTruthy();
		const scripts = doc.match(/<script\b[^>]*>/gi) ?? [];
		expect(scripts.length).toBeGreaterThanOrEqual(5);
		for (const tag of scripts) expect(tag, tag).toContain(`nonce="${nonce}"`);
		for (const tag of doc.match(/<link\b[^>]*\bas="script"[^>]*>/gi) ?? []) expect(tag, tag).toContain(`nonce="${nonce}"`);
		// A script the sanitizer missed would carry no nonce: the deck's markup never sees it.
		expect(buildStageDoc({ html: '<i>x</i>', width: 1, height: 1, bg: '#000', css: '', runtimeUrl: '/r.js' })).toContain(`'nonce-${nonce}'`);
	});
	// The controller writes this document with `document.write`, which stops at a `<script src>`
	// until the file loads, and `toggle()` asks `isOpen()` (is `#fey-stage` there?) the moment the
	// write returns. A file-loaded tag ahead of the marker made every Stage open also raise
	// "Allow pop-ups…" in Chromium and WebKit (stage-window.spec.ts, the hand-close cell).
	it('parses #fey-stage before any script it has to fetch, so isOpen() holds the moment it is written', () => {
		const html = '<pre><code class="language-mermaid">flowchart LR</code></pre><div data-sc-model="{}"></div>';
		for (const standalone of [false, true]) {
			const doc = buildStageDocTags({ html, width: 100, height: 100, bg: '#000', css: '', runtimeUrl: '/r.js', dagreUrl: '/dagre.js', standalone });
			const marker = doc.indexOf('id="fey-stage"');
			expect(marker, 'the marker is written').toBeGreaterThan(0);
			const fetched = [...doc.matchAll(/<script\b[^>]*\bsrc=/gi)].map((m) => m.index ?? -1);
			expect(fetched.length, 'the agents, dagre and the runtime are all file-loaded').toBeGreaterThanOrEqual(5);
			expect(Math.min(...fetched), `standalone=${standalone}`).toBeGreaterThan(marker);
		}
	});
	it('omits the katex tag when not supplied, and never writes a Mermaid tag', () => {
		// A deck with no diagram must not pull a multi-hundred-KB script into the room's window —
		// and now no deck does from here: the Mermaid plugin's library is loaded by the runtime's
		// plugin host, beside the runtime, only when the stage holds a fence.
		const doc = buildStageDoc({ html: '<i>x</i>', width: 100, height: 100, bg: '#000', css: '', runtimeUrl: '/r.js' });
		expect(doc).not.toContain('stylesheet');
		expect(doc).not.toContain('mermaid');
		expect(doc).toContain('/r.js');
		// …and the positive control, so the cell cannot pass by emitting nothing at all.
		const withMath = buildStageDoc({ html: '<span class="katex">x</span>', width: 100, height: 100, bg: '#000', css: '', runtimeUrl: '/r.js' });
		expect(withMath).toContain('<link rel="stylesheet" href="/katex/katex.min.css">');
		const withDiagram = buildStageDoc({ html: '<pre><code class="language-mermaid">flowchart LR</code></pre>', width: 100, height: 100, bg: '#000', css: '', runtimeUrl: '/r.js' });
		expect(withDiagram).not.toMatch(/<script[^>]+mermaid/i);
	});
	// The Stage is the third builder that can stamp `data-feybon-diagrams`, and it was the
	// one with nothing pinning it. `mermaid.css` withholds an un-tagged Mermaid fence's ink
	// only under that attribute, so the promise has to follow something that will draw it: a
	// runtime loaded from a URL (whose plugin host fetches the library beside it) into a stage
	// that holds a fence. Without either, a fence it cannot render would go invisible in front
	// of an audience. See engineering/decisions/2026-09-05-diagram-fence-flash.md §4A.
	it('claims diagrams only for a fence it has a runtime URL to draw', () => {
		const fence = '<pre><code class="language-mermaid">flowchart LR</code></pre>';
		const base = { width: 100, height: 100, bg: '#000', css: '' } as const;
		expect(buildStageDoc({ ...base, html: fence, runtimeUrl: '/r.js' })).toMatch(/<html[^>]* data-feybon-diagrams[ >]/);
		// The runtime alone is not the precondition — a deck with no fence has nothing to draw…
		expect(buildStageDoc({ ...base, html: '<i>x</i>', runtimeUrl: '/r.js' })).not.toContain('data-feybon-diagrams');
		// …and a fence with no runtime URL has nothing to draw it.
		expect(buildStageDoc({ ...base, html: fence, runtimeUrl: '' })).not.toContain('data-feybon-diagrams');
	});

	it('binds the inlined fit kernel to the names its call sites use (the stage-crop guard)', () => {
		// The fit inlines fitScale/padInset via Function.toString(); the bundler renames the
		// imports, so a BARE `${fn.toString()}` printed a renamed/anonymous body while the call
		// sites used the literal names → `fit()` threw "padInset is not defined" and the slide
		// never scaled (the long-standing stage crop). The `var name = …` binding is what
		// keeps the names alive — assert both the binding AND the call sites, so a revert to the
		// bare form fails here instead of silently re-cropping every projected deck.
		const doc = buildStageDoc({ html: '<article class="feybon"><section>A</section></article>', width: 1280, height: 720, bg: '#000', css: '', runtimeUrl: '/r.js' });
		expect(doc).toMatch(/var fitScale\s*=\s*function|var fitScale\s*=\s*\(/);
		expect(doc).toMatch(/var padInset\s*=\s*function|var padInset\s*=\s*\(/);
		expect(doc).toContain('padInset(');
		expect(doc).toContain('fitScale(');
	});
	it('pins the slide box, which also turns text autosizing off (#4689)', () => {
		const doc = buildStageDoc({ html: '<i>x</i>', width: 1280, height: 720, bg: '#000', css: '', runtimeUrl: '/r.js' });
		expect(doc).toContain(slideBox(1280, 720));
		expect(doc).toContain('html{-webkit-text-size-adjust:100%;text-size-adjust:100%}');
	});
	it('drives a private #fey-film filmstrip clipped to the current slide (never the engine sections)', () => {
		// The stage scales + translates OUR OWN #fey-film wrapper and hides the non-current
		// sections, rather than transforming the engine's <section>s (which the engine re-manages).
		const doc = buildStageDoc({ html: '<article class="feybon"><section>A</section><section>B</section></article>', width: 1280, height: 720, bg: '#000', css: '', runtimeUrl: '/r.js' });
		expect(doc).toContain('id="fey-film"');
		expect(doc).toContain('scale(');
		expect(doc).toContain('translateY(');
		expect(doc).toContain('.style.visibility'); // only the current slide paints
	});
	it('fits the slide to #fey-view, the box the audience chrome floats over', () => {
		// The chrome floats over the slide's bottom edge (owner, 2026-12-05), so #fey-view is the
		// whole window; the fit reads it, and where the chrome sits stays a stylesheet decision.
		const doc = buildStageDoc({ html: '<i>x</i>', width: 1280, height: 720, bg: '#000', css: '', runtimeUrl: '/r.js', standalone: true });
		expect(doc).toContain('id="fey-view"');
		expect(doc).toContain('getElementById("fey-view")');
	});
});

describe('stage-window — buildStageDoc({ standalone })', () => {
	const plain = () => buildStageDoc({ html: '<i>x</i>', width: 1280, height: 720, bg: '#000', css: '', runtimeUrl: '/r.js' });
	const solo = () => buildStageDoc({ html: '<i>x</i>', width: 1280, height: 720, bg: '#000', css: '', runtimeUrl: '/r.js', standalone: true });

	it('adds the two empty audience-chrome hosts and their sheet', () => {
		const doc = solo();
		expect(doc).toContain('id="fey-cc"');
		expect(doc).toContain('id="fey-rail"');
		// EMPTY — the console portals React into them; nothing in this document writes there.
		expect(doc).toContain('<div id="fey-cc" class="fey-cc-over"></div>');
		expect(doc).toContain('.fey-cc-band');
		expect(doc).toContain('.fey-rail-seg');
	});
	it('announces itself to its opener and reports its own close', () => {
		const doc = solo();
		expect(doc).toContain('tell("ready")');
		expect(doc).toContain('tell("closed")');
		// Every beat also says whether this browser can go full screen and whether it is, for the console's Fill Stage.
		expect(doc).toContain('{stage:k,tok:TOK,fs:fsOn(),full:!!fsEl()}');
		// Both spellings of the Fullscreen API: iPad Safari may offer only the `webkit` one (owner's iPad, 2026-12-09).
		expect(doc).toContain('document.fullscreenEnabled||document.webkitFullscreenEnabled');
		expect(doc).toContain('r.requestFullscreen||r.webkitRequestFullscreen');
		expect(doc).toContain('"webkitfullscreenchange"');
		expect(doc).toContain('"fullscreenchange"');
		// pagehide AS WELL AS unload: `unload` is on Chrome's deprecation path and does not
		// fire for a discarded tab, and neither alone covers every way a window goes away.
		expect(doc).toContain('"pagehide"');
		// And it posts to a TARGETED origin, never `'*'` — the window may not be ours by then.
		expect(doc).toContain('OP.postMessage({stage:k,tok:TOK,fs:fsOn(),full:!!fsEl()},OR)');
	});
	it('fills by the mode the console sends, from its own opener only, with a pill and a tap layer (§16)', () => {
		const doc = solo();
		// Only the opener can set the mode or ask, and only from our origin.
		expect(doc).toContain('if(e.origin!==OR||e.source!==OP||!e.data)return;');
		// Pill mode draws the pill where this window can fill, and the one-line note where it cannot (owner, 2026-12-20).
		expect(doc).toContain('if(e.data.fillMode){mode=String(e.data.fillMode);if(mode==="pill"){if(fsOn())showPill();else showNote()}else hidePill();return}');
		expect(doc).toContain('data-stage-cannot');
		// The fade waits for a mouse to reach the Stage (`met`), so the pill is not gone before anyone looks.
		expect(doc).toContain('if(pill&&hover&&met)pill.n.style.opacity="0"');
		expect(doc).toContain('data-stage-ask');
		// The request rides the CLICK on a tap layer (iPadOS gives touchend no activation; iOS sends a tap's click only over
		// an element it reads as clickable, §15.6), never a touchend.
		expect(doc).toContain('pad.addEventListener("click",go)');
		expect(doc).toContain('cursor:pointer');
		expect(doc).not.toContain('addEventListener("touchend",go,true)');
		// The idle rule that hides the pointer skips the asking Stage's tap layer, or `cursor:none!important` would win.
		expect(doc).toContain('root.setAttribute("data-stage-asking","")');
		// Each property is saved and restored alone: a WebKit without unprefixed `userSelect` would otherwise get "undefined".
		expect(doc).toContain('root.style.webkitUserSelect=pill.w;root.style.userSelect=pill.u');
		// Any exit from full screen brings the pill back; full screen takes it away.
		expect(doc).toContain('function fsChanged(){if(fsEl())hidePill();else showPill();');
		// No 20 s timer: the pill stays until the Stage fills (owner, 2026-12-18).
		expect(doc).not.toContain('setTimeout(unask,20000)');
	});
	it('drives the deck with the SHARED input kernel, not a hand-rolled twin', () => {
		// REVERSED, deliberately. The first cut bound exactly one key on the theory that
		// "the room does not drive the deck" — which is wrong for the case that actually
		// happens: the presenter standing at the machine the Stage is on. A projected window
		// you cannot operate is not safer, it is just inert.
		//
		// What matters is WHICH implementation drives it. Two surfaces reading gestures from
		// two hand-rolled readers is exactly the drift `present-transport.mjs` exists to
		// prevent, so the kernel travels by `.toString()` — the same trip `fitScale` already
		// takes, kept viable by `test/unit/export/inlinable-kernels.test.js`.
		const doc = solo();
		expect(doc).toContain('requestFullscreen');
		for (const k of ['keyAction', 'swipeAction', 'createWheelGate', 'createZoomGesture', 'PRESENT_KEYMAP']) {
			expect(doc, `${k} must be inlined, not reimplemented`).toContain(k);
		}
		// NAME PRESENCE IS NOT THE TEST — that is what made the first draft of this cell
		// vacuous. `toContain('keyAction')` is satisfied by `var keyAction=function(k,m){return
		// m[k]}` — a twin with the exact defect the real kernel's `Object.hasOwn` exists to
		// prevent — and by a `swipeAction` with no threshold at all. Both were dropped in and
		// this cell stayed green. So RUN the emitted kernel and assert its BEHAVIOR, which is
		// the idiom `test/unit/export/inlinable-kernels.test.js` already uses.
		const block = doc.slice(doc.indexOf('var fitScale='), doc.indexOf('};\nvar PRESENT_KEYMAP') + 2);
		const map = JSON.parse(doc.slice(doc.indexOf('var PRESENT_KEYMAP=') + 'var PRESENT_KEYMAP='.length).slice(0, doc.slice(doc.indexOf('var PRESENT_KEYMAP=') + 'var PRESENT_KEYMAP='.length).indexOf('};') + 1));
		const k = new Function(`${block}; return { keyAction, swipeAction, createWheelGate, createZoomGesture };`)() as {
			keyAction: (key: string, map: Record<string, string>) => string | undefined;
			swipeAction: (o: { dx: number; dy: number }) => string | null;
			createWheelGate: () => (dx: number, dy: number, now: number) => string | null;
			createZoomGesture: (o: { min: number; max: number }) => {
				down: (p: { x: number; y: number }[]) => void;
				move: (p: { x: number; y: number }[], v: { w: number; h: number }) => string | null;
				up: (rest: number) => { swipeBlocked: boolean };
			};
		};
		// The real `keyAction` is own-property only; a raw `m[k]` twin returns a function here.
		expect(k.keyAction('ArrowRight', map)).toBe('next');
		expect(k.keyAction('toString', map)).toBeUndefined();
		// The real `swipeAction` has a threshold and an axis ratio; a twin that reads the sign
		// of `dx` turns the deck on every stray tap and on every vertical scroll.
		expect(k.swipeAction({ dx: -80, dy: 0 })).toBe('next');
		expect(k.swipeAction({ dx: -6, dy: 0 })).toBeNull();
		expect(k.swipeAction({ dx: 0, dy: -80 })).toBeNull();
		// The real wheel gate has a threshold AND a cooldown, so a scroll inertia tail cannot
		// run the deck to the end.
		const gate = k.createWheelGate();
		expect(gate(0, 60, 1000)).toBe('next');
		expect(gate(0, 60, 1010)).toBeNull();
		// And the finger counter refuses a swipe that was ever a pinch.
		const z = k.createZoomGesture({ min: 1, max: 1 });
		z.down([{ x: 0, y: 0 }]);
		z.down([
			{ x: 0, y: 0 },
			{ x: 90, y: 0 },
		]);
		z.move(
			[
				{ x: 0, y: 0 },
				{ x: 200, y: 0 },
			],
			{ w: 1280, h: 720 },
		);
		expect(z.up(1).swipeBlocked, 'a pinch must never be measured as a swipe').toBe(true);
		// The keymap is inlined BESIDE keyAction and passed explicitly, because keyAction
		// defaults that argument to a module-scope constant that does not survive inlining.
		expect(doc).toContain('keyAction(e.key,PRESENT_KEYMAP)');
		// And it posts an ACTION, never an index: the console owns `idx`, so a gesture here
		// and a keypress there cannot race to different answers.
		expect(doc).toContain('stage:"nav"');
		expect(doc).not.toMatch(/stage:"nav".{0,40}pv:/);
	});

	it('carries no controls, and floats its audience chrome over the slide', () => {
		// The owner's ask (2026-12-05): the Stage is the slide and nothing else. The console is
		// the transport; this window answers keys, wheel, swipe, `f` and a double-click without
		// drawing a button for any of them.
		const doc = solo();
		expect(doc).not.toContain('fey-ctl');
		expect(doc).not.toContain('aria-label="Full screen"');
		// No double-click toggle: a double-click on an interactive deck is the deck's (owner, 2026-12-18, §16).
		expect(doc).not.toContain('"dblclick"');
		// Over the slide, not a row beneath it: the slide fits the whole window.
		expect(doc).toMatch(/#fey-chrome\{position:absolute;/);
		// Captions as the closed-caption plate Present's immersive layout draws.
		expect(doc).toContain('id="fey-cc" class="fey-cc-over"');
		// The rail is hidden at rest and shown by the agent for a beat.
		expect(doc).toMatch(/#fey-rail\{opacity:0;/);
		expect(doc).toContain('data-stage-ready');
	});
	it('leaves the iframe hosts exactly as they were — every addition is opener-gated', () => {
		// ONE document, two hosts. `window.opener` is null in an iframe, so the handshake and
		// the `f` key are inert there — but the CHROME must not even be emitted, or the
		// console's own slide card would grow a rail inside itself.
		const doc = plain();
		expect(doc).not.toContain('id="fey-cc"');
		expect(doc).not.toContain('id="fey-rail"');
		expect(doc).not.toContain('.fey-rail-seg');
		// …nor the Stage-only rules: the floating rail's fade and the idle pointer.
		expect(doc).not.toContain('html.fey-idle,');
		expect(doc).not.toContain('#fey-rail{opacity:0');
		expect(doc).toContain('if(window.opener)'); // the gate itself still ships
	});
});

// A fake second window, as window.open would return.
//
// `getElementById` is not decoration. The controller decides whether the Stage is still
// OURS by looking for a marker every document it writes carries (`#fey-stage` for the
// deck, `#fey-holding` for the "Preparing the stage…" page) — because a URL cannot answer
// it: `window.open('')` reports `about:blank` at the instant it opens and the opener's href
// once written into. A page the window was NAVIGATED to carries neither marker, which is
// what `navigateSameOrigin` models below.
function fakeWindow() {
	const state = { ours: true };
	return {
		__state: state,
		document: {
			open: vi.fn(),
			write: vi.fn(),
			close: vi.fn(),
			getElementById: vi.fn((id: string) => (state.ours && (id === 'fey-stage' || id === 'fey-holding') ? ({} as HTMLElement) : null)),
			documentElement: { requestFullscreen: vi.fn(() => Promise.reject(new Error('no activation'))) },
		},
		postMessage: vi.fn(),
		closed: false,
		moveTo: vi.fn(),
		resizeTo: vi.fn(),
		close: vi.fn(function (this: { closed: boolean }) {
			this.closed = true;
		}),
	};
}
/** The presenter clicked a link in the deck, or pressed F5: a real document, none of ours. */
function navigateSameOrigin(win: ReturnType<typeof fakeWindow>) {
	win.__state.ours = false;
}
/** …or the link was off-site: touching `document` now THROWS, exactly as Chromium does. */
function navigateCrossOrigin(win: ReturnType<typeof fakeWindow>) {
	Object.defineProperty(win, 'document', {
		get() {
			throw new DOMException('Blocked a frame', 'SecurityError');
		},
		configurable: true,
	});
}
// Deliver a message to the controller's window listener with a forgeable `source`
// (jsdom's MessageEvent coerces `source` to null, so build a plain event).
/**
 * A `message` the controller will see. `origin` defaults to OURS, because that is what a
 * real Stage posts with: the document is written into `about:blank`, which INHERITS the
 * opener's origin (measured in Chromium). Pass a foreign one to play the page that
 * navigated our Stage away.
 */
function postFromStage(data: unknown, source: unknown, origin: string = location.origin) {
	const ev = new Event('message');
	Object.defineProperty(ev, 'data', { value: data, configurable: true });
	Object.defineProperty(ev, 'source', { value: source, configurable: true });
	Object.defineProperty(ev, 'origin', { value: origin, configurable: true });
	window.dispatchEvent(ev);
}
/** What was written into the window, newest last. */
const writes = (win: ReturnType<typeof fakeWindow>) => win.document.write.mock.calls.map((c) => String(c[0]));

describe('stage-window — createStageController', () => {
	afterEach(() => {
		// TIMERS TOO, and in `afterEach` rather than at the end of each cell. `restoreAllMocks`
		// does not touch them, and a cell that installs fake timers and then FAILS never
		// reaches its own `useRealTimers()` — so one red cell would hang or corrupt every
		// later cell in the file, and the first real failure on this surface would arrive
		// disguised as a cascade. (`1324-test-order-independence` is the same lesson.)
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	// THE READY DEADLINE. A deck document that never says `ready` would leave the console's captions and rail on neither
	// surface (the console let go of them on the press), so the controller reports it once, and only for a deck document
	// still unanswered in a window still ours. Fake timers: the deadline is twenty seconds of product time.
	it('reports a deck document that never says ready, and only that one', () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onStuck = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost: vi.fn(), onPlaced: vi.fn(), onStuck });
		ctl.toggle();
		vi.advanceTimersByTime(19_999);
		expect(onStuck).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(onStuck).toHaveBeenCalledTimes(1);

		ctl.close();
	});

	it('cancels the ready deadline when the deck says ready', () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onStuck = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost: vi.fn(), onPlaced: vi.fn(), onStuck });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);
		// The window stays open and ours: only the `ready` stands between it and the report.
		vi.advanceTimersByTime(30_000);
		expect(ctl.isOpen()).toBe(true);
		expect(onStuck).not.toHaveBeenCalled();
		ctl.close();
	});

	// A deck already reported `unloaded` (#3307's player watch) has its notice; the ready deadline adds no second one.
	it('does not report a deck as stuck once it was reported unloaded', () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
		const win = fakeWindow();
		// Loaded, with #fey-stage present and no agents mark on <html>: the player is missing.
		Object.assign(win.document, { readyState: 'complete', documentElement: { ...win.document.documentElement, hasAttribute: () => false } });
		(win.document.getElementById as unknown as { mockImplementation: (f: (id: string) => unknown) => void }).mockImplementation((id: string) => (id === 'fey-stage' ? { style: {} } : id === 'fey-holding' ? {} : null));
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onStuck = vi.fn();
		const onLost = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onPlaced: vi.fn(), onStuck });
		ctl.toggle();
		expect(onLost).toHaveBeenCalledWith('unloaded');
		vi.advanceTimersByTime(30_000);
		expect(onStuck).not.toHaveBeenCalled();
		ctl.close();
	});

	it('does not start the ready deadline for the holding page alone', () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onStuck = vi.fn();
		// No deck yet (it is still building): only "Preparing the stage…" goes in, and a slow build is not a dead Stage.
		const ctl = createStageController({ getDoc: () => '', getIndex: () => 0, onChange: vi.fn(), onLost: vi.fn(), onPlaced: vi.fn(), onStuck });
		ctl.toggle();
		vi.advanceTimersByTime(60_000);
		expect(onStuck).not.toHaveBeenCalled();
		ctl.close();
	});

	it('runs the open → holding → doc → ready → show → close lifecycle', async () => {
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onChange = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 2, onChange, onLost: vi.fn(), onPlaced: vi.fn() });

		// Open (user gesture). The HOLDING page goes up synchronously — the room must never
		// watch about:blank while the engine renders — and the deck follows it.
		ctl.toggle();
		expect(window.open).toHaveBeenCalledTimes(1);
		expect(writes(win)[0]).toContain('Preparing the stage');
		expect(writes(win).at(-1)).toBe('<stage/>');
		expect(ctl.isOpen()).toBe(true);
		// NOT yet a live surface: the console holds the window only once it says so.
		expect(onChange).not.toHaveBeenCalled();

		// Nothing is posted before the Stage's fit is listening — the runtime script it waits
		// on is parser-blocking and multi-megabyte, so an early index would land on nothing.
		ctl.show(1);
		// Only the fill-mode probe goes out at open (§16): a message that means nothing to the Stage. No index.
		expect(win.postMessage.mock.calls.map((c: unknown[]) => c[0])).toEqual([{ fillProbe: 1 }]);

		// The Stage announces itself → the current index goes over, and the console adopts it.
		postFromStage({ stage: 'ready' }, win);
		expect(win.postMessage).toHaveBeenCalledWith({ pv: 2, st: null }, location.origin);
		expect(onChange).toHaveBeenLastCalledWith(win);

		// Navigation relays one way only: console → Stage.
		win.postMessage.mockClear();
		ctl.show(3);
		expect(win.postMessage).toHaveBeenCalledWith({ pv: 3, st: null }, location.origin);

		// A message from a FOREIGN source is ignored (the handle check is the trust).
		onChange.mockClear();
		postFromStage({ stage: 'closed' }, {});
		expect(onChange).not.toHaveBeenCalled();

		// The Stage closing tears down. `closed` is set FIRST because this models the window
		// going away for real, and that is the state a closed window reports by the time the
		// beat is handled in the opener-close case (measured — see the classifier's table).
		// It also keeps this cell honest about its own scope: leaving `closed` false would
		// start a loss classification the cell never resolves, and a timer chain outliving the
		// test environment is reported by vitest as an unhandled error beside a green suite.
		win.closed = true;
		postFromStage({ stage: 'closed' }, win);
		expect(onChange).toHaveBeenLastCalledWith(null);
		expect(ctl.isOpen()).toBe(false);
	});

	// The agents file is fetched. One that never ran (a 404 after a deploy, a refused load) left a hidden
	// #fey-stage and no `ready`: a blank projector and a silent console (found by the inversion lens).
	it('shows a deck document that loaded without its agents file, and says so once', () => {
		for (const ran of [false, true]) {
			const win = fakeWindow();
			const stage = { style: { visibility: '' } };
			const marked = { has: ran };
			Object.assign(win.document, { readyState: 'complete' });
			Object.assign(win.document.documentElement, { hasAttribute: (k: string) => k === AGENTS_MARK && marked.has });
			win.document.getElementById = vi.fn((id: string) => (id === 'fey-stage' ? (stage as unknown as HTMLElement) : null));
			vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
			const onLost = vi.fn();
			const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onPlaced: vi.fn() });
			ctl.toggle();
			expect(onLost.mock.calls, `ran=${ran}`).toEqual(ran ? [] : [['unloaded']]);
			expect(stage.style.visibility, `ran=${ran}`).toBe(ran ? '' : 'visible');
			ctl.close();
			vi.restoreAllMocks();
		}
	});
	// Chromium stops parsing a written document at a failed blocking script and never fires `load`, so
	// the deadline is the only answer there. Fake timers: the cell asserts on the order, not the clock.
	it('answers a deck document that never finishes loading at the deadline, and only once', () => {
		vi.useFakeTimers();
		const win = fakeWindow();
		const stage = { style: { visibility: '' } };
		Object.assign(win.document, { readyState: 'loading' });
		Object.assign(win, { addEventListener: vi.fn() });
		Object.assign(win.document.documentElement, { hasAttribute: () => false });
		win.document.getElementById = vi.fn((id: string) => (id === 'fey-stage' ? (stage as unknown as HTMLElement) : null));
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onLost = vi.fn();
		createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onPlaced: vi.fn() }).toggle();
		expect(onLost).not.toHaveBeenCalled();
		vi.advanceTimersByTime(10_000);
		expect(onLost.mock.calls).toEqual([['unloaded']]);
		expect(stage.style.visibility).toBe('visible');
		// …and a `load` that arrives after the deadline does not say it twice.
		for (const [, fn] of (win as unknown as { addEventListener: ReturnType<typeof vi.fn> }).addEventListener.mock.calls) (fn as () => void)();
		expect(onLost).toHaveBeenCalledTimes(1);
	});
	// A SLOW load is not a lost one: the agents wait on any stylesheet before them, and venue Wi-Fi can pass the
	// deadline. Its late `ready` takes the report back, once (second checker on 32ab992).
	it('takes the unloaded report back when that deck says ready after the deadline', () => {
		vi.useFakeTimers();
		const win = fakeWindow();
		const stage = { style: { visibility: '' } };
		Object.assign(win.document, { readyState: 'loading' });
		Object.assign(win, { addEventListener: vi.fn() });
		Object.assign(win.document.documentElement, { hasAttribute: () => false });
		win.document.getElementById = vi.fn((id: string) => (id === 'fey-stage' ? (stage as unknown as HTMLElement) : null));
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onLost = vi.fn();
		const onRecovered = vi.fn();
		createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onRecovered, onPlaced: vi.fn() }).toggle();
		vi.advanceTimersByTime(10_000);
		expect(onLost.mock.calls).toEqual([['unloaded']]);
		expect(onRecovered).not.toHaveBeenCalled();
		postFromStage({ stage: 'ready' }, win);
		expect(onRecovered).toHaveBeenCalledTimes(1);
		postFromStage({ stage: 'ready' }, win); // a second ready is an ordinary one
		expect(onRecovered).toHaveBeenCalledTimes(1);
	});
	it('a healthy deck that says ready reports nothing to take back', () => {
		const win = fakeWindow();
		Object.assign(win.document, { readyState: 'complete' });
		Object.assign(win.document.documentElement, { hasAttribute: (k: string) => k === AGENTS_MARK });
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onRecovered = vi.fn();
		createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost: vi.fn(), onRecovered, onPlaced: vi.fn() }).toggle();
		postFromStage({ stage: 'ready' }, win);
		expect(onRecovered).not.toHaveBeenCalled();
	});
	// A window closed by hand (Firefox sends no goodbye) or a document that is not ours any more, read before the
	// liveness poll notices: the loss paths name that, not "could not load its player" (second checker on 32ab992).
	// Driven through the `load` listener, which reaches the same check without the poll's timer racing it.
	it('does not call a closed window or a foreign document unloaded', () => {
		for (const shape of ['closed', 'foreign'] as const) {
			const win = fakeWindow();
			const stage = { style: { visibility: '' } };
			Object.assign(win.document, { readyState: 'loading' });
			Object.assign(win, { addEventListener: vi.fn() });
			Object.assign(win.document.documentElement, { hasAttribute: () => false });
			win.document.getElementById = vi.fn((id: string) => (id === 'fey-stage' ? (stage as unknown as HTMLElement) : null));
			vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
			const onLost = vi.fn();
			const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onPlaced: vi.fn() });
			ctl.toggle();
			if (shape === 'closed') win.closed = true;
			else win.document.getElementById = vi.fn(() => null);
			for (const [type, fn] of (win as unknown as { addEventListener: ReturnType<typeof vi.fn> }).addEventListener.mock.calls) if (type === 'load') (fn as () => void)();
			expect(onLost.mock.calls.filter((c) => c[0] === 'unloaded'), shape).toEqual([]);
			expect(stage.style.visibility, shape).toBe('');
			win.closed = true;
			ctl.close();
			vi.restoreAllMocks();
		}
	});
	it('writes the deck as soon as it lands when the render was still in flight at open', () => {
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		let doc = '';
		const ctl = createStageController({ getDoc: () => doc, getIndex: () => 0, onChange: vi.fn(), onLost: vi.fn(), onPlaced: vi.fn() });
		ctl.toggle();
		// Only the holding page so far — the engine has not finished.
		expect(writes(win)).toHaveLength(1);
		doc = '<deck/>';
		ctl.write(doc);
		expect(writes(win).at(-1)).toBe('<deck/>');
	});

	it('does not re-write an UNCHANGED doc — a rewrite reboots the engine in front of the room', () => {
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost: vi.fn(), onPlaced: vi.fn() });
		ctl.toggle();
		const n = writes(win).length;
		ctl.write('<stage/>');
		expect(writes(win)).toHaveLength(n);
		ctl.write('<stage-v2/>');
		expect(writes(win)).toHaveLength(n + 1);
	});

	it('re-announces on a rewrite, so the console re-targets its portals at the NEW hosts', () => {
		// A rewrite replaces the whole document: the `#fey-cc` / `#fey-rail` nodes the
		// console was portalling into are detached, and rendering into them would silently
		// leave the room with no captions and no rail.
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onChange = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange, onLost: vi.fn(), onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);
		expect(onChange).toHaveBeenCalledTimes(1);
		ctl.write('<stage-v2/>');
		// THE CONSOLE LETS GO FIRST. `document.open()` detaches the `#fey-cc` / `#fey-rail`
		// nodes being portalled into, so between the rewrite and the new document's `ready`
		// there is no live host — and without this the caption crawl and the rail rendered
		// into limbo while the dock still refused to show them, leaving them on NEITHER
		// surface for the length of an engine boot.
		expect(onChange).toHaveBeenLastCalledWith(null, true); // a REWRITE: the Stage is still open
		// Nothing is posted at the old document either.
		win.postMessage.mockClear();
		ctl.show(4);
		expect(win.postMessage).not.toHaveBeenCalled();
		postFromStage({ stage: 'ready' }, win);
		expect(onChange).toHaveBeenLastCalledWith(win);
		expect(win.postMessage).toHaveBeenCalledWith({ pv: 0, st: null }, location.origin);
	});

	it('a rewrite that THROWS lets go for real, so the console does not hold a presenter view up', () => {
		// `onChange(null, true)` tells the console a rewrite is in flight, and it keeps the
		// presenter view, the talk clock and the pill up until `ready`. A write that throws never
		// says `ready`, so the controller has to take that back with a plain null.
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onChange = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange, onLost: vi.fn(), onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);
		win.document.write.mockImplementation(() => {
			throw new Error('write refused');
		});
		ctl.write('<stage-v2/>');
		expect(onChange.mock.calls.slice(-2)).toEqual([[null, true], [null]]);
	});

	it('stays silent for a hand-close whose `closed` flag flips LATE, past the navigation grace', async () => {
		// A loaded machine: the goodbye beat lands, the window still shows OUR document, and `closed` takes 1.5 s to flip.
		// That is a hand-close, not a navigation (nothing else is in the window), so it stays silent. With a fixed 600 ms
		// verdict it was announced as "Stage disconnected" (e2e stage-window.spec.ts, the hand-close cell on WebKit).
		vi.useFakeTimers();
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onLost = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);
		postFromStage({ stage: 'closed' }, win);
		await vi.advanceTimersByTimeAsync(1500);
		expect(onLost, 'still our document, so not a navigation: the flag is only late').not.toHaveBeenCalled();
		win.closed = true;
		await vi.advanceTimersByTimeAsync(12_000);
		expect(onLost).not.toHaveBeenCalled();
		expect(vi.getTimerCount(), 'the classification stopped once the window closed').toBe(0);
	});

	it('still reports a window left open on our own document long after its goodbye', async () => {
		// The hang guard: no flag, no other page, ten seconds on. Something is wrong with that window, and the presenter
		// is told rather than left guessing.
		vi.useFakeTimers();
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onLost = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);
		postFromStage({ stage: 'closed' }, win);
		await vi.advanceTimersByTimeAsync(9_000);
		expect(onLost).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(2_000);
		expect(onLost).toHaveBeenCalledWith('navigated');
	});

	it('stays silent when WE closed the Stage — and when the PRESENTER closed the window', async () => {
		// §4's "Stage disconnected" state, narrowed by §13 to the losses NOBODY MEANT.
		//
		// Two deliberate closes, and neither is worth a sentence: the presenter pressing the
		// pill they just pressed, and the presenter closing the projected window by hand.
		// This cell used to assert the OPPOSITE of its second half — a hand-close announced
		// "Stage disconnected", which made the sentence as likely to mean "you closed it" as
		// "the room lost the deck", and a notice that fires for an act you just performed is
		// the one people learn to dismiss unread.
		//
		// The hand-close is modeled the way Chromium actually behaves: the unload beat
		// arrives while `closed` is STILL FALSE, and the flag flips a beat later (measured —
		// see the controller's table). A fake that sets `closed` up front would let a
		// synchronous read pass here and misfile every real hand-close in the browser.
		vi.useFakeTimers();
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onLost = vi.fn();
		const onChange = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange, onLost, onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);

		postFromStage({ stage: 'closed' }, win); // the beat, with `closed` not yet flipped
		expect(onChange, 'the console must let go the moment the beat lands').toHaveBeenLastCalledWith(null);
		expect(ctl.isOpen()).toBe(false);
		win.closed = true; // …and now the platform catches up
		await vi.advanceTimersByTimeAsync(2000);
		expect(onLost, 'a window the presenter closed is not a loss to announce').not.toHaveBeenCalled();

		onChange.mockClear();
		ctl.toggle(); // re-open
		postFromStage({ stage: 'ready' }, win);
		ctl.close(); // WE closed it — the window's own unload beat must not announce anything
		postFromStage({ stage: 'closed' }, win);
		await vi.advanceTimersByTimeAsync(2000);
		expect(onLost).not.toHaveBeenCalled();
		vi.useRealTimers();
	});

	it('announces a window that is GONE and never said so', async () => {
		// The liveness poll's `'gone'` arm, named for the STATE it reads rather than a cause it
		// cannot see. An earlier name — "the crash the beat cannot report" — asserted a cause
		// this fixture does not model and a real crash does not produce: a crashed or discarded
		// tab keeps `closed === false` and lands in the *other* arm (the cell below), and a
		// popup shares its opener's renderer, so a Stage crash generally takes the console with
		// it. Naming a cause the setup does not create is §12's pattern exactly.
		//
		// What IS pinned: reaching the poll means the Stage stopped being our document and
		// never said goodbye, and a goodbye is what a deliberate close reliably sends
		// (measured: a hand-close fires both `pagehide` and `unload`). So the poll does not
		// consult `closed` — a check here would silence the loss nobody asked for.
		vi.useFakeTimers();
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onLost = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);

		win.closed = true; // gone, and it never said so
		await vi.advanceTimersByTimeAsync(2500);
		// The console lets go at once; the sentence waits for a goodbye that may still be on its way.
		expect(ctl.isOpen()).toBe(false);
		expect(onLost, 'announced before a late goodbye could arrive').not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(5000);
		expect(onLost).toHaveBeenCalledTimes(1);
		expect(onLost, 'a beatless disappearance is a death, not a navigation').toHaveBeenCalledWith('gone');
		// The e2e hand-close cell waits for `<html data-stage-loss>` to reach an end; the poll's path publishes one too.
		expect(document.documentElement.dataset.stageLoss).toBe('gone');
		expect(vi.getTimerCount() <= 1, 'only the next liveness interval, if any, may remain').toBe(true);
		vi.useRealTimers();
	});

	it('stays silent when the poll finds a hand-closed window BEFORE its goodbye lands', async () => {
		// A loaded machine: the flag flipped and the 2 s poll ticked before the goodbye's message task ran. The goodbye
		// arriving after the poll is still a deliberate close (e2e stage-window.spec.ts, the hand-close cell on WebKit).
		vi.useFakeTimers();
		delete document.documentElement.dataset.stageLoss;
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onLost = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);
		win.closed = true;
		await vi.advanceTimersByTimeAsync(2100); // the poll has torn down
		expect(document.documentElement.dataset.stageLoss, 'nothing is decided while the goodbye may still come').toBeUndefined();
		expect(ctl.isOpen()).toBe(false);
		postFromStage({ stage: 'closed', tok: ctl.token }, win); // the goodbye, late
		await vi.advanceTimersByTimeAsync(10_000);
		expect(onLost, 'a goodbye after the poll is still a deliberate close').not.toHaveBeenCalled();
		// …and says so on `<html data-stage-loss>`, the end state the e2e hand-close cell waits for. Before, this path
		// published nothing, and the cell timed out on the 2-in-160 runs where the poll won (the checker on #3156).
		expect(document.documentElement.dataset.stageLoss).toBe('closed');
		vi.useRealTimers();
	});

	it('cancels a classification still walking, rather than leaving it to time out', async () => {
		// `ownSeq` makes a stale answer un-ANNOUNCEABLE; it does not stop the chain from
		// re-scheduling itself, and for a while this code did exactly that — up to twelve more
		// timers belonging to a window the controller had already let go of. Harmless in a
		// browser, and NOT harmless where a timer can outlive its globals: it surfaced as a
		// `ReferenceError: window is not defined` fired after the jsdom environment was torn
		// down, which vitest reports as an unhandled error BESIDE A GREEN SUITE. That is the
		// same "green for a reason other than the one it names" shape as §12's eight, arriving
		// from the other direction, so the lifetime is asserted rather than assumed.
		vi.useFakeTimers();
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost: vi.fn(), onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);

		navigateSameOrigin(win);
		postFromStage({ stage: 'closed', tok: ctl.token }, {});
		expect(vi.getTimerCount(), 'a classification should be walking at this point').toBeGreaterThan(0);

		ctl.close();
		expect(vi.getTimerCount(), 'the controller left a timer running after it was closed').toBe(0);
		vi.useRealTimers();
	});

	it('the poll tells a window that VANISHED from one that was taken over', async () => {
		// The poll's other arm. Every navigation fires `pagehide`, so in practice the beat
		// gets there first and this is the backstop — but the arm exists, and an arm no cell
		// can distinguish is an arm that reports whatever it likes. Here the beat is simply
		// never delivered (a script that never ran, a post that did not land) and the poll is
		// left to classify a window that is open and is not ours.
		vi.useFakeTimers();
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onLost = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);

		navigateSameOrigin(win); // open, reachable, someone else's document — and no beat
		await vi.advanceTimersByTimeAsync(2500);
		expect(onLost).toHaveBeenCalledWith('navigated');
		vi.useRealTimers();
	});

	it('does not report a loss once the presenter has already re-opened the Stage', async () => {
		// The classification is in flight for up to 600ms, and a presenter who presses S
		// inside that window would otherwise be told the Stage left the deck while looking at
		// the one that just came up. `ownSeq` is what makes the pending answer stale.
		vi.useFakeTimers();
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onLost = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);

		navigateSameOrigin(win); // a real loss — it WOULD be announced if left alone
		postFromStage({ stage: 'closed', tok: ctl.token }, {});
		await vi.advanceTimersByTimeAsync(100);
		const fresh = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(fresh as unknown as Window);
		ctl.toggle(); // the presenter puts it back before the grace window is out
		postFromStage({ stage: 'ready' }, fresh);
		await vi.advanceTimersByTimeAsync(2000);
		expect(onLost, 'the obituary of the old Stage must not land on the new one').not.toHaveBeenCalled();
		// The stale classification ends as `cancelled`, not stuck at `classifying`.
		expect(document.documentElement.dataset.stageLoss).toBe('cancelled');
		expect(ctl.isOpen()).toBe(true);
		vi.useRealTimers();
	});

	it('notices a Stage that was NAVIGATED away — the case `e.source` cannot see', async () => {
		// THE REGRESSION CELL. A deck's own `<a href>` survives sanitizing, so a click on the
		// projected copy navigated the window; F5 and Back do the same. The unload beat IS
		// posted, but Chromium delivers it with a different `e.source` — measured — so the
		// guard dropped the one message it exists to receive. `window.close()` was the only
		// teardown path that ever reported itself, and it is the only one the popup e2e cell
		// exercises. Downstream the console kept a dead handle: pill lit, captions and rail on
		// NEITHER surface, and the live slide index still being posted at a foreign page.
		// FAKE TIMERS BEFORE `toggle()`, and the order is load-bearing. `toggle()` installs the
		// 2s liveness interval; if it is a NATIVE id, `teardown()` hands that id to the fake
		// `clearInterval`, which silently ignores it — and then zeroes `pollId`, so the real
		// interval is unreachable and runs for the rest of the process, re-entering teardown
		// every 2s on dead mocks. Installing the clock first keeps one timer implementation.
		vi.useFakeTimers();
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onChange = vi.fn();
		const onLost = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange, onLost, onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);
		expect(ctl.isOpen()).toBe(true);

		navigateSameOrigin(win);
		// The beat arrives from a source we cannot match — the TOKEN is what identifies it.
		postFromStage({ stage: 'closed', tok: ctl.token }, {});
		// THE REVERT IS IMMEDIATE. Only the sentence waits on the classification, and that
		// order is the point: the console must stop driving a window it no longer owns at the
		// instant it learns, whatever it later decides to say about it.
		expect(onChange).toHaveBeenLastCalledWith(null);
		expect(ctl.isOpen()).toBe(false);
		expect(onLost).not.toHaveBeenCalled();

		// …and then it is announced, as a NAVIGATION rather than a death. The window is still
		// open — it is sitting on the projector showing the room someone else's page, which
		// is a different thing for the presenter to do something about than a blank screen.
		await vi.advanceTimersByTimeAsync(1000);
		expect(onLost).toHaveBeenCalledTimes(1);
		expect(onLost).toHaveBeenCalledWith('navigated');
		vi.useRealTimers();
	});

	it('refuses a nav from a page that TOOK OVER the Stage — `e.source` cannot see it', () => {
		// THE GUARD THE `nav` BRANCH IS NAMED FOR, and it was unpinned: deleting `if (!ours)`
		// left the whole suite green, so the token-only path was one edit from driving the
		// presenter's deck.
		//
		// The subtle half is WHY `ours` alone is not the answer. A WindowProxy identifies a
		// BROWSING CONTEXT, not a document, so it survives navigation — measured in Chromium:
		// after a deck link carried our Stage to a foreign origin, that page posted back with
		// `e.source === stageWin` STILL TRUE. `ours` was granted to the attacker. What does
		// change is the ORIGIN, and a real Stage inherits ours (it is written into
		// `about:blank`), so the origin check costs the real one nothing.
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onNav = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost: vi.fn(), onPlaced: vi.fn(), onNav });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);
		// Our own Stage drives, which is the behavior all of this has to leave intact.
		postFromStage({ stage: 'nav', act: 'next', tok: ctl.token }, win);
		expect(onNav).toHaveBeenCalledWith('next');
		onNav.mockClear();

		// A page that took the window over: SAME source (the proxy survived), foreign origin.
		postFromStage({ stage: 'nav', act: 'next', tok: ctl.token }, win, 'https://evil.example');
		expect(onNav, 'a navigated-away Stage must not drive the deck').not.toHaveBeenCalled();

		// And a stranger holding a handle to this tab, guessing the token, from anywhere.
		postFromStage({ stage: 'nav', act: 'next', tok: ctl.token }, {});
		expect(onNav, 'only the handle we hold may drive the deck').not.toHaveBeenCalled();

		// Even same-origin, once the window stopped being our document, a nav is refused —
		// `ours` is true again here, so `alive()` is the half that has to hold.
		navigateSameOrigin(win);
		postFromStage({ stage: 'nav', act: 'next', tok: ctl.token }, win);
		expect(onNav).not.toHaveBeenCalled();
	});

	it('a cross-origin Stage is gone, and asking about it never throws', () => {
		// Reading `location` on a cross-origin window THROWS (measured). Every path that
		// touches the handle has to treat that as "not ours" rather than propagate it: the
		// console dereferences this window during RENDER, and a SecurityError there took the
		// whole Studio down to its crash card.
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onLost = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);
		navigateCrossOrigin(win);
		expect(() => ctl.isOpen()).not.toThrow();
		expect(ctl.isOpen()).toBe(false);
		expect(() => ctl.show(2)).not.toThrow();
		expect(() => ctl.write('<v2/>')).not.toThrow();
	});

	it('a token-matched goodbye is ignored while the Stage is still demonstrably alive', () => {
		// The token outlives one window (it has to — the deck document is built before the
		// window exists), so an OLD document unloading just as a new one opens would otherwise
		// tear down the new one. Reality is the arbiter.
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onLost = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost, onPlaced: vi.fn() });
		ctl.toggle();
		postFromStage({ stage: 'ready' }, win);
		postFromStage({ stage: 'closed', tok: ctl.token }, {}); // stale beat, window still ours
		expect(onLost).not.toHaveBeenCalled();
		expect(ctl.isOpen()).toBe(true);
	});

	it('a throwing write does not latch the document out of ever being replaced', () => {
		// `written = doc` used to be assigned BEFORE the try, so a write that threw left the
		// controller believing that doc was on screen — and `write(doc)` is idempotent on an
		// unchanged doc, so nothing could ever replace it again.
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const ctl = createStageController({ getDoc: () => '', getIndex: () => 0, onChange: vi.fn(), onLost: vi.fn(), onPlaced: vi.fn() });
		ctl.toggle();
		win.document.write.mockImplementationOnce(() => {
			throw new Error('gone');
		});
		ctl.write('<stage/>');
		const n = writes(win).length;
		ctl.write('<stage/>'); // the SAME doc must still be attempted
		expect(writes(win).length).toBeGreaterThan(n);
	});

	it('toggling again closes the held window', () => {
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const onChange = vi.fn();
		const ctl = createStageController({ getDoc: () => '', getIndex: () => 0, onChange, onLost: vi.fn(), onPlaced: vi.fn() });
		ctl.toggle();
		ctl.toggle();
		expect(win.close).toHaveBeenCalled();
		expect(onChange).toHaveBeenLastCalledWith(null);
		expect(ctl.isOpen()).toBe(false);
	});

	it('leaves the toggle off when the popup is blocked (window.open → null)', () => {
		vi.spyOn(window, 'open').mockReturnValue(null);
		const onChange = vi.fn();
		const ctl = createStageController({ getDoc: () => '', getIndex: () => 0, onChange, onLost: vi.fn(), onPlaced: vi.fn() });
		ctl.toggle();
		expect(onChange).not.toHaveBeenCalled();
		expect(ctl.isOpen()).toBe(false);
	});

	it('reports a placement that could not fill the screen, so the console can say which key does', () => {
		// DETECT to decide whether to OFFER; VERIFY to decide whether it WORKED (§7). A popup
		// has no transient activation of its own, so its self-requested fullscreen may simply
		// be declined — `full: false` is what turns that into a sentence a presenter can act on
		// rather than a windowed deck with no explanation.
		const win = fakeWindow();
		vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
		const screens = { screens: [{ isInternal: true, availLeft: 0, availTop: 0, availWidth: 1440, availHeight: 900 }, { isInternal: false, availLeft: 1440, availTop: 0, availWidth: 1920, availHeight: 1080 }], currentScreen: null };
		Object.defineProperty(window, 'getScreenDetails', { value: () => Promise.resolve(screens), configurable: true, writable: true });
		const onPlaced = vi.fn();
		const ctl = createStageController({ getDoc: () => '<stage/>', getIndex: () => 0, onChange: vi.fn(), onLost: vi.fn(), onPlaced });
		ctl.toggle();
		return Promise.resolve().then(() => Promise.resolve()).then(() => Promise.resolve()).then(() => {
			expect(win.moveTo).toHaveBeenCalledWith(1440, 0);
			expect(onPlaced).toHaveBeenCalledWith({ placed: true, full: false });
		});
	});
});

// ── `<html lang>` — 2026-09-20-narration-audit.md Finding 5 ─────────────────────────
//
// The two sibling document builders (deck-preview.js, share-export.ts) both carry one;
// this builder did not, so the Stage — the surface an AUDIENCE looks at — shipped a
// document with no declared language. A screen reader falls back to the UI language and a
// browser picks a default voice by it.
describe('stage-window — the document declares its language', () => {
	const base = { html: '<i>x</i>', width: 100, height: 100, bg: '#000', css: '', runtimeUrl: '/r.js' };

	it('defaults to en and carries the deck’s declared language', () => {
		expect(buildStageDoc(base)).toContain('<html lang="en"');
		expect(buildStageDoc({ ...base, lang: 'es' })).toContain('<html lang="es"');
		expect(buildStageDoc({ ...base, lang: 'pt-BR' })).toContain('<html lang="pt-BR"');
	});

	it('sanitizes the value, because deck front matter is untrusted', () => {
		// The same `[A-Za-z0-9-]` filter deck-preview applies. This value lands in an
		// attribute in a same-origin frame (HARD RULE #22).
		const doc = buildStageDoc({ ...base, lang: 'en" onload="alert(1)' });
		expect(doc).toContain('<html lang="enonloadalert1"');
		expect(doc).not.toContain('onload=');
	});

	it('falls back to en for a value that sanitizes to nothing', () => {
		expect(buildStageDoc({ ...base, lang: '"><<>>' })).toContain('<html lang="en"');
	});
});

// The runtime settles fonts two ways (lib/runtime/index.js `isPreviewFonts`): a document marked
// `data-feybon-preview` waits for the faces its laid-out text uses; anything else force-loads every
// declared face, which re-pends `document.fonts.ready` and holds the Stage's reveal to the font gate's
// full backstop (lib/core/preview-font-gate.mjs).
describe('stage-window — the runtime settles only the faces the stage lays out', () => {
	const base = { html: '<i>x</i>', width: 100, height: 100, bg: '#000', css: '', runtimeUrl: '/r.js' };

	it('marks the document as a preview, embedded and standalone', () => {
		expect(buildStageDoc(base)).toMatch(/<html[^>]*\sdata-feybon-preview[\s>]/);
		expect(buildStageDoc({ ...base, standalone: true })).toMatch(/<html[^>]*\sdata-feybon-preview[\s>]/);
	});
});

// Chrome and Edge, and nothing else, get the console's Fill Stage (owner, 2026-12-18, §16): decided by CAPABILITY.
// A browser reads only the options members it knows, so the probe's `delegate` getter runs exactly where Capability
// Delegation exists.
describe('canDelegateFullscreen', () => {
	const target = (readsDelegate: boolean) =>
		({
			postMessage: vi.fn((_m: unknown, o: Record<string, unknown>) => {
				void o.targetOrigin;
				if (readsDelegate) void o.delegate;
			}),
		}) as unknown as Window;
	it('says yes where postMessage knows the `delegate` option, and delegates nothing', () => {
		const w = target(true);
		expect(canDelegateFullscreen(w)).toBe(true);
		const opts = (w.postMessage as unknown as { mock: { calls: Record<string, unknown>[][] } }).mock.calls[0][1];
		expect(opts.delegate).toBeUndefined();
	});
	it('says no where the option is unknown', () => {
		expect(canDelegateFullscreen(target(false))).toBe(false);
	});
	it('keeps its answer when the window throws (it is going away)', () => {
		const w = { postMessage: vi.fn(() => { throw new Error('gone'); }) } as unknown as Window;
		expect(canDelegateFullscreen(w)).toBe(false);
	});
});
