import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { notices, pressNotice, waitForNotice } from '@/test/notices';
import { loadFoundry, loadOnDemandChunks, loadStudioPanels, waitForPanels } from '@/test/panels';
import { findPopup, findRegion, findSection, REGION } from '@/test/regions';
import { SEL } from './lessons/lesson-kit';
import StudioShell from './StudioShell';

// The Studio's panels load on first open; load them up front so no test races a shell.
// An explicit budget over vitest's 10 s hook default: this is the file's first cold import of all six panel chunks, and
// under load (three copies of this file at once on 4 cores) it ran past 10 s once in 21 runs. A hang still fails, at 30 s.
// The Editor too: cold, it cost whichever test ran first 0.6 s alone and several seconds under load, out of that test's 20 s.
beforeAll(() => Promise.all([loadStudioPanels(), loadFoundry(), loadOnDemandChunks(), import('./Editor')]), 30_000);

// Stub the live preview (its engine poller leaks a post-teardown timer in jsdom).
// The stub also SURFACES `deckId`, because that string is what the preview's diagram-hold
// decides on and nothing else in the tree asserts what the Studio puts in it.
vi.mock('@/components/DeckPreview', () => ({
	default: ({ 'aria-label': label, deckId }: { 'aria-label'?: string; deckId?: string }) => (
		<div data-testid="deck-preview" data-deck-id={deckId}>
			{label}
		</div>
	),
}));

/** The live editor preview's deck identity, as the renderer would receive it. */
const liveDeckId = () =>
	Array.from(document.querySelectorAll('[data-testid="deck-preview"]'))
		.map((n) => n.getAttribute('data-deck-id'))
		.find((v) => v != null) ?? null;

const options = { themeBase: '', runtimeUrl: '', engineUrl: '' };

/** Click a settings section by name, via its shortcut pill or the chevron's menu.
 *  The strip shows the first two sections as pills and keeps the whole list behind the
 *  chevron, so a spec that only knew `role="tab"` could reach two of six. */
async function clickSection(user: ReturnType<typeof userEvent.setup>, name: string) {
	const pill = screen.queryByRole('tab', { name });
	if (pill) {
		await user.click(pill);
		return;
	}
	await user.click(await within(await findRegion(REGION.settings)).findByRole('button', { name: /all sections/ }));
	await user.click(await within(await findPopup('menu')).findByRole('menuitem', { name }));
}

// These flows test the full-density Studio against the original deck set. Seed a
// returning-user state (saved deck index sans the newcomer welcome deck +
// onboarded:true) so Mastro/Inspector are docked and "Q3 Board Review" is
// active — the real shape for anyone who has used the Studio before.
beforeEach(() => {
	localStorage.clear();
	localStorage.setItem('feybon-studio-deck-index', JSON.stringify([
		{ id: 'q3-board', title: 'Q3 Board Review', builtin: true },
		{ id: 'product-strategy', title: 'FY27 Product Strategy', builtin: true },
	]));
	localStorage.setItem('feybon-studio-settings', JSON.stringify({ validation: true, pageNumbers: true, headerFooter: false, onboarded: true, editMode: 'source' }));
	// These specs drive individual controls by section, so they get the ADVANCED tier (the
	// full panel). The Basic tier's own contract is in StudioShell.test.tsx.
	localStorage.setItem('feybon-studio-settings-tier', JSON.stringify('advanced'));
});
afterEach(() => {
	document.documentElement.removeAttribute('data-palette');
	localStorage.clear();
});

// THE STRIP'S NOTES DO NOT FADE IN THIS FILE. StudioShell clears the strip note (`stripNote`, its Undo included) after
// 6 s and the New slide door's "Added before/after" note (`addedNote`) after 1.8 s, both on real timers. A test that
// reads a note, or its Undo, a few clicks after the op that wrote it then passed or failed on the machine's speed: a
// loaded run spent the 1.8 s and found no note, and an "the Undo is gone" check could pass because the timer, not the
// rule it tests, removed it (HARD RULE #32, engineering/decisions/2026-12-06-studio-unit-tests-under-load.md, G4). With those two timers dropped, a note stays until
// the next action replaces it, which is the behavior these tests are about. The filter matches the delay AND the
// caller, so every other timer runs. No test here checks the fade itself.
const NOTE_FADE_MS = new Set([6000, 1800]);
const realSetTimeout = globalThis.setTimeout;
// Which fade timers this test dropped, by delay: two note-writing tests assert it, so a changed delay fails loudly
// there instead of quietly bringing the race back.
const droppedFades: number[] = [];
beforeEach(() => {
	droppedFades.length = 0;
	vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
		if (ms !== undefined && NOTE_FADE_MS.has(ms) && /StudioShell\.tsx/.test(new Error().stack ?? '')) {
			droppedFades.push(ms);
			return 0 as unknown as ReturnType<typeof setTimeout>;
		}
		return realSetTimeout(fn, ms, ...rest);
	}) as typeof setTimeout);
});
afterEach(() => {
	vi.restoreAllMocks();
});

// StudioShell loads the Editor through `React.lazy` (StudioShell.tsx:127) behind a Suspense
// fallback, and React.lazy memoizes its resolution on a MODULE-scope object. So only the FIRST
// test in this file to mount the Studio pays CodeMirror's cold import and sees `EditorSkeleton`;
// every later one finds it already resolved. A synchronous `getByLabelText('Deck source')`
// therefore passed or failed on which test vitest happened to run first — 49 of 50 green and
// whichever drew the short straw red. Await the editor pane here and each test stands on its
// own, in any order (#1324).
async function editorReady() {
	// An EXPLICIT budget, not the 1000ms `asyncUtilTimeout` default, because this wait is not
	// waiting on a state update — it is waiting on Vite to transform CodeMirror on first use in
	// this file. Measured on a 4-core box: 420ms cold / 46ms warm idle, but 1070-1424ms cold
	// under 2x CPU oversubscription — over the default on all three runs. #1806 characterizes
	// this class and asks for exactly this narrow per-call fix rather than a global bump; note
	// its "the only one waiting on a React.lazy boundary" is the Foundry wait, which stays
	// under 600ms because it resolves a much smaller module than this one does.
	// Since then `beforeAll` loads the editor first, so this wait covers its first mount only.
	await screen.findByLabelText('Deck source', undefined, { timeout: 15000 });
}

async function setup() {
	const user = userEvent.setup();
	render(<StudioShell options={options} />);
	await editorReady();
	return user;
}

/** Open the Foundry pane and wait for it to actually be there. Foundry is a SECOND
 *  `React.lazy` boundary (StudioShell.tsx:113) with the same order dependence as the Editor:
 *  the first test in this file to open it pays the cold import, so a synchronous read of a
 *  control inside it — `getByRole('button', { name: /^Layout$/ })` — failed on whichever test
 *  vitest happened to run first, and passed for every later one. Explicit budget for the same
 *  reason `editorReady` carries one. */
async function openFoundry(user: ReturnType<typeof userEvent.setup>) {
	await user.click(screen.getByRole('button', { name: 'Feybon — workspace launcher' }));
	await user.click(await screen.findByText('Foundry'));
	await within(await findRegion(REGION.main, { timeout: 15000 })).findByRole('button', { name: /^Layout$/ }, { timeout: 15000 });
}

const CATALOG = [
	{ name: 'kpi', bucket: 'inventory', description: 'Key metrics as big numbers', skeleton: '<!-- @meta{layout=kpi} -->\n\n## Metrics\n\n1. 100\n   - Done' },
	{ name: 'quote', bucket: 'statement', description: 'A pull quote', skeleton: '<!-- @meta{layout=quote} -->\n\n> Words.\n\n— Someone' },
];
async function setupWithCatalog() {
	const user = userEvent.setup();
	render(<StudioShell options={options} components={CATALOG} />);
	await editorReady();
	return user;
}

// A control-by-control sweep: every interactive surface that the flow tests don't
// already cover gets an explicit "click it → observe the effect" assertion, so a
// regression in any single affordance fails a named test.
describe('Studio — every top-bar control responds', () => {
	it('the palette dropdown applies a Studio theme to the document', async () => {
		const user = await setup();
		// The theme is chosen in Settings › Appearance, its one home (2026-12-13). ⌘, (Ctrl+,) opens Settings.
		fireEvent.keyDown(window, { key: ',', ctrlKey: true });
		const sheet = within(await screen.findByRole('dialog', { name: /Settings/ }, { timeout: 5000 }));
		await user.click(await sheet.findByRole('button', { name: /^Appearance/ }));
		await user.click(await sheet.findByRole('button', { name: /Burgundy/i }));
		expect(document.documentElement.getAttribute('data-palette')).toBe('burgundy');
	});

	it('the deck switcher creates a New deck (deck CRUD lives there, not in the launcher)', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: /Q3 Board Review/ }));
		await user.click(await screen.findByText('New deck'));
		expect(screen.getByRole('button', { name: /Untitled deck/ })).toBeInTheDocument();
	});

	it('a new deck takes its name from the heading you type — no rename step (#deck-title-tracks-h1)', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: /Q3 Board Review/ }));
		await user.click(await screen.findByText('New deck'));
		// It starts as "Untitled deck" — the starter template's own heading.
		expect(screen.getByRole('button', { name: /Untitled deck/ })).toBeInTheDocument();
		// Give it a real title the only way an author would: type it into the deck.
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.paste('<!-- @meta{layout=title} -->\n\n# Acme Board Pack\n\n');
		// The switcher (and everything else that shows a deck title) tracks it live.
		expect(await within(await findRegion(REGION.topBar)).findByRole('button', { name: /Acme Board Pack/ })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /Untitled deck/ })).not.toBeInTheDocument();
		// …and the switcher's own list agrees, not just the trigger.
		await user.click(screen.getByRole('button', { name: /Acme Board Pack/ }));
		expect(await within(await findPopup('menu')).findByText('Acme Board Pack')).toBeInTheDocument();
		// The debounced save mirrors the heading into the index for studio.astro's
		// pre-paint shell — and leaves the deck's creation label untouched.
		await waitFor(() => {
			const idx = JSON.parse(localStorage.getItem('feybon-studio-deck-index') ?? '[]') as { title: string; derived?: string }[];
			expect(idx.at(-1)?.derived).toBe('Acme Board Pack');
			expect(idx.at(-1)?.title).toBe('Untitled deck');
		});
	});

	it('Rename rewrites the deck HEADING, and never truncates or strips it', async () => {
		// Rename writes into the deck, so what it round-trips must be the RAW heading —
		// prefilling from the display title (stripped, capped at 60) silently deleted the
		// author's emphasis and everything past the cap from their cover slide.
		const user = await setup();
		const long = 'Project Falcon — the FY26 operating plan and capital allocation review'; // 70 chars
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.paste(`<!-- @meta{layout=title} -->\n\n# ${long}\n\nbody`);

		// The inline field is prefilled with the whole heading, not the 60-char display title.
		await user.click(screen.getByRole('button', { name: new RegExp(long.slice(0, 40)) }));
		await user.click(await within(await findPopup('menu')).findByRole('menuitem', { name: /^Rename/ }));
		const field = (await screen.findByRole('textbox', { name: 'Deck name' })) as HTMLInputElement;
		expect(field.value).toBe(long);
		await user.clear(field);
		await user.type(field, `${long} II{Enter}`);

		// …and the deck's own heading carries the full new title — nothing lost off the end.
		await waitFor(() => expect(screen.getByLabelText('Deck source').textContent).toContain(`# ${long} II`));
	});

	it('the pre-paint MIRROR carries the override — driven through the real save path, not hand-fed', async () => {
		// The predecessor of this test hand-fed resolveTitle(...) straight to syncDerivedTitle,
		// so it asserted only that the store persists what you give it and passed unchanged with
		// the production wiring reverted (an independent checker caught it). This types an
		// override into the REAL editor and asserts what the debounced save actually mirrored —
		// which is what studio.astro paints before hydration.
		const user = await setup();
		await user.click(screen.getByRole('button', { name: /Q3 Board Review/ }));
		await user.click(await screen.findByText('New deck'));
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.paste('---\ntitle: Board pack — Q4 FY26\n---\n\n<!-- @meta{layout=title} -->\n\n# Q4\n\n');
		await waitFor(() => {
			const idx = JSON.parse(localStorage.getItem('feybon-studio-deck-index') ?? '[]') as { title: string; derived?: string }[];
			// The OVERRIDE, not the cover heading — mirroring "Q4" here would flash the very name
			// the override exists to replace, then snap on hydration.
			expect(idx.at(-1)?.derived).toBe('Board pack — Q4 FY26');
			expect(idx.at(-1)?.title).toBe('Untitled deck'); // creation label still untouched
		});
	});

	it('the Deck setup "Deck name" field CREATES and CLEARS the override', async () => {
		// Rename never grows front matter on a deck that has none, so without this control the
		// override could only be reached by hand-writing YAML — in a drawer whose entire purpose
		// is front matter without the YAML. This is the feature's only entry point.
		const user = await setup();
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.paste('<!-- @meta{layout=title} -->\n\n# Q4\n\nbody');
		expect(await within(await findRegion(REGION.topBar)).findByRole('button', { name: /Q4/ })).toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, 'General');
		const field = await within(await findSection('General')).findByRole('textbox', { name: 'Title' });
		await user.click(field);
		await user.type(field, 'Board pack — Q4 FY26 (final)');
		await user.tab(); // blur commits

		await waitFor(() => expect(screen.getByLabelText('Deck source').textContent).toContain('title: "Board pack — Q4 FY26 (final)"'));
		expect(await within(await findRegion(REGION.topBar)).findByRole('button', { name: /Board pack — Q4 FY26 \(final\)/ })).toBeInTheDocument();

		// Blank CLEARS it — the key is removed and heading derivation resumes.
		await user.clear(screen.getByRole('textbox', { name: 'Title' }));
		await user.tab();
		await waitFor(() => expect(screen.getByLabelText('Deck source').textContent).not.toContain('title:'));
		expect(await within(await findRegion(REGION.topBar)).findByRole('button', { name: /Q4/ })).toBeInTheDocument();
	});

	it('the Deck name control preserves front matter it did not come to change', async () => {
		// The gap that let the blocker through: the ORIGINAL version of this test drove a deck with
		// NO front matter — the one input where a whole-block rebuild has nothing to destroy. All
		// three trio lenses independently found that setting a Deck name shredded a real deck's
		// block. Drive a deck that HAS front matter, or this test proves nothing.
		const user = await setup();
		const rich = ['---', '# author note — keep me', 'palette: indaco', '_class: lead', 'style: |', '  section { color: red; }', 'tags: [alpha, beta]', '---', '', '<!-- @meta{layout=title} -->', '', '# Q4', '', 'body'].join('\n');
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.paste(rich);

		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, 'General');
		const field = await within(await findSection('General')).findByRole('textbox', { name: 'Title' });
		await user.click(field);
		await user.type(field, 'Board pack');
		await user.tab();

		await waitFor(() => expect(screen.getByLabelText('Deck source').textContent).toContain('title: "Board pack"'));
		const src = screen.getByLabelText('Deck source').textContent ?? '';
		expect(src).toContain('# author note — keep me'); // the comment survives
		expect(src).toContain('_class: lead'); // the underscore key survives
		expect(src).toContain('section { color: red; }'); // the block scalar's BODY survives
		expect(src).toContain('tags: [alpha, beta]'); // the flow sequence is not stringified
		expect(src).not.toContain('style: "|"'); // …and the scalar was not reduced to a literal
		expect(await within(await findRegion(REGION.topBar)).findByRole('button', { name: /Board pack/ })).toBeInTheDocument();
	});

	it('the Deck name control does not eat slide 1 when the leading `---` is a separator', async () => {
		// FM_RE cannot tell a slide separator from front matter, so the whole-block rebuild
		// deleted the swallowed slide outright — demonstrated on the real built Studio.
		const user = await setup();
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.paste('---\n\n<!-- @meta{layout=title} -->\n\n# Cover slide\n\nRevenue up 12 percent.\n\n---\n\n# Second slide\n');

		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, 'General');
		const field = await within(await findSection('General')).findByRole('textbox', { name: 'Title' });
		await user.click(field);
		await user.type(field, 'Board pack');
		await user.tab();

		await waitFor(() => expect(screen.getByLabelText('Deck source').textContent).toContain('Board pack'));
		const src = screen.getByLabelText('Deck source').textContent ?? '';
		expect(src).toContain('# Cover slide');
		expect(src).toContain('Revenue up 12 percent.');
		expect(src).toContain('# Second slide');
	});

	it('a `title:` override names the deck, and Rename aims at the override — not the cover slide', async () => {
		// The whole point of the override is a shelf name the cover slide does not say. So the
		// switcher must show the override, and Rename — which writes back — must target the
		// override; rewriting the heading instead would look like Rename did nothing.
		const user = await setup();
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.paste('---\ntitle: Board pack — Q4 FY26 (final)\n---\n\n<!-- @meta{layout=title} -->\n\n# Q4\n\nbody');

		// The switcher trigger carries the override, not the cover heading.
		const trigger = await within(await findRegion(REGION.topBar)).findByRole('button', { name: /Board pack — Q4 FY26 \(final\)/ });
		await user.click(trigger);
		await user.click(await within(await findPopup('menu')).findByRole('menuitem', { name: /^Rename/ }));
		// Prefilled with the RAW override, and the field says what it is about to rewrite.
		const field = (await screen.findByRole('textbox', { name: 'Deck name' })) as HTMLInputElement;
		expect(field.value).toBe('Board pack — Q4 FY26 (final)');
		expect(field.getAttribute('title')).toMatch(/front matter/);
		await user.clear(field);
		await user.type(field, 'Board pack — Q4 FY26 (v3){Enter}');

		await waitFor(() => {
			const src = screen.getByLabelText('Deck source').textContent ?? '';
			expect(src).toContain('title: "Board pack — Q4 FY26 (v3)"');
			expect(src).toContain('# Q4'); // the cover slide is untouched
		});
	});

	it('imports a deck from a .md file (title from its heading)', async () => {
		const user = await setup();
		// Drive the hidden file input directly (a real <input type=file> change).
		const input = document.querySelector('input[type="file"]') as HTMLInputElement;
		const file = new File(['<!-- @meta{layout=title} -->\n\n# Acme Annual Review\n\nThe year in numbers.'], 'acme.md', { type: 'text/markdown' });
		// jsdom File has no .text() by default in some setups — polyfill for the test.
		if (!file.text) Object.defineProperty(file, 'text', { value: () => Promise.resolve('<!-- @meta{layout=title} -->\n\n# Acme Annual Review\n\nThe year in numbers.') });
		// …and no Blob.arrayBuffer, which the importer uses to sniff the first bytes (every
		// browser has had it since 2020). Patched on the prototype so `slice()` gets it too,
		// and restored below so the patch never leaks into a later test.
		const hadArrayBuffer = Object.getOwnPropertyDescriptor(Blob.prototype, 'arrayBuffer');
		if (!hadArrayBuffer) {
			Object.defineProperty(Blob.prototype, 'arrayBuffer', {
				configurable: true,
				value(this: Blob) {
					return new Promise<ArrayBuffer>((resolve) => {
						const r = new FileReader();
						r.onload = () => resolve(r.result as ArrayBuffer);
						r.readAsArrayBuffer(this);
					});
				},
			});
			onTestFinished(() => {
				delete (Blob.prototype as { arrayBuffer?: unknown }).arrayBuffer;
			});
		}
		await user.upload(input, file);
		// The new deck is created, titled from the first heading, and made active. Wait on the cheap signal (the
		// title's text in the top bar), then check the accessible button once: the button's text IS that title, in
		// the same render. One `findByRole` with the suite's 3 s budget failed in CI (docs-test job 161596614093):
		// each retry runs a role query over the Studio's whole DOM, 0.3-1.1 s apiece at 4x CPU load. The reader's
		// chunk is preloaded (`loadOnDemandChunks`); the 15 s is a hang guard, sized as `editorReady` sizes its own.
		const topBar = await findRegion(REGION.topBar);
		await waitFor(() => expect(topBar.textContent).toMatch(/Acme Annual Review/), { timeout: 15000 });
		expect(within(topBar).getByRole('button', { name: /Acme Annual Review/ })).toBeInTheDocument();
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/Acme Annual Review/);
	});

	it('runs the REAL grammar linter when a lint vocabulary is provided', async () => {
		const user = userEvent.setup();
		const lintVocab = { names: ['cards-grid', 'kpi', 'title'], modifiers: [], mapRegions: {}, finishNames: [], splitNames: [], capacity: {} };
		render(<StudioShell options={options} lintVocab={lintVocab} />);
		await editorReady();
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.keyboard('{Control>}a{/Control}');
		// A card-style inline-title footgun the shared lint-core flags as an error.
		await user.paste('<!-- @meta{layout=cards-grid} -->\n\n## Three bets\n\n- **Alpha.** the body text\n');
		// The lint-core finding surfaces as an inline diagnostic underline (async:
		// the authoring-core bundle is imported on first validation).
		await waitFor(() => expect(document.querySelector('.cm-lintRange')).toBeTruthy(), { timeout: 6000 });
	});

	/** The 0-based slide the editor's caret is in: the `---` lines before it, less the front matter's two. Built for this
	 *  file's sample deck, which has no code fence or setext heading; a `---` inside either would count as a slide break. */
	// biome-ignore lint/suspicious/noExplicitAny: the CodeMirror view, reached through its DOM handle.
	const caretSlide = (v: any): number => {
		const doc: string = v.state.doc.toString();
		const rules = (doc.slice(0, v.state.selection.main.head).match(/^---[ \t]*$/gm) ?? []).length;
		return doc.startsWith('---') ? Math.max(0, rules - 2) : rules;
	};

	// The strip's slide menu (components/studio/strip-actions), from the ⋯ beside the current slide: the icon row it replaced is gone
	// (2026-10-27-slide-structure-strip.md §12 item 11).
	const stripAction = async (user: ReturnType<typeof userEvent.setup>, name: RegExp) => {
		await user.click(within(document.querySelector('nav[aria-label="Slide navigator"]') as HTMLElement).getByRole('button', { name: 'Slide actions' }));
		// An explicit budget: on a loaded runner the menu took longer than Testing Library's 1000 ms default and ejected
		// #2978 from the merge queue (engineering/gotchas/ci.md, the cold-boundary waits).
		await user.click(await within(await findPopup('menu', undefined, { timeout: 5000 })).findByRole('menuitem', { name }, { timeout: 5000 }));
	};

	it('the strip adds (via the gallery), duplicates, and deletes slides', async () => {
		const user = await setup();
		const railCount = () => document.querySelector('nav[aria-label="Slide navigator"]')?.querySelectorAll('button[data-unit]').length ?? 0;
		const start = railCount();
		expect(start).toBeGreaterThan(1);
		// New slide opens the unified add-slide gallery (the #1058 "one insert door"); its
		// Blank tile inserts a blank slide, so the rail grows by one. The preview is open, so
		// its floating door is the only one on screen and the name resolves to one control
		// (2026-10-27-slide-structure-strip.md §5).
		await user.click(screen.getByRole('button', { name: 'New slide' }));
		// The door splits in place into Before | After (2026-10-27-slide-structure-strip.md §5); After is the default.
		await user.click(screen.getByRole('button', { name: 'New slide after' }));
		// "New slide" — the door and the gallery it opens say the same thing (#1654). Five
		// names for one door was the defect; this assertion is what stops it drifting apart again.
		const addDialog = await findPopup('dialog', { name: 'New slide' });
		await user.click(within(addDialog).getByRole('button', { name: /Insert Blank/i }));
		await waitFor(() => expect(railCount()).toBe(start + 1));
		// Duplicate → grows again.
		await stripAction(user, /^Duplicate/);
		await waitFor(() => expect(railCount()).toBe(start + 2));
		// Delete takes one tap: the one undo history can put it back (2026-10-27-slide-structure-strip.md §7). It asks
		// first only in a Live session with others, which this one is not.
		await stripAction(user, /^Delete/);
		await waitFor(() => expect(railCount()).toBe(start + 1));
	});

	it('a deck that still says theme: opens as palette:, as one edit an undo takes back (vocabulary rename §3.1)', async () => {
		// Stored by an older build: the engine reads only `palette:`, so the deck would render with no palette.
		localStorage.setItem('feybon-studio-src-q3-board', JSON.stringify('---\ntheme: indaco\n---\n\n# Q3\n\n---\n\n## Detail')); // rename-vocabulary: keep
		const user = await setup();
		// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle.
		const view = () => (document.querySelector('.cm-content') as any)?.cmTile?.root?.view;
		const doc = () => String(view()?.state.doc.toString() ?? '');
		await waitFor(() => expect(doc()).toMatch(/^---\npalette: indaco\n---/), { timeout: 5000 });
		expect(doc()).not.toMatch(/^theme:/m);
		// The author's undo is theirs: the fix does not come back on its own (an undo bumps the same epoch a load does).
		view().focus();
		await user.keyboard('{Control>}z{/Control}');
		await waitFor(() => expect(doc()).toMatch(/^---\ntheme: indaco\n---/)); // rename-vocabulary: keep
		// Nor on the next replacement that is not a load: a settings row writes the deck, and `theme:` stays the author's.
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, 'Chrome');
		await user.click(await within(await findSection('Chrome')).findByRole('switch', { name: 'Pagination' }));
		await waitFor(() => expect(doc()).toMatch(/^pagination: false$/m));
		expect(doc()).toMatch(/^theme: indaco$/m); // rename-vocabulary: keep
	});

	it('after typing elsewhere the strip’s Undo goes away, and ⌘Z walks back the typing, then the delete (one history)', async () => {
		const user = await setup();
		const railCount = () => document.querySelector('nav[aria-label="Slide navigator"]')?.querySelectorAll('button[data-unit]').length ?? 0;
		// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle.
		const view = () => (document.querySelector('.cm-content') as any)?.cmTile?.root?.view;
		const start = railCount();
		const before: string = view().state.doc.toString();
		await stripAction(user, /^Delete/);
		await waitFor(() => expect(railCount()).toBe(start - 1));
		expect(within(document.querySelector('[data-strip-note]') as HTMLElement).getByRole('button', { name: 'Undo' })).toBeTruthy();
		// Type at the very end of the deck, in a slide the delete did not touch.
		const v = view();
		v.dispatch({ changes: { from: v.state.doc.length, insert: ' typed' }, userEvent: 'input.type' });
		// The note's Undo would now take back the typing, not the delete it names, so it is gone.
		await waitFor(() => expect(document.querySelector('[data-strip-note] button')).toBeNull());
		(document.querySelector('nav[aria-label="Slide navigator"] button[data-unit][aria-current="true"]') as HTMLElement).focus();
		await user.keyboard('{Control>}z{/Control}');
		expect(railCount()).toBe(start - 1);
		await user.keyboard('{Control>}z{/Control}');
		expect(railCount()).toBe(start);
		expect(view().state.doc.toString()).toBe(before);
	});

	it('with nothing changed since, the strip’s Undo is the editor’s own undo, and ⌘Z then walks back the typing in place', async () => {
		// The checker's case against the first cut (ops kept OUT of the editor's history): type in a slide, delete it,
		// Undo, then ⌘Z put the typed text back inside the NEXT slide. One history keeps every step in its place.
		const user = await setup();
		// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle.
		const view = () => (document.querySelector('.cm-content') as any)?.cmTile?.root?.view;
		const original: string = view().state.doc.toString();
		const rail = () => document.querySelector('nav[aria-label="Slide navigator"]')?.querySelectorAll('button[data-unit]') ?? [];
		await user.click(rail()[1] as HTMLElement);
		// The pick moves the focus hub at once, but the editor moves its caret only on the hub's next frame (its `frame`
		// lane). Typing before that lands in slide 1, which pulls the focus back there and unmounts the ⋯ beside slide 2
		// mid-click: the menu never opens. Under load the frame runs late, and this test failed so (followups.d 3124).
		// So wait for the caret to reach slide 2 (HARD RULE #32: a signal, not a duration).
		await waitFor(() => expect(caretSlide(view())).toBe(1), { timeout: 5000 });
		// Type inside slide 2, then delete slide 2.
		const v = view();
		const at = v.state.doc.toString().indexOf('\n---', v.state.selection.main.head);
		v.dispatch({ changes: { from: at, insert: ' TYPED' }, userEvent: 'input.type' });
		await stripAction(user, /^Delete/);
		expect(view().state.doc.toString()).not.toContain('TYPED');
		(document.querySelector('nav[aria-label="Slide navigator"] button[data-unit][aria-current="true"]') as HTMLElement).focus();
		await user.keyboard('{Control>}z{/Control}');
		expect(view().state.doc.toString()).toBe(original.slice(0, at) + ' TYPED' + original.slice(at));
		v.focus();
		await user.keyboard('{Control>}z{/Control}');
		expect(view().state.doc.toString()).toBe(original);
	});

	it('two quick identical ops are two steps: the note’s Undo takes back only the second', async () => {
		// The checker's case against the Filo rebase: inside Filo's typing window, two Duplicates with one label and one
		// origin joined into one step, and one Undo took back both.
		const user = await setup();
		const railCount = () => document.querySelector('nav[aria-label="Slide navigator"]')?.querySelectorAll('button[data-unit]').length ?? 0;
		const start = railCount();
		await stripAction(user, /^Duplicate/);
		await stripAction(user, /^Duplicate/);
		await waitFor(() => expect(railCount()).toBe(start + 2));
		expect(droppedFades, 'the strip-note fade filter matched nothing: its delay or caller changed').toContain(6000);
		fireEvent.click(within(document.querySelector('[data-strip-note]') as HTMLElement).getByRole('button', { name: 'Undo' }));
		await waitFor(() => expect(railCount()).toBe(start + 1));
	});

	it('an op that changes nothing shows no note, so its Undo cannot take back the step before it', async () => {
		// Duplicate, then move the copy past its identical original: the deck reads the same. The checker found the
		// note still said "Slide moved." with an Undo that took back the Duplicate.
		const user = await setup();
		const railCount = () => document.querySelector('nav[aria-label="Slide navigator"]')?.querySelectorAll('button[data-unit]').length ?? 0;
		const start = railCount();
		await stripAction(user, /^Duplicate/);
		await waitFor(() => expect(railCount()).toBe(start + 1));
		expect(document.querySelector('[data-strip-note]')?.textContent).toContain('Slide duplicated');
		await stripAction(user, /^Move Before/);
		expect(document.querySelector('[data-strip-note]')?.textContent).toContain('Slide duplicated');
		fireEvent.click(within(document.querySelector('[data-strip-note]') as HTMLElement).getByRole('button', { name: 'Undo' }));
		await waitFor(() => expect(railCount()).toBe(start));
	});

	it('typing then Backspace after a delete takes the note’s Undo away, though the deck reads as the delete left it', async () => {
		// The checker's case against an earlier cut: the deck read exactly as the delete left it, so an Undo keyed on the
		// text took back the Backspace while the note said it undid the delete. Any change after the op retires its Undo.
		const user = await setup();
		// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle.
		const view = () => (document.querySelector('.cm-content') as any)?.cmTile?.root?.view;
		await stripAction(user, /^Delete/);
		const left: string = view().state.doc.toString();
		const v = view();
		const end = v.state.doc.length;
		v.dispatch({ changes: { from: end, insert: 'x' }, userEvent: 'input.type' });
		await waitFor(() => expect(document.querySelector('[data-strip-note] button')).toBeNull());
		v.dispatch({ changes: { from: end, to: end + 1 }, userEvent: 'delete.backward' });
		await waitFor(() => expect(view().state.doc.toString()).toBe(left));
		expect(document.querySelector('[data-strip-note] button')).toBeNull();
	});

	it('one Edit-menu Undo that Safari sends as two historyUndo events takes back one step', async () => {
		// macOS Safari 26.6 answers one undo command with two historyUndo events created together (ios-safari-undo).
		// Both are refused so the browser does not edit the DOM, but only the first runs.
		const user = await setup();
		const railCount = () => document.querySelector('nav[aria-label="Slide navigator"]')?.querySelectorAll('button[data-unit]').length ?? 0;
		const start = railCount();
		await stripAction(user, /^Duplicate/);
		await stripAction(user, /^Duplicate/);
		await waitFor(() => expect(railCount()).toBe(start + 2));
		// The current slide's pill, looked up each time: an undo re-renders the strip.
		const rail = () => document.querySelector('nav[aria-label="Slide navigator"] button[data-unit][aria-current="true"]') as HTMLElement;
		// Each event carries the creation time the test gives it: the Shell judges a pair by `timeStamp` alone, so the
		// times are written down rather than produced by busy-waiting and sleeping on the machine's clock. They start
		// past any real event this test already sent.
		const t0 = new Event('probe').timeStamp + 10_000;
		const ask = (at: number, inputType = 'historyUndo') => {
			const e = new InputEvent('beforeinput', { inputType, cancelable: true, bubbles: true });
			Object.defineProperty(e, 'timeStamp', { value: t0 + at });
			rail().dispatchEvent(e);
			return e.defaultPrevented;
		};
		// The pair, with a render's worth of work between them (a real menu click lets React render between the two
		// events): created 25 ms apart, still one request. A 16 ms window takes two steps here.
		expect([ask(0), ask(25)]).toEqual([true, true]);
		await waitFor(() => expect(railCount(), 'the pair took back one step').toBe(start + 1));
		// Redo 60 ms after the Undo, faster than most people: a request of its own, so it runs. A 100 ms window
		// drops it.
		expect(ask(60, 'historyRedo')).toBe(true);
		await waitFor(() => expect(railCount()).toBe(start + 2));
		// And two more Undos, 60 ms apart, each its own request.
		expect(ask(120)).toBe(true);
		await waitFor(() => expect(railCount()).toBe(start + 1));
		expect(ask(180)).toBe(true);
		await waitFor(() => expect(railCount()).toBe(start));
	});

	it('⌘Z with focus in the strip undoes the newest slide op', async () => {
		const user = await setup();
		const railCount = () => document.querySelector('nav[aria-label="Slide navigator"]')?.querySelectorAll('button[data-unit]').length ?? 0;
		const start = railCount();
		await stripAction(user, /^Duplicate/);
		await waitFor(() => expect(railCount()).toBe(start + 1));
		await stripAction(user, /^Move After/);
		(document.querySelector('nav[aria-label="Slide navigator"] button[data-unit][aria-current="true"]') as HTMLElement).focus();
		await user.keyboard('{Control>}z{/Control}');
		await user.keyboard('{Control>}z{/Control}');
		expect(railCount()).toBe(start);
	});

	it('the door splits into Before | After: Before puts the new slide ahead of the current one, and the door says so', async () => {
		// Where the slide goes is asked at the door, in place (the owner's call, 2026-10-28), not offered afterwards on a
		// toast. Nothing happens on its own: Escape puts the pill back.
		const user = await setup();
		const source = () => screen.getByLabelText('Deck source').textContent ?? '';
		const firstHeading = () => /#+\s*([^\n]+)/.exec(source())?.[1]?.trim();
		const before = firstHeading();
		await user.click(screen.getByRole('button', { name: 'New slide' }));
		expect(document.activeElement?.getAttribute('aria-label')).toBe('New slide after');
		await user.keyboard('{Escape}');
		expect(screen.queryByRole('button', { name: 'New slide after' })).toBeNull();
		await user.click(screen.getByRole('button', { name: 'New slide' }));
		await user.click(screen.getByRole('button', { name: 'New slide before' }));
		const dialog = await findPopup('dialog', { name: 'New slide' });
		expect(dialog.textContent).toMatch(/add it before “/);
		await user.click(within(dialog).getByRole('button', { name: /Insert Blank/i }));
		await waitFor(() => expect(firstHeading()).not.toBe(before));
		expect(document.querySelector('[data-confirming]')?.textContent).toMatch(/Added before “/);
		expect(screen.queryByRole('button', { name: /^Move before$/i })).toBeNull();
		expect(droppedFades, 'the door-note fade filter matched nothing: its delay or caller changed').toContain(1800);
	});

	it('the add-slide gallery inserts a component as a new slide', async () => {
		const user = await setupWithCatalog();
		const railCount = () => document.querySelector('nav[aria-label="Slide navigator"]')?.querySelectorAll('button[data-unit]').length ?? 0;
		const start = railCount();
		// Open the add-slide gallery. ONE visible door at a time (2026-10-27-slide-structure-strip.md §5):
		// with the preview open it is the "New slide" floating over the preview, and the editor header draws none.
		// Five doors under two names was the defect this pins.
		const launchers = screen.getAllByRole('button', { name: 'New slide' });
		expect(launchers.length).toBe(1);
		expect(launchers[0].getAttribute('data-new-slide')).toBe('fab');
		await user.click(launchers[0]);
		await user.click(screen.getByRole('button', { name: 'New slide after' }));
		const dialog = await findPopup('dialog', { name: 'New slide' });
		// Search narrows to the quote component; clicking its tile adds a slide.
		await user.type(within(dialog).getByPlaceholderText(/Search/i), 'quote');
		await user.click(await within(dialog).findByText('quote'));
		expect(railCount()).toBe(start + 1);
		// The inserted slide carries the component's real skeleton class.
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/@meta\{layout=quote\}/);
	});

	it('the lessons find the chrome they point at, by the selectors they use', async () => {
		// A lesson whose target is missing falls back to "I'll open the gallery for you" and never fails, so a
		// renamed control silently stops the lesson teaching (2026-10-27-slide-structure-strip.md §11). This pins
		// the selectors for the Studio's resting chrome, then the gallery's own, against the rendered shell.
		const user = await setupWithCatalog();
		const found = (aim: string | readonly string[]) => (typeof aim === 'string' ? [aim] : aim).some((sel) => document.querySelector(sel));
		for (const key of ['editor', 'preview', 'addSlide', 'present', 'share', 'fixAll', 'reshape'] as const) expect(found(SEL[key]), `SEL.${key}`).toBe(true);
		await user.click(document.querySelector<HTMLElement>(SEL.addSlide) as HTMLElement);
		expect(found(SEL.addAfter), 'SEL.addAfter').toBe(true);
		await user.click(document.querySelector<HTMLElement>(SEL.addAfter) as HTMLElement);
		await findPopup('dialog', { name: 'New slide' });
		for (const key of ['pickerBlank', 'pickerSearch'] as const) expect(found(SEL[key]), `SEL.${key}`).toBe(true);
	});

	it('edits survive a deck switch (persistence)', async () => {
		const user = await setup();
		// Edit deck 1 — paste a unique marker into the source.
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.paste('<!-- @meta{layout=title} -->\n\n# UNIQUE-MARKER-XYZ\n\n');
		// Switch to the second built-in deck, then back to the first. The edited deck is
		// now NAMED by the pasted heading — a deck's title is its first heading.
		await user.click(screen.getByRole('button', { name: /UNIQUE-MARKER-XYZ/ }));
		await user.click(await screen.findByText('FY27 Product Strategy'));
		expect(screen.getByLabelText('Deck source').textContent).not.toMatch(/UNIQUE-MARKER-XYZ/);
		await user.click(screen.getByRole('button', { name: /FY27 Product Strategy/ }));
		await user.click(await screen.findByText('UNIQUE-MARKER-XYZ'));
		// The edit is restored — not reset to the canonical source.
		await waitFor(() => expect(screen.getByLabelText('Deck source').textContent).toMatch(/UNIQUE-MARKER-XYZ/));
	});

	it('⌘K runs a command (Foundry) and a theme', async () => {
		const user = await setup();
		// AT DESKTOP ⌘K IS NO LONGER A DIALOG (#1707). The header's search pill expands in
		// place into a combobox and drops its list beneath itself, so there is no
		// `role="dialog"` named "Studio commands" to scope to any more — `matchMedia` is
		// polyfilled to 'desktop' in this suite, which is the tier that gets the inline
		// transport. The overlay still exists below 1100 and is covered by the tablet/mobile
		// cases; what this test is actually about is that ⌘K RUNS COMMANDS, so it now scopes
		// to the command list itself (cmdk gives it `role="listbox"`) rather than to the
		// container that happened to hold it.
		await user.keyboard('{Meta>}k{/Meta}');
		// The transport swap, asserted rather than implied — if a future change puts the
		// dialog back at desktop, that is a decision, and it should fail here first.
		expect(await screen.findByPlaceholderText(/Search or run a command/i)).toBeInTheDocument();
		expect(screen.queryByRole('dialog', { name: /Studio commands/i })).toBeNull();
		await user.click(within(await findPopup('listbox')).getByText(/Foundry/));
		// The same cold Foundry import `openFoundry` waits out, so its budget: the 1000 ms default ran out once under load.
		expect(await screen.findByPlaceholderText(/Describe a look/i, undefined, { timeout: 15000 })).toBeInTheDocument();
		// Re-open and pick a theme command.
		await user.keyboard('{Meta>}k{/Meta}');
		await user.click(within(await findPopup('listbox')).getByText('cuoio'));
		expect(document.documentElement.getAttribute('data-palette')).toBe('cuoio');
	});
});

describe('Studio — Mastro + editor controls respond', () => {
	it('"Fix all" clears an unknown layout flagged inline', async () => {
		const user = await setup();
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Coach' })); // panels start closed now — the "Fix all" banner needs the coach open
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.paste('<!-- @meta{layout=bogus-zzz} -->\n# Oops\n\n---\n\n');
		// The unknown layout surfaces as an inline issue.
		expect(await screen.findByText(/\d+ issue/)).toBeInTheDocument();
		// Fix all (Mastro banner or Edit header — both fix) clears it.
		// WAIT FOR THE BUTTON, not for the count. The count renders off the deck's issue list, but
		// the button renders off the editor linter's FIXABLE count (StudioShell `fixableIssues`),
		// which CodeMirror reports on its own debounced lint pass — a later render. A synchronous
		// `getAllByRole` right after the count passed on an idle machine and failed in a loaded
		// full `npx vitest run` (#2475's followup). Same explicit budget as `editorReady`, and for
		// the same reason: under load the wait is CPU, not a state update.
		const [fixAll] = await within(await findRegion(REGION.assistant, { timeout: 15000 })).findAllByRole('button', { name: 'Fix all' }, { timeout: 15000 });
		await user.click(fixAll);
		await waitFor(() => expect(screen.queryByText(/\d+ issue/)).not.toBeInTheDocument(), { timeout: 15000 });
	});

	it('the Lenses panel adds a reader view and gates it behind approval (deterministic, real)', async () => {
		const user = await setup();
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Reader views' })); // open the Lenses panel (first-class now)
		await waitForPanels();
		// The Lenses panel: add a Bottom-line reader view…
		await user.click(screen.getByRole('button', { name: /Add a reader view/ }));
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		// …it lands as a real `lenses:` block and the row shows it starts EMPTY — hidden from readers
		// until the author tags slides in and approves (the human-in-the-loop gate). The new row
		// auto-expands, so its guidance + gated Approve are visible immediately.
		const row = await within(await findRegion(REGION.assistant)).findByRole('button', { name: /Bottom line/ });
		expect(row).toHaveTextContent(/Empty/);
		expect(await screen.findByText(/No slides yet/i)).toBeInTheDocument();
		// An empty view can't be approved — the Approve action is withheld.
		expect(screen.queryByRole('button', { name: /Approve for readers/ })).not.toBeInTheDocument();
	});

	it('Mastro Chat thread sends a message and degrades honestly offline', async () => {
		const user = await setup();
		// Chat is its own panel now (own toolbar icon) — no tab-switching.
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Chat' }));
		const box = await within(await findRegion(REGION.assistant)).findByRole('textbox', { name: 'Message Mastro' });
		await user.type(box, 'Tighten slide 1');
		await user.click(screen.getByRole('button', { name: 'Send' }));
		// The user turn is in the thread…
		expect(await screen.findByText('Tighten slide 1')).toBeInTheDocument();
		// …and with no model connected the assistant degrades honestly (no fake edit).
		expect(await screen.findByText(/Choose a chat model in Settings/i, undefined, { timeout: 6000 })).toBeInTheDocument();
	});

	it('the deterministic Coach chips work with no model connected', async () => {
		const user = await setup();
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Coach' })); // panels start closed now — open the coach
		// The Coach's value is deterministic (Coach-vs-Converse): the "quick reads" chips
		// compute a result card from the deck with NO model — they must work offline, not
		// point at Workspace. (The model-gated AI fix is what degrades; covered elsewhere.)
		await user.click(await within(await findRegion(REGION.assistant)).findByRole('button', { name: 'Structure' }));
		// A BARE wait, on the suite's considered 3000ms default. It used to carry a private
		// 5000ms budget, and that budget was the tell rather than the fix: no budget can rescue
		// a card that has been REMOVED, and this one was — the debounced deck assessment landed
		// behind the click and cleared it (#1831). Instrumented with a 60s ceiling on an idle
		// box, the card resolves in 4-14ms and the settling round landed 25-30ms ahead of the
		// click; under load it landed behind, and the wait spent its whole 5000ms watching a
		// card that was already gone. The clear is narrowed at the source now — see
		// `studio.coach-card-race.test.tsx`, which pins the race by hand instead of racing it.
		expect(await screen.findByText(/Structure check/i)).toBeInTheDocument();
	});
});

describe('Studio — Foundry + Present dock respond', () => {
	it('Foundry switches Theme/Component tabs and exports', async () => {
		const user = await setup();
		await openFoundry(user);
		expect(await screen.findByPlaceholderText(/Describe a look/i)).toBeInTheDocument();
		// The shared header Export (theme tab) confirms via toast.
		await user.click(screen.getByRole('button', { name: /Export/ }));
		await waitForNotice(/Exported/);
		// Switch to the Layout tab — the REAL component studio appears (the shared
		// header now reads the component Name + the live gate), the theme studio leaves.
		await user.click(screen.getByRole('button', { name: /^Layout$/ }));
		expect(await screen.findByLabelText('Layout name')).toBeInTheDocument();
		expect(screen.queryByPlaceholderText(/Describe a look/i)).not.toBeInTheDocument();
	});

	it('Component tab: the shared header Save + Export ride the real gate', async () => {
		const user = await setup();
		await openFoundry(user);
		await user.click(screen.getByRole('button', { name: /^Layout$/ }));
		// The starter is gate-clean → the SAME header Save the theme tab uses is enabled.
		expect(await screen.findByText(/Gate — all clear/)).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
		// A hex literal trips the real layout gate → finding shows + Save disables.
		fireEvent.change(screen.getByLabelText('Layout CSS'), { target: { value: 'section.callout { color: #ff0000; }' } });
		expect(await screen.findByText(/use a palette token/i)).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
	});

	it('Component tab: the Manifest JSON view two-way syncs and guards invalid JSON', async () => {
		const user = await setup();
		await openFoundry(user);
		await user.click(screen.getByRole('button', { name: /^Layout$/ }));
		// Switch the manifest panel to the raw-JSON view.
		await user.click(screen.getByRole('button', { name: 'JSON' }));
		const json = await screen.findByLabelText('Manifest JSON');
		// Invalid JSON → a finding surfaces and Save disables (can't silently save a broken edit).
		fireEvent.change(json, { target: { value: '{ not json' } });
		expect((await screen.findAllByText(/Manifest JSON is invalid/i)).length).toBeGreaterThan(0);
		expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
		// Valid JSON changing an axis → clean again, and the Fields view reflects it (two-way).
		fireEvent.change(json, { target: { value: JSON.stringify({ name: 'callout', purpose: 'comparison', frame: 'canvas', content: 'prose', bucket: 'comparison', tags: ['a', 'b', 'c'], description: 'd', adapt: { mode: 'native' }, capacity: { sweet: 1, soft: 2, hard: 3 } }) } });
		await user.click(screen.getByRole('button', { name: 'Fields' }));
		// Bucket is a shadcn (Radix) Select now — open it and assert the checked option.
		await user.click(screen.getByRole('combobox', { name: 'Bucket' }));
		expect(await within(await findPopup('listbox')).findByRole('option', { name: 'comparison', selected: true })).toBeInTheDocument();
	});

	it('Foundry derives a REAL token contract + palette audit from the engine', async () => {
		const user = await setup();
		await openFoundry(user);
		// The token tree lists the real derived contract (12 roles) + the ten
		// essentials (the three ink roles are unique to the essentials group) —
		// proof the theme engine ran, not a mock.
		expect(await screen.findByText(/Contract · 12 roles/)).toBeInTheDocument();
		for (const ink of ['Heading ink', 'Body ink', 'Muted ink']) expect(screen.getByRole('button', { name: ink })).toBeInTheDocument();
		// Selecting the Accent contract role opens its light + dark wells in the inspector.
		const accentRows = screen.getAllByRole('button', { name: 'Accent' });
		await user.click(accentRows[accentRows.length - 1]);
		expect(await screen.findByLabelText('Accent light')).toBeInTheDocument();
		expect(screen.getByLabelText('Accent dark')).toBeInTheDocument();
		// The palette audit renders real computed rows: a role with an `N.N : 1` ratio
		// and a tier badge (AAA/AA/FAIL) — auditBoth output, not a static list.
		expect(screen.getByText(/Palette audit/)).toBeInTheDocument();
		expect(screen.getAllByText(/\d+\.\d+ : 1/).length).toBeGreaterThan(0);
		// Picking a curated starter reseeds the core colors and re-derives.
		await user.click(screen.getByRole('button', { name: /Start from Ember/ }));
		expect(await screen.findByText(/Contract · 12 roles/)).toBeInTheDocument();
	});

	it('Present Play/Pause toggles and shows the live teleprompter', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Present' }));
		const dialog = await findPopup('dialog', { name: 'Present' });
		// One Play (2026-07-12 redesign): narrates + advances. Captions run even muted.
		const dock = within(dialog).getByRole('button', { name: 'Play the presentation' });
		await user.click(dock);
		expect(within(dialog).getByRole('button', { name: 'Pause' })).toBeInTheDocument();
		// The teleprompter (caption status region) announces the current slide's prose so the
		// read-along is real — captions even with Voice muted (the default silent cadence).
		// It speaks once the slide's full reading is in, at most 6 s after Play (present-play-wait.ts).
		await waitFor(() => expect(dialog.querySelector('.fey-cc [role="status"]')?.textContent?.trim()).toBeTruthy(), { timeout: 10_000 });
		// Pausing returns the play affordance.
		await user.click(within(dialog).getByRole('button', { name: 'Pause' }));
		expect(within(dialog).getByRole('button', { name: 'Play the presentation' })).toBeInTheDocument();
	});

	it('Present → Rehearse mode (Practice) surfaces pacing + coaching', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Present' }));
		const dialog = await findPopup('dialog', { name: 'Present' });
		const d = within(dialog);
		await user.click(d.getByRole('button', { name: 'Rehearse' }));
		// The transport becomes a rehearsal clock, with an on-pace indicator.
		expect(d.getByRole('button', { name: 'Start rehearsal' })).toBeInTheDocument();
		expect(d.getByText('On pace')).toBeInTheDocument();
		// Starting the rehearsal surfaces REAL per-slide coaching from the planner
		// (the opening slide's delivery beat), not a canned cycling string.
		await user.click(d.getByRole('button', { name: 'Start rehearsal' }));
		expect(await d.findByText(/eye contact|Set the frame|signpost/i)).toBeInTheDocument();
	});
});

describe('Studio — Inspector controls respond', () => {
	it('the Inspector deck-theme dropdown pins the deck theme, not the website palette', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		const sitePaletteBefore = document.documentElement.getAttribute('data-palette');
		// The Look group's grouped theme dropdown (Automatic / Curated / AA / More)
		// now writes the DECK's own `palette:` front matter — the website palette (the
		// chrome's `data-palette`) is untouched.
		await user.click(await within(await findSection('Look')).findByRole('combobox', { name: 'Choose deck palette' }));
		await user.click(await within(await findPopup('listbox')).findByRole('option', { name: /^Cuoio/ }));
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/palette:\s*cuoio/);
		expect(document.documentElement.getAttribute('data-palette')).toBe(sitePaletteBefore);
	});

	it('the Inspector deck-theme dropdown surfaces the AA color-blind-safe palettes', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await user.click(await within(await findSection('Look')).findByRole('combobox', { name: 'Choose deck palette' }));
		// An a11y/CVD palette is selectable and pins to the deck.
		await user.click(await within(await findPopup('listbox')).findByRole('option', { name: /Deuteranopia/ }));
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/palette:\s*a11y-deuteranopia/);
	});

	it('the Inspector deck-theme "Auto" clears the deck theme (follows the site)', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await user.click(await within(await findSection('Look')).findByRole('combobox', { name: 'Choose deck palette' }));
		await user.click(await within(await findPopup('listbox')).findByRole('option', { name: /^Cuoio/ }));
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/palette:\s*cuoio/);
		await user.click(await within(await findSection('Look')).findByRole('combobox', { name: 'Choose deck palette' }));
		// The compact auto row reads "Auto" now (was "Automatic — match site").
		await user.click(await within(await findPopup('listbox')).findByRole('option', { name: /Auto/ }));
		expect(screen.getByLabelText('Deck source').textContent).not.toMatch(/palette:\s*cuoio/);
	});

	it('the top-bar control toggles light / dark mode', async () => {
		const user = await setup();
		document.documentElement.setAttribute('data-mode', 'light');
		// Light / dark is the ☰ menu footer's one-tap pair (2026-12-13); it flips the document's data-mode.
		await user.click(within(await findRegion(REGION.topBar)).getByRole('button', { name: 'More controls' }));
		await user.click(await within(await findPopup('menu')).findByRole('menuitemradio', { name: 'Dark' }));
		expect(document.documentElement.getAttribute('data-mode')).toBe('dark');
	});

	it('authoring a speaker note writes it into the slide source', async () => {
		const user = await setup();
		// The speaker note lives in the per-slide "Slide settings" drawer now (not the
		// Inspector), opened from the editor row, under the Notes tab.
		await user.click(screen.getByRole('button', { name: 'Slide settings' }));
		await clickSection(user, 'Asides');
		const notes = await within(await findSection('Asides')).findByRole('textbox', { name: 'Speaker notes for this slide' });
		await user.click(notes);
		await user.type(notes, 'Open on the room, then the number.');
		await user.tab(); // blur commits the note
		expect(screen.getByLabelText('Deck source').textContent).toContain('<!-- @note{Open on the room, then the number.} -->');
	});

	it('version history saves a checkpoint and restores it', async () => {
		const user = await setup();
		// History moved out of the inspector into its own sheet (an action, not a
		// deck setting), opened from the top-bar "Version history" button.
		await user.click(screen.getByRole('button', { name: 'Version history' }));
		// Save the current deck as a version.
		await user.click(await within(await findPopup('dialog')).findByRole('button', { name: /Save a version/ }));
		expect(await screen.findByText('Saved version')).toBeInTheDocument();
		// The sheet is modal — close it to edit the deck behind it.
		await user.keyboard('{Escape}');
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.keyboard('{Control>}a{/Control}');
		await user.paste('<!-- @meta{layout=title} -->\n\n# TOTALLY DIFFERENT\n');
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/TOTALLY DIFFERENT/);
		// Reopen history and restore — the saved content comes back.
		await user.click(screen.getByRole('button', { name: 'Version history' }));
		await user.click(await within(await findPopup('dialog')).findByRole('button', { name: 'Restore' }));
		expect(screen.getByLabelText('Deck source').textContent).not.toMatch(/TOTALLY DIFFERENT/);
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/Q3 Board Review/);
	});

	it('a checkpoint restore changes the preview deck identity; typing does not', async () => {
		// A ONE-SLIDE deck's key carries no content — the shown slide is the one it blanks —
		// so a wholesale replacement that keeps the deck and the lens is indistinguishable
		// from an edit, and the preview held the OUTGOING diagram over the restored slide
		// (reproduced on the real Studio, ~150-300ms). The source epoch is what separates
		// them, and it bumps by default so a replacement path added later fails safe.
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Version history' }));
		await user.click(await within(await findPopup('dialog')).findByRole('button', { name: /Save a version/ }));
		await screen.findByText('Saved version');
		await user.keyboard('{Escape}');

		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.keyboard('{Control>}a{/Control}');
		await user.paste('<!-- @meta{layout=title} -->\n\n# TOTALLY DIFFERENT\n');
		const afterTyping = liveDeckId();
		expect(afterTyping, 'the stub must actually receive a deckId').not.toBeNull();

		await user.click(screen.getByRole('button', { name: 'Version history' }));
		await user.click(await within(await findPopup('dialog')).findByRole('button', { name: 'Restore' }));
		await waitFor(() => expect(liveDeckId()).not.toBe(afterTyping));
	});

	it('the preview deck identity carries the reader lens', async () => {
		// Two lenses whose sets differ only at the shown position key identically without it.
		const user = await setup();
		const id = liveDeckId();
		expect(id).toMatch(/^[^:]+:full:/);
		void user;
	});

	it('the Page-numbers switch writes pagination front-matter to the source', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, 'Chrome');
		const sw = await within(await findSection('Chrome')).findByRole('switch', { name: 'Pagination' });
		// On by default (no front-matter); turning it off writes `pagination: false`.
		expect(sw).toBeChecked();
		await user.click(sw);
		expect(sw).not.toBeChecked();
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/pagination:\s*false/);
		// Turning it back on removes the directive again.
		await user.click(screen.getByRole('switch', { name: 'Pagination' }));
		expect(screen.getByLabelText('Deck source').textContent).not.toMatch(/paginat/);
	});

	// The notice's Undo, read from the notice log (src/test/notices.ts): the edit bar has its own Undo, which acts on the
	// deck's history, not this change.
	const undoOpen = () => notices().some((n) => n.open && n.actions.includes('Undo'));

	it('a settings change raises a one-click Undo toast that reverts it', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, 'Chrome');
		const sw = await within(await findSection('Chrome')).findByRole('switch', { name: 'Pagination' });
		await user.click(sw);
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/pagination:\s*false/);
		// The change surfaces a one-click Undo, labeled by what changed.
		expect((await waitForNotice('Pagination off')).actions).toEqual(['Undo']);
		// One press reverts the source to before the change and closes the notice.
		pressNotice('Pagination off', 'Undo');
		await waitFor(() => expect(screen.getByLabelText('Deck source').textContent).not.toMatch(/paginat/));
		expect(undoOpen()).toBe(false);
	});

	it('the Undo toast steps aside once you edit after the change (never swallows your edits)', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, 'Chrome');
		await user.click(await within(await findSection('Chrome')).findByRole('switch', { name: 'Pagination' }));
		await waitForNotice('Pagination off');
		expect(undoOpen()).toBe(true);
		// Edit the source AFTER the settings change — the pending Undo must bow out so it
		// can never revert (clobber) this edit. A whole-document restore would lose it.
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.paste('<!-- keep-me-marker -->\n\n');
		await waitFor(() => expect(undoOpen()).toBe(false));
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/keep-me-marker/);
	});

	it('the Header/Footer fields declare running text into the source (blank clears it)', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, 'Chrome');
		// Header & footer are text DECLARATIONS, not toggles: typing text (committed
		// on blur) writes the directive; clearing the field removes it again.
		const header = await within(await findSection('Chrome')).findByRole('textbox', { name: 'Header' });
		await user.click(header);
		await user.type(header, 'Acme — Q3');
		await user.tab(); // blur commits
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/header:\s*"?Acme/);

		const footer = screen.getByRole('textbox', { name: 'Footer' });
		await user.click(footer);
		await user.type(footer, 'Confidential');
		await user.tab();
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/footer:\s*Confidential/);

		// Clearing the header field turns the band off — the directive is dropped.
		await user.clear(header);
		await user.tab();
		expect(screen.getByLabelText('Deck source').textContent).not.toMatch(/header:/);
	});

	it('the Section-rail switch writes and clears `progress-track: off`', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, 'Chrome');
		const sw = await within(await findSection('Chrome')).findByRole('switch', { name: 'Progress Track' });
		// Rail is ON by default (no `progress-track:` line) — so the switch reads checked.
		expect(sw).toBeChecked();
		// Turning it OFF writes the `off` word on the rail's one line (lib/core/resolve-progress-track.js).
		await user.click(sw);
		expect(sw).not.toBeChecked();
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/progress-track:\s*off/);
		expect(screen.getByLabelText('Deck source').textContent).not.toMatch(/no-progress/);
		// Turning it back ON drops the word, and with it the now-empty key.
		await user.click(screen.getByRole('switch', { name: 'Progress Track' }));
		expect(screen.getByLabelText('Deck source').textContent).not.toMatch(/progress-track/);
	});

	it('the Size control writes a `size` directive to the source', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		// The Size control lists the real @size tokens; picking one writes it.
		await user.click(await within(await findSection('Look')).findByRole('combobox', { name: 'Choose deck size' }));
		await user.click(await within(await findPopup('listbox')).findByRole('option', { name: /Square/ }));
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/size:\s*square/);
	});

	// #1256 — the writer is unit-tested in front-matter.test.ts; what THESE pin is the
	// WIRING: that the real drawer controls call the lossless writer, on a real deck that
	// has something to lose. #1254's control test was vacuous in exactly this way — it drove
	// a deck with NO front matter, the one input where a whole-block rebuild destroys nothing.
	const RICH_DECK = ['---', '# legal signed off on this footer', 'palette: indaco', '_class: lead', 'style: |', '  section.title h1 { color: red; }', 'tags: [alpha, beta]', '---', '', '<!-- @meta{layout=title} -->', '', '# Q4', '', 'body'].join('\n');

	/** Assert the deck source still carries every construct `parseFm`'s grammar cannot model. */
	function expectFrontMatterIntact(label: string) {
		const src = screen.getByLabelText('Deck source').textContent ?? '';
		expect(src, `${label}: the YAML comment`).toContain('# legal signed off on this footer');
		expect(src, `${label}: the _-prefixed key`).toContain('_class: lead');
		expect(src, `${label}: the block scalar's body`).toContain('section.title h1 { color: red; }');
		expect(src, `${label}: the flow sequence`).toContain('tags: [alpha, beta]');
		expect(src, `${label}: the block scalar was stringified`).not.toContain('style: "|"');
	}

	async function pasteRichDeck(user: Awaited<ReturnType<typeof setup>>) {
		const editor = screen.getByLabelText('Deck source');
		await user.click(editor);
		await user.paste(RICH_DECK);
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
	}

	it('the Size control preserves front matter it did not come to change', async () => {
		const user = await setup();
		await pasteRichDeck(user);
		await user.click(await within(await findSection('Look')).findByRole('combobox', { name: 'Choose deck size' }));
		await user.click(await within(await findPopup('listbox')).findByRole('option', { name: /Square/ }));
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/size:\s*square/);
		expectFrontMatterIntact('Size');
	});

	it('the deck-theme dropdown SPLICES the existing palette: line, in place', async () => {
		// `palette:` is the one key this deck already carries, so it exercises the splice path
		// (the others insert). The whole-block rebuild also REORDERED the survivors, pushing
		// the edited key to the end — so the position is part of the claim, not decoration.
		const user = await setup();
		await pasteRichDeck(user);
		await user.click(await within(await findSection('Look')).findByRole('combobox', { name: 'Choose deck palette' }));
		await user.click(await within(await findPopup('listbox')).findByRole('option', { name: /^Cuoio/ }));
		const src = screen.getByLabelText('Deck source').textContent ?? '';
		expect(src).toMatch(/palette:\s*cuoio/);
		expectFrontMatterIntact('Deck theme');
		// …and it stayed where the author put it — first key in the block, ahead of `_class:`
		// and the block scalar. (`textContent` on the editor drops the line breaks, so this
		// asserts ORDER by offset rather than by line index.)
		expect(src.indexOf('palette: cuoio')).toBeLessThan(src.indexOf('_class: lead'));
		expect(src.indexOf('palette: cuoio')).toBeLessThan(src.indexOf('tags: [alpha, beta]'));
	});

	it('the Header field preserves front matter it did not come to change', async () => {
		const user = await setup();
		await pasteRichDeck(user);
		await clickSection(user, 'Chrome');
		const header = await within(await findSection('Chrome')).findByRole('textbox', { name: 'Header' });
		await user.click(header);
		await user.type(header, 'Acme — Q3');
		await user.tab(); // blur commits
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/header:\s*"?Acme/);
		expectFrontMatterIntact('Header');
	});

	it('the Section-rail switch (a register write) preserves the rest of the block', async () => {
		// It writes `progress-track:` through the same lossless line writer as every register.
		const user = await setup();
		await pasteRichDeck(user);
		await clickSection(user, 'Chrome');
		await user.click(await within(await findSection('Chrome')).findByRole('switch', { name: 'Progress Track' }));
		expect(screen.getByLabelText('Deck source').textContent).toContain('progress-track: off');
		expectFrontMatterIntact('Section rail');
	});

	it('a text field shares its row with its label, in the same two columns every control uses', async () => {
		// jsdom has no layout, so this asserts the STRUCTURE the geometry rests on: label
		// column and control column as siblings in ONE row, with the help line beneath —
		// not stacked with the help line between them. The measured version (columns at a
		// shared x, right edges aligned, at 390/820/1440) runs against the built site.
		// This is what fails if someone reverts TextRow to a layout of its own instead of
		// routing through `Field`.
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, 'General');
		const field = await within(await findSection('General')).findByRole('textbox', { name: /^Title$/ });
		const label = document.querySelector(`label[for="${field.id}"]`);
		expect(label).not.toBeNull();

		// ONE row: the label's column and the field's column are siblings of the same row.
		const labelCol = label?.parentElement;
		const controlCol = field.parentElement;
		const row = labelCol?.parentElement;
		expect(controlCol?.parentElement).toBe(row);

		// The 45/45 split is what aligns every control in the column at one x — without it
		// each row sizes to its own label and the column is a ragged edge. Both columns
		// carry it, so neither can drift alone.
		for (const col of [labelCol, controlCol]) {
			expect(col?.className, 'both columns share the row geometry').toMatch(/basis-\[45%\]/);
			expect(col?.className).toMatch(/flex-1/);
		}

		// Below ~320px of PANEL width the two columns stack, so the control gets the width
		// back instead of eating its own value. jsdom has no container-query engine, so what
		// is checkable here is the CONTRACT: the row carries the stacking variant, and some
		// ancestor actually declares the container it measures — a variant with no container
		// is dead CSS that fails silently. The behavior itself is verified on the real panel
		// (2026-08-18 decision note §7.1).
		expect(row?.className, 'the row stacks when the panel is narrow').toMatch(/@max-\[320px\]\/settings:flex-col/);
		expect(row?.closest('.\\@container\\/settings'), 'a container is declared for that query to measure').not.toBeNull();

		// …and the help line is BELOW that row, where every `Field` puts it — not between the
		// label and the input, which is what pushed the field under the keyboard.
		const desc = document.getElementById(field.getAttribute('aria-describedby') ?? '');
		expect(desc).not.toBeNull();
		expect(desc?.parentElement).toBe(row?.parentElement);
	});

	it('the Debug overlay control writes a `debug` directive to the source', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, 'General');
		// The Debug overlay control lists every value; picking the verbose variant writes
		// `debug: on-always verbose`, and its Auto head (Off) removes the key again.
		await user.click(await within(await findSection('General')).findByRole('combobox', { name: 'Debug overlay' }));
		await user.click(await within(await findPopup('listbox')).findByRole('option', { name: 'Always on · verbose' }));
		// A multi-word value is YAML-quoted; the parser + lint both strip the quotes.
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/debug:\s*"?on-always verbose"?/);
		await user.click(await within(await findSection('General')).findByRole('combobox', { name: 'Debug overlay' }));
		await user.click(await within(await findPopup('listbox')).findByRole('option', { name: 'Auto — Off' }));
		expect(screen.getByLabelText('Deck source').textContent).not.toMatch(/debug:/);
	});

	// The Deck pane's reset sees every row the pane writes (2026-11-15-one-side-pane.md §3e). Debug overlay wrote
	// the source directly, past the path that records the pane's keys, so the reset missed it (checker on #3222).
	it("the Deck pane's reset undoes a Debug overlay change", async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, 'General');
		await user.click(await within(await findSection('General')).findByRole('combobox', { name: 'Debug overlay' }));
		await user.click(await within(await findPopup('listbox')).findByRole('option', { name: 'Always on · verbose' }));
		expect(screen.getByLabelText('Deck source').textContent).toMatch(/debug:/);
		const reset = screen.getByRole('button', { name: 'Reset deck settings' });
		await waitFor(() => expect(reset).not.toHaveAttribute('aria-disabled'));
		await user.click(reset);
		await waitFor(() => expect(screen.getByLabelText('Deck source').textContent).not.toMatch(/debug:/));
	});
});

// The registers the coverage audit found the Inspector never offered — each one the
// engine already read, reachable only by hand-writing YAML. See
// engineering/decisions/2026-08-18-settings-panel-coverage-and-ux.md §2.2.
//
// Every case asserts the SAME contract the older rows keep: picking a value writes the
// key, and returning to the register's own baseline CLEARS it, so a default deck carries
// no front matter at all. A control that only ever writes is how a deck accretes keys
// that say nothing.
describe('Studio — Inspector covers the registers that had no control', () => {
	// CodeMirror's textContent joins lines without newlines, so these patterns are
	// deliberately unanchored — `/^key: value$/m` can never match here.
	const source = () => screen.getByLabelText('Deck source').textContent ?? '';

	// TWO ROUTES, because the section strip has two: the first two sections are shortcut
	// pills, the rest live in the chevron's menu. Taking whichever exists keeps every call
	// site written as a section NAME, so none of them has to change if the shortcut count
	// ever does.
	async function openDeckTab(user: Awaited<ReturnType<typeof setup>>, tab: string) {
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await clickSection(user, tab);
	}
	/** Pick `option` from the CatalogSelect named `name`. */
	async function pick(user: Awaited<ReturnType<typeof setup>>, name: string, option: RegExp | string) {
		await user.click(await within(await findRegion(REGION.settings)).findByRole('combobox', { name }));
		await user.click(await within(await findPopup('listbox')).findByRole('option', { name: option }));
	}

	it('Marks writes and clears the `chart-finish:` key', async () => {
		const user = await setup();
		await openDeckTab(user, 'Look');
		await pick(user, 'Choose chart finish', /^Tone/);
		await waitFor(() => expect(source()).toMatch(/chart-finish: tone/));
		await pick(user, 'Choose chart finish', 'Auto — Pigment'); // the default → no key, never `chart-finish: pigment`
		await waitFor(() => expect(source()).not.toMatch(/chart-finish:/));
	});

	it('Corners writes and clears the `slide-corners:` register', async () => {
		const user = await setup();
		await openDeckTab(user, 'Look');
		await pick(user, 'Choose slide corners', 'Rounded');
		await waitFor(() => expect(source()).toMatch(/slide-corners: rounded/));
		await pick(user, 'Choose slide corners', 'Auto — Square'); // back to the baseline → no key
		await waitFor(() => expect(source()).not.toMatch(/slide-corners:/));
	});

	// THE list shape every deck picker shares (`withAutoHead`): one `Auto — <resolved>` head,
	// first, and the value it resolves to never listed again beside it. Walks every tab, so a
	// new picker that rolls its own head ("(default)", "Default — tab", a bare "Auto") fails here.
	it('every deck picker leads with one `Auto — <resolved>` head and never repeats what it resolves to', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		const PINNABLE = ['Choose deck palette', 'Choose deck language', 'Choose AI Language'];
		const seen: string[] = [];
		for (const tab of ['Look', 'Chrome', 'General', 'Accent', 'Image', 'Motion', 'Speech']) {
			await clickSection(user, tab);
			for (const box of screen.queryAllByRole('combobox')) {
				const name = box.getAttribute('aria-label') ?? '';
				if (seen.includes(name)) continue;
				seen.push(name);
				await user.click(box);
				const labels = (await within(await findPopup('listbox')).findAllByRole('option')).map((o) => (o.textContent ?? '').trim());
				expect(labels[0], `${name}: the first row`).toMatch(/^Auto — \S/);
				expect(labels.filter((l) => /^Auto\b/.test(l)), `${name}: one Auto row`).toHaveLength(1);
				// Theme and language Auto FOLLOW a live source (the website theme, the workspace
				// language), so the same name below it is a different choice: it PINS the value.
				if (!PINNABLE.includes(name)) expect(labels.slice(1), `${name}: the head's value listed again`).not.toContain(labels[0].replace(/^Auto — /, ''));
				expect(new Set(labels).size, `${name}: a repeated row`).toBe(labels.length);
				await user.keyboard('{Escape}');
			}
		}
		expect(seen.length).toBeGreaterThanOrEqual(25);
	}, 120_000);

	it('Claim writes and clears the `claim:` register', async () => {
		const user = await setup();
		await openDeckTab(user, 'Look');
		await pick(user, 'Choose claim', 'Bleed');
		await waitFor(() => expect(source()).toMatch(/claim: bleed/));
		await pick(user, 'Choose claim', 'Auto — Framed');
		await waitFor(() => expect(source()).not.toMatch(/claim:/));
	});

	// THE LOGO ROWS. They were one chain of five steps: write the file, pick Show on, pick a placement, pick a color, edit
	// the file. That is 3 s on an idle machine, most of it the Studio's own render, so a busy machine spent the test's 20 s.
	// Each test now runs TWO NEIGHBORING STEPS of that chain, from a deck that holds at least the words the chain had there.
	// A step that forgets what the step before it wrote still fails, which a test with a single step could not see.
	const OLD_LOGO_KEYS = /logo-finish|logo-on|logo-at|logo-color/;
	/** The Studio with `logo: <line>` in the deck (none when empty), its Chrome section open. */
	async function openLogoRows(line = '') {
		if (line) localStorage.setItem('feybon-studio-src-q3-board', JSON.stringify(`---\nlogo: "${line}"\n---\n\n# Q3`)); // rename-vocabulary: keep
		const user = await setup();
		await openDeckTab(user, 'Chrome');
		const chrome = within(await findSection('Chrome'));
		return { user, chrome, field: await chrome.findByRole('textbox', { name: 'Logo' }) };
	}
	/** Wait for the ONE `logo:` line: the file, then its words in order (quoted once there are any). No old key beside it. */
	const logoLineIs = async (line: string) => {
		await waitFor(() => expect(source()).toContain(line.includes(' ') ? `logo: "${line}"` : `logo: ${line}`));
		expect(source()).not.toMatch(OLD_LOGO_KEYS);
	};
	// `paste`, not `type`: every keystroke re-renders the whole Inspector. The commit path is the same (blur).
	async function writeLogoFile(user: Awaited<ReturnType<typeof setup>>, field: HTMLElement, file: string) {
		await user.clear(field);
		await user.paste(file);
		await user.tab();
	}

	it('the Logo field writes `logo:` and brings up its modifiers, and the first pick keeps the file', async () => {
		const { user, chrome, field } = await openLogoRows();
		// The four modifiers are meaningless without a logo, so an empty deck must not
		// open this tab on four dead rows.
		expect(document.querySelector('[aria-label^="Choose logo"]')).toBeNull();
		await writeLogoFile(user, field, './brand/mark.svg');
		await logoLineIs('./brand/mark.svg');
		// …and now they appear, under the same field.
		expect(field).toBeInTheDocument();
		const rows = await chrome.findAllByRole('combobox', { name: /^Choose logo/ });
		expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual(['placement', 'color', 'size', 'show on'].map((row) => `Choose logo ${row}`));
		await pick(user, 'Choose logo show on', 'Title slide only');
		await logoLineIs('./brand/mark.svg title');
	});

	it('a logo placement picked after Show on keeps it, and both keep the color', async () => {
		const { user } = await openLogoRows('./brand/mark.svg accent-ink');
		await pick(user, 'Choose logo show on', 'Title slide only');
		await logoLineIs('./brand/mark.svg accent-ink title');
		await pick(user, 'Choose logo placement', 'Bottom center');
		await logoLineIs('./brand/mark.svg bottom-center accent-ink title');
	});

	it('a logo color picked after a placement keeps every word', async () => {
		const { user } = await openLogoRows('./brand/mark.svg title');
		await pick(user, 'Choose logo placement', 'Bottom center');
		await pick(user, 'Choose logo color', 'Accent + ink');
		await logoLineIs('./brand/mark.svg bottom-center accent-ink title');
	});

	it('the Logo field shows the file alone, and editing it after a color pick keeps every word', async () => {
		const { user, field } = await openLogoRows('./brand/mark.svg bottom-center title');
		await pick(user, 'Choose logo color', 'Accent + ink');
		await logoLineIs('./brand/mark.svg bottom-center accent-ink title');
		expect(field).toHaveValue('./brand/mark.svg');
		await writeLogoFile(user, field, './brand/other.svg');
		await logoLineIs('./brand/other.svg bottom-center accent-ink title');
	});

	it('in a deck that opened with no logo, the file can be edited again and a placement keeps the new one', async () => {
		const { user, field } = await openLogoRows();
		await writeLogoFile(user, field, './brand/mark.svg');
		await writeLogoFile(user, field, './brand/other.svg');
		await logoLineIs('./brand/other.svg');
		await pick(user, 'Choose logo placement', 'Bottom center');
		await logoLineIs('./brand/other.svg bottom-center');
	});

	it('the Meta line writes `meta:`, and clearing the field removes the key', async () => {
		const user = await setup();
		await openDeckTab(user, 'Chrome');
		const field = await within(await findSection('Chrome')).findByRole('textbox', { name: 'Meta' });
		await user.click(field);
		await user.paste('Q3 FY26 · Board review');
		await user.tab();
		await waitFor(() => expect(source()).toMatch(/meta: "Q3 FY26 · Board review"/));
		await user.clear(screen.getByRole('textbox', { name: 'Meta' }));
		await user.tab();
		await waitFor(() => expect(source()).not.toMatch(/meta:/));
	});

	it('New slide on / Auto-glossary write their registers', async () => {
		const user = await setup();
		await openDeckTab(user, 'General');
		await pick(user, 'Choose how slides split', /dividers only/);
		await waitFor(() => expect(source()).toMatch(/split: rule/));

		// `glossary:` writes the canonical `auto`, not `on`/`true`.
		await user.click(await within(await findSection('General')).findByRole('switch', { name: 'Auto-glossary' }));
		await waitFor(() => expect(source()).toMatch(/glossary: auto/));
	});

	it('the Deck chrome toggle is gone — Form is not configurable', async () => {
		// Form is the composition model, always on. There is no deck-level control for
		// it, so the Inspector must not offer one. Asserted rather than merely deleted:
		// the old arm would have passed again the moment anyone re-added the switch.
		const user = await setup();
		await openDeckTab(user, 'General');
		expect(screen.queryByRole('switch', { name: 'Deck chrome' })).toBeNull();
	});

	it('the Section rail toggle survives — it is a different register', async () => {
		// `no-progress` is the rail control that replaced the retired `form: minimal`.
		// It has nothing to do with `form:`, so deleting the Form toggle must not have
		// taken it with it.
		const user = await setup();
		await openDeckTab(user, 'Chrome');
		expect(await within(await findSection('Chrome')).findByRole('switch', { name: 'Progress Track' })).toBeTruthy();
	});

	it('the Default slide class field never shows or eats the Section rail token', async () => {
		const user = await setup();
		// A deck that still says `class: no-progress` — how the rail toggle used to write it. A naive
		// text field would show the token, and an edit would silently flip a control in another tab.
		await user.click(screen.getByLabelText('Deck source'));
		await user.paste('---\nclass: no-progress\n---\n\n# Deck\n');
		await openDeckTab(user, 'Chrome');
		// The old spelling still reads as OFF.
		expect(await within(await findSection('Chrome')).findByRole('switch', { name: 'Progress Track' })).not.toBeChecked();

		await clickSection(user, 'General');
		const field = await within(await findSection('General')).findByRole('textbox', { name: 'Class' });
		expect((field as HTMLInputElement).value).toBe(''); // the rail's token is not shown
		await user.click(field);
		await user.type(field, 'no-note');
		await user.tab();
		// Both survive: the author's modifier AND the rail token. The value is YAML-quoted because it
		// contains a space — every reader unquotes it.
		await waitFor(() => expect(source()).toMatch(/class: "?no-note no-progress"?/));

		// Flipping the rail back on clears the old spelling, and writes nothing: on is the default.
		await clickSection(user, 'Chrome');
		await user.click(await within(await findSection('Chrome')).findByRole('switch', { name: 'Progress Track' }));
		await waitFor(() => expect(source()).not.toMatch(/no-progress/));
		expect(source()).toMatch(/class: no-note/);
		expect(source()).not.toMatch(/progress-track/);
	});

	it('Pace writes the `pace:` register and clears at the default', async () => {
		const user = await setup();
		await openDeckTab(user, 'Speech');
		await pick(user, 'Choose pace', 'Deliberate');
		await waitFor(() => expect(source()).toMatch(/pace: deliberate/));
		await pick(user, 'Choose pace', /Natural/);
		await waitFor(() => expect(source()).not.toMatch(/pace:/));
	});

	it('Delivery writes the `delivery:` register and clears at the default', async () => {
		const user = await setup();
		await openDeckTab(user, 'Speech');
		await pick(user, 'Choose delivery', 'Somber');
		await waitFor(() => expect(source()).toMatch(/delivery: somber/));
		await pick(user, 'Choose delivery', 'Expressive');
		await waitFor(() => expect(source()).toMatch(/delivery: expressive/));
		await pick(user, 'Choose delivery', /Restrained/);
		await waitFor(() => expect(source()).not.toMatch(/delivery:/));
	});

	// ── Find + browse ────────────────────────────────────────────────────────
	// The two controls that answer "where does this setting live" without opening six
	// tabs to find out. Asserted on the REAL panel, not the primitive: settings-view's
	// own test covers the matcher, and what can only break here is the wiring — whether
	// the sections actually consult it, and whether the tabs get out of the way.

	it('search reaches a control in a tab that is not open, and drops the rest', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		// Look is the open tab, so the Speech tab's Pace row is not rendered at all.
		expect(screen.queryByLabelText('Choose pace')).toBeNull();
		await user.click(await within(await findRegion(REGION.settings)).findByRole('button', { name: 'Search deck settings' }));
		await user.type(screen.getByRole('textbox', { name: 'Search deck settings' }), 'pace');
		expect(await screen.findByLabelText('Choose pace')).toBeInTheDocument();
		// …and Look's own rows are gone, because "pace" is not any of their words.
		expect(screen.queryByLabelText('Choose deck palette')).toBeNull();
	});

	it('a term the label does not spell still finds its row (the `find` synonyms)', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await user.click(await within(await findRegion(REGION.settings)).findByRole('button', { name: 'Search deck settings' }));
		// Nothing in the Chrome tab is CALLED "page numbers" any more — the row is Pagination, and its old name is a search word.
		await user.type(screen.getByRole('textbox', { name: 'Search deck settings' }), 'page numbers');
		expect(await screen.findByLabelText('Pagination')).toBeInTheDocument();
	});

	it('matching a SECTION shows it entire, not the rows that repeat the word', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await user.click(await within(await findRegion(REGION.settings)).findByRole('button', { name: 'Search deck settings' }));
		await user.type(screen.getByRole('textbox', { name: 'Search deck settings' }), 'motion');
		// "Speed" says nothing about motion; its section does, so it stays with its siblings.
		expect(await screen.findByLabelText('Choose motion speed')).toBeInTheDocument();
		expect(screen.getByLabelText('Choose motion style')).toBeInTheDocument();
	});

	it('closing the search restores the panel and the tabs', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await user.click(await within(await findRegion(REGION.settings)).findByRole('button', { name: 'Search deck settings' }));
		await user.type(screen.getByRole('textbox', { name: 'Search deck settings' }), 'pace');
		expect(screen.queryByRole('tab', { name: 'Look' })).toBeNull();
		// One trailing ✕, and with text in the field its job is CLEAR — so leaving takes two
		// deliberate steps, or the Escape the test below uses.
		await user.click(screen.getByRole('button', { name: 'Clear search' }));
		// Cleared, and the FIELD IS STILL OPEN: the panel is whole again (an empty query
		// filters nothing, so the strip returns) but the next query is one keystroke away.
		expect(screen.getByRole('textbox', { name: 'Search deck settings' })).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Close search' }));
		expect(screen.queryByRole('textbox', { name: 'Search deck settings' })).toBeNull();
		expect(await within(await findRegion(REGION.settings)).findByRole('tab', { name: 'Look' })).toBeInTheDocument();
		expect(screen.getByLabelText('Choose deck palette')).toBeInTheDocument();
		expect(screen.queryByLabelText('Choose pace')).toBeNull();
	});

	it('the list view drops the tabs and renders every section at once', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await user.click(await within(await findRegion(REGION.settings)).findByRole('button', { name: 'List — every section in one scroll' }));
		expect(screen.queryByRole('tab', { name: 'Look' })).toBeNull();
		// One control from each end of the strip — Look's first row and Speech's.
		expect(await screen.findByLabelText('Choose deck palette')).toBeInTheDocument();
		expect(screen.getByLabelText('Choose pace')).toBeInTheDocument();
		// Each section names itself, which is what the pill tab did in the grouped view.
		expect(screen.getByRole('heading', { name: 'Speech' })).toBeInTheDocument();
	});

	it('no drawer hides a row: Frame and fit is a heading in Advanced, and search still reaches it', async () => {
		// The "More look settings" <details> is gone (2026-09-26): the Basic tier keeps rare rows
		// out of the way now, so Advanced shows every row under a plain heading. That also retires
		// the two disclosure desyncs this spot used to pin — there is no open state to lose.
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		expect(await screen.findByText('Frame and fit')).toBeInTheDocument();
		expect(screen.getByText('Frame and fit').closest('details')).toBeNull();
		expect(screen.getByLabelText('Choose slide corners')).toBeVisible();
		expect(screen.queryByText('More look settings')).toBeNull();
		await user.click(screen.getByRole('button', { name: 'Search deck settings' }));
		await user.type(screen.getByRole('textbox', { name: 'Search deck settings' }), 'claim');
		expect(await screen.findByLabelText('Choose claim')).toBeVisible();
		expect(screen.queryByLabelText('Choose slide corners')).toBeNull();
	});

	it('the one search field serves whichever scope is open, and a query never crosses', async () => {
		// The field lives in the scope banner now, so its state had to move up to the shell.
		// What that risks is a query leaking across a scope switch — hiding most of a panel
		// whose rows it was never about, for a reason the author has already forgotten.
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await user.click(await within(await findRegion(REGION.settings)).findByRole('button', { name: 'Search deck settings' }));
		await user.type(screen.getByRole('textbox', { name: 'Search deck settings' }), 'pace');
		expect(await screen.findByLabelText('Choose pace')).toBeInTheDocument();

		// Switch scope: the field is now the SLIDE's, and it is empty.
		await user.click(screen.getByRole('button', { name: 'Slide settings' }));
		expect(screen.queryByRole('textbox', { name: 'Search deck settings' })).toBeNull();
		await user.click(await within(await findRegion(REGION.settings)).findByRole('button', { name: 'Search slide settings' }));
		expect((screen.getByRole('textbox', { name: 'Search slide settings' }) as HTMLInputElement).value).toBe('');

		// …and the deck's query is still its own when we go back.
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		expect((await within(await findRegion(REGION.settings)).findByRole('textbox', { name: 'Search deck settings' }) as HTMLInputElement).value).toBe('pace');
	});

	it('the view choice persists, and is ONE choice for both scopes', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await user.click(await within(await findRegion(REGION.settings)).findByRole('button', { name: 'List — every section in one scroll' }));
		expect(localStorage.getItem('feybon-studio-settings-view')).toContain('list');
		// The slide scope opens in the same view — it is the shell's state, not the panel's.
		await user.click(screen.getByRole('button', { name: 'Slide settings' }));
		expect(await within(await findRegion(REGION.settings)).findByRole('button', { name: 'List — every section in one scroll' })).toHaveAttribute('aria-pressed', 'true');
	});
});
