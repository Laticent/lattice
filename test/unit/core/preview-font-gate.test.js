// The preview font gate's CONTRACT, and the ORDER its two call sites depend on.
//
// The gate holds a preview document's reveal until its own faces land (#2095's
// root cause, one level up). Everything here guards a failure that is SILENT on
// the surface it governs: a gate that never resolves leaves a blank preview, and
// a gate injected after its revealer leaves the shift exactly where it was while
// every other check stays green.

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { fontGateAgent, onFontsReady, PREVIEW_FONT_GATE_MS } = require('../../../lib/core/preview-font-gate.mjs');

/** Run the agent source against a fake document + fonts set, and report when it
 *  resolved. No jsdom: the agent is deliberately dependency-free source, so a
 *  hand-built host is both sufficient and honest about what is being exercised. */
function runAgent(src, { fonts, throwOnFonts = false, readyState = 'complete', probes } = {}) {
	const timers = [];
	const win = probes ? { __latticeImageProbes: probes } : {};
	const documentElement = { offsetHeight: 0 };
	let layoutReads = 0;
	// `readyState` defaults to 'complete' so the simple arms below run `start()` inline.
	// A REAL preview document is always 'loading' when the agent parses (it sits in
	// <head>), so the DOMContentLoaded arm is the branch that actually ships — hence
	// the listener registry and the `loading` cases further down. An earlier cut of this
	// harness had neither, and a typo in the event NAME survived all fifteen tests.
	const listeners = new Map();
	const doc = {
		readyState,
		addEventListener(type, fn) {
			if (!listeners.has(type)) listeners.set(type, []);
			listeners.get(type).push(fn);
		},
		get documentElement() {
			layoutReads++;
			return documentElement;
		},
	};
	if (throwOnFonts) {
		Object.defineProperty(doc, 'fonts', {
			get() {
				throw new Error('fonts API unusable in this host');
			},
		});
	} else {
		doc.fonts = fonts;
	}
	const setTimeoutStub = (fn, ms) => {
		timers.push({ fn, ms });
		return timers.length;
	};
	// eslint-disable-next-line no-new-func
	new Function('window', 'document', 'setTimeout', 'Promise', src)(win, doc, setTimeoutStub, Promise);
	return {
		win,
		timers,
		layoutReads: () => layoutReads,
		/** Fire the listeners registered for `type` — nothing if the agent registered
		 *  under a different name, which is exactly the mutation this catches. */
		fire(type) {
			for (const fn of listeners.get(type) ?? []) fn();
		},
		listenerTypes: () => [...listeners.keys()],
		/** Fire every timer whose delay is <= ms, oldest first. */
		advance(ms) {
			for (const t of timers) if (t.ms <= ms) t.fn();
		},
	};
}

const resolved = (promise) => {
	let done = false;
	promise.then(
		() => {
			done = true;
		},
		() => {
			done = true;
		},
	);
	// Two microtask drains: the agent chains `.then` onto fonts.ready, so the
	// resolution reaches our observer one turn after theirs.
	return Promise.resolve()
		.then(() => {})
		.then(() => {})
		.then(() => done);
};

describe('preview font gate — the agent', () => {
	it('reports faces that land AFTER the backstop revealed, once, and never faces that landed in time', async () => {
		// The backstop reveals a document whose faces are still in flight (a slow phone link),
		// and their arrival re-lays the text out in front of the reader. The agent says so with
		// `lattice:fonts-late`, which single-slide-render answers with a fade through the relayout.
		let land;
		const ready = new Promise((r) => {
			land = r;
		});
		const host = runAgent(fontGateAgent(), { fonts: { ready } });
		const events = [];
		host.win.dispatchEvent = (e) => events.push(e.type);
		host.advance(PREVIEW_FONT_GATE_MS);
		assert.equal(host.win.__latticeFontsSettled, true, 'the backstop revealed');
		land();
		await resolved(ready);
		assert.equal(host.win.__latticeFontsLate, true, 'late faces are flagged');
		assert.deepEqual(events, ['lattice:fonts-late'], 'and announced exactly once');

		const inTime = runAgent(fontGateAgent(), { fonts: { ready: Promise.resolve() } });
		const quiet = [];
		inTime.win.dispatchEvent = (e) => quiet.push(e.type);
		await resolved(Promise.resolve());
		inTime.advance(PREVIEW_FONT_GATE_MS);
		assert.equal(inTime.win.__latticeFontsLate, undefined, 'faces that beat the backstop are not late');
		assert.deepEqual(quiet, []);
	});

	it('publishes a promise that resolves once the document fonts settle', async () => {
		const host = runAgent(fontGateAgent(), { fonts: { ready: Promise.resolve() } });
		assert.ok(host.win.__latticeFontsReady, 'the agent must publish window.__latticeFontsReady');
		assert.equal(await resolved(host.win.__latticeFontsReady), true);
	});

	it('FORCES LAYOUT before reading fonts.ready', async () => {
		// The trap this gate exists around: a face is fetched only when text using it
		// is first laid out, so `fonts.ready` read before layout resolves immediately
		// over a document whose faces were never requested — certifying nothing.
		const host = runAgent(fontGateAgent(), { fonts: { ready: Promise.resolve() } });
		assert.ok(host.layoutReads() > 0, 'the agent must read documentElement to flush layout before awaiting fonts');
	});

	it('resolves on the BACKSTOP when the face fetches never answer', async () => {
		// A hung face fetch must cost a shift, never a preview that does not appear.
		const host = runAgent(fontGateAgent(), { fonts: { ready: new Promise(() => {}) } });
		assert.equal(await resolved(host.win.__latticeFontsReady), false, 'must not resolve before the backstop');
		host.advance(PREVIEW_FONT_GATE_MS);
		assert.equal(await resolved(host.win.__latticeFontsReady), true, 'the backstop timer must release the reveal');
	});

	it('resolves when the fonts API itself throws on access', async () => {
		// Not redundant with the backstop test: this is the arm that proves the
		// unconditional timer sits OUTSIDE the try, which is the only reason a host
		// whose `document.fonts` getter throws still reveals.
		const host = runAgent(fontGateAgent(), { throwOnFonts: true });
		assert.equal(await resolved(host.win.__latticeFontsReady), true);
	});

	it('resolves when the host has no fonts API at all', async () => {
		const host = runAgent(fontGateAgent(), { fonts: undefined });
		assert.equal(await resolved(host.win.__latticeFontsReady), true);
	});

	it('DEFERS its measurement to DOMContentLoaded while the document is still parsing', async () => {
		// The branch that runs in every real browser: the agent sits in <head>, so
		// readyState is 'loading' and the flush must not measure an empty shell.
		const host = runAgent(fontGateAgent(), { fonts: { ready: Promise.resolve() }, readyState: 'loading' });
		assert.deepEqual(host.listenerTypes(), ['DOMContentLoaded'], 'the agent must wait for DOMContentLoaded, spelled exactly');
		assert.equal(host.layoutReads(), 0, 'nothing may be measured before the DOM is parsed');
		assert.equal(await resolved(host.win.__latticeFontsReady), false, 'must not settle before DOMContentLoaded');

		host.fire('DOMContentLoaded');
		assert.ok(host.layoutReads() > 0, 'the layout flush must run once the DOM is parsed');
		assert.equal(await resolved(host.win.__latticeFontsReady), true);
	});

	it('publishes its flag and promise SYNCHRONOUSLY, before any measurement', () => {
		// The half that makes <head> placement work. A parent that polls decides "is
		// there a gate here?" by whether the flag EXISTS; publishing it late reads as
		// "no gate" and the reveal happens early. That shipped once and measured as no
		// fix at all, so it is pinned rather than trusted.
		const host = runAgent(fontGateAgent(), { fonts: { ready: new Promise(() => {}) }, readyState: 'loading' });
		assert.equal(host.win.__latticeFontsSettled, false, 'the flag must exist, and be false, before DOMContentLoaded');
		assert.ok(host.win.__latticeFontsReady, 'the promise must exist before DOMContentLoaded');
	});

	it('still releases on the backstop when DOMContentLoaded never fires', async () => {
		const host = runAgent(fontGateAgent(), { fonts: { ready: Promise.resolve() }, readyState: 'loading' });
		host.advance(PREVIEW_FONT_GATE_MS);
		assert.equal(await resolved(host.win.__latticeFontsReady), true);
	});

	it('arms exactly one backstop timer, at the configured bound', () => {
		const host = runAgent(fontGateAgent(750), { fonts: { ready: new Promise(() => {}) } });
		assert.deepEqual(
			host.timers.map((t) => t.ms),
			[750],
		);
	});

	it('falls back to the default bound on a nonsense value', () => {
		for (const bad of [0, -1, Number.NaN, undefined, null]) {
			const host = runAgent(fontGateAgent(bad), { fonts: { ready: new Promise(() => {}) } });
			assert.deepEqual(
				host.timers.map((t) => t.ms),
				[PREVIEW_FONT_GATE_MS],
				`bound ${String(bad)} should fall back to the default`,
			);
		}
	});
});

describe('preview font gate — a slow ready promise is not a late face', () => {
	it('still announces a face that was genuinely loading at the backstop', async () => {
		let land;
		const ready = new Promise((r) => {
			land = r;
		});
		const host = runAgent(fontGateAgent(), { fonts: { ready, status: 'loading' } });
		const events = [];
		host.win.dispatchEvent = (e) => events.push(e.type);
		host.advance(PREVIEW_FONT_GATE_MS);
		land();
		await resolved(ready);
		assert.deepEqual(events, ['lattice:fonts-late']);
	});
	it('announces nothing when every face was loaded at the backstop', async () => {
		// WebKit holds `document.fonts.ready` until the document's other loads finish, so a slow
		// photo kept it pending with all 17 faces loaded (Studio, WebKit 26), and its landing
		// faded the whole frame for a relayout that never came.
		let land;
		const ready = new Promise((r) => {
			land = r;
		});
		const host = runAgent(fontGateAgent(), { fonts: { ready, status: 'loaded' } });
		const events = [];
		host.win.dispatchEvent = (e) => events.push(e.type);
		host.advance(PREVIEW_FONT_GATE_MS);
		assert.equal(host.win.__latticeFontsSettled, true, 'the backstop revealed');
		land();
		await resolved(ready);
		assert.deepEqual(events, [], 'nothing re-laid out, so nothing to fade');
		assert.notEqual(host.win.__latticeFontsLate, true);
	});
});

describe('preview font gate — the revealer idiom', () => {
	it('reveals IMMEDIATELY when the agent is absent', () => {
		// The whole reason the injection ORDER is load-bearing: a document that ships
		// without the gate must still paint, so a gate injected too late is a silent
		// no-op rather than a blank frame. The order pin below is what catches that.
		let revealed = 0;
		// eslint-disable-next-line no-new-func
		new Function('window', 'reveal', onFontsReady('reveal'))({}, () => {
			revealed++;
		});
		assert.equal(revealed, 1);
	});

	it('waits for the agent when it is present, and reveals on rejection too', async () => {
		for (const promise of [Promise.resolve(), Promise.reject(new Error('x'))]) {
			promise.catch(() => {});
			let revealed = 0;
			// eslint-disable-next-line no-new-func
			new Function('window', 'reveal', onFontsReady('reveal'))({ __latticeFontsReady: promise }, () => {
				revealed++;
			});
			assert.equal(revealed, 0, 'must not reveal synchronously when the gate is present');
			await Promise.resolve().then(() => {}).then(() => {});
			assert.equal(revealed, 1);
		}
	});
});

describe('preview font gate — the injection order at every call site', () => {
	// A CENSUS, not a spot check. Both builders reveal from INSIDE the document they
	// write, and both fall back to revealing immediately when the gate is missing —
	// so a gate emitted after the revealer produces a working preview with the shift
	// intact and nothing to see. Nothing else in the tree can tell those apart.
	const fs = require('node:fs');
	const path = require('node:path');
	const ROOT = path.join(__dirname, '../../..');

	// The gate and the self-revealing agents ride in ONE same-origin file (frame-agents.mjs): a preview
	// frame inherits its page's script policy, which allows no inline script. So each builder emits
	// TAGS (`agentTag(…, 'fontgate')`), and the order the census pins is the order of those tags in the
	// document the builder assembles. The revealer is matched at its tag, which only appears where the
	// document is assembled.
	//
	// `waiter` is what actually consumes the gate, and it differs by revealer shape: the two documents
	// that reveal THEMSELVES run an agent built on the `onFontsReady` idiom (checked in frame-agents.mjs
	// below); the one revealed by its PARENT polls the flag from `facesReady`. A site that injects the
	// gate and consumes it nowhere is the same silent no-op as a late injection.
	const GATE = "'fontgate'";
	const SITES = [
		{
			file: 'docs/src/playground/deck-preview.js',
			revealer: "agentTag(agents, 'fit'",
			agent: 'fit',
			what: "the filmstrip preview's FIT agent (Playground + Studio)",
		},
		{
			file: 'docs/src/components/studio/present/stage-window.js',
			revealer: "agentTag(agents, 'stage-reveal'",
			agent: 'stage-reveal',
			what: 'the Stage window, which under `standalone` an audience watches',
			// NOT <head>, and the one exception. The opener writes this document with `document.write`,
			// which stops at a `<script src>` until the file loads, then asks `isOpen()` (is `#latt-stage`
			// there?) the moment the write returns. A gate in <head> hid the marker, so every Stage that
			// opened also said "Allow pop-ups…" (stage-window.spec.ts, the hand-close cell). The Stage
			// reveals itself from inside the document and nothing outside it polls the flag, so the
			// <head> reason below does not apply; the gate still precedes the runtime and the revealer.
			after: 'id="latt-stage"',
			before: "' src=\"' + rt + '\"",
		},
		{
			file: 'docs/src/playground/single-slide-render.ts',
			revealer: "fr.style.opacity = '1'",
			// The REVEAL CONDITION itself, not the flag name. `__latticeFontsSettled` also
			// appears in the `LiveHost` type declaration, so keying on it passed even with
			// `facesReady` deleted from the condition — a pin that certified the exact
			// deletion it exists to prevent.
			waiter: 'frameHasPainted(fr) && facesReady(fr, host)',
			what: 'the landing islands / specimens, revealed by the PARENT in scaleFrame',
			// NOT <head> since #4194, and what the <head> rule below protects still holds. The parent reads the flag
			// only once `.lattice` exists (`frameHasPainted`), and the gate is a parser-blocking `<script src>` (no
			// async, no defer) emitted AHEAD of the slide markup, so a document that has `.lattice` has always run
			// the gate. It moved out of <head> because a `<script src>` there held this document render-blocked
			// while the Studio's ResizeObservers flushed the frame tree, and Firefox 159-161 forced its layout and
			// warned on every write (single-slide-render.ts `srcdoc`).
			gateTag: "agentTag(frameAgentsUrl(runtimeUrl), 'fontgate', {}, n) +",
			slide: '\n\t\t\thtml;\n',
			painted: "querySelector('.lattice')",
		},
	];
	const AGENTS = fs.readFileSync(path.join(ROOT, 'lib/core/frame-agents.mjs'), 'utf8');

	for (const site of SITES) {
		it(`${site.file} emits the gate BEFORE ${site.what}`, () => {
			const src = fs.readFileSync(path.join(ROOT, site.file), 'utf8');
			const gate = src.indexOf(GATE);
			const reveal = src.indexOf(site.revealer);
			assert.ok(gate !== -1, `${site.file} no longer emits the fontgate agent — the reveal is ungated again`);
			assert.ok(reveal !== -1, `${site.file} no longer contains its revealer (${site.revealer})`);
			if (site.agent) assert.ok(gate < reveal, `${site.file} emits its revealer before the gate`);
			if (site.waiter) {
				assert.ok(src.includes(site.waiter), `${site.file} injects the gate but nothing consumes it (${site.waiter}) — the reveal is ungated`);
			}
		});

		if (site.after) {
			it(`${site.file} emits the gate after ${site.after} and before the runtime`, () => {
				const src = fs.readFileSync(path.join(ROOT, site.file), 'utf8');
				const gate = src.indexOf(GATE);
				const marker = src.indexOf(site.after);
				const runtime = src.indexOf(site.before);
				assert.ok(marker !== -1 && runtime !== -1, `${site.file} no longer writes ${site.after} or its runtime tag — the document shape changed`);
				assert.ok(marker < gate, `${site.file} emits the fontgate tag before ${site.after}, so isOpen() reads false while the file loads`);
				assert.ok(gate < runtime, `${site.file} emits the fontgate tag after the runtime`);
			});
			continue;
		}
		if (site.slide) {
			it(`${site.file} emits the gate ahead of the slide, before anything reads the flag`, () => {
				const src = fs.readFileSync(path.join(ROOT, site.file), 'utf8');
				const gate = src.indexOf(site.gateTag);
				const slide = src.indexOf(site.slide);
				assert.ok(gate !== -1, `${site.file} no longer emits the gate as a plain parser-blocking tag (${site.gateTag})`);
				assert.ok(slide !== -1, `${site.file} no longer appends the slide markup where this test looks for it`);
				assert.ok(
					gate < slide,
					`${site.file} emits the fontgate agent after the slide markup. The parent reveals once \`.lattice\` exists, so ` +
						'a gate parsed after it reads as "no gate" and the frame reveals early.',
				);
				// In frameHasPainted's own body: the call appears elsewhere in the file too, so a file-wide match would pass
				// with the reveal no longer waiting for the slide.
				const fn = src.indexOf('function frameHasPainted(');
				assert.ok(fn !== -1, `${site.file} no longer defines frameHasPainted`);
				const body = src.slice(fn, src.indexOf('\n}', fn));
				assert.ok(body.includes(site.painted), `${site.file}: frameHasPainted no longer waits for \`.lattice\``);
			});
			continue;
		}
		it(`${site.file} emits the gate into <head>`, () => {
			// Placement is the contract, not a preference. The agent publishes its flag
			// synchronously and defers its measurement to DOMContentLoaded precisely so
			// <head> is correct everywhere — and for the parent-polled site it is
			// REQUIRED: `.lattice` parses before an end-of-body script runs, so a poll
			// would read `undefined`, conclude "no gate", and reveal early. That exact
			// mistake shipped in this change's first cut and measured as no fix at all.
			const src = fs.readFileSync(path.join(ROOT, site.file), 'utf8');
			const gate = src.indexOf(GATE);
			const headClose = src.indexOf('</head>');
			assert.ok(headClose !== -1, `${site.file} no longer closes a <head> — the document shape changed`);
			assert.ok(
				gate < headClose,
				`${site.file} emits the fontgate agent after </head>. A polling revealer cannot tell a not-yet-parsed ` +
					'gate from an absent one, so a body-placed gate reads as "no gate" and reveals early.',
			);
		});
	}

	// The self-revealing agents consume the gate in the file itself.
	it('frame-agents.mjs: the fit and Stage reveal agents wait on the gate (onFontsReady)', () => {
		assert.match(AGENTS, /' {2}' \+ onFontsReady\('revealNow'\)/);
		assert.match(AGENTS, /onFontsReady\('lattStageReveal'\)/);
	});

	// No photo holds the reveal (followup 2412-p2): a slide whose photo is loading holds its
	// own text back, so a gate given an image cap again would bring back the blank wait.
	it('frame-agents.mjs passes the gate no image wait', () => {
		assert.match(AGENTS, /fontgate: fontGateAgent\(\),/);
	});
});

// No photo holds the first reveal (followup 2412-p2). An adaptive `image` slide whose photo is
// still loading holds its OWN text back (`data-img-pending`), so waiting for the photo here only
// kept the whole slide blank, up to 4 s, instead of showing its placeholder.
describe('preview font gate — photos never hold the reveal', () => {
	it('reveals on the faces while a photo probe is still pending, and arms no second timer', async () => {
		const host = runAgent(fontGateAgent(), { fonts: { ready: Promise.resolve() }, probes: [new Promise(() => {})] });
		assert.equal(await resolved(host.win.__latticeFontsReady), true);
		assert.deepEqual(
			host.timers.map((t) => t.ms),
			[PREVIEW_FONT_GATE_MS],
		);
	});

	it('the agent source reads no image list at all', () => {
		assert.doesNotMatch(fontGateAgent(), /__latticeImageProbes|Image/);
	});
});

// WebKit holds `document.fonts.ready` until the document's OTHER loads finish, so a slow photo held
// the reveal to the backstop with every face already in. `status` reads "loaded" as soon as the
// faces are, so the agent also polls it — from one tick after the flush, never inline.
describe('preview font gate — the status poll', () => {
	const pending = () => new Promise(() => {});
	const polls = (host) => host.timers.filter((t) => t.ms === 50);

	it('settles when status reads "loaded" while `ready` is still held', async () => {
		const fonts = { ready: pending(), status: 'loading' };
		const host = runAgent(fontGateAgent(), { fonts });
		assert.equal(await resolved(host.win.__latticeFontsReady), false, 'no inline read of the status');
		polls(host).at(-1).fn();
		assert.equal(await resolved(host.win.__latticeFontsReady), false, 'still loading: held');
		fonts.status = 'loaded';
		polls(host).at(-1).fn();
		assert.equal(await resolved(host.win.__latticeFontsReady), true);
		assert.equal(host.win.__latticeFontsLate, undefined, 'settled in time: nothing is late');
	});

	it('never reads the status inline after the flush, even when it already says "loaded"', async () => {
		const host = runAgent(fontGateAgent(), { fonts: { ready: pending(), status: 'loaded' } });
		assert.equal(await resolved(host.win.__latticeFontsReady), false);
		polls(host).at(-1).fn();
		assert.equal(await resolved(host.win.__latticeFontsReady), true);
	});

	it('stops polling once the gate has settled', async () => {
		const fonts = { ready: Promise.resolve(), status: 'loading' };
		const host = runAgent(fontGateAgent(), { fonts });
		assert.equal(await resolved(host.win.__latticeFontsReady), true);
		const before = polls(host).length;
		polls(host).at(-1).fn();
		assert.equal(polls(host).length, before, 'no further tick is armed');
	});

	it('after a backstop reveal, keeps polling so a face that lands late is announced when it lands', async () => {
		const fonts = { ready: pending(), status: 'loading' };
		const host = runAgent(fontGateAgent(), { fonts });
		const late = [];
		host.win.dispatchEvent = (e) => late.push(e.type);
		host.win.Event = class {
			constructor(type) {
				this.type = type;
			}
		};
		host.timers.find((t) => t.ms === PREVIEW_FONT_GATE_MS).fn();
		assert.equal(await resolved(host.win.__latticeFontsReady), true, 'the backstop revealed');
		polls(host).at(-1).fn();
		assert.deepEqual(late, [], 'still loading: nothing to announce yet');
		fonts.status = 'loaded';
		polls(host).at(-1).fn();
		assert.equal(host.win.__latticeFontsLate, true);
	});
});
