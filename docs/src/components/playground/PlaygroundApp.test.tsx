import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ── Mock the irreducible, browser-only engine pieces ────────────────────────
// PlaygroundApp wraps a CodeMirror editor, a window-global render engine, a
// chart-hover layer, and the vanilla deck-config panel — none of which load
// under jsdom. We stub each at the SAME seam the app imports it through, so the
// React orchestration (pickers → applyDeck → pane/render) runs for real while
// the heavy bits become inert. The test asserts the *chrome contract*, not the
// engine's pixels.

vi.mock('@/playground/editor.js', () => ({
	// A minimal in-memory editor. EditorHost only builds a view once the host has a size or a reader shows up;
	// jsdom has no layout, so these tests mostly run on EditorHost's string-backed adapter and reach this mock only
	// after a user event. Its setValue does NOT fire onChange (the adapter's does, as CodeMirror's does).
	createEditor: ({ doc, onChange }: { doc: string; onChange?: (v: string) => void }) => {
		let value = doc ?? '';
		return {
			getValue: () => value,
			setValue: (t: string) => {
				value = t;
			},
			focus: () => {},
			setBand: () => {},
			revealSlide: () => {},
			showRange: () => {},
			getCaret: () => ({ head: 0, anchor: 0 }),
			destroy: () => {},
			__fireChange: (t: string) => onChange?.(t),
		};
	},
}));

vi.mock('@/lib/playground-engine', () => ({
	// A bridge that is always ready and renders synchronously to "rendered".
	createEngineBridge: () => ({
		ready: () => true,
		ensure: () => {},
		prefetchTheme: () => {},
		// Records the source of every render, for the cells that ask WHICH deck the preview was given.
		renderInto: async (_frame: unknown, src: string) => {
			(globalThis as { __pgRenders?: string[] }).__pgRenders?.push(src);
			// A test that needs a render in flight sets this: each render then waits until the test calls what it pushed.
			const hold = (globalThis as { __pgRenderHold?: Array<() => void> }).__pgRenderHold;
			if (hold) await new Promise<void>((r) => hold.push(r));
			// A test that needs a failed render sets this to the message the engine would report.
			const fail = (globalThis as { __pgRenderError?: string }).__pgRenderError;
			if (fail) return { status: 'error' as const, message: fail };
			return {
			status: 'rendered' as const,
			count: 3,
			state: { frameSig: 'sig', lastSections: null },
			geom: { w: 1280, h: 720 },
			// A test that needs a full write (not a patch) sets this.
			patched: !(globalThis as { __pgRenderFull?: boolean }).__pgRenderFull,
			anchor: null,
			index: async () => ({ pages: [], byFlat: [], unexplainedPages: [], unexplainedParts: [], slides: 0 }),
			};
		},
	}),
}));

vi.mock('@/playground/debug-overlay.js', () => ({ applyDebug: () => {}, deckDebugOn: () => false }));
vi.mock('@/playground/debug-prefs.js', () => ({
	getDebugOverride: () => null,
	onDebugOverrideChange: () => () => {},
	setDebugOverride: () => {},
	debugEffectiveOn: (d: boolean) => d,
}));
// The Deck settings rows are DeckConfigPanel's own suite; here the sheet only has to open.
vi.mock('./DeckConfigPanel', () => ({ DeckConfigPanel: () => null }));
vi.mock('@/playground/chart-interact.js', () => ({
	createChartInteract: () => ({ rebind: () => {}, destroy: () => {} }),
}));

import { PlaygroundApp, type PlaygroundData } from './PlaygroundApp';

// ── A realistic-enough fixture ──────────────────────────────────────────────
const STARTER = '<!-- @meta{layout=verdict-grid} -->\n\n# Starter\n';

const catalog = {
	'verdict-grid': {
		skeleton: '<!-- @meta{layout=verdict-grid} -->\n\n# skeleton\n',
		sample: '<!-- @meta{layout=verdict-grid} -->\n\n# sample\n',
		variants: [{ key: 'compact', label: 'compact', caption: 'tighter rows', sample: '<!-- @meta{layout=verdict-grid, class=compact} -->\n' }],
	},
	'big-number': {
		skeleton: '<!-- @meta{layout=big-number} -->\n',
		sample: '<!-- @meta{layout=big-number} -->\n\n# 42\n',
		variants: [],
	},
} as unknown as PlaygroundData['catalog'];

const components = [
	{ name: 'verdict-grid', bucket: 'comparison', purpose: 'compare', frame: 'grid', content: 'verdict', family: 'comparison', familyLabel: 'Comparison', description: 'verdicts', tags: [] },
	{ name: 'big-number', bucket: 'statement', purpose: 'state', frame: 'hero', content: 'metric', family: 'statement', familyLabel: 'Statement', description: 'one big number', tags: [] },
];

const lenses = [{ id: 'purpose', label: 'Purpose', field: 'purpose', order: null }];

// "jargon" is the deck in the reported repro ("select gallery → jargon").
const gallerySources: Record<string, string> = {
	jargon: '<!-- @meta{layout=verdict-grid} -->\n\n# Jargon gallery\n',
	survey: '<!-- @meta{layout=big-number} -->\n\n# Survey gallery\n',
};
const galleryGroups = [
	{
		key: 'Showcases',
		hint: 'Full decks',
		items: [
			{ id: 'jargon', label: 'Jargon', slides: 12 },
			{ id: 'survey', label: 'Survey', slides: 8 },
		],
	},
];

const data: PlaygroundData = {
	catalog,
	components,
	lenses,
	galleryGroups,
	galleriesBase: '/galleries/',
	themeBase: '/palettes/',
	runtimeUrl: '/runtime.js',
	// engineUrl is read off data but absent from the published type; cast covers it.
	palettes: ['indaco'],
	finishes: [],
	starter: STARTER,
	plansBase: '/plans/',
} as unknown as PlaygroundData;

// The walk fetches plans/<name>.json; a tiny two-slide plan is enough for the
// mode toggle to mount and the walk to exist.
beforeEach(() => {
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => ({
			ok: true,
			// Curated decks are static files under galleriesBase; everything else is a walk plan.
			text: async () =>
				url.startsWith('/galleries/curated/')
					? gallerySources[decodeURIComponent(url.slice('/galleries/curated/'.length, -'.md'.length))]
					: JSON.stringify({
					name: 'verdict-grid',
					slides: [
						{ kind: 'title', caption: 'c', md: '<!-- @meta{layout=title} -->\n# t' },
						{ kind: 'default', caption: 'c', md: '<!-- @meta{layout=verdict-grid} -->\n# d' },
					],
				}),
		})),
	);
});

// ── Helpers that read the live DOM the way a user perceives it ───────────────

/** Which pane the LAYOUT shows (mobile single-pane CSS keys off this). */
function visiblePane(): string | null {
	return document.body.getAttribute('data-pane');
}
function currentView(): string | null {
	return document.body.getAttribute('data-view');
}

/**
 * THE invariant (2026-07-06 simplification): the mode and the visible pane agree
 * — Explore (read) shows the deck (pane 'preview'); Edit shows the editor (pane
 * 'edit'). A divergence would render the deck into a hidden pane.
 */
function expectViewPaneInSync() {
	const view = currentView();
	if (view == null) return; // pre-mount
	expect(visiblePane(), `view "${view}" but pane "${visiblePane()}"`).toBe(view === 'read' ? 'preview' : 'edit');
}

async function mountPlayground() {
	const user = userEvent.setup({ pointerEventsCheck: 0 });
	render(<PlaygroundApp data={data} />);
	await waitFor(() => expect(visiblePane()).not.toBeNull());
	return user;
}

/** The mode toggle buttons expose role="tab" + aria-label Explore/Edit. */
async function clickMode(user: ReturnType<typeof userEvent.setup>, name: 'Explore' | 'Edit') {
	await user.click(screen.getByRole('tab', { name }));
}

async function openGalleries(user: ReturnType<typeof userEvent.setup>) {
	await user.click(screen.getByRole('button', { name: 'Galleries' }));
	return within(await screen.findByRole('dialog'));
}

async function loadGallery(user: ReturnType<typeof userEvent.setup>, label: string) {
	const sheet = await openGalleries(user);
	await user.click(sheet.getByRole('button', { name: new RegExp(label, 'i') }));
}

afterEach(() => {
	cleanup();
	document.body.removeAttribute('data-pane');
	document.body.removeAttribute('data-view');
	vi.unstubAllGlobals();
});

// ── The mode toggle drives the pane in sync ──────────────────────────────────
describe('PlaygroundApp — the mode toggle keeps view and pane in sync', () => {
	it('flips Explore ⇄ Edit, and the pane always agrees', async () => {
		const user = await mountPlayground();
		// Explore renders the deck; Edit shows the editor.
		await clickMode(user, 'Explore');
		await waitFor(() => expect(currentView()).toBe('read'));
		expectViewPaneInSync();

		await clickMode(user, 'Edit');
		await waitFor(() => expect(currentView()).toBe('edit'));
		expectViewPaneInSync();

		await clickMode(user, 'Explore');
		await waitFor(() => expect(currentView()).toBe('read'));
		expectViewPaneInSync();
	});

	it('loading a gallery shows the rendered deck (pane preview)', async () => {
		const user = await mountPlayground();
		await loadGallery(user, 'Jargon');
		await waitFor(() => expect(visiblePane()).toBe('preview'));
	});
});

// ── Explore entered before the warm-up walk lands ───────────────────────────
// The Edit boot warms the component walk behind the editor (a plan fetch). A reader who entered Explore before that
// fetch landed got the layout's gallery once it did, over their draft; once the walk had landed, the same click showed
// the draft (setViewMode's save-back). docs/e2e/chart-detail-reveal.spec.ts hit it at 390px under load.
describe('PlaygroundApp — Explore shows the draft however fast the plan fetch is', () => {
	it('a plan that lands after the reader entered Explore does not replace the draft', async () => {
		const renders: string[] = [];
		(globalThis as { __pgRenders?: string[] }).__pgRenders = renders;
		const held: Array<() => void> = [];
		const plan = JSON.stringify({ name: 'verdict-grid', slides: [{ kind: 'default', caption: 'c', md: '<!-- @meta{layout=verdict-grid} -->\n# PLAN SLIDE' }] });
		vi.stubGlobal(
			'fetch',
			vi.fn((url: string) => {
				const reply = { ok: true, text: async () => (url.startsWith('/plans/') ? plan : '') };
				// Every plan fetch waits until the test lets it land.
				return url.startsWith('/plans/') ? new Promise((resolve) => held.push(() => resolve(reply))) : Promise.resolve(reply);
			}),
		);
		try {
			const user = await mountPlayground();
			await waitFor(() => expect(held.length).toBeGreaterThan(0)); // the warm-up walk is in flight
			await clickMode(user, 'Explore');
			await waitFor(() => expect(currentView()).toBe('read'));
			// Explore started its own walk: two plan fetches are held, the warm-up's and Explore's.
			await waitFor(() => expect(held.length).toBe(2));
			// Land both, oldest first. Each walk's continuation is a microtask chain, so by the time the newer walk has
			// rendered, the older one has finished too, and anything it rendered is already in `renders`.
			while (held.length) held.shift()?.();
			await waitFor(() => expect(renders.at(-1)).toContain('# Starter'));
			expect(renders.some((src) => src.includes('PLAN SLIDE')), 'the gallery plan reached the preview over the draft').toBe(false);
		} finally {
			delete (globalThis as { __pgRenders?: string[] }).__pgRenders;
		}
	});
});

// ── Unmount: a reveal still polling stops with the component ────────────────
// `markLiveWhenSlidesVisible` polls the frame once per animation frame until the slides show (or REVEAL_CAP_MS runs
// out), then goes live: it strips the bake flag off <html> and arms the shell teardown. A poll that outlived the
// component went live AFTER unmount, so it stripped a flag the NEXT mount may own and armed a timer nothing cancels
// (docs-build 128551177754: that timer fired setState once the test environment was gone, "window is not defined").
describe('PlaygroundApp — unmount', () => {
	it('a reveal still polling at unmount never goes live after it', async () => {
		// Hold every frame callback so the test, not the clock, decides when a poll runs.
		const queued: FrameRequestCallback[] = [];
		vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => queued.push(cb));
		vi.stubGlobal('cancelAnimationFrame', () => {});
		await mountPlayground();
		// The first render reaches the reveal, which polls a frame whose slides jsdom never shows.
		await waitFor(() => expect(queued.length).toBeGreaterThan(0));
		cleanup();
		document.documentElement.setAttribute('data-pg-bake', 'next-mount');
		// Past the reveal cap, so a poll that is still running goes live on its next frame.
		const now = vi.spyOn(Date, 'now').mockReturnValue(Number.MAX_SAFE_INTEGER / 2);
		try {
			for (let i = 0; i < 1000 && queued.length > 0; i++) queued.shift()?.(0);
			expect(document.documentElement.getAttribute('data-pg-bake')).toBe('next-mount');
		} finally {
			now.mockRestore();
			document.documentElement.removeAttribute('data-pg-bake');
		}
	});

	// The frame scheduler's dispose() lets a remount render at once (StrictMode remounts this same instance in dev), so a
	// render awaiting the engine across the unmount must write nothing when it lands. A full write strips the bake flag
	// off <html>, which the next mount may own.
	it('a render that lands after unmount writes nothing', async () => {
		const g = globalThis as { __pgRenderHold?: Array<() => void>; __pgRenderFull?: boolean };
		const held: Array<() => void> = [];
		g.__pgRenderHold = held;
		g.__pgRenderFull = true;
		try {
			await mountPlayground();
			await waitFor(() => expect(held.length).toBeGreaterThan(0)); // the first render is in flight
			cleanup();
			document.documentElement.setAttribute('data-pg-bake', 'next-mount');
			for (const release of held.splice(0)) release();
			// A released render finishes on microtasks alone (the engine stub does no I/O), and every microtask runs before
			// the next setImmediate task: after it, the continuation has run, whatever the machine's load.
			await new Promise((r) => setImmediate(r));
			expect(document.documentElement.getAttribute('data-pg-bake')).toBe('next-mount');
		} finally {
			delete g.__pgRenderHold;
			delete g.__pgRenderFull;
			document.documentElement.removeAttribute('data-pg-bake');
		}
	});
});

// ── Fuzz: random mode/gallery journeys never desync view and pane ────────────
type Ctx = { user: ReturnType<typeof userEvent.setup> };

const paneCommand = (label: string, act: (u: Ctx['user']) => Promise<void>): fc.AsyncCommand<Record<string, never>, Ctx> => ({
	check: () => true,
	async run(_model, real) {
		await act(real.user);
		await waitFor(() => expectViewPaneInSync());
	},
	toString: () => label,
});

const allCommands = [
	fc.constant(paneCommand('Explore', (u) => clickMode(u, 'Explore'))),
	fc.constant(paneCommand('Edit', (u) => clickMode(u, 'Edit'))),
	fc.constant(paneCommand('load Jargon gallery', (u) => loadGallery(u, 'Jargon'))),
	fc.constant(paneCommand('load Survey gallery', (u) => loadGallery(u, 'Survey'))),
];

describe('PlaygroundApp — fuzz: view and pane never desync across random journeys', () => {
	it('keeps view and pane in sync for any sequence of toolbar actions', async () => {
		await fc.assert(
			fc.asyncProperty(fc.commands(allCommands, { maxCommands: 14 }), async (cmds) => {
				const user = await mountPlayground();
				try {
					await fc.asyncModelRun(() => ({ model: {}, real: { user } }), cmds);
				} finally {
					cleanup();
					document.body.removeAttribute('data-pane');
					document.body.removeAttribute('data-view');
				}
			}),
			{ numRuns: 20, endOnFailure: true },
		);
	}, 60_000);
});

// ── Tour-step reachability ───────────────────────────────────────────────────
// Every tour step that names an element must resolve in the MODE it declares —
// in BOTH directions — or the tour would spotlight nothing (the handoff entry
// path arrives in Edit; Explore steps must still mount). the Palette select lives in the
// site topbar, outside this component — exempt here, covered by the e2e drive.
import { STEPS } from '@/components/playground/playground-tour.js';

describe('PlaygroundApp — every tour step is reachable in its declared mode', () => {
	const OUTSIDE = new Set(['button[aria-label="Palette"]']);

	it('mounts every step target in read AND edit harnesses', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({
				ok: true,
				text: async () =>
					JSON.stringify({
						name: 'verdict-grid',
						slides: [
							{ kind: 'title', caption: 'c', md: '<!-- @meta{layout=title} -->\n# t' },
							{ kind: 'default', caption: 'c', md: '<!-- @meta{layout=verdict-grid} -->\n# d' },
						],
					}),
			})),
		);
		try {
			const user = userEvent.setup({ pointerEventsCheck: 0 });
			render(<PlaygroundApp data={{ ...data, plansBase: '/plans/' } as PlaygroundData} />);
			await waitFor(() => expect(visiblePane()).not.toBeNull());
			// The warm-up walk mounts #pg-walk even in Edit.
			await waitFor(() => expect(document.querySelector('#pg-walk')).not.toBeNull());

			const targets = STEPS.filter((s: { element?: string }) => s.element && !OUTSIDE.has(s.element));
			// Edit mode (startup default here: pristine → read? starter is recorded
			// pristine only in real flow; harness starts edit b/c localStorage empty
			// hash + starter source → dirty → edit).
			for (const s of targets) {
				expect(document.querySelector(s.element as string), `unreachable in edit: ${s.element}`).not.toBeNull();
			}
			// Flip to Explore via the pill and re-walk the list.
			await user.click(screen.getByRole('tab', { name: 'Explore' }));
			await waitFor(() => expect(document.body.getAttribute('data-view')).toBe('read'));
			for (const s of targets) {
				expect(document.querySelector(s.element as string), `unreachable in read: ${s.element}`).not.toBeNull();
			}
		} finally {
			vi.unstubAllGlobals();
		}
	});
});

// ── The phone's error detail opens only when asked ──────────────────────────
// At 560px or less the status line is hidden and a "!" badge opens the error in full. Its open state outlived the error:
// once an error cleared, the NEXT error opened the detail by itself, over the deck (the 〰️ jank sweep, item 11).
describe('PlaygroundApp — the error detail does not reopen on its own', () => {
	const g = globalThis as { __pgRenderError?: string };
	afterEach(() => {
		delete g.__pgRenderError;
	});

	it('an error after a clean render shows the badge, not the opened detail', async () => {
		const user = await mountPlayground();
		g.__pgRenderError = 'Render failed: first';
		await loadGallery(user, 'Jargon');
		await user.click(await screen.findByRole('button', { name: 'Show render error' }));
		expect(screen.getByRole('alert')).toHaveTextContent('Render failed: first');

		delete g.__pgRenderError;
		await loadGallery(user, 'Survey');
		await waitFor(() => expect(screen.queryByRole('button', { name: 'Show render error' })).toBeNull());

		g.__pgRenderError = 'Render failed: second';
		await loadGallery(user, 'Jargon');
		await screen.findByRole('button', { name: 'Show render error' });
		expect(screen.queryByText('Render failed: second', { selector: '.pg-error-detail' })).toBeNull();
	});
});
