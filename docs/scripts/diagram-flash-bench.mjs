// Diagram flash bench — how many PAINTED FRAMES show raw Mermaid source?
//
// The instrument behind the "the fence flashes before the diagram" report. It exists
// because every other number available for this bug is a proxy: `data-lattice-settle`
// tells you when the runtime TAGGED a fence, not whether the browser had already
// painted it; a screenshot tells you what one moment looked like, not for how long.
//
// THE MEASUREMENT. A `requestAnimationFrame` callback runs immediately before the
// frame it belongs to is composited, so the state read there IS the state that frame
// paints. The sampler runs inside the live preview iframe and, on every frame,
// records whether a `<pre>` holding a ```mermaid fence is displayed and whether the
// rendered SVG is present. A run therefore reports, per slide navigation:
//
//   source   — frames painted showing raw Mermaid source (the flash)
//   blank    — frames painted showing an empty diagram slot (the wait)
//   held     — frames painted showing the PREVIOUS diagram, still on screen while its
//              replacement renders. A third state the first version of this instrument
//              could not see: it scored any SVG as "the diagram arrived", so a run that
//              held the outgoing ink and a run that rendered instantly were the same
//              number. Told apart by NODE IDENTITY — a generation stamped on the element
//              the first frame it is seen — so an SVG the runtime transplanted keeps its
//              generation while a re-render or a cache replay gets a new one
//   diagram  — the frame the SVG for THIS source first painted on
//   renders  — `mermaid.render` calls in the window. NOT a frame count and not cosmetic:
//              the render queue is strictly serial, so one call per keystroke instead of
//              one per pause is seconds of main-thread work queued behind the author. The
//              instrument gained this after a change that removed the render debounce for
//              an empty slot passed every frame-based arm — an empty slot is also what an
//              author sees mid-edit of a diagram that does not parse, so the arm that
//              would have caught it is `edit-broken`
//   shift    — layout shift (the "jump") accumulated across the swap
//
// Frames, not only milliseconds, because a human perceives a wrong frame — and the
// same 150ms is 9 frames on this machine and 18 on a 120Hz one. Both are printed.
//
// WHY THE REAL STUDIO. The flash is a race between an `innerHTML` swap in the parent
// and a debounced MutationObserver inside a srcdoc iframe (HARD RULE #23): a jsdom
// harness has no frames to count and no compositor to lose the race to. This drives
// the built site at `/studio/`, types a deck into the real editor, and clicks the
// real preview rail.
//
// Usage (from docs/), against a built docs/dist:
//   npm run build:e2e && npm run bench:flash -- [flags]
//
//   --scenario nav|type|edit|edit-burst|edit-broken|mount
//                         click between slides (default), type on a diagram slide's HEADING,
//                         type one character INSIDE its fence, type a RUN of eight at
//                         120ms/char inside it (what authoring looks like), type a run that
//                         leaves the fence unparseable, or reload the Studio and time the
//                         preview's first paint. `type` and `edit` differ in the one way that
//                         decides the whole race: `type` leaves the fence source alone, so the
//                         rendered SVG is in cache and comes back in one microtask, while `edit`
//                         changes the source, which no cache can answer
//   --surface studio|playground
//                         the page the preview is in (default studio). The Playground has no slide rail, so
//                         `nav` and `type` are the Studio's; edit, edit-burst, edit-broken and mount run on both
//   --deck diagram|prose  `mount` only: which of the two mount decks to reload. They
//                         differ in ONE slide — the third is a diagram, or prose in its
//                         place — and the shown slide is prose in both, so the difference
//                         between the two runs IS what containing a diagram costs at mount
//   --order 1,2,4,3       the navigation cycle (default). `--order 2,4` stays inside the
//                         diagram slides, which is what tells a realm rewrite from a patch
//   --cpu N               throttle the CPU N× through CDP (default 1)
//   --runs N              cycles (default 5) · --variant NAME · --json · --shots
//   --css FILE            inject a candidate stylesheet into the preview frame
//   --js FILE             inject a candidate script into the preview frame
//
// `--cpu` earns its place: the flash is a race, and a race measured only on an idle
// developer machine is measured at its most flattering. `--css` / `--js` apply at
// document-start — the same moment a rule shipped in `lattice.css` would — so a
// candidate can be priced without a rebuild. It is a stand-in for shipping, not
// shipping: cascade POSITION differs, so re-measure a winner from a real build.

import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const DOCS = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4321;
const BASE = `http://localhost:${PORT}`;

// THE TWO SURFACES. The preview, the runtime and the draw host are shared; what differs is the page around the
// frame. The Studio shows ONE slide in a frame and a rail of slide buttons; the Playground shows the WHOLE deck as
// a scrolling filmstrip in `#preview` and has no rail, so the scenarios that click a rail (`nav`, `type`) are the
// Studio's, and the edit and mount scenarios run on both. `--surface playground` is what puts the Playground's rows
// beside the Studio's in engineering/decisions/2026-10-22-preview-baseline-oct-8-vs-frame.md.
const SURFACES = {
	studio: { path: '/studio/', frame: '[aria-label="Live deck preview"] iframe.live', hasRail: true },
	playground: { path: '/playground/?view=edit', frame: '#preview', hasRail: false },
};

function parseArgs(argv) {
	const o = { runs: 5, json: false, variant: 'baseline', cpu: 1, shots: false, order: [1, 2, 4, 3], css: '', js: '', scenario: 'nav', deck: 'diagram', surface: 'studio' };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--runs') o.runs = Number(argv[++i]);
		else if (a === '--json') o.json = true;
		else if (a === '--variant') o.variant = argv[++i];
		else if (a === '--cpu') o.cpu = Number(argv[++i]);
		else if (a === '--shots') o.shots = true;
		// The navigation cycle, 1-based slide numbers. The default `1,2,4,3` walks
		// text→diagram, diagram→diagram, diagram→text and text→text in four steps.
		//
		// CROSS-SLIDE INK needs a COLD arriving diagram and a rendered outgoing one in the SAME
		// swap. Adoption never sees a warm arrival: `replayCachedFences` settles it to
		// `rendered` first and adoption's `pending` check skips it (measured directly, as
		// `SKIP not-pending:rendered`). The deck above now ends on prose so neither diagram is
		// warmed by the caret at mount, which is what makes that pairing reachable from the
		// default order rather than from `--order 2,4` alone.
		else if (a === '--order') o.order = argv[++i].split(',').map(Number);
		// A CANDIDATE, injected into the preview frame at document-start so it applies to
		// the first paint — the same moment a rule shipped in `lattice.css` would. It is a
		// stand-in for shipping, not shipping: cascade POSITION differs (this lands last),
		// so a candidate that wins here is re-measured from a real build before it lands.
		else if (a === '--css') o.css = argv[++i];
		else if (a === '--js') o.js = argv[++i];
		// `nav` clicks between slides; `type` stays on a diagram slide and types into its
		// heading — the interaction an author spends the most time in, and a different race
		// (the preview re-renders on a keystroke debounce, into a resident document).
		else if (a === '--scenario') o.scenario = argv[++i];
		// `mount` only. The paired decks below differ in one slide, so running the bench
		// once with each and subtracting is the whole measurement.
		else if (a === '--deck') o.deck = argv[++i];
		// `studio` (default) or `playground`; see SURFACES.
		else if (a === '--surface') o.surface = argv[++i];
		else throw new Error(`unknown arg: ${a}`);
	}
	if (!['nav', 'type', 'edit', 'edit-burst', 'edit-broken', 'mount'].includes(o.scenario)) throw new Error(`unknown --scenario: ${o.scenario} (nav|type|edit|edit-burst|edit-broken|mount)`);
	if (!SURFACES[o.surface]) throw new Error(`unknown --surface: ${o.surface} (${Object.keys(SURFACES).join('|')})`);
	if (!SURFACES[o.surface].hasRail && ['nav', 'type'].includes(o.scenario)) throw new Error(`--scenario ${o.scenario} clicks the Studio's slide rail; on --surface ${o.surface} use edit, edit-burst, edit-broken or mount`);
	if (!['diagram', 'prose'].includes(o.deck)) throw new Error(`unknown --deck: ${o.deck} (diagram|prose)`);
	// `--deck` only means anything to `mount`; accepting it silently elsewhere let a run be
	// LABELLED `--deck prose` while measuring the diagram deck.
	if (o.deck !== 'diagram' && o.scenario !== 'mount') throw new Error('--deck applies to --scenario mount only');
	return o;
}

// A deck that alternates a plain slide with a diagram slide, so every navigation
// crosses the boundary this bug lives on. Two DIFFERENT diagrams so the second visit
// to each is a warm cache hit and the first is cold — the two cases have completely
// different costs and averaging them hides both.
const DECK = `---
palette: lattice
palette: indaco
---

# Flash bench

The plain slide the navigation starts from.

---

<!-- @meta{class=diagram} -->

## Signals move from input to decision.

\`\`\`mermaid
flowchart LR
  A[Input] --> B[Process]
  B --> C{Decision}
  C -->|yes| D[Ship]
  C -->|no| E[Revise]
\`\`\`

---

## A second plain slide

Text between the two diagrams.

---

<!-- @meta{class=diagram} -->

## The second diagram.

\`\`\`mermaid
flowchart TB
  P[Plan] --> Q[Build]
  Q --> R[Measure]
  R --> P
\`\`\`

---

## A trailing plain slide

THE CURSOR HAS TO LAND ON PROSE, and this slide exists for no other reason.

Typing a deck in leaves the caret at the END of the source, so the Studio shows the
LAST slide — and shows it long enough to render and CACHE its diagram. With a diagram
last, every later navigation onto it is a cache HIT: \`replayCachedFences\` settles the
fence to \`rendered\` before \`adoptOutgoingDiagrams\` runs, and adoption's \`pending\` check
skips it. Measured directly (\`SKIP not-pending:rendered\`), and it is why the arm that
can see one slide's ink land in another slide's box only fired for some \`--order\`
values: the transplant needs a COLD arriving diagram AND a rendered outgoing one in the
same swap, and a warm last slide removes half of that pairing by accident.
`;

// THE PLAYGROUND'S EDIT DECK. The Studio shows one slide at a time, so the sampler's "the first SVG in the frame" is
// the edited slide's. The Playground shows every slide in one scrolling frame, so with two diagrams the first SVG
// becomes the OTHER diagram while the edited one redraws, and those frames score as wrong ink though nothing was
// painted wrong (measured: 13 of 13 frames). One diagram per frame keeps the instrument's assumption true.
const DECK_ONE = DECK.slice(0, DECK.indexOf('---\n\n## A second plain slide')) + DECK.slice(DECK.indexOf('---\n\n## A trailing plain slide'));

// THE MOUNT PAIR. One variable: the third slide is a diagram, or prose in its place.
// Everything else — front matter, slide count, the shown slide — is byte-identical, so
// the difference between the two runs is exactly what "this deck contains a diagram
// somewhere" costs at first mount. The SHOWN slide is prose in both, which is the whole
// point: the author who opens this deck is not looking at a diagram, and the question is
// whether they still wait for one.
const MOUNT_HEAD = `---
palette: lattice
palette: indaco
---

# Mount bench

The slide the Studio opens on. Prose in both arms.

---

## A second plain slide

Text, in both arms.

---

`;
const MOUNT_DECKS = {
	diagram: `${MOUNT_HEAD}<!-- @meta{class=diagram} -->

## Signals move from input to decision.

\`\`\`mermaid
flowchart LR
  A[Input] --> B[Process]
  B --> C{Decision}
  C -->|yes| D[Ship]
  C -->|no| E[Revise]
\`\`\`
`,
	// The class directive STAYS. Dropping it made the two arms differ in two things — the
	// fence AND the `diagram` component's own layout — so the difference measured the wrong
	// thing. (An earlier version also claimed the two decks were "the same length"; they were
	// 347 and 365 characters. Length is not the variable being held constant, the SHOWN slide
	// and the slide count are, so the claim is gone rather than fixed.)
	prose: `${MOUNT_HEAD}<!-- @meta{class=diagram} -->

## Signals move from input to decision.

Input, then process, then a decision — which either ships or goes back for revision.
`,
};

// The per-frame sampler, installed in EVERY frame of the page (the parent no-ops —
// it has no `.lattice`). It re-arms itself across srcdoc rewrites because
// `addInitScript` runs on each new document.
function sampler() {
	if (window.top === window) return;
	// One label per diagram in DECK, in slide order: slide 2 draws `Input`, slide 4 draws
	// `Plan`. Kept beside the sampler rather than passed in because `addInitScript` serializes
	// this function on its own.
	const INK_TOKENS = ['Input', 'Plan'];
	const SRC = 'pre > code[class*="language-mermaid"], marp-pre > code[class*="language-mermaid"]';
	// A NEW document means the parent did a full srcdoc rewrite rather than a patch —
	// the single most expensive fact about a navigation, and invisible from the outside.
	const state = { frames: [], swaps: [], shift: 0, t0: performance.now(), doc: Math.random().toString(36).slice(2), marks: {}, origin: performance.timeOrigin, gen: 0, renders: 0 };
	window.__flash = state;
	// The rAF sampler is installed FIRST and never behind anything that can throw. An
	// init script runs at document-start, where `document.documentElement` can still be
	// null — observing it there threw and killed the loop silently, leaving a state
	// object that looked installed and sampled nothing.
	// Is this element's INK actually on screen this frame? Walks to the root because
	// the three things that can hide the source live at three different levels: the
	// <code>'s own `visibility`, the <pre>'s `display`, and an ancestor's mid-transition
	// `opacity`. Reading only the <pre> scored a candidate that hides the <code> as no
	// better than baseline — the metric could not see its own fix.
	const inkVisible = (el) => {
		let n = el;
		let alpha = 1;
		while (n && n.nodeType === 1) {
			const cs = getComputedStyle(n);
			if (cs.display === 'none' || cs.visibility === 'hidden' || cs.contentVisibility === 'hidden') return 0;
			alpha *= Number(cs.opacity === '' ? 1 : cs.opacity);
			if (alpha <= 0.02) return 0;
			n = n.parentElement;
		}
		const r = el.getBoundingClientRect();
		if (r.width < 2 || r.height < 2) return 0;
		return alpha;
	};
	const tick = () => {
		try {
			const code = document.querySelector(SRC);
			const pre = code?.parentElement || null;
			// The fraction of full opacity the SOURCE TEXT is painted at this frame. A
			// cross-fade scores partial frames — which is the point of measuring alpha
			// rather than a boolean: 240ms at 30% is not the same insult as 80ms at 100%.
			const srcAlpha = code ? inkVisible(code) : 0;
			const slotPresent = !!pre;
			const svgEl = document.querySelector('[data-lattice-figure] svg');
			// A generation per SVG ELEMENT, stamped once. The runtime can put a diagram on
			// screen three ways and only node identity tells them apart: a fresh render and a
			// cache replay both write `innerHTML` (a NEW element, so a new generation), while
			// holding the outgoing diagram MOVES the element that was already there (same
			// generation). Without this the two are indistinguishable from outside.
			if (svgEl && !svgEl.__flashGen) svgEl.__flashGen = ++state.gen;
			// WHICH diagram, not just whether one is there. A generation tells a held SVG from a
			// fresh one; it cannot tell THIS slide's held ink from ANOTHER slide's, and that is a
			// bug this bench scored as a win — adoption transplanting the previous slide's diagram
			// into the one you navigated to reads as `held`, the column the change is sold on.
			//
			// MEMBERSHIP, not a prefix. Each diagram in DECK carries a node label the other does
			// not, so one token identifies the drawing. It is tested against the WHOLE
			// `textContent`: Mermaid emits its stylesheet as a `<style>` inside the SVG, so the
			// first 40 characters of that text are CSS on every frame and a prefix matched nothing.
			let svgInk = 0;
			if (svgEl) {
				const text = svgEl.textContent || '';
				for (let k = 0; k < INK_TOKENS.length; k++) {
					if (text.indexOf(INK_TOKENS[k]) !== -1) {
						svgInk = k + 1;
						break;
					}
				}
			}
			// A frame the PARENT is hiding was never seen. The Studio reveals the preview
			// iframe by fading `opacity` from 0, so a frame painted behind that fade is not
			// a flash — counting it would credit the flash to a window nobody looked at.
			// `window.frameElement` is readable here because the srcdoc frame is same-origin.
			let shown = true;
			try {
				const fe = window.frameElement;
				if (fe) {
					const fcs = fe.ownerDocument.defaultView.getComputedStyle(fe);
					shown = fcs.display !== 'none' && fcs.visibility !== 'hidden' && Number(fcs.opacity) > 0.01;
				}
			} catch (_e) {}
			state.frames.push([Math.round(performance.now() * 10) / 10, shown ? Math.round(srcAlpha * 100) / 100 : 0, svgEl ? (inkVisible(svgEl) > 0 ? 1 : 0) : 0, slotPresent ? 1 : 0, shown ? 1 : 0, svgEl ? svgEl.__flashGen || 0 : 0, svgInk]);
			if (state.frames.length > 4000) state.frames.splice(0, 2000);
		} catch (_e) {
			/* one bad frame must not end the sampling */
		}
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
	// RENDER COUNTER. `mermaid.render` is the expensive half and nothing about it is visible
	// in a frame sample: a candidate can queue eight renders and still paint perfectly,
	// because the queue is serial and the author simply waits longer. The mermaid script has
	// not run yet at document-start, so this intercepts the assignment rather than the
	// object, and wraps `render` when it arrives.
	try {
		let mermaidValue;
		Object.defineProperty(window, 'mermaid', {
			configurable: true,
			get: () => mermaidValue,
			set: (v) => {
				mermaidValue = v;
				if (v && typeof v.render === 'function' && !v.render.__flashWrapped) {
					const inner = v.render.bind(v);
					const wrapped = (...args) => {
						state.renders++;
						return inner(...args);
					};
					wrapped.__flashWrapped = true;
					v.render = wrapped;
				}
			},
		});
	} catch (_e) {
		/* a host that already defined it non-configurably: count nothing rather than throw */
	}
	// Phase marks — the decomposition of the window, in this document's own clock.
	const mark = (k) => {
		if (state.marks[k] === undefined) state.marks[k] = performance.now();
	};
	const phase = () => {
		if (document.querySelector('.lattice')) mark('lattice');
		const code = document.querySelector(SRC);
		if (code) mark('fence');
		const pre = code?.parentElement;
		if (pre?.dataset?.latticeSettle) mark('tagged');
		if (document.querySelector('[data-lattice-figure] svg')) mark('svg');
		if (window.mermaid) mark('mermaidLib');
		try {
			const fe = window.frameElement;
			if (fe) {
				const fcs = fe.ownerDocument.defaultView.getComputedStyle(fe);
				if (fcs.display !== 'none' && fcs.visibility !== 'hidden' && Number(fcs.opacity) > 0.01) mark('shown');
			}
		} catch (_e) {}
		if (state.marks.svg === undefined) requestAnimationFrame(phase);
	};
	requestAnimationFrame(phase);
	// Layout shift inside the frame — the "jump" half of the report.
	try {
		new PerformanceObserver((list) => {
			for (const e of list.getEntries()) if (!e.hadRecentInput) state.shift += e.value;
		}).observe({ type: 'layout-shift', buffered: true });
	} catch (_e) {}
	// When did the parent swap the slide in? A childList mutation on `.lattice` is the swap.
	const armSwap = () => {
		const lattice = document.querySelector('.lattice');
		if (!lattice) return false;
		new MutationObserver(() => state.swaps.push(performance.now())).observe(lattice, { childList: true, subtree: true });
		return true;
	};
	const armWhenReady = () => {
		if (armSwap()) return;
		const root = document.documentElement;
		if (!root) {
			setTimeout(armWhenReady, 16);
			return;
		}
		const doc = new MutationObserver(() => {
			if (armSwap()) doc.disconnect();
		});
		doc.observe(root, { childList: true, subtree: true });
	};
	armWhenReady();
}

/**
 * Frames painted between `from` and the frame the diagram FOR THIS SOURCE landed on.
 *
 * `baseGen` is the SVG generation on screen when the window opened. A frame carrying
 * that same generation is the PREVIOUS diagram, still held — it ends nothing, because
 * the author is waiting on the render their keystroke asked for. Only a higher
 * generation closes the window. Scoring on "is an SVG present" instead (what this did
 * until the held state existed) reports a held frame as an arrival, and every candidate
 * that holds the outgoing ink measures as instant no matter how slow its render is.
 */
function scoreWindow(frames, from, baseGen = 0, expectInk = 0) {
	const win = frames.filter((f) => f[0] >= from);
	let source = 0;
	let sourceInk = 0;
	let blank = 0;
	let held = 0;
	let wrong = 0;
	let diagramAt = null;
	for (const [t, src, svg, slot, , gen, ink] of win) {
		// WRONG INK IS NOT `held`, and separating them is the whole point of this column. A
		// frame showing a diagram that belongs to a DIFFERENT slide is a defect; a frame
		// showing this slide's previous render is the feature. Both are "an SVG at the old
		// generation", so a generation alone cannot tell them apart.
		if (expectInk && svg && ink && ink !== expectInk) {
			wrong++;
			continue;
		}
		if (svg && gen > baseGen) {
			diagramAt = t;
			break;
		}
		if (svg && gen && gen <= baseGen) held++;
		else if (src > 0.02) {
			source++;
			sourceInk += src;
		} else if (slot) blank++;
	}
	// `sourceInk` is frames weighted by how opaque the source was — a cross-fade's
	// half-visible frames count as half a frame of insult, not a whole one.
	return { source, sourceInk: Math.round(sourceInk * 10) / 10, blank, held, wrong, diagramMs: diagramAt === null ? null : Math.round(diagramAt - from) };
}

async function main() {
	const opts = parseArgs(process.argv.slice(2));
	const SURFACE = SURFACES[opts.surface];
	// REFUSE A SERVER WE DID NOT START. `astro preview` from an earlier run (or from
	// another checkout) can outlive it and keep 4321; the server this run spawns then
	// fails to bind, SILENTLY, and every number below describes whatever tree that
	// other process is serving. That is not a hypothetical — it produced a full set of
	// plausible, wrong, internally-consistent numbers for four historical builds.
	try {
		// ANY answer, not just a 2xx. A server that 404s `/studio/` still owns the port, so
		// the one this run spawns still fails to bind and the numbers still come from it.
		await fetch(`${BASE}${SURFACE.path}`);
		console.error(`something is already serving ${BASE} — stop it first (this bench must own the port,\nor it measures that server's build instead of this one).`);
		process.exit(2);
	} catch {
		// Nothing listening — the only state this bench can trust.
	}
	const server = spawn(process.execPath, [join(DOCS, 'scripts', 'preview-e2e.mjs')], { cwd: DOCS, stdio: 'ignore' });
	const stop = () => {
		try {
			server.kill();
		} catch {}
	};
	process.on('exit', stop);
	// Wait for the server.
	for (let i = 0; i < 120; i++) {
		try {
			const r = await fetch(`${BASE}${SURFACE.path}`);
			if (r.ok) break;
		} catch {}
		await new Promise((r) => setTimeout(r, 500));
	}

	const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
	const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	await context.addInitScript(() => {
		try {
			const k = 'lattice-studio-settings';
			const cur = JSON.parse(localStorage.getItem(k) || '{}');
			localStorage.setItem(k, JSON.stringify({ ...cur, posture: 'craft' }));
		} catch {}
	});
	await context.addInitScript(sampler);
	if (opts.css) {
		const css = await readFile(opts.css, 'utf8');
		await context.addInitScript((text) => {
			if (window.top === window) return;
			const put = () => {
				if (!document.head && !document.documentElement) return setTimeout(put, 4);
				const el = document.createElement('style');
				el.id = 'flash-variant';
				el.textContent = text;
				(document.head || document.documentElement).appendChild(el);
			};
			put();
		}, css);
	}
	if (opts.js) {
		const js = await readFile(opts.js, 'utf8');
		await context.addInitScript((text) => {
			if (window.top === window) return;
			try {
				new Function(text)();
			} catch (e) {
				console.error('variant js failed', e);
			}
		}, js);
	}
	const page = await context.newPage();
	if (opts.cpu > 1) {
		const cdp = await context.newCDPSession(page);
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: opts.cpu });
	}

	await page.goto(`${BASE}${SURFACE.path}`, { waitUntil: 'domcontentloaded' });
	const frame = page.frameLocator(SURFACE.frame);
	await frame.locator('.lattice').first().waitFor({ timeout: 60_000 });

	// Type the bench deck in.
	await (opts.surface === 'studio' ? page.getByLabel('Deck source') : page.locator('.cm-content').first()).click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.press('Delete');
	await page.keyboard.insertText(opts.scenario === 'mount' ? MOUNT_DECKS[opts.deck] : opts.surface === 'playground' ? DECK_ONE : DECK);
	await page.waitForTimeout(2500);

	const rail = opts.surface === 'studio' ? page.getByRole('button', { name: /^Slide \d+/ }) : page.locator('[data-bench-no-rail]');
	const railCount = await rail.count();

	// MOUNT. A different question from the other two scenarios, so a different loop: not
	// "what does the preview paint while it swaps", but "how long after a reload does the
	// author see their deck at all". The Studio restores its source from localStorage, so
	// a reload re-mounts the SAME deck — one variable, and it is the deck's content.
	//
	// The clock is absolute on both sides. `performance.timeOrigin` is epoch-based, so the
	// frame's origin plus a mark in the frame's own clock is directly comparable to the
	// parent's navigation start. Playwright's own polling resolution (tens of ms) would be
	// most of the difference we are trying to see.
	if (opts.scenario === 'mount') {
		// Open on slide 1 — prose in both arms — so the mount never renders a diagram and
		// what we time is only the cost of the deck CONTAINING one.
		if (railCount) await rail.nth(0).click();
		await page.waitForTimeout(800);
		const mounts = [];
		for (let r = 0; r < opts.runs; r++) {
			await page.reload({ waitUntil: 'domcontentloaded' });
			const f = page.frameLocator(SURFACE.frame);
			await f.locator('.lattice').first().waitFor({ timeout: 120_000 });
			// One more settle so `shown` (the parent revealing the frame) and any Mermaid
			// resource entry have landed before we read them.
			await page.waitForTimeout(2000);
			const parentOrigin = await page.evaluate(() => performance.timeOrigin);
			const sample = await f
				.locator('.lattice')
				.first()
				.evaluate(() => {
					const s = window.__flash;
					const mer = performance
						.getEntriesByType('resource')
						.filter((x) => /mermaid/i.test(x.name))
						.map((x) => ({ start: Math.round(x.startTime), dur: Math.round(x.duration) }))[0];
					return s ? { origin: s.origin, marks: s.marks, mermaidRes: mer || null } : null;
				})
				.catch(() => null);
			if (!sample) continue;
			const at = (k) => (sample.marks[k] === undefined ? null : Math.round(sample.origin + sample.marks[k] - parentOrigin));
			// FRAME-LOCAL, in the frame document's own clock. The page-total numbers above
			// carry the whole Studio boot — React, the engine bundle, the theme fetch — which
			// swamps what a script tag inside the frame can move, and varies by hundreds of ms
			// run to run. This is the low-variance half: how long the frame itself took from
			// its own document creation to having a slide in it. A parser-blocking Mermaid tag
			// lands INSIDE that window; a deferred one does not.
			const local = (k) => (sample.marks[k] === undefined ? null : Math.round(sample.marks[k]));
			mounts.push({
				run: r,
				lattice: at('lattice'),
				shown: at('shown'),
				mermaidLib: at('mermaidLib'),
				frameLattice: local('lattice'),
				frameMermaidLib: local('mermaidLib'),
				// When the Mermaid bundle was FETCHED, in the frame's own clock. Null means
				// this mount never asked for it — which, for the diagram arm, is the win.
				mermaidFetch: sample.mermaidRes ? sample.mermaidRes.start : null,
			});
		}
		await browser.close();
		stop();
		const med = (k) => {
			const v = mounts.map((m) => m[k]).filter((x) => x !== null).sort((a, b) => a - b);
			return v.length ? v[Math.floor(v.length / 2)] : null;
		};
		const range = (k) => {
			const v = mounts.map((m) => m[k]).filter((x) => x !== null).sort((a, b) => a - b);
			return v.length ? `${v[0]}–${v[v.length - 1]}` : '—';
		};
		const out = {
			variant: opts.variant,
			scenario: 'mount',
			deck: opts.deck,
			cpu: opts.cpu,
			runs: opts.runs,
			latticeMs: med('lattice'),
			shownMs: med('shown'),
			mermaidLibMs: med('mermaidLib'),
			frameLatticeMs: med('frameLattice'),
			frameMermaidLibMs: med('frameMermaidLib'),
			mermaidFetchedRuns: mounts.filter((m) => m.mermaidFetch !== null).length,
			samples: mounts,
		};
		if (opts.json) console.log(JSON.stringify(out, null, 2));
		else {
			console.log(`\nvariant: ${opts.variant}   surface: ${opts.surface}   scenario: mount   deck: ${opts.deck}   cpu×${opts.cpu}   runs: ${mounts.length}\n`);
			// Each row's median and range are over the runs that RECORDED that mark, so two rows
			// can describe different subsets. `n=` says how many, per row, so a row built from
			// three of eleven runs cannot be read as if it were built from all of them.
			const ms = (v) => (v === null ? 'never' : `${v}ms`);
			const n = (k) => mounts.filter((m) => m[k] !== null).length;
			console.log(`  reload → .lattice in the DOM     ${ms(out.latticeMs).padStart(8)}   (${range('lattice')})  n=${n('lattice')}`);
			console.log(`  reload → preview revealed        ${ms(out.shownMs).padStart(8)}   (${range('shown')})  n=${n('shown')}`);
			console.log(`  reload → window.mermaid ready    ${ms(out.mermaidLibMs).padStart(8)}   (${range('mermaidLib')})  n=${n('mermaidLib')}`);
			console.log('');
			console.log(`  IN THE FRAME'S OWN CLOCK — document created → .lattice in it`);
			console.log(`    frame → .lattice               ${ms(out.frameLatticeMs).padStart(8)}   (${range('frameLattice')})  n=${n('frameLattice')}`);
			console.log(`    frame → window.mermaid ready   ${ms(out.frameMermaidLibMs).padStart(8)}   (${range('frameMermaidLib')})  n=${n('frameMermaidLib')}`);
			console.log(`  mounts that fetched Mermaid      ${out.mermaidFetchedRuns}/${mounts.length}\n`);
		}
		return;
	}

	const results = [];
	const shots = [];
	// Seeded from the document that is ALREADY resident, not from null: `rewrite` is
	// `sample.doc !== lastDoc`, so a null seed makes the first surviving sample report a
	// rewrite that did not happen, and the cold aggregate then says `1/2` for a run that
	// patched twice.
	let lastDoc = await page
		.frameLocator(SURFACE.frame)
		.locator('.lattice')
		.first()
		.evaluate(() => window.__flash?.doc ?? null)
		.catch(() => null);
	// Slide indices are 1-based in the rail; our deck is [text, diagram, text, diagram].
	const order = [];
	for (let r = 0; r < opts.runs; r++) order.push(...opts.order);

	// In the `type` scenario every step is a keystroke on the SAME (diagram) slide, so
	// the target never changes and every sample is a re-render of a diagram.
	if (opts.scenario === 'type') {
		if (SURFACE.hasRail) await rail.nth(1).click();
		await page.waitForTimeout(2500);
		await page.getByText('## Signals move from input to decision.').first().click();
		await page.keyboard.press('End');
		await page.waitForTimeout(600);
	}
	// `edit` parks the caret INSIDE the fence — one character before the closing `]` of
	// `B[Process]` — so every keystroke changes the DIAGRAM SOURCE and still parses.
	// That is the case no cache can answer, and the case `type` never reaches: `type`
	// edits the heading, leaves the fence byte-identical, and the rendered SVG comes
	// back from `mermaidSvgCache` in a microtask. Measuring only `type` is how a
	// per-keystroke 200ms wait scored as 20ms.
	// `edit-burst` is `edit`'s caret with a RUN of keystrokes instead of one, and it is the
	// arm that describes authoring. `edit` types a single character and then waits 1600ms,
	// which is slower than the debounce, so every keystroke finds a fully rendered donor —
	// the easiest case there is. Nobody types like that. At 120ms/char the donor is the
	// placeholder the previous adoption left, and holding through the burst depends on
	// chaining those forward; the adversarial trio measured 62 of 71 painted frames EMPTY
	// on a build whose single-keystroke arm reported a clean sweep. An arm that cannot fail
	// on the interaction it is named for is not a measurement.
	if (opts.scenario === 'edit' || opts.scenario === 'edit-burst') {
		if (SURFACE.hasRail) await rail.nth(1).click();
		await page.waitForTimeout(2500);
		await page.getByText('A[Input] --> B[Process]').first().click();
		await page.keyboard.press('End');
		await page.keyboard.press('ArrowLeft');
		await page.waitForTimeout(600);
	}
	// `edit-broken` parks the caret AFTER the closing `]`, so every keystroke leaves the
	// diagram unparseable. That is not an edge case — it is most of the time an author
	// spends building a diagram — and it is the arm that measures the DEBOUNCE rather than
	// the paint: with the slot empty on every pass, a policy that renders eagerly shows one
	// `mermaid.render` per character on a serial queue.
	if (opts.scenario === 'edit-broken') {
		if (SURFACE.hasRail) await rail.nth(1).click();
		await page.waitForTimeout(2500);
		await page.getByText('A[Input] --> B[Process]').first().click();
		await page.keyboard.press('End');
		await page.waitForTimeout(600);
	}
	for (let i = 0; i < order.length; i++) {
		const typing = opts.scenario === 'type' || opts.scenario === 'edit' || opts.scenario === 'edit-burst' || opts.scenario === 'edit-broken';
		const target = typing ? 2 : order[i];
		// Clear the sampler window, then act.
		await page
			.frameLocator(SURFACE.frame)
			.locator('.lattice')
			.first()
			// `(element, arg)` — a locator's evaluate hands the ELEMENT first and the argument
			// second, so a single-parameter callback silently receives the element.
			.evaluate((_el, seq) => {
				const s = window.__flash;
				if (!s) return;
				s.frames.length = 0;
				s.swaps.length = 0;
				s.shift = 0;
				// The generation on screen BEFORE the action. Everything at or below it is the
				// outgoing diagram; the window closes on the first generation above it.
				const cur = document.querySelector('[data-lattice-figure] svg');
				// STAMP IT HERE if the rAF sampler has not yet. Defaulting to 0 for an
				// un-stamped SVG makes the held diagram beat `baseGen` on the first frame, so
				// `scoreWindow` closes the window immediately and reports a held run as an
				// instant one — the flattering direction, which is the one to be afraid of.
				if (cur && !cur.__flashGen) cur.__flashGen = ++s.gen;
				s.baseGen = cur ? cur.__flashGen : 0;
				s.clearSeq = seq;
				s.renders = 0;
			}, i + 1)
			.catch(() => null);
		// A BURST for `edit-broken`, one character for the others. The render debounce only
		// has anything to coalesce when keystrokes land inside its window, so measuring it
		// needs consecutive characters — eight at 120ms is a slow author, and still well
		// inside 150ms apart. One pass should render once; one render per character is the
		// debounce gone.
		if (opts.scenario === 'edit-broken' || opts.scenario === 'edit-burst') await page.keyboard.type('xxxxxxxx', { delay: 120 });
		else if (typing) await page.keyboard.type('x');
		else if (railCount >= target) await rail.nth(target - 1).click();
		await page.waitForTimeout(1600);
		const sample = await page
			.frameLocator(SURFACE.frame)
			.locator('.lattice')
			.first()
			.evaluate(() => {
				const s = window.__flash;
				const res = performance.getEntriesByType('resource').map((r) => [r.name.split('/').pop(), Math.round(r.startTime), Math.round(r.duration), r.transferSize || 0]);
				return s ? { frames: s.frames.slice(), swaps: s.swaps.slice(), shift: s.shift, doc: s.doc, marks: s.marks, res, baseGen: s.baseGen || 0, clearSeq: s.clearSeq, renders: s.renders } : null;
			})
			.catch(() => null);
		if (!sample?.frames.length) {
			if (process.env.FLASH_DEBUG) console.error('no sample for target', target);
			continue;
		}
		// The clear-and-stamp above can fail (the frame was mid-navigation, the evaluate threw
		// and the `.catch` swallowed it), which leaves `baseGen` at the PREVIOUS iteration's
		// value — lower than whatever is on screen now, so `scoreWindow` closes the window on
		// frame one and a held run reports as an instant one. The clear stamps this
		// iteration's number; a mismatch means it never ran, so drop the sample rather than
		// score it against someone else's baseline.
		if (sample.clearSeq !== i + 1) {
			if (process.env.FLASH_DEBUG) console.error('stale baseGen for target', target, sample.clearSeq, i + 1);
			continue;
		}
		const from = sample.swaps.length ? sample.swaps[0] : sample.frames[0][0];
		// The ink this slide's diagram must show. Unique node labels per diagram in DECK, so a
		// substring is enough; a frame showing anything else is another slide's diagram.
		// 1 = slide 2's diagram, 2 = slide 4's — the INK_TOKENS index the sampler records.
		const expectInk = target === 2 ? 1 : target === 4 ? 2 : 0;
		const score = scoreWindow(sample.frames, from, sample.baseGen || 0, expectInk);
		const isDiagram = typing ? true : target % 2 === 0;
		const rewrite = sample.doc !== lastDoc;
		lastDoc = sample.doc;
		const m = sample.marks || {};
		const rel = (k) => (m[k] === undefined ? null : Math.round(m[k] - (m.lattice ?? 0)));
		if (process.env.FLASH_RES && isDiagram) console.error('res', target, JSON.stringify(sample.res));
		results.push({ run: Math.floor(i / opts.order.length), target, isDiagram, cold: isDiagram && i < opts.order.length, rewrite, renders: sample.renders ?? null, ...score, phases: { lattice: m.lattice === undefined ? null : Math.round(m.lattice), shown: rel('shown'), tagged: rel('tagged'), svg: rel('svg') }, shift: Math.round(sample.shift * 10000) / 10000 });
		if (opts.shots && isDiagram) {
			for (const d of [0, 60, 140]) {
				await page.waitForTimeout(d ? 60 : 0);
				shots.push({ target, d, buf: await page.locator('[aria-label="Live deck preview"]').screenshot() });
			}
		}
	}

	await browser.close();
	stop();

	if (process.env.FLASH_DEBUG) console.error('results', results.length, 'rail', railCount);
	const diagrams = results.filter((r) => r.isDiagram);
	const cold = diagrams.filter((r) => r.cold);
	const warm = diagrams.filter((r) => !r.cold);
	const agg = (rows) => {
		if (!rows.length) return null;
		const med = (k) => {
			const v = rows.map((r) => r[k]).filter((x) => x !== null).sort((a, b) => a - b);
			return v.length ? v[Math.floor(v.length / 2)] : null;
		};
		// WRONG INK IS A MAX, NOT A MEDIAN, and the difference is not cosmetic. Timing columns
		// want the typical run; a frame showing another slide's diagram is a DEFECT, and one is
		// as damning as ten. A median over the two cold diagram visits reported 0 for a build
		// that painted 9 wrong frames on one of them — the median's job is to discard the
		// outlier, and here the outlier is the finding.
		const worst = (k) => {
			const v = rows.map((r) => r[k]).filter((x) => x !== null);
			return v.length ? Math.max(...v) : null;
		};
		const medPhase = (k) => {
			// Only a REWRITE has document phases; on a patch the marks belong to the
			// document the patch landed in, which was set up navigations ago.
			const v = rows.filter((r) => r.rewrite).map((r) => r.phases?.[k]).filter((x) => x !== null && x !== undefined).sort((a, b) => a - b);
			return v.length ? v[Math.floor(v.length / 2)] : null;
		};
		return { n: rows.length, sourceFrames: med('source'), sourceInk: med('sourceInk'), blankFrames: med('blank'), heldFrames: med('held'), wrongFrames: worst('wrong'), renders: med('renders'), diagramMs: med('diagramMs'), shift: med('shift'), rewrites: rows.filter((r) => r.rewrite).length, phaseShown: medPhase('shown'), phaseTagged: medPhase('tagged'), phaseSvg: medPhase('svg') };
	};
	const out = { variant: opts.variant, surface: opts.surface, cpu: opts.cpu, runs: opts.runs, cold: agg(cold), warm: agg(warm), all: agg(diagrams), samples: results };
	if (opts.shots) {
		const dir = join(DOCS, '..', '.scratch', 'flash-shots', opts.variant);
		await mkdir(dir, { recursive: true });
		for (const [i, s] of shots.entries()) await writeFile(join(dir, `${String(i).padStart(2, '0')}-slide${s.target}-${s.d}ms.png`), s.buf);
	}
	if (opts.json) {
		console.log(JSON.stringify(out, null, 2));
	} else {
		console.log(`\nvariant: ${opts.variant}   surface: ${opts.surface}   cpu×${opts.cpu}   runs: ${opts.runs}\n`);
		console.log('                 raw-source frames   (ink-weighted)   blank frames   held frames   WRONG ink   time-to-diagram   layout shift   renders');
		// `cold` is the FIRST pass through `--order` and nothing else (see the `cold:` field),
		// so it holds at most one row per diagram slide however many `--runs` are asked for.
		// `n=` says how many, because "medians of 5 runs" is true of the warm rows and false
		// of these, and `wrong` is a MAX over them rather than a median.
		for (const [label, a] of [['cold (first visit)', out.cold], ['warm (cached)', out.warm]]) {
			if (!a) continue;
			console.log(`  ${(label + ' n=' + a.n).padEnd(18)} ${String(a.sourceFrames).padStart(8)}       ${String(a.sourceInk).padStart(10)}      ${String(a.blankFrames).padStart(9)}   ${String(a.heldFrames).padStart(9)}   ${String(a.wrongFrames).padStart(7)}    ${String(a.diagramMs === null ? 'never' : `${a.diagramMs}ms`).padStart(12)}   ${String(a.shift).padStart(10)}   ${String(a.renders).padStart(6)}`);
		}
		console.log('\n  phases, from the frame document\'s own `.lattice` (ms):   full rewrites / visits');
		for (const [label, a] of [['cold (first visit)', out.cold], ['warm (cached)', out.warm]]) {
			if (!a) continue;
			console.log(`  ${label.padEnd(18)} shown +${a.phaseShown}   tagged +${a.phaseTagged}   svg +${a.phaseSvg}    ${a.rewrites}/${a.n}`);
		}
		console.log('');
	}
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
