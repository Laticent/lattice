import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CODE_APPROVALS_KEY } from '@/lib/code-packages/entry';
import { RECORD_VERSION } from '@/lib/crash-sentinel';
import { writeFrontMatterLine } from '@/lib/front-matter';
import { waitForNotice } from '@/test/notices';
import { loadFoundry, loadStudioPanels, waitForPanels } from '@/test/panels';
import { findPopup, findRegion, findSection, REGION } from '@/test/regions';
import { DECKS, deckSource } from './decks';
import { markFirstSlideShown } from './first-slide';
import { loadPart } from './lazy-part';
import StudioShell, { approvalsMayHaveChanged } from './StudioShell';
import { SRC_PREFIX } from './studio-store';
import { TOURS } from './tours';

// The Studio's panels load on first open; load them up front so no test races a shell. Foundry too
// (`loadFoundry`): the file opens it. 30 s, over vitest's 10 s hook default: under 4-way CPU contention the
// two loads took 5.3-5.9 s across 10 runs. A hang still fails, at 30 s.
beforeAll(() => Promise.all([loadStudioPanels(), loadFoundry()]), 30_000);

// Most flows here exercise the FULL-density Studio against the original deck set
// (the 7-slide "Q3 Board Review" active). Seed a returning-user state — the saved
// deck index without the newcomer welcome deck, plus the Craft posture — which is
// the real shape for anyone who works with every panel docked. The fresh first-run
// state (welcome deck, calm Write surface, no banner) is covered separately below.
/**
 * Fire one of the two departure signals the source flush listens on.
 *
 * `visibilityState` becomes an OWN property once redefined, so it has to be removed again or
 * every later test in this file sees a hidden document — and this file also exercises the
 * preview-rect `visibilitychange` handler. The restore is in a `finally` so a throw inside
 * the dispatch cannot leak the hidden state into all of them.
 */
function fireDeparture(evt: string) {
	try {
		act(() => {
			if (evt === 'pagehide') {
				window.dispatchEvent(new Event('pagehide'));
			} else {
				Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
				document.dispatchEvent(new Event('visibilitychange'));
			}
		});
	} finally {
		if (evt !== 'pagehide') Reflect.deleteProperty(document, 'visibilityState');
	}
}

function seedReturningUser() {
	localStorage.setItem('feybon-studio-deck-index', JSON.stringify([
		{ id: 'q3-board', title: 'Q3 Board Review', builtin: true },
		{ id: 'product-strategy', title: 'FY27 Product Strategy', builtin: true },
	]));
	// lensDefaults:false so these manual-add / approval flows (written before workspace inheritance) start
	// from an EMPTY reader-view slate — the inherited-starters behavior gets its own block below.
	// Source: the suite drives the Markdown editor (the shipped default is Compose, 2026-11-10-compose-first.md).
	localStorage.setItem('feybon-studio-settings', JSON.stringify({ validation: true, pageNumbers: true, headerFooter: false, posture: 'craft', lensDefaults: false, editMode: 'source' }));
}

// The live preview loads the real engine by polling `window.FeybonPlayground`
// on a timer that never resolves in jsdom and leaks past teardown. These tests
// assert shell behavior (text, labels, navigation), not the rendered slide, so
// stub DeckPreview to a static element — also covers its use in Present/Foundry.
vi.mock('@/components/DeckPreview', () => ({
	default: ({ 'aria-label': label }: { 'aria-label'?: string }) => <div data-testid="deck-preview">{label}</div>,
}));

// The Share exporters drive the engine render + heavy lazy chunks (jspdf, jszip,
// Calco's office writers) — out of scope for a jsdom shell test. Mock them so we assert the
// WIRING (the right export runs on the right click) without booting the engine.
const shareSpies = vi.hoisted(() => ({
	shareMarkdown: vi.fn(async () => {}),
	shareMarp: vi.fn(async () => {}),
	sharePdf: vi.fn(
		async (
			_options: unknown,
			_source: string,
			_name: string,
			_palette: string,
			_mode: 'light' | 'dark',
			_extra?: { name: string; css: string },
			_onStatus?: (m: string) => void,
			_extraCss?: string,
		) => {},
	),
	sharePptx: vi.fn(async () => {}),
	sharePrintSource: vi.fn(() => {}),
	// The Read · Article view renders the deck through this too. A two-slide stub is
	// enough: the projection itself is covered where it runs for real, and booting the
	// engine here is exactly what this mock exists to avoid.
	buildDeckRender: vi.fn(async () => ({
		html: '<section data-feybon-slide="1" class="content"><h2>Alpha</h2><p>First slide body.</p></section>',
		css: '', mode: 'light' as const, geom: { w: 1280, h: 720 }, runtimeUrl: '', fontCss: '',
	})),
}));
vi.mock('./share-export', () => shareSpies);

// The quiet gate's source signal (#3076): a source change must count as activity, or a tour's typing (which sends no key
// events) reads as idle and the font warm-up lands mid-tour. A pass-through spy, so every other test runs the real gate.
const firstSlideSpies = vi.hoisted(() => ({ noteActivity: vi.fn() }));
vi.mock('./first-slide', async (importOriginal) => {
	const real = await importOriginal<typeof import('./first-slide')>();
	return {
		...real,
		noteActivity: (...args: Parameters<typeof real.noteActivity>) => {
			firstSlideSpies.noteActivity(...args);
			real.noteActivity(...args);
		},
	};
});

const options = { themeBase: '', runtimeUrl: '', engineUrl: '' };

const realMatchMedia = window.matchMedia;
// Force the responsive hook down a given branch: mobile matches both queries,
// tablet only the 1099 query, desktop neither (the hook checks 699 then 1099).
function setViewport(bp: 'desktop' | 'tablet' | 'mobile') {
	window.matchMedia = ((q: string) =>
		({
			matches: bp === 'mobile' ? /699|1099/.test(q) : bp === 'tablet' ? /1099/.test(q) : false,
			media: q,
			onchange: null,
			addEventListener: () => {},
			removeEventListener: () => {},
			addListener: () => {},
			removeListener: () => {},
			dispatchEvent: () => false,
		})) as typeof window.matchMedia;
}

beforeEach(() => {
	localStorage.clear();
	seedReturningUser();
});
afterEach(() => {
	document.documentElement.removeAttribute('data-palette');
	window.matchMedia = realMatchMedia;
	localStorage.clear();
});

function setup() {
	const user = userEvent.setup();
	render(<StudioShell options={options} />);
	return user;
}

describe('StudioShell — smoke', () => {
	it('renders the lean bar, the active deck, and the three Compose panes', () => {
		setup();
		// Panels start closed at every stop (Craft shows the activity-bar launcher; panels
		// open on demand — posture never force-opens one). Dock the Coach to assert its cards.
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Coach' }));
		// The name is the logo's own lettering, a mask, so it is not text.
		expect(screen.getByRole('button', { name: 'Feybon — workspace launcher' }).querySelector('.brand-name')).toBeInTheDocument();
		expect(screen.getByText('Q3 Board Review')).toBeInTheDocument();
		// The Coach is its own panel now (its header names it), not a tab in "Mastro".
		expect(screen.getByText('Deck read')).toBeInTheDocument();
		// The editor pane names its mode ('Source' here, the seeded one) in the header toggle AND its collapse
		// rail (rails are ALWAYS rendered, visibility-gated by the split's 0px track) — assert the panes are
		// present, not that the label is unique. 'Preview' likewise.
		expect(screen.getAllByText('Source').length).toBeGreaterThan(0);
		expect(screen.getAllByText('Preview').length).toBeGreaterThan(0);
		// Present is a verb (button), not a persistent tab.
		expect(screen.getByRole('button', { name: 'Present' })).toBeInTheDocument();
	});
});

// Read is no longer the DERIVED first-visit stop — a fresh visitor now boots into
// Write, because Read hides the editor and the Studio is a deck-making tool (#1286).
// Read remains a first-class stop: reachable from the dial and restored from an
// explicit stored preference (the Workspace "Starting mode" row writes it). These
// tests therefore SEED the stop instead of relying on the fresh-visitor default —
// the surface and the Read→Write step they cover are unchanged.
const seedPosture = (posture: 'read' | 'write' | 'craft') => {
	localStorage.clear();
	localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture, editMode: 'source' }));
};

describe('StudioShell — the posture dial (persona experiences)', () => {
	it('a fresh visitor boots into Write — the editor surface, not the Read home', () => {
		localStorage.clear(); // a true fresh visitor — no seed, no prior use
		render(<StudioShell options={options} />);
		// Write, not Read: no "Edit this slide" overlay to dismiss before you can work.
		expect(screen.queryByRole('button', { name: 'Edit this slide' })).not.toBeInTheDocument();
		// The editor pane is on screen, and a first visit writes in Compose (2026-11-10-compose-first.md).
		expect(screen.getByRole('group', { name: 'Writing mode' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Compose — rich editor' })).toHaveAttribute('aria-pressed', 'true');
		// Still the calm middle — Craft's activity-bar launcher stays hidden.
		expect(screen.queryByRole('button', { name: 'Open Library' })).not.toBeInTheDocument();
		// The boot stop is persisted once (R1).
		expect(JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').posture).toBe('write');
	});

	it('the Read home — the sample deck + one "Edit this slide", no banner', () => {
		seedPosture('read');
		render(<StudioShell options={options} />);
		// The crafted intro deck is the active deck, shown full-bleed.
		expect(within(screen.getByRole('banner')).getByText('You tell the story. The room gets it.')).toBeInTheDocument(); // the header names the deck by its own cover heading
		// Read is calm: no docked coach, no activity-bar launcher.
		expect(screen.queryByText('Deck read')).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Open Library' })).not.toBeInTheDocument();
		// The one primary verb + the one-time element-attached hint (NOT a recurring banner nag).
		expect(screen.getByRole('button', { name: 'Edit this slide' })).toBeInTheDocument();
		expect(screen.getByText(/This sample deck is/)).toBeInTheDocument();
		expect(screen.queryByText(/New here\?/)).not.toBeInTheDocument();
		// The dial is present with Read the lit stop; the boot stop is persisted once (R1).
		expect(screen.getByRole('group', { name: 'Workspace stop' })).toBeInTheDocument();
		expect(JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').posture).toBe('read');
	});

	it('"Edit this slide" steps the newcomer from Read into Write and retires the hint', async () => {
		seedPosture('read');
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		await user.click(screen.getByRole('button', { name: 'Edit this slide' }));
		// Now at Write: the editor|preview surface, no "Edit this slide" overlay, hint gone for good.
		expect(screen.queryByRole('button', { name: 'Edit this slide' })).not.toBeInTheDocument();
		expect(screen.queryByText(/This sample deck is/)).not.toBeInTheDocument();
		const saved = JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}');
		expect(saved.posture).toBe('write');
		expect(saved.readHintSeen).toBe(true);
	});

	it('moving the dial to Craft raises the chrome ceiling (activity-bar launcher) and persists the stop', async () => {
		localStorage.clear();
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		// Write hides the activity-bar launcher (its globals render only in Craft).
		expect(screen.queryByRole('button', { name: 'Open Library' })).not.toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Craft — every panel' }));
		// Craft reveals the launcher — every panel is now reachable (panels open on demand;
		// the dial raises the ceiling, it doesn't force a panel open — T2 §4.5 orthogonality).
		expect(screen.getByRole('button', { name: 'Open Library' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
		// The choice is persisted (written only by the explicit dial move).
		expect(JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').posture).toBe('craft');
	});

	it('the move is reversible — Craft back to Write returns to the calm surface, no ceremony', async () => {
		localStorage.clear();
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		await user.click(screen.getByRole('button', { name: 'Craft — every panel' }));
		expect(screen.getByRole('button', { name: 'Open Library' })).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Write — editor + preview' }));
		expect(screen.queryByRole('button', { name: 'Open Library' })).not.toBeInTheDocument();
		expect(JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').posture).toBe('write');
	});

	it('the brand mark is a link to the home page, and the launcher menu is a separate control', async () => {
		seedPosture('read');
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		// TWO CONTROLS, NOT ONE. They were a single button, so the only way out of the Studio
		// to the marketing site was the browser's back button, and clicking the thing every
		// other page on this site treats as a home link opened a menu instead.
		const home = screen.getByRole('link', { name: 'Feybon — home' });
		// A real href, not an onClick: ⌘-click, middle-click and "copy link address" all have
		// to work, which is also what makes it match SiteHeader's `sh-brand`.
		expect(home).toHaveAttribute('href', '/');
		// …and the menu is still one tap away on its own trigger, with its navigation doors.
		// (Import deck… moved to the deck switcher, beside New deck — see the switcher test.)
		await user.click(screen.getByRole('button', { name: 'Feybon — workspace launcher' }));
		for (const door of ['Decks', 'Foundry']) {
			expect(screen.getByRole('menuitem', { name: new RegExp(door.replace('…', '')) })).toBeInTheDocument();
		}
	});

	it.each(['pagehide', 'visibilitychange'])('a %s does NOT write a deck you only looked at', (evt) => {
		// THE GATE, not the write. A flush is for work in flight; a deck you opened and left
		// alone must stay unwritten, because in this store the ROW'S MERE EXISTENCE is a
		// claim. `loadSource(id) ?? canonicalSource(deck)` pins a built-in deck to the copy
		// shipped the day you first visited (a later release's better sample never reaches
		// you), and `shouldNudgeBackup` counts "decks carrying edits" as `loadSource(id) !=
		// null`, so browsing alone would arm a nudge reserved for real unbacked-up work.
		// Measured before the gate: open at Read, touch nothing, leave — and
		// `feybon-studio-src-welcome` exists.
		localStorage.clear();
		seedPosture('write');
		render(<StudioShell options={options} />);
		fireDeparture(evt);
		expect(
			Object.keys(localStorage).filter((k) => k.startsWith('feybon-studio-src-')),
			`${evt} wrote a source row for a deck that was never edited`,
		).toEqual([]);
	});

	it.each(['pagehide', 'visibilitychange'])('a %s does NOT write an untouched deck UNDER STRICTMODE either', (evt) => {
		// THE BUILD THE OTHER ARM CANNOT SEE. `StudioIsland.tsx` wraps the shell in `<StrictMode>`
		// on purpose, and StrictMode replays every effect body mount → cleanup → mount with
		// IDENTICAL deps. A gate phrased as "the first run for this deck is its load, every later
		// run is an edit" therefore takes the edit branch on run 2 and writes a deck nobody
		// touched. Production React makes StrictMode inert, so that shipped a fixed site and a
		// broken `npm run dev` — a split invisible to every guard here, because the arm above
		// renders without StrictMode and every e2e drives the production bundle.
		//
		// The gate is value-based now (compare the loaded TEXT, not the run count), which is what
		// makes it immune. This arm is the oracle for that, and it fails against the run-count
		// version — which is the only reason it is worth its runtime.
		localStorage.clear();
		seedPosture('write');
		render(
			<React.StrictMode>
				<StudioShell options={options} />
			</React.StrictMode>,
		);
		fireDeparture(evt);
		expect(
			Object.keys(localStorage).filter((k) => k.startsWith('feybon-studio-src-')),
			`${evt} wrote a source row for an untouched deck under StrictMode`,
		).toEqual([]);
	});

	it.each(['pagehide', 'visibilitychange'])('a %s writes an EDITED deck through', async (evt) => {
		// WHY THIS EXISTS: the editor's writes run on a 400ms debounce, and an unmount CLEARS
		// that timer rather than running it — so anything typed in the last 400ms before a
		// departure was lost. The exposure predates the brand link (the browser's own back
		// button did it too), but the link puts a leave-the-page control one tap from the
		// editor, which makes it a routine path (HARD RULE #18).
		//
		// WHAT THIS ARM DOES AND DOES NOT PROVE: it pins the OUTCOME — edit, leave, the edit
		// survives — and, with the arm above, the gate. It does NOT pin the timing, because
		// under real timers the 400ms debounce could also have written it. The timing claim
		// is verified on the REAL surface instead (#23): typing into the actual CodeMirror
		// and clicking the brand mark 306ms after the last keystroke, inside the debounce,
		// left the edit in `feybon-studio-src-welcome`.
		localStorage.clear();
		seedPosture('write');
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		// The editor is a `React.lazy` boundary, so this waits on Vite transforming CodeMirror
		// on first use in this file — an explicit budget, not the 1000ms default (#1806).
		const editor = await screen.findByLabelText('Deck source', undefined, { timeout: 15000 });
		await user.click(editor);
		await user.paste('\n\n<!-- flush-probe -->\n');
		fireDeparture(evt);
		const written = Object.entries(localStorage).find(([k]) => k.startsWith('feybon-studio-src-'));
		expect(written, `${evt} did not write the edited deck`).toBeDefined();
		expect(String(written?.[1])).toContain('flush-probe');
	});

	it('deck navigation is in the header at EVERY stop — Read included', async () => {
		seedPosture('read');
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		// READ GETS THE REAL SWITCHER. It used to get a dead title label, on the theory that
		// managing decks is a Write-and-up concern — which left a reader whose saved posture is
		// Read with no route to their other decks anywhere in the app, and made the header's
		// left run change shape on every dial step (owner, 2026-09-05: *"read doesn't allow you
		// to select a deck which is wrong imo"*).
		const atRead = document.querySelector('[data-demo="deck-switcher"]') as HTMLElement | null;
		expect(atRead).not.toBeNull();
		await user.click(atRead as HTMLElement);
		expect(screen.getByRole('menuitem', { name: 'New deck' })).toBeInTheDocument();
		await user.keyboard('{Escape}');
		// …and it is the SAME one control at Write and Craft, not a per-stop copy: exactly one
		// element carries the hook at each stop, which is what makes the row's left run stable.
		for (const stop of ['Write — editor + preview', 'Craft — every panel']) {
			await user.click(screen.getByRole('button', { name: stop }));
			expect(document.querySelectorAll('[data-demo="deck-switcher"]')).toHaveLength(1);
		}
	});

	it('mobile: the Read home — "Edit this slide" swaps to the editor + persists Write', async () => {
		seedPosture('read');
		setViewport('mobile');
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		// The phone newcomer (persona A on their most-likely device) gets the Read verb + hint.
		const edit = screen.getByRole('button', { name: 'Edit this slide' });
		expect(edit).toBeInTheDocument();
		expect(screen.getByText(/This sample deck is/)).toBeInTheDocument();
		await user.click(edit);
		// Tapping it steps Read→Write (persisted) AND swaps to the editor pane — assert the
		// swap directly (the button vanishing alone would follow from the posture change).
		expect(screen.queryByRole('button', { name: 'Edit this slide' })).not.toBeInTheDocument();
		expect(JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').posture).toBe('write');
		const pane = (id: string) => document.getElementById(id)?.closest('[data-pane-role]');
		expect(pane('studio-pane-editor')).not.toHaveAttribute('data-pane-off'); // editor pane now active
		expect(pane('studio-pane-preview')).toHaveAttribute('data-pane-off'); // preview pane swapped out
	});

	it('a returning user boots straight into Craft — the full surface, no cue', () => {
		// beforeEach seeds the Craft posture (the migration target for a legacy engaged
		// user; the onboarded→posture migration itself is covered in studio-store.test.ts).
		render(<StudioShell options={options} />);
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Coach' }));
		expect(screen.queryByText(/New here\?/)).not.toBeInTheDocument();
		expect(screen.getByText('Deck read')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Open Library' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
	});

	it('a Craft faculty summoned from Write reveals Craft transiently — docks the panel, never persists Craft, recedes on close', async () => {
		localStorage.clear();
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ validation: true, pageNumbers: true, headerFooter: false, posture: 'write' }));
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		// At Write there's no activity-bar launcher (a Craft-only faculty isn't docked).
		expect(screen.queryByRole('button', { name: 'Open Library' })).not.toBeInTheDocument();
		// Summon "Reshape for a reader" (a Craft faculty) from ⌘K.
		await user.keyboard('{Meta>}k{/Meta}');
		// ⌘K serves the SAME command list through different surfaces by width (2026-08-16):
		// the header's inline combobox at desktop, the dialog/sheet on compact. These tests are
		// about what the COMMAND does, not which transport carried it, so they wait for the
		// field and then target the command itself wherever it rendered.
		await screen.findByPlaceholderText(/Search or run a command/i);
		await user.click(screen.getByText(/Reshape for a reader/));
		// The surface transiently REVEALS Craft — the launcher appears and the Lenses
		// panel (its own first-class panel now) opens, since "Reshape for a reader"
		// targets reader views directly.
		expect(await within(await findRegion(REGION.panels)).findByRole('button', { name: 'Open Library' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Toggle Reader views' })).toHaveAttribute('aria-pressed', 'true');
		// …but the SAVED posture is untouched: reaching a Craft tool never persists Craft.
		expect(JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').posture).toBe('write');
		// The dial marks the lit Craft as TRANSIENT ("showing temporarily") so clicking it
		// to persist is deliberate, never a silent no-op on a seemingly-selected segment.
		expect(screen.getAllByRole('button', { name: /Craft — every panel, showing temporarily/ }).length).toBeGreaterThan(0);
		// Closing the summoned Lenses panel recedes to Write — launcher gone, posture still Write.
		await user.click(screen.getByRole('button', { name: 'Toggle Reader views' }));
		await waitFor(() => expect(screen.queryByRole('button', { name: 'Open Library' })).not.toBeInTheDocument());
		expect(JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').posture).toBe('write');
		// …and the dial no longer marks any stop transient (Craft is no longer even shown).
		expect(screen.queryByRole('button', { name: /showing temporarily/ })).not.toBeInTheDocument();
	});

	it('Esc dismisses a transiently-summoned panel — it does NOT resurrect on the next Craft visit (trio R4)', async () => {
		// A summon (⌘K → Reshape) + Esc is one "never mind" episode: the transiently-revealed
		// Lenses panel must CLOSE, not linger open-but-hidden and pop back when the user later
		// dials up to Craft. (Contrast: a panel opened at a PERSISTENT Craft stop is preserved
		// across a Craft↔Write dip — that orthogonality is intentional and untouched here.)
		localStorage.clear();
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ validation: true, pageNumbers: true, headerFooter: false, posture: 'write' }));
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		await user.keyboard('{Meta>}k{/Meta}');
		// ⌘K serves the SAME command list through different surfaces by width (2026-08-16):
		// the header's inline combobox at desktop, the dialog/sheet on compact. These tests are
		// about what the COMMAND does, not which transport carried it, so they wait for the
		// field and then target the command itself wherever it rendered.
		await screen.findByPlaceholderText(/Search or run a command/i);
		await user.click(screen.getByText(/Reshape for a reader/));
		expect(await within(await findRegion(REGION.panels)).findByRole('button', { name: 'Toggle Reader views' })).toHaveAttribute('aria-pressed', 'true');
		// Esc recedes the transient reveal — back to Write (launcher gone), posture untouched.
		await user.keyboard('{Escape}');
		await waitFor(() => expect(screen.queryByRole('button', { name: 'Toggle Reader views' })).not.toBeInTheDocument());
		expect(JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').posture).toBe('write');
		// Dial UP to a persistent Craft: the summoned-then-dismissed panel stays CLOSED (no orphan).
		await user.click(screen.getByRole('button', { name: 'Craft — every panel' }));
		expect(await within(await findRegion(REGION.panels)).findByRole('button', { name: 'Toggle Reader views' })).toHaveAttribute('aria-pressed', 'false');
	});

	it('the ⌘K "Library" command reveals Craft and opens the Library from Write — never a dead click', async () => {
		// Regression: Library is a Craft-only docked panel now, so opening it from ⌘K at a
		// non-Craft stop must transiently reveal Craft (like "Reshape"), or the command fires
		// into a panel that never renders. (maker-checker F1.)
		localStorage.clear();
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ validation: true, pageNumbers: true, headerFooter: false, posture: 'write' }));
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		expect(screen.queryByRole('button', { name: 'Open Library' })).not.toBeInTheDocument();
		await user.keyboard('{Meta>}k{/Meta}');
		// ⌘K serves the SAME command list through different surfaces by width (2026-08-16):
		// the header's inline combobox at desktop, the dialog/sheet on compact. These tests are
		// about what the COMMAND does, not which transport carried it, so they wait for the
		// field and then target the command itself wherever it rendered.
		await screen.findByPlaceholderText(/Search or run a command/i);
		await user.click(screen.getByText(/Library — saved palettes/));
		// Craft is revealed (launcher present) and the Library slot is open (its launcher lit).
		expect(await within(await findRegion(REGION.panels)).findByRole('button', { name: 'Open Library' })).toHaveAttribute('aria-pressed', 'true');
		// …with the saved posture still Write (revealing Craft never persists it).
		expect(JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').posture).toBe('write');
	});

	it('"Read as an article" is a Read-stop verb: in the navigator bar and ⌘K at Read, absent from both at Write', async () => {
		// The article is a way to READ the deck, so it lives on the reading surface alone.
		seedPosture('read');
		const user = userEvent.setup();
		const { unmount } = render(<StudioShell options={options} />);
		const nav = screen.getByRole('navigation', { name: 'Slide navigator' });
		// Both Read verbs lead the navigator's bar — siblings of the slide chips, not an overlay.
		const bar = nav.parentElement as HTMLElement;
		expect(within(bar).getByRole('button', { name: 'Edit this slide' })).toBeInTheDocument();
		await user.click(within(bar).getByRole('button', { name: 'Read as an article' }));
		const back = await within(await findRegion(REGION.main, { timeout: 15000 })).findByRole('button', { name: /Back to the deck/i }, { timeout: 15000 });
		await user.click(back);
		unmount();

		seedPosture('write');
		render(<StudioShell options={options} />);
		expect(screen.queryByRole('button', { name: 'Read as an article' })).not.toBeInTheDocument();
		await user.keyboard('{Meta>}k{/Meta}');
		await screen.findByPlaceholderText(/Search or run a command/i);
		expect(screen.queryByRole('option', { name: /Read as an article/ })).not.toBeInTheDocument();
	});

	it('the ⌘K "Read as an article" command opens the reading view, and it closes back to the deck', async () => {
		// The point of this view is that the deck's PROSE lands in the top-level document,
		// where a reader-mode extractor can see it — every other slide surface here sits in a
		// srcdoc iframe, which those tools never look into. What THIS test can prove is the
		// wiring: the command reaches a mounted view, and the way out works. That the article
		// is real extractable prose is a claim about a running browser and is asserted where it
		// can be measured, not here — jsdom would only be re-running the projection.
		seedPosture('read');
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		await user.keyboard('{Meta>}k{/Meta}');
		await screen.findByPlaceholderText(/Search or run a command/i);
		await user.click(screen.getByRole('option', { name: /Read as an article/ }));
		// A generous budget on purpose: this crosses a React.lazy boundary, so it waits on Vite
		// transforming a module rather than on a state update (#1471).
		const back = await within(await findRegion(REGION.main, { timeout: 15000 })).findByRole('button', { name: /Back to the deck/i }, { timeout: 15000 });
		expect(back).toBeInTheDocument();
		await user.click(back);
		await waitFor(() => expect(screen.queryByRole('button', { name: /Back to the deck/i })).not.toBeInTheDocument());
		expect(screen.getByTestId('deck-preview')).toBeInTheDocument();
	});
});

/** The scope echo's ANNOUNCEMENT — the `role="status"` node, not the visible line.
 *  The banner carries the long form twice by design (announced once, drawn once, with an
 *  abbreviation swapped in on a narrow container), so a bare `getByText` matches two nodes
 *  and jsdom cannot resolve the container query that decides which one is drawn. The live
 *  region is the half that is there at every width. */
const scopeEcho = () => screen.queryAllByRole('status').map((n) => n.textContent ?? '').join(' | ');

describe('StudioShell — e2e flows (jsdom)', () => {
	it('opens and closes Present (the verb)', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Present' }));
		// PresentOverlay is React.lazy (#1751 — engineering/decisions/2026-08-23-studio-shell-
		// decomposition.md), gated on first open rather than warmed on mount like Editor/
		// ComposeView, so — unlike those two — nothing in this test file has already paid the
		// dynamic import()'s cost before this assertion. The default findBy timeout (1000ms) is
		// tight for a cold module transform under test-suite load; give it real headroom.
		expect(await within(await findPopup('dialog', { name: 'Present' }, { timeout: 5000 })).findByRole('button', { name: 'Stage' }, { timeout: 5000 })).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Exit present' }));
		expect(screen.queryByRole('button', { name: 'Stage' })).not.toBeInTheDocument();
	});

	it('Present navigates the deck; an untagged deck shows a static "Full deck" (no reader-view switcher)', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Present' }));
		const dialog = await findPopup('dialog', { name: 'Present' });
		const d = within(dialog);
		// Full deck, started on slide 1 of 6.
		expect(d.getByText('1 / 7')).toBeInTheDocument();
		await user.click(d.getAllByRole('button', { name: 'Next slide' })[0]);
		expect(d.getByText('2 / 7')).toBeInTheDocument();
		// The old author-blind exec/onepager heuristics are retired. A deck with no `lenses:` registry has
		// nothing to switch to, so Present shows a static "Full deck" label, not a reader-view dropdown.
		expect(d.getByText('Full deck')).toBeInTheDocument();
		expect(d.queryByRole('button', { name: /^Reader view: / })).not.toBeInTheDocument();
	});

	it('Present opens the slide sorter and jumps from a thumbnail', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Present' }));
		const dialog = await findPopup('dialog', { name: 'Present' });
		const d = within(dialog);
		expect(d.getByText('1 / 7')).toBeInTheDocument();
		// Open the sorter — a thumbnail per slide of the full deck.
		await user.click(d.getByRole('button', { name: /Slides/ }));
		const sorter = within(await findPopup('dialog', { name: 'Slide overview' }));
		expect(sorter.getByText('All slides — 7')).toBeInTheDocument();
		// Jump to slide 4 → the sorter closes and Present is on that slide.
		await user.click(sorter.getByRole('button', { name: 'Slide 4' }));
		expect(screen.queryByRole('dialog', { name: 'Slide overview' })).not.toBeInTheDocument();
		expect(d.getByText('4 / 7')).toBeInTheDocument();
	});

	it('opens the deck-scoped Share with both hand-off intents', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Share' }));
		expect(await screen.findByText('Hand off the deck')).toBeInTheDocument();
		expect(screen.getByText('Hand off the source')).toBeInTheDocument();
		expect(screen.getByText('Print deck')).toBeInTheDocument();
		expect(screen.getByText('Print source')).toBeInTheDocument();
	});

	it('a part that does not load waits until a running export is done', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Share' }));
		const sheet = within(await findPopup('dialog', { name: /Share/ }));
		let done = () => {};
		shareSpies.sharePdf.mockImplementationOnce(() => new Promise<void>((resolve) => (done = resolve)) as never);
		await user.click(sheet.getByText('PDF'));
		await user.click(sheet.getByRole('button', { name: /download pdf/i }));
		const load = vi.fn().mockRejectedValue(new TypeError('Importing a module script failed.'));
		const failed = vi.fn();
		const part = loadPart(load).catch(failed);
		await waitForNotice(/didn't load/);
		expect(failed).not.toHaveBeenCalled();
		await act(async () => done());
		await part;
		expect(failed).toHaveBeenCalledOnce();
	});

	it('Share runs the REAL export pipeline for every format', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Share' }));
		const sheet = within(await findPopup('dialog', { name: /Share/ }));
		// Markdown → the real source handoff, confirmed with a success toast.
		await user.click(sheet.getByText('Markdown'));
		expect(shareSpies.shareMarkdown).toHaveBeenCalled();
		await waitForNotice(/Markdown ready/);
		// PDF now opens the pre-export Options step first; Download runs the exporter.
		await user.click(sheet.getByText('PDF'));
		await user.click(sheet.getByRole('button', { name: /download pdf/i }));
		expect(shareSpies.sharePdf).toHaveBeenCalled();
		// G8: the export must receive a REAL onStatus (7th arg) — the Studio used to
		// pass `undefined`, so a multi-second export gave no per-slide progress.
		expect(typeof shareSpies.sharePdf.mock.calls.at(-1)?.[6]).toBe('function');
		// Back to the format list for the remaining formats.
		await user.click(sheet.getByRole('button', { name: /all formats/i }));
		// PowerPoint opens its own options step too (re-openable in Feybon), same shape as PDF.
		await user.click(sheet.getByText('PowerPoint'));
		await user.click(sheet.getByRole('button', { name: /download powerpoint/i }));
		expect(shareSpies.sharePptx).toHaveBeenCalled();
		// Re-openable is OFF by default: no `.feybon` payload (9th arg) rides in the file.
		expect((shareSpies.sharePptx.mock.calls.at(-1) as unknown[] | undefined)?.[8]).toBeUndefined();
		await user.click(sheet.getByRole('button', { name: /all formats/i }));
		// Marp now opens its own pre-export Options step (who a clipped slide's
		// overflow marker speaks to), same shape as PDF above; Download runs it.
		await user.click(sheet.getByText('Marp bundle'));
		await user.click(sheet.getByRole('button', { name: /download bundle/i }));
		expect(shareSpies.shareMarp).toHaveBeenCalled();
		// …and it carries the chosen level (7th arg), defaulted from workspace settings.
		expect((shareSpies.shareMarp.mock.calls.at(-1) as unknown[] | undefined)?.[6]).toBe('reader');
		await user.click(sheet.getByRole('button', { name: /all formats/i }));
		await user.click(sheet.getByText('Print source'));
		expect(shareSpies.sharePrintSource).toHaveBeenCalled();
	});

	it('Share → Present link opens Present', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Share' }));
		await user.click(await screen.findByText('Present link'));
		expect(await within(await findPopup('dialog', { name: 'Present' })).findByRole('button', { name: 'Stage' })).toBeInTheDocument();
	});

	it('opens Settings on OpenRouter for a new workspace, with the REAL model status, and each section a click away', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Settings' }));
		await waitForPanels();
		const sheet = within(await findPopup('dialog', { name: /Settings/ }));
		const nav = within(sheet.getByRole('navigation', { name: 'Settings sections' }));
		// No key in the test env, so Settings opens where a new workspace has to start: OpenRouter,
		// with the one-click sign-in, and the sidebar says it is not connected.
		expect(sheet.getByRole('heading', { name: 'OpenRouter' })).toBeInTheDocument();
		expect(sheet.getByRole('button', { name: /Sign in with OpenRouter/ })).toBeInTheDocument();
		expect(nav.getByRole('button', { name: /^OpenRouter Not connected/ })).toHaveAttribute('aria-current', 'page');
		// Models: the chat selection (OpenRouter, the default) reads "needs a key", actionable in place.
		await user.click(nav.getByRole('button', { name: 'Models' }));
		expect(sheet.getByText('Chat model')).toBeInTheDocument();
		expect(sheet.getByText('Voice model')).toBeInTheDocument();
		expect(within(await sheet.findByTestId('chat-model-card')).getByText('Connect a provider or choose on-device')).toBeInTheDocument();
		// Spend shows real (zero) session spend, not a fabricated figure, and says where to connect.
		await user.click(nav.getByRole('button', { name: 'Spend and limits' }));
		expect(await sheet.findByText(/No model connected/)).toBeInTheDocument();
		expect(sheet.getByText('This session')).toBeInTheDocument();
		expect(sheet.getByText(/Connect OpenRouter or add a key under Other providers to see your real balance/)).toBeInTheDocument();
		// How AI writes: the standing instructions persist to localStorage.
		await user.click(nav.getByRole('button', { name: 'How AI writes' }));
		const ta = await sheet.findByRole('textbox', { name: 'Standing instructions' });
		await user.clear(ta);
		await user.type(ta, 'Be terse.');
		expect(ta).toHaveValue('Be terse.');
		expect(localStorage.getItem('feybon-studio-instructions')).toBe('Be terse.');
		expect(sheet.queryByText('Active generation tier')).not.toBeInTheDocument();
		// Appearance writes the Studio's own light/dark mode.
		await user.click(nav.getByRole('button', { name: 'Appearance' }));
		const dark = sheet.getByRole('button', { name: 'Dark' });
		await user.click(dark);
		await waitFor(() => expect(document.documentElement.getAttribute('data-mode')).toBe('dark'));
		// Leave the page as it was: the mode is document-wide and the next test reads it.
		await user.click(sheet.getByRole('button', { name: 'Light' }));
		await waitFor(() => expect(document.documentElement.getAttribute('data-mode')).toBe('light'));
	});

	it('the settings panel opens to a scope from the rail and closes from the header X', async () => {
		const user = setup();
		// The scope echo is one line now — it carries the consequence rather than a title,
		// a badge and a sentence all restating the scope (2026-09-13 note §8). It is also
		// `sr-only` below a 320px panel, so address it by TEXT rather than by visibility.
		const echo = () => (/Set it once — all \d+ slides follow/.test(scopeEcho()) ? true : null);
		expect(echo()).not.toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await waitFor(() => expect(scopeEcho()).toMatch(/Set it once — all \d+ slides follow/));
		// The panel opens on the BASIC tier: the short list, no section strip.
		expect(screen.getByRole('button', { name: /^Basic deck settings/, pressed: true })).toBeInTheDocument();
		expect(screen.queryByRole('tab', { name: 'Chrome' })).not.toBeInTheDocument();
		// ADVANCED brings the strip back. The Chrome shortcut is a stable marker that the
		// deck-scope body rendered — one of the two sections the strip keeps as a pill.
		await user.click(screen.getByRole('button', { name: /^Advanced deck settings/ }));
		expect(screen.getByRole('tab', { name: 'Chrome' })).toBeInTheDocument();
		// The header close (a single X, chevron retired) collapses it back to the rail.
		await user.click(screen.getByRole('button', { name: 'Collapse settings' }));
		expect(echo()).not.toBeInTheDocument();
		// The rail's scope buttons remain (the switch is always present).
		expect(screen.getByRole('button', { name: 'Deck scope' })).toBeInTheDocument();
	});

	it('the Inspector "Inline validation" toggle has real teeth', async () => {
		const user = setup();
		// Deck-wide Authoring controls live in Deck scope — open it from the rail.
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		// A developer aid is an ADVANCED setting — the Basic list does not carry it.
		await user.click(await within(await findRegion(REGION.settings)).findByRole('button', { name: /^Advanced deck settings/ }));
		// General is past the two shortcut pills, so it is reached through the chevron —
		// the same two routes a person has (2026-09-13 note §8). Its Developer rows sit under
		// a heading, not inside a disclosure, so there is nothing more to open.
		await user.click(await within(await findRegion(REGION.settings)).findByRole('button', { name: /all sections/ }));
		await user.click(await within(await findPopup('menu')).findByRole('menuitem', { name: 'General' }));
		const sw = await within(await findSection('General')).findByRole('switch', { name: 'Inline validation' });
		expect(sw).toBeChecked();
		await user.click(sw);
		expect(sw).not.toBeChecked();
		await waitForNotice(/Inline validation off/);
	});

	// The deck panel's Basic tier, in three tests, one claim each: each opens the panel once, so none of them
	// pays for the others' clicks (under 4-way CPU load the one combined test ran 13 s of a 20 s budget).
	it('the deck panel opens on Basic: six essentials, and a theme grid that picks', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		// The six Basic rows, and nothing from a section they do not name.
		// The theme is a grid of four live previews — a real radiogroup — and tapping one picks it.
		const themes = await within(await findRegion(REGION.settings)).findByRole('radiogroup', { name: 'Choose theme' });
		expect(within(themes).getAllByRole('radio')).toHaveLength(4);
		expect(within(themes).getByRole('radio', { name: 'Classic' })).toBeChecked();
		await user.click(within(themes).getByRole('radio', { name: 'Editorial' }));
		await waitFor(() => expect(within(themes).getByRole('radio', { name: 'Editorial' })).toBeChecked());
		expect(screen.getByRole('combobox', { name: 'Choose deck palette' })).toBeInTheDocument();
		expect(screen.getByRole('combobox', { name: 'Choose deck color mode' })).toBeInTheDocument();
		expect(screen.getByRole('switch', { name: 'Pagination' })).toBeInTheDocument();
		expect(screen.getByLabelText('Logo')).toBeInTheDocument();
		expect(screen.queryByRole('switch', { name: 'Inline validation' })).not.toBeInTheDocument();
		expect(screen.queryByRole('combobox', { name: 'Choose eyebrow' })).not.toBeInTheDocument();
	});

	it('a deck-settings search ignores the tier: an Advanced-only row is found from Basic', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await within(await findRegion(REGION.settings)).findByRole('radiogroup', { name: 'Choose theme' });
		expect(screen.queryByRole('combobox', { name: 'Choose eyebrow' })).not.toBeInTheDocument();
		await user.click(screen.getByLabelText('Search deck settings'));
		await user.type(screen.getByLabelText('Search deck settings'), 'eyebrow');
		expect(await within(await findSection('Accent')).findByRole('combobox', { name: 'Choose eyebrow' })).toBeInTheDocument();
	});

	it("the Basic deck panel's foot says where the rest is, takes you there, and hands focus to the switch", async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await user.click(await within(await findRegion(REGION.settings)).findByRole('button', { name: /Advanced has every setting/ }));
		const advanced = screen.getByRole('button', { name: /^Advanced deck settings/, pressed: true });
		// The foot unmounts with the Basic list, so it hands keyboard focus to the switch.
		await waitFor(() => expect(advanced).toHaveFocus());
	});

	// The pane's reset (2026-11-15-one-side-pane.md §3d): a header button that undoes THIS VISIT, disabled until the
	// visit changed something, and one Undo step. For Deck settings, that is the front matter as the pane found it.
	it("Deck settings' header reset undoes the visit's changes, and is off until there are some", async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		const reset = await within(await findRegion(REGION.settings)).findByRole('button', { name: 'Reset deck settings' });
		expect(reset).toHaveAttribute('aria-disabled', 'true');
		const pages = screen.getByRole('switch', { name: 'Pagination' });
		const was = pages.getAttribute('aria-checked');
		await user.click(pages);
		await waitFor(() => expect(screen.getByRole('switch', { name: 'Pagination' })).not.toHaveAttribute('aria-checked', was ?? ''));
		await waitFor(() => expect(screen.getByRole('button', { name: 'Reset deck settings' })).not.toHaveAttribute('aria-disabled'));
		await user.click(screen.getByRole('button', { name: 'Reset deck settings' }));
		await waitFor(() => expect(screen.getByRole('switch', { name: 'Pagination' })).toHaveAttribute('aria-checked', was ?? ''));
		expect(screen.getByRole('button', { name: 'Reset deck settings' })).toHaveAttribute('aria-disabled', 'true');
		// One Undo step, with the toast that offers it.
		await waitForNotice(/Reset deck settings/);
	});

	// The reset's visit belongs to ONE deck (found by the checker on #3222): switching decks with the pane open
	// used to keep deck A's baseline, so deck B read as changed and the reset wrote A's settings into B.
	// Deck B's own page-numbers value is SEEDED, not clicked in: a visit left over from deck A (page numbers on)
	// reads B (off) as changed. Seeding it saves two deck switches and a toggle, which under 4-way CPU load
	// brought this test near the 20 s timeout (the 🧪 flake desk's profile: each click re-renders the whole shell).
	it('switching decks with Deck settings open starts a clean visit: the reset is off and never writes the old deck', async () => {
		const strategy = DECKS.find((d) => d.id === 'product-strategy');
		if (!strategy) throw new Error('the built-in FY27 Product Strategy deck is missing');
		localStorage.setItem(`${SRC_PREFIX}product-strategy`, JSON.stringify(writeFrontMatterLine(deckSource(strategy), 'pagination', 'false')));
		const user = setup();
		const pages = () => screen.getByRole('switch', { name: 'Pagination' });
		// On deck A, a visit that changes page numbers.
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		expect(pages()).toHaveAttribute('aria-checked', 'true');
		await user.click(pages());
		await waitFor(() => expect(screen.getByRole('button', { name: 'Reset deck settings' })).not.toHaveAttribute('aria-disabled'));
		// To B with the pane open: a fresh visit, so nothing to reset, and a press changes nothing.
		await user.click(screen.getByRole('button', { name: /Q3 Board Review/ }));
		await user.click(await screen.findByText('FY27 Product Strategy'));
		await waitFor(() => expect(pages()).toHaveAttribute('aria-checked', 'false'));
		expect(screen.getByRole('button', { name: 'Reset deck settings' })).toHaveAttribute('aria-disabled', 'true');
		await user.click(screen.getByRole('button', { name: 'Reset deck settings' }));
		expect(pages()).toHaveAttribute('aria-checked', 'false');
	});

	it("switching decks with Slide settings open leaves the slide reset off: it never writes the old deck's slide", async () => {
		const user = setup();
		await user.click(screen.getAllByRole('button', { name: 'Slide settings' })[0]);
		await within(await findRegion(REGION.settings)).findByRole('button', { name: 'Reset slide settings' });
		await user.click(screen.getByRole('button', { name: /Q3 Board Review/ }));
		await user.click(await screen.findByText('FY27 Product Strategy'));
		await waitFor(() => expect(screen.getByRole('button', { name: /FY27 Product Strategy/ })).toBeInTheDocument());
		expect(screen.getByRole('button', { name: 'Reset slide settings' })).toHaveAttribute('aria-disabled', 'true');
	});

	it('the slide reset never flashes on while moving between slides', async () => {
		const user = setup();
		await user.click(screen.getAllByRole('button', { name: 'Slide settings' })[0]);
		await within(await findRegion(REGION.settings)).findByRole('button', { name: 'Reset slide settings' });
		// Every change to the reset's `aria-disabled`, by its value just BEFORE the change: a null there means it
		// was on (enabled) for a moment, which is the flash an effect-moved baseline produced.
		const before: (string | null)[] = [];
		const mo = new MutationObserver((ms) => { for (const m of ms) if ((m.target as Element).hasAttribute('data-panel-reset')) before.push(m.oldValue); });
		mo.observe(document.body, { attributes: true, attributeOldValue: true, subtree: true, attributeFilter: ['aria-disabled'] });
		await user.click(screen.getAllByRole('button', { name: 'Next slide' })[0]);
		await user.click(screen.getAllByRole('button', { name: 'Next slide' })[0]);
		await waitFor(() => expect(screen.getByRole('button', { name: 'Reset slide settings' })).toHaveAttribute('aria-disabled', 'true'));
		mo.disconnect();
		expect(before.filter((v) => v === null)).toEqual([]);
	});

	it('reaches Foundry from the launcher (not a deck mode)', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Feybon — workspace launcher' }));
		await user.click(await screen.findByText('Foundry'));
		// An EXPLICIT budget, not the 1000ms `asyncUtilTimeout` default. This file's `setup()`
		// awaits no lazy boundary, so THIS is the first wait in the file to cross Foundry's
		// `React.lazy` split (StudioShell.tsx:113) — it is waiting on Vite transforming a module,
		// not on a state update, and under full-suite load that runs past 1000ms. Same reason
		// `openFoundry` in studio.controls.test.tsx carries one; this file never got the
		// treatment and stayed a 1-in-20 red in a full run (#1471). #1806 asks for exactly this
		// narrow per-call fix rather than a global `asyncUtilTimeout` bump, which would slow every
		// genuine failure in the suite to buy one test its grace.
		expect(await screen.findByPlaceholderText(/Describe a look/i, undefined, { timeout: 15000 })).toBeInTheDocument();
		expect(screen.getByText('Essentials')).toBeInTheDocument();
	});

	it('switches decks from the deck switcher', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: /Q3 Board Review/ }));
		await user.click(await screen.findByText('FY27 Product Strategy'));
		expect(screen.getByRole('button', { name: /FY27 Product Strategy/ })).toBeInTheDocument();
	});

	// A pick closes the menu in the SAME commit as the switch. Radix runs `onSelect` inside a `flushSync` and closes the
	// menu after it returns, so a close left to Radix is a second render of the whole shell, with the new deck already
	// shown and the menu still open. Counted per commit, not timed: no commit may show deck B with the menu open.
	it('a deck pick closes the switcher in the same commit that shows the new deck', async () => {
		const user = userEvent.setup();
		const stale: string[] = [];
		const onRender = () => {
			for (const trigger of document.querySelectorAll<HTMLElement>('[aria-haspopup="menu"][aria-expanded="true"]')) {
				if (trigger.textContent?.includes('FY27 Product Strategy')) stale.push(trigger.textContent);
			}
		};
		render(<React.Profiler id="shell" onRender={onRender}><StudioShell options={options} /></React.Profiler>);
		await user.click(screen.getByRole('button', { name: /Q3 Board Review/ }));
		await user.click(await screen.findByText('FY27 Product Strategy'));
		expect(screen.getByRole('button', { name: /FY27 Product Strategy/ })).toHaveAttribute('aria-expanded', 'false');
		expect(stale).toEqual([]);
	});

	it('counts a source change as activity for the quiet gate, which holds the font warm-up', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: /Q3 Board Review/ }));
		const before = firstSlideSpies.noteActivity.mock.calls.length;
		await user.click(await screen.findByText('FY27 Product Strategy'));
		await waitFor(() => expect(firstSlideSpies.noteActivity.mock.calls.length).toBeGreaterThan(before));
	});

	it('shows a live, deck-reactive Coach scorecard', async () => {
		setup();
		// The Coach reads the deck once the first slide is on screen, and the stubbed preview never says it is. Without this
		// the test waits for the gate's 6 s backstop: spent by earlier tests in a full run, longer than its waits when run alone.
		act(() => markFirstSlideShown());
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Coach' }));
		expect(screen.getByText('Deck read')).toBeInTheDocument();
		// The REAL engine scorecard renders TWO grades and its per-dimension read (async
		// assessment, debounced), with the honest "deterministic" scope caption.
		// Structure (Craft) and Brevity (Style) are always-present categories, one from
		// each half — the split is what this asserts, not just that a number rendered.
		expect(await screen.findByText('Structure')).toBeInTheDocument();
		expect(await screen.findByText('Brevity')).toBeInTheDocument();
		expect(screen.getByText(/live · rule-based/i)).toBeInTheDocument();
		// The profile the Style half was judged against is NAMED on the panel, and can be
		// changed there — an inferred profile must never be applied silently.
		expect(await screen.findByLabelText(/Deck profile/i)).toBeInTheDocument();
	});

	// The Q3 deck's components, classified so the (no-AI) suggester can propose a Bottom-line set.
	const q3Catalog = [
		{ name: 'title', bucket: 'anchor', description: '', skeleton: '', purpose: 'anchor', frame: 'bookend' },
		{ name: 'agenda', bucket: 'progression', description: '', skeleton: '', purpose: 'progression', frame: 'list' },
		{ name: 'kpi', bucket: 'evidence', description: '', skeleton: '', purpose: 'evidence', frame: 'metric' },
		{ name: 'quote', bucket: 'connect', description: '', skeleton: '', purpose: 'statement', frame: 'pull' },
		{ name: 'stats', bucket: 'evidence', description: '', skeleton: '', purpose: 'evidence', frame: 'metric' },
		{ name: 'closing', bucket: 'anchor', description: '', skeleton: '', purpose: 'anchor', frame: 'bookend' },
	];

	it('previewing a reader view reshapes the Compose preview, and clears back to full', async () => {
		const user = userEvent.setup();
		render(<StudioShell options={options} components={q3Catalog} />);
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Reader views' })); // open the Lenses panel (first-class now)
		expect(screen.getByText('Slide 1 / 7')).toBeInTheDocument();
		// Build a Bottom-line view (suggester-proposed members) and preview it — the Compose preview
		// reshapes to that view's slides (a strict subset). Author-side preview needs no approval.
		await user.click(screen.getByRole('button', { name: /Add a reader view/ }));
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(await within(await findRegion(REGION.assistant)).findByRole('button', { name: 'Accept all' }));
		await user.click(screen.getAllByRole('button', { name: /^Preview$/ }).at(-1) as HTMLElement);
		// A Clear affordance appears and the deck is reshaped to fewer than the full 7 slides.
		const clear = await within(await findRegion(REGION.preview)).findByRole('button', { name: 'Clear reader lens' });
		expect(screen.queryByText('Slide 1 / 7')).not.toBeInTheDocument();
		// Clearing returns to the full deck.
		await user.click(clear);
		expect(await screen.findByText('Slide 1 / 7')).toBeInTheDocument();
	});

	// The whole point, end to end at the reader surface: a reader can open a view ONLY after the author
	// approved it — and the author can only approve after previewing. The suggester proposes, the author
	// accepts + previews + approves, and only THEN does Present offer the view to a reader.
	it('the human-in-the-loop gate: Present offers a reader view ONLY after the author approves it', async () => {
		const user = userEvent.setup();
		render(<StudioShell options={options} components={q3Catalog} />);
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Reader views' })); // open the Lenses panel (first-class now)

		// Add a Bottom-line reader view and accept the suggester's proposal (it becomes a DRAFT).
		await user.click(screen.getByRole('button', { name: /Add a reader view/ }));
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(await within(await findRegion(REGION.assistant)).findByRole('button', { name: 'Accept all' }));

		// A DRAFT view is NOT reader-eligible → Present has NO reader-view switcher (just a static
		// "Full deck"), so a reader is never even offered it. (The legacy exec/onepager heuristics that
		// used to fill this picker are retired.)
		await user.click(screen.getByRole('button', { name: 'Present' }));
		let dialog = within(await findPopup('dialog', { name: 'Present' }));
		expect(dialog.getByText('Full deck')).toBeInTheDocument();
		expect(dialog.queryByRole('button', { name: /^Reader view: / })).not.toBeInTheDocument();
		expect(screen.queryByRole('menuitem', { name: /Bottom line/ })).not.toBeInTheDocument();
		await user.keyboard('{Escape}'); // close Present
		await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Present' })).not.toBeInTheDocument());

		// Back in the panel: preview (the approval gate) then approve.
		await user.click(screen.getAllByRole('button', { name: /^Preview$/ }).at(-1) as HTMLElement);
		await user.click(await within(await findRegion(REGION.assistant)).findByRole('button', { name: /Approve for readers/ }));

		// NOW the view is reader-eligible → Present shows a real switcher offering it. The gate opened
		// only on the human's approval.
		await user.click(screen.getByRole('button', { name: 'Present' }));
		dialog = within(await findPopup('dialog', { name: 'Present' }));
		await user.click(dialog.getByRole('button', { name: /^Reader view: / }));
		expect(await within(await findPopup('menu')).findByRole('menuitem', { name: /Bottom line/ })).toBeInTheDocument();
	});

	it('jumps to any slide from the navigator rail', async () => {
		const user = setup();
		// The Q3 deck opens on slide 1 (the title).
		expect(screen.getByText('Slide 1 / 7')).toBeInTheDocument();
		// Jump straight to slide 4 (the ARR bridge) via its navigator chip.
		await user.click(screen.getByRole('button', { name: 'Slide 4 — waterfall' }));
		expect(await screen.findByText('Slide 4 / 7')).toBeInTheDocument();
	});
});

describe('StudioShell — responsive layout', () => {
	it('mobile: one swappable Edit/Preview pane — both stay MOUNTED, the inactive one inert', async () => {
		setViewport('mobile');
		const user = setup();
		// Both panes are mounted so a swap is instant (no iframe remount) and the hidden preview
		// keeps rendering live — but only the ACTIVE one is interactive; the other is `inert`
		// (hidden + out of the a11y/tab tree). Preview is the default active pane.
		const inertWrap = (id: string) => document.querySelector(`#${id}`)?.closest('[inert]') ?? null;
		expect(await screen.findByText(/Slide \d+ \//)).toBeInTheDocument(); // preview slide nav present
		expect(inertWrap('studio-pane-preview')).toBeNull(); // preview active
		expect(inertWrap('studio-pane-editor')).not.toBeNull(); // editor mounted but inert
		// Mastro is NOT a persistent column on mobile.
		expect(screen.queryByText('Deck read')).not.toBeInTheDocument();
		// Swap to the editor pane — the inert flips, nothing remounts. "Markdown source"
		// is the Eight-Cell Bar's Source cell (2026-07-26-studio-mobile-eight-cell-bar.md);
		// it replaces the old icon-only "Edit" toggle.
		await user.click(screen.getByRole('button', { name: 'Markdown source' }));
		expect(inertWrap('studio-pane-editor')).toBeNull(); // editor now active
		expect(inertWrap('studio-pane-preview')).not.toBeNull(); // preview now inert (still mounted)
	});

	it('mobile: tapping the Source cell from Read steps Read→Write (round-1 regression: a prior wiring spec carried this step on only ONE of the two edit-entry handlers)', async () => {
		// Seeded, not derived — Read is an explicit stop now, not the first-visit default (#1286).
		localStorage.clear();
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'read' }));
		setViewport('mobile');
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		expect(JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').posture).toBe('read');
		await user.click(screen.getByRole('button', { name: 'Markdown source' }));
		const saved = JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}');
		expect(saved.posture).toBe('write');
		expect(saved.readHintSeen).toBe(true);
	});

	it('mobile: tapping the Compose cell from Read ALSO steps Read→Write — the same posture step, on the OTHER handler', async () => {
		localStorage.clear();
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'read' }));
		setViewport('mobile');
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		expect(JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').posture).toBe('read');
		await user.click(screen.getByRole('button', { name: 'Compose — rich editor' }));
		const saved = JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}');
		expect(saved.posture).toBe('write');
		expect(saved.readHintSeen).toBe(true);
	});

	it('mobile: Mastro opens as a slide-in sheet', async () => {
		setViewport('mobile');
		const user = setup();
		expect(screen.queryByText('Deck read')).not.toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Toggle Coach' }));
		expect(await screen.findByText('Deck read')).toBeInTheDocument();
	});

	it('tablet: the inspector is a docked non-blocking column (not a dimming sheet)', async () => {
		setViewport('tablet');
		const user = setup();
		// Nothing docked open by default; the deck stays visible.
		expect(screen.queryByText('Deck read')).not.toBeInTheDocument();
		expect(scopeEcho()).not.toMatch(/Set it once — all \d+ slides follow/);
		// Tablet keeps the docked column (in-panel segment, no rail), and Deck scope opens
		// from the overflow menu rather than a bar button: "Settings" was one of three
		// tablet-only inline toggles (with Coach and Chat) that the 2026-08-18 width ladder
		// demoted so the search pill could stay in the row. What is asserted here is
		// unchanged — a DOCKED column, not a dimming sheet — only the door it comes through.
		await user.click(screen.getByRole('button', { name: 'More controls' }));
		await user.click(await within(await findPopup('menu')).findByRole('menuitem', { name: 'Slide & deck' }));
		await waitFor(() => expect(scopeEcho()).toMatch(/Set it once — all \d+ slides follow/));
	});

	it('tablet: Esc in the docked settings closes them, and a second Esc does not bring them back', async () => {
		setViewport('tablet');
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'More controls' }));
		await user.click(await within(await findPopup('menu')).findByRole('menuitem', { name: 'Slide & deck' }));
		await waitFor(() => expect(scopeEcho()).toMatch(/Set it once — all \d+ slides follow/));
		const seg = screen.getByRole('button', { name: 'Slide scope' });
		seg.focus();
		await user.keyboard('{Escape}');
		await waitFor(() => expect(document.querySelector('[data-settings-dock]')?.hasAttribute('hidden')).toBe(true));
		// No rail at this width: focus goes to the overflow menu that opens settings, never to <body>.
		await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'More controls' })));
		// user.keyboard resolves after React has applied the key press (it runs inside act), so the
		// state is settled here: a reopen would already be in the DOM.
		await user.keyboard('{Escape}');
		expect(document.querySelector('[data-settings-dock]')?.hasAttribute('hidden')).toBe(true);
	});
});

describe('StudioShell — desktop activity bar', () => {
	it('launches scope from the bar; the Slide/Deck icons swap the ONE settings panel, click-active closes it', async () => {
		const user = setup(); // jsdom defaults to desktop
		// No tablet "Slide & deck" toggle on desktop — the bar's Slide/Deck icons own scope.
		expect(screen.queryByRole('button', { name: 'Slide & deck' })).not.toBeInTheDocument();
		// The bar's Deck icon opens the settings panel at deck scope.
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await waitFor(() => expect(scopeEcho()).toMatch(/Set it once — all \d+ slides follow/));
		// Switching to Slide swaps the one panel in place (grouped exclusivity).
		await user.click(screen.getByRole('button', { name: 'Slide settings' }));
		await waitFor(() => expect(scopeEcho()).toMatch(/Slide \d+ — overrides the deck/));
		// Clicking the ACTIVE scope icon closes the panel — the one collapse rule.
		await user.click(screen.getByRole('button', { name: 'Slide settings' }));
		expect(scopeEcho()).not.toMatch(/Slide \d+ — overrides the deck/);
	});

	// ONE side pane (engineering/decisions/2026-11-15-one-side-pane.md): every pane shares one slot.
	it('opening settings REPLACES the open tool pane — one side pane at a time, never two', async () => {
		const user = setup();
		const coach = screen.getByRole('button', { name: 'Toggle Coach' });
		if (coach.getAttribute('aria-pressed') !== 'true') await user.click(coach);
		expect(coach).toHaveAttribute('aria-pressed', 'true');
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await waitFor(() => expect(scopeEcho()).toMatch(/Set it once — all \d+ slides follow/));
		expect(screen.getByRole('button', { name: 'Toggle Coach' })).toHaveAttribute('aria-pressed', 'false');
		expect(screen.getByRole('button', { name: 'Deck scope' })).toHaveAttribute('aria-pressed', 'true');
		// And the other way: a tool replaces settings.
		await user.click(screen.getByRole('button', { name: 'Toggle Coach' }));
		expect(screen.getByRole('button', { name: 'Toggle Coach' })).toHaveAttribute('aria-pressed', 'true');
		expect(screen.getByRole('button', { name: 'Deck scope' })).toHaveAttribute('aria-pressed', 'false');
	});

	// The house style (§3d of 2026-11-15-one-side-pane.md): every docked pane wears the SAME header (the
	// shared PanelHeader: its name as a heading, then a collapse) and the collapse behaves as Esc does.
	// Four of these drew an 11px uppercase label with no way out but the rail, so swapping panes in the
	// one slot swapped the header's design too.
	// One test per pane, so each pays for its own two clicks only (the six in one loop ran 14-17 s of a 20 s budget
	// under 4-way CPU load).
	it.each([
		['Toggle Coach', 'Coach', 'Collapse Coach'],
		['Toggle Chat', 'Chat', 'Collapse Chat'],
		['Toggle Live', 'Live', 'Collapse Live'],
		['Toggle Reader views', 'Reader views', 'Collapse Reader views'],
		['Deck scope', 'Deck settings', 'Collapse settings'],
		['Slide settings', 'Slide settings', 'Collapse settings'],
	] as const)('every docked pane wears the shared header, named for the pane, and its collapse returns focus to the rail: %s', async (rail, name, collapse) => {
		const user = setup();
		await user.click(screen.getAllByRole('button', { name: rail })[0]);
		expect(screen.getAllByRole('button', { name: rail })[0]).toHaveAttribute('aria-pressed', 'true');
		expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: collapse }));
		expect(screen.getAllByRole('button', { name: rail })[0]).toHaveAttribute('aria-pressed', 'false');
		await waitFor(() => expect(document.activeElement).toBe(screen.getAllByRole('button', { name: rail })[0]));
	});

	it('every docked pane paints the one column on the same background, so a swap never changes its tint', async () => {
		// Settings drew on `bg-background` and the tool panes on `bg-card`, so the column changed color every time the slot
		// swapped between them (§3d of 2026-11-15-one-side-pane.md). One class for all of them, and the sheets' class.
		const user = setup();
		const columnBg = () => {
			const hosts = [...document.querySelectorAll<HTMLElement>('[data-studio-pane], [data-settings-dock]:not([hidden])')];
			const all = hosts.flatMap((h) => [h, ...h.querySelectorAll<HTMLElement>(':scope > *')]);
			return [...new Set(all.flatMap((e) => String(e.className).match(/(?<![\w:-])bg-(?:background|card|muted)(?![\w/-])/g) ?? []))];
		};
		for (const rail of ['Toggle Coach', 'Toggle Chat', 'Toggle Live', 'Toggle Reader views', 'Deck scope', 'Slide settings']) {
			await user.click(screen.getAllByRole('button', { name: rail })[0]);
			expect(columnBg(), rail).toEqual(['bg-background']);
		}
	});

	it('marks the pane that last held the slot on the rail, so getting back is one visible click', async () => {
		const user = setup();
		const recentOn = (name: string) => screen.getByRole('button', { name }).querySelector('[data-recent]') !== null;
		await user.click(screen.getByRole('button', { name: 'Toggle Coach' }));
		expect(recentOn('Toggle Coach')).toBe(false); // the open pane carries the active rule, not the mark
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		expect(recentOn('Toggle Coach')).toBe(true);
		expect(recentOn('Deck scope')).toBe(false);
		// Closing returns to the canvas, never to Coach — the mark moves to what just closed.
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		expect(screen.getByRole('button', { name: 'Toggle Coach' })).toHaveAttribute('aria-pressed', 'false');
		expect(recentOn('Deck scope')).toBe(true);
		expect(recentOn('Toggle Coach')).toBe(false);
	});

	it('Esc inside a docked pane closes it and returns focus to its rail button; Esc in a text field does not', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Deck scope' }));
		await waitFor(() => expect(scopeEcho()).toMatch(/Set it once — all \d+ slides follow/));
		const dock = document.querySelector<HTMLElement>('[data-settings-dock]');
		expect(dock).not.toBeNull();
		// A text field inside the pane keeps Esc for itself.
		const field = dock?.querySelector<HTMLInputElement>('input[type="text"], input[type="search"], input:not([type])');
		if (field) {
			field.focus();
			await user.keyboard('{Escape}');
			expect(screen.getByRole('button', { name: 'Deck scope' })).toHaveAttribute('aria-pressed', 'true');
		}
		const btn = dock?.querySelector<HTMLElement>('button');
		expect(btn).toBeTruthy();
		await user.unhover(screen.getByRole('button', { name: 'Deck scope' }));
		btn?.focus();
		// Esc closes the innermost open layer first: a tooltip the pointer or focus left open (a Radix
		// DismissableLayer) takes a press before the pane does. So the pane closes within two presses,
		// and the first press never leaves the pane half-closed.
		await user.keyboard('{Escape}');
		if (screen.getByRole('button', { name: 'Deck scope' }).getAttribute('aria-pressed') === 'true') await user.keyboard('{Escape}');
		await waitFor(() => expect(screen.getByRole('button', { name: 'Deck scope' })).toHaveAttribute('aria-pressed', 'false'));
		await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Deck scope' })));
	});

	it('carries persistent group labels + captions so the icons are self-evident (not hover-only)', () => {
		setup();
		const bar = screen.getByRole('navigation', { name: 'Studio panels' });
		expect(within(bar).getByText('Tools')).toBeInTheDocument();
		expect(within(bar).getByText('Set')).toBeInTheDocument();
		// Each bar toggle shows a persistent caption under its glyph.
		expect(within(bar).getByRole('button', { name: 'Toggle Coach' })).toHaveTextContent('Coach');
		expect(within(bar).getByRole('button', { name: 'Deck scope' })).toHaveTextContent('Deck');
		expect(within(bar).getByRole('button', { name: 'Slide settings' })).toHaveTextContent('Slide');
	});
});

describe('StudioShell — topbar information architecture', () => {
	it('desktop: the bar is mark, deck, dial, search, Present, Share and ☰ — theme and light/dark live in ☰', () => {
		// jsdom defaults to the desktop tier. Theme, light/dark, tours and feedback moved into the ☰ menu
		// (2026-12-12-studio-settings-ia.md §4); the Craft rail keeps Library and Settings one tap away.
		setup();
		expect(screen.queryByRole('button', { name: 'Palette' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /Switch to (dark|light) mode/ })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Open Library' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
		// THE SEARCH PILL IS IN THE ROW AT EVERY WIDTH — it used to be commented here as "a
		// desktop affordance", and that was the bug: below 1100 it was suppressed outright,
		// so a tablet (and a resized desktop window) had no visible way to search.
		expect(screen.getByRole('button', { name: 'Search or run ⌘K, command palette' })).toBeInTheDocument();
		// The welcome tour points at the pill through this hook (tours/welcome.ts), not its name: a renamed
		// label once left the tour's Search step pointing at nothing.
		expect(screen.getByRole('button', { name: 'Search or run ⌘K, command palette' })).toHaveAttribute('data-demo', 'search');
		// The overflow menu is PERMANENT from 700 up — the row's right edge, and the home for
		// whatever the width has pushed out of it. It used to exist only below 1100.
		expect(screen.getByRole('button', { name: 'More controls' })).toBeInTheDocument();
	});

	it('compact: secondary controls fold into ⋯ while mode + panel toggles stay primary', () => {
		setViewport('tablet');
		setup();
		// WHAT THIS CAN AND CANNOT SEE. The width ladder is CSS (`Present` is
		// `md:inline-flex`, feedback `lg:`, theme/tours `xl:`) and jsdom applies no CSS, so
		// a control the ladder HIDES is still in this DOM. Only what React conditionally
		// RENDERS is assertable here; the ladder itself is `studio-header-fit.spec.ts`'s job,
		// where a real browser resolves the classes.
		//
		// So: the search pill and the overflow menu are rendered at this width…
		expect(screen.getByRole('button', { name: 'Search or run ⌘K, command palette' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'More controls' })).toBeInTheDocument();
		// …and these left the row ENTIRELY, into that menu. Coach, Chat and Settings used to
		// be inline here and only here (tablet has no activity bar); the theme picker, Library
		// and Workspace were already behind the overflow.
		expect(screen.queryByRole('button', { name: 'Toggle Coach' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Toggle Chat' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Slide & deck' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Palette' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Open Library' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument();
	});

	it('compact: ⋯ holds Library and Settings, Show me drills in with a Back row, and the theme is not in it', async () => {
		setViewport('tablet');
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'More controls' }));
		const menu = within(await findPopup('menu'));
		expect(await menu.findByRole('menuitem', { name: 'Library' })).toBeInTheDocument();
		expect(menu.getByRole('menuitem', { name: /^Settings/ })).toBeInTheDocument();
		// The "Search / commands" row is gone: the pill is the launcher at every width now.
		expect(menu.queryByRole('menuitem', { name: /Search \/ commands/ })).not.toBeInTheDocument();
		// The theme is chosen in Settings › Appearance, its one home (owner, 2026-12-13).
		expect(menu.queryByRole('menuitem', { name: 'Palette' })).not.toBeInTheDocument();
		// Show me DRILLS IN: the tours replace the rows, with Back on top, as the phone drawer's doors do.
		await user.click(menu.getByRole('menuitem', { name: 'Show me' }));
		expect(await screen.findByRole('menuitem', { name: 'Back' })).toBeInTheDocument();
		expect(screen.queryByRole('menuitem', { name: 'Library' })).not.toBeInTheDocument();
		await user.click(screen.getByRole('menuitem', { name: 'Back' }));
		expect(await screen.findByRole('menuitem', { name: 'Library' })).toBeInTheDocument();
	});

	it('mobile: the deck actions stay inline on the Eight-Cell Bar (captioned cells, no ⋯ hiding)', async () => {
		setViewport('mobile');
		const user = setup();
		// The six protected controls live one-tap on the pane toolbar, not behind a ⋯ —
		// the Eight-Cell Bar (2026-07-26-studio-mobile-eight-cell-bar.md) reclaims width by
		// merging Markdown/Compose/Preview into one segment and dropping all gaps/padding,
		// not by hiding anything.
		const paneBar = screen.getByRole('group', { name: 'Deck actions' });
		expect(within(paneBar).getByRole('button', { name: 'Present' })).toBeInTheDocument();
		expect(within(paneBar).getByRole('button', { name: 'Share' })).toBeInTheDocument();
		expect(within(paneBar).getByRole('button', { name: 'Toggle Coach' })).toBeInTheDocument();
		expect(within(paneBar).getByRole('button', { name: 'Slide & deck' })).toBeInTheDocument();
		// The merged pane segment keeps distinct accessible names for all three states.
		expect(within(paneBar).getByRole('button', { name: 'Preview' })).toBeInTheDocument();
		expect(within(paneBar).getByRole('button', { name: 'Markdown source' })).toBeInTheDocument();
		expect(within(paneBar).getByRole('button', { name: 'Compose — rich editor' })).toBeInTheDocument();
		// Every cell carries a persistent visible caption, not just an aria-label.
		expect(within(paneBar).getByRole('button', { name: 'Markdown source' })).toHaveTextContent('Source');
		expect(within(paneBar).getByRole('button', { name: 'Toggle Coach' })).toHaveTextContent('Coach');
		expect(within(paneBar).getByRole('button', { name: 'Slide & deck' })).toHaveTextContent('Deck');
		// The header keeps the launcher, the deck switcher, undo/redo and ☰ (light/dark moved into ☰).
		expect(screen.getByRole('button', { name: 'Feybon — workspace launcher' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /Q3 Board Review/ })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /Switch to (dark|light) mode/ })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Menu' })).toBeInTheDocument();
		// The pane toggles still work from the pane bar. On mobile the Inspector opens
		// as a Sheet, but it hosts the SAME Slide-first scope switch + echo as the
		// desktop/tablet column — opening from "Slide & deck" lands on deck scope.
		await user.click(within(paneBar).getByRole('button', { name: 'Slide & deck' }));
		await waitFor(() => expect(scopeEcho()).toMatch(/Set it once — all \d+ slides follow/));
		// The Slide-first segment is present, so a user can flip to this-slide scope
		// without leaving the sheet — the deterministic scope switch, one surface.
		const scopeSheet = screen.getByRole('dialog');
		await user.click(within(scopeSheet).getByRole('button', { name: 'Slide scope' }));
		await waitFor(() => expect(within(scopeSheet).getAllByRole('status').map((n) => n.textContent ?? '').join(' | ')).toMatch(/Slide \d+ — overrides the deck/));
	});

	it('deck CRUD lives in the switcher: New deck AND Import deck… sit together, and the launcher offers neither', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Feybon — workspace launcher' }));
		expect(await within(await findPopup('menu')).findByRole('menuitem', { name: 'Foundry' }).catch(async () => within(await findPopup('menu')).findByRole('menuitem', { name: /Foundry/ }))).toBeInTheDocument();
		expect(screen.queryByRole('menuitem', { name: 'New deck' })).not.toBeInTheDocument();
		// Import sat in the launcher until 2026-10, where people looking beside "New deck"
		// concluded the Studio could not import a deck at all.
		expect(screen.queryByRole('menuitem', { name: /Import deck/ })).not.toBeInTheDocument();
		await user.keyboard('{Escape}');
		await user.click(screen.getByRole('button', { name: /Q3 Board Review/ }));
		expect(await within(await findPopup('menu')).findByRole('menuitem', { name: 'New deck' })).toBeInTheDocument();
		expect(screen.getByRole('menuitem', { name: /Import deck/ })).toBeInTheDocument();
	});

	it('compact: the search pill IS the launcher — no menu row stands in for it', async () => {
		setViewport('tablet');
		const user = setup();
		// This used to click a "Search / commands" row inside the ⋯ menu, because below 1100
		// the pill was suppressed and the menu was the only way in. That is the bug the
		// 2026-08-18 width ladder removed: the pill is in the row at EVERY width, so the row
		// that stood in for it is gone — a menu row that opens the field the menu hangs from
		// is one home too many.
		await user.click(screen.getByRole('button', { name: 'Search or run ⌘K, command palette' }));
		expect(await screen.findByPlaceholderText(/Search|command/i)).toBeInTheDocument();

		// And the stand-in really is gone, not merely unused.
		await user.keyboard('{Escape}');
		await user.click(screen.getByRole('button', { name: 'More controls' }));
		expect(screen.queryByRole('menuitem', { name: /Search \/ commands/ })).not.toBeInTheDocument();
	});

	it('mobile: a drawer row that opens NO sheet must not arm the drawer-reopen flag', async () => {
		// REGRESSION (shipped CI-green in eb8e734, fixed in 89e914e). The drawer reopens
		// itself when a sheet IT opened is closed. That flag was armed by EVERY drawer row
		// — including the two that open no sheet at all ("Fix all issues" runs an editor
		// method; a tour just starts). With nothing to close, the flag stayed armed
		// indefinitely, so the NEXT close of ANY wrapped sheet, from ANY entry point,
		// sprang the drawer open on top of the user.
		setViewport('mobile');
		// A FRESH visitor, not the seeded returning user: the shipped welcome deck carries
		// real lint findings, so "Fix all issues" is ENABLED and its tap actually lands.
		// The seeded Q3 deck is clean, which leaves that row disabled and the tap a no-op —
		// the test would then pass for the wrong reason.
		localStorage.clear();
		const user = setup();
		// The Edit block (which hosts Fix all issues) renders only on the edit pane.
		await user.click(screen.getByRole('button', { name: 'Markdown source' }));
		await user.click(screen.getByRole('button', { name: 'Menu' }));
		const fixAll = await within(await findPopup('dialog')).findByRole('button', { name: 'Fix all issues' });
		expect(fixAll).toBeEnabled(); // the seed did its job; otherwise this proves nothing
		await user.click(fixAll);
		await waitFor(() => expect(screen.queryAllByRole('dialog')).toHaveLength(0), { timeout: 3000 });
		// Drive a wrapped sheet from a path that is NOT the drawer (⌘K), then close it.
		await user.keyboard('{Meta>}k{/Meta}');
		expect(await screen.findByPlaceholderText(/Search|command/i)).toBeInTheDocument();
		await user.keyboard('{Escape}');
		await waitFor(() => expect(screen.queryByPlaceholderText(/Search|command/i)).not.toBeInTheDocument(), { timeout: 3000 });
		// The drawer must stay shut — it never opened this palette. Pre-fix it reopened here.
		expect(screen.queryAllByRole('dialog')).toHaveLength(0);
	});

	it('mobile: the drawer PUSHES a door in place and pops back to the index', async () => {
		// The Two Doors rewrite added a second level inside the SAME sheet (Themes, Show me)
		// and had ZERO coverage of it — no test entered a door, returned from one, or checked
		// that the level resets. That gap is exactly how the rewrite shipped with the phone's
		// only path to a guided tour silently broken in the e2e tier.
		setViewport('mobile');
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Menu' }));
		const sheet = await findPopup('dialog');

		// Push: the door's own row is replaced by the door's contents, IN PLACE — still one
		// dialog, not a second stacked sheet.
		await user.click(within(sheet).getByRole('button', { name: 'Show me' }));
		expect(screen.queryAllByRole('dialog')).toHaveLength(1);
		await within(sheet).findByRole('button', { name: 'Back to Menu' });
		// The tour cards live here and ONLY here — the drawer is the phone's sole tour entry.
		expect(sheet.querySelector('[data-tour]')).not.toBeNull();

		// Pop: back to the index, and the door row is reachable again.
		await user.click(within(sheet).getByRole('button', { name: 'Back to Menu' }));
		await within(sheet).findByRole('button', { name: 'Show me' });
		expect(sheet.querySelector('[data-tour]')).toBeNull();

		// Reopening always lands on the index — nobody returns to a screen they forgot.
		await user.click(within(sheet).getByRole('button', { name: 'Show me' }));
		await within(sheet).findByRole('button', { name: 'Back to Menu' });
		await user.keyboard('{Escape}'); // in a door, Escape pops rather than closing
		await within(sheet).findByRole('button', { name: 'Show me' });
		await user.keyboard('{Escape}');
		await waitFor(() => expect(screen.queryAllByRole('dialog')).toHaveLength(0), { timeout: 3000 });
		await user.click(screen.getByRole('button', { name: 'Menu' }));
		await within(await findPopup('dialog')).findByRole('button', { name: 'Show me' });
	});

	it.each([
		// Was ['Search / commands', 'Studio commands'] — the one pair in this table that
		// encoded the very mismatch the test is named for. The palette is a PanelSheet on
		// mobile now and answers to its row's own words, so the exception is gone.
		['Search / commands', 'Search / commands'],
		['Library', 'Library'],
		['Reader views', 'Reader views'],
		['Version history', 'Version history'],
		['Send feedback', 'Send feedback'],
	])('mobile: the %s panel answers to the name its drawer row promised', async (row, dialogName) => {
		// The naming half of #1211. Every panel the drawer opens must call itself what the
		// row said it would be — "Reader views" arrived as "LENSES", and the palette named
		// itself nowhere on screen. The FRAMING half (one edge, one radius, one 44px close)
		// is geometry and lives in the Playwright measurement, not here: jsdom has no
		// layout, so asserting it in this tier would be asserting nothing.
		setViewport('mobile');
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Menu' }));
		await user.click(await within(await findPopup('dialog')).findByRole('button', { name: row }));
		await waitFor(async () => {
			const dialogs = screen.queryAllByRole('dialog');
			expect(dialogs.length).toBeGreaterThan(0);
			expect(dialogs[dialogs.length - 1]).toHaveAccessibleName(dialogName);
		}, { timeout: 3000 });
	});

	it('mobile: a drawer-opened palette that LAUNCHES another surface does not resurface the drawer under it', async () => {
		// REGRESSION (Munger inversion, F7). The reopen used to hang off each sheet's own
		// `onOpenChange`, which fires on the CLOSING sheet and cannot see what opened in the
		// same commit. CommandPalette's `run` is `onOpenChange(false); fn()` — so drawer →
		// "Search / commands" → "Library" re-opened the drawer as the palette closed, and the
		// Library that arrived a beat later lost the race for the mobile assistant slot. What
		// the user got for picking "Library" was the drawer they started from. Measured, not
		// theorized: pre-fix this lands on the drawer dialog, post-fix on the Library.
		setViewport('mobile');
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Menu' }));
		await user.click(await within(await findPopup('dialog')).findByRole('button', { name: 'Search / commands' }));
		// The palette's OWN placeholder, not /Search/ — the Library it launches has a search
		// field too, so a loose match would still be satisfied by the wrong surface.
		const PALETTE = 'Search or run a command…';
		await user.type(await screen.findByPlaceholderText(PALETTE), 'Library');
		// The command row by its own label: deck search also lists a deck whose TEXT mentions the Library (#4154), and
		// Enter below must still pick the command, which the Library opening proves.
		await within(await findPopup('listbox')).findByRole('option', { name: /^Library — saved/ });
		await user.keyboard('{Enter}'); // cmdk's canonical selection path

		// Exactly one surface is up, and it is the LIBRARY. Assert which one, not how many:
		// pre-fix there was also exactly one dialog — the drawer, resurfaced, with the
		// Library the user actually asked for nowhere on screen.
		await waitFor(() => expect(screen.queryByPlaceholderText(PALETTE)).not.toBeInTheDocument(), { timeout: 3000 });
		const dialogs = screen.queryAllByRole('dialog');
		expect(dialogs).toHaveLength(1);
		// Identify it by its accessible NAME, not by body copy — the name is the contract
		// (`CHROME`), the copy is not. Asserting on the sr-only description broke the
		// moment the Library adopted `PanelHeader` in #1211, for no behavioral reason.
		expect(dialogs[0]).toHaveAccessibleName('Library');
	});

	it('mobile: running a command the drawer knows NOTHING about still leaves the drawer shut', async () => {
		// The companion to the test above, and the harder half. The drawer's return can only
		// be derived from surfaces it can name; the palette can reach ~31 commands, most of
		// which land somewhere the drawer has never heard of (Present, Share, Foundry, a
		// deck switch, a guided tour). The red team drove four of them and got the drawer
		// back on top of the result every time — over a LIVE tour in one case, whose "click
		// anywhere to take over" tap the drawer's own modal overlay then swallowed. So
		// running a command now disarms the return outright: it is a deliberate departure,
		// not a dismissal. "Present" stands in for the whole unlistable tail.
		setViewport('mobile');
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Menu' }));
		await user.click(await within(await findPopup('dialog')).findByRole('button', { name: 'Search / commands' }));
		const PALETTE = 'Search or run a command…';
		await user.type(await screen.findByPlaceholderText(PALETTE), 'Present');
		// Exact: "How do I present?" (the Learn group) also matches the query.
	await within(await findPopup('listbox')).findByRole('option', { name: 'Present' });
		await user.keyboard('{Enter}');

		await waitFor(() => expect(screen.queryByPlaceholderText(PALETTE)).not.toBeInTheDocument(), { timeout: 3000 });
		// Whatever Present put on screen, the drawer is not part of it.
		expect(screen.queryByRole('button', { name: 'Search / commands' })).not.toBeInTheDocument();
		expect(screen.queryAllByRole('dialog').some((d) => d.textContent?.includes('Editor actions, guided tours'))).toBe(false);
	});

	it('mobile: opening the StudioDrawer then resizing to desktop and back leaves it closed (H4)', async () => {
		// A matchMedia that starts compact and can flip to desktop, firing the hook's
		// listeners so `compact` actually changes (the shared stub is a no-op on change).
		// Only the breakpoint media queries feed `listeners` (other consumers — e.g.
		// CodeMirror's print listener — get a no-op so firing a resize can't crash them).
		// NOTE: this mock matches BOTH the 699 and the 1099 queries while compact, and
		// useBreakpoint checks 699 first — so it resolves to MOBILE, not tablet, and this
		// test exercises the StudioDrawer (Sheet + plain buttons), not the tablet
		// DropdownMenu. The tablet path gets its own twin test below (round-2 mobile-
		// toolbar competition, graft from "The Verb Row & the View Row": the prior single
		// test's regex made it silently exercise only one tier, never the other).
		const listeners = new Set<(e: { type: string; matches: boolean }) => void>();
		let isCompact = true;
		window.matchMedia = ((q: string) => {
			const isBp = /699|1099/.test(q);
			return {
				get matches() { return isCompact ? isBp : false; },
				media: q,
				onchange: null,
				addEventListener: (_: string, cb: (e: { type: string; matches: boolean }) => void) => { if (isBp) listeners.add(cb); },
				removeEventListener: (_: string, cb: (e: { type: string; matches: boolean }) => void) => { listeners.delete(cb); },
				addListener: () => {},
				removeListener: () => {},
				dispatchEvent: () => false,
			};
			// Deliberate partial MediaQueryList mock: the typed `change` listeners drive
			// the breakpoint hook, so the shape can't structurally match the full DOM
			// overloads — go through `unknown` (as the compiler itself suggests for this cast).
		}) as unknown as typeof window.matchMedia;
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Menu' }));
		expect(await within(await findPopup('dialog')).findByRole('button', { name: 'Library' })).toBeInTheDocument();
		// Resize to desktop → ⋯ unmounts; resize back to compact → ⋯ returns CLOSED
		// (the breakpoint effect reset its open state, so it doesn't reopen stale).
		const flip = (compact: boolean) => act(() => { isCompact = compact; for (const cb of listeners) cb({ type: 'change', matches: compact }); });
		await flip(false);
		await waitFor(() => expect(screen.queryByRole('button', { name: 'Menu' })).not.toBeInTheDocument());
		await flip(true);
		expect(await within(await findRegion(REGION.topBar)).findByRole('button', { name: 'Menu' })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Library' })).not.toBeInTheDocument();
	});

	it('tablet: opening ⋯ then flipping to mobile and back leaves it closed (H4, tablet twin — the mobile↔tablet reset gap the round-2 competition found: `compact` alone never fires across that flip)', async () => {
		// Matches ONLY the 1099 query, never 699 — useBreakpoint resolves TABLET here, so
		// this exercises the real tablet DropdownMenu/menuitem path the previous single
		// test's regex accidentally never reached.
		const listeners = new Set<(e: { type: string; matches: boolean }) => void>();
		let tier: 'tablet' | 'mobile' = 'tablet';
		window.matchMedia = ((q: string) => {
			const is699 = q.includes('699');
			const is1099 = q.includes('1099');
			return {
				get matches() { return tier === 'mobile' ? is699 || is1099 : is1099; },
				media: q,
				onchange: null,
				addEventListener: (_: string, cb: (e: { type: string; matches: boolean }) => void) => { if (is699 || is1099) listeners.add(cb); },
				removeEventListener: (_: string, cb: (e: { type: string; matches: boolean }) => void) => { listeners.delete(cb); },
				addListener: () => {},
				removeListener: () => {},
				dispatchEvent: () => false,
			};
		}) as unknown as typeof window.matchMedia;
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'More controls' }));
		expect(await within(await findPopup('menu')).findByRole('menuitem', { name: 'Library' })).toBeInTheDocument();
		// Flip straight to mobile (both `compact` AND `bp` change: tablet→mobile is exactly
		// the transition `compact` alone can't see, since it's true on both sides of it) —
		// the tablet DropdownMenu must not survive as a stale open mobile StudioDrawer.
		const flip = (next: 'tablet' | 'mobile') => act(() => { tier = next; for (const cb of listeners) cb({ type: 'change', matches: true }); });
		flip('mobile');
		await waitFor(() => expect(screen.queryByRole('menuitem', { name: 'Library' })).not.toBeInTheDocument());
		flip('tablet');
		// Back at tablet the trigger is the permanent overflow menu, not the phone's 'Menu'
		// (that one belongs to the StudioDrawer and stays below 700).
		expect(await within(await findRegion(REGION.topBar)).findByRole('button', { name: 'More controls' })).toBeInTheDocument();
		expect(screen.queryByRole('menuitem', { name: 'Library' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Library' })).not.toBeInTheDocument();
	});
});

// The Option B behavior at the shell: with the "Default reader views" setting ON, every deck INHERITS
// the two starter views from the workspace — they show up in the Lenses panel without being written into
// the deck, and stay reader-invisible until the human approves one (the same fail-closed gate as a
// hand-added view). These assert the inheritance is live AND still human-gated end to end.
describe('StudioShell — workspace-inherited reader views (B)', () => {
	beforeEach(() => {
		localStorage.clear();
		localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'q3-board', title: 'Q3 Board Review', builtin: true }]));
		// lensDefaults:true (also the app default) → the deck inherits Bottom line + The evidence.
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ validation: true, pageNumbers: true, headerFooter: false, onboarded: true, lensDefaults: true }));
	});

	it('a fresh deck inherits both starter views as rows, and the Add menu no longer offers them', async () => {
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Reader views' })); // open the Lenses panel (first-class now)
		// Both inherited starters appear in the Lenses panel without the author adding anything.
		expect(screen.getByText('Bottom line')).toBeInTheDocument();
		expect(screen.getByText('The evidence')).toBeInTheDocument();
		// Each carries a "Starter" provenance badge — they're workspace suggestions, not views the author built.
		expect(screen.getAllByText('Starter')).toHaveLength(2);
		// The Add menu offers only the archetypes NOT already inherited (The story / The ask).
		await user.click(screen.getByRole('button', { name: /Add a reader view/ }));
		expect(screen.getByRole('button', { name: /The story/ })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /The ask/ })).toBeInTheDocument();
		// "Bottom line" resolves to the inherited ROW (a heading button), never a second Add-menu entry.
		expect(screen.getAllByRole('button', { name: /Bottom line/ })).toHaveLength(1);
	});

	it('the empty inherited "Bottom line" cannot be previewed (no blank-rail flash / lying toast)', async () => {
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Reader views' })); // open the Lenses panel (first-class now)
		// Expand Bottom line (base:none, 0 members) — its Preview button is disabled until a slide is tagged.
		await user.click(screen.getByText('Bottom line'));
		const preview = screen.getAllByRole('button', { name: /^Preview$/ }).at(-1) as HTMLButtonElement;
		expect(preview).toBeDisabled();
	});

	// The gate in two tests, closed and then opened, so neither pays for the other's clicks (the one combined test
	// ran 15-17 s of a 20 s budget under 4-way CPU load).
	it('an inherited view is reader-invisible until approved — the same human gate (fail closed)', async () => {
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		// The inherited "The evidence" (base:all) already has every slide as a member, but it is UNAPPROVED,
		// so Present must not offer it to a reader.
		await user.click(screen.getByRole('button', { name: 'Present' }));
		const dialog = within(await findPopup('dialog', { name: 'Present' }));
		expect(dialog.getByText('Full deck')).toBeInTheDocument();
		expect(dialog.queryByRole('button', { name: /^Reader view: / })).not.toBeInTheDocument();
	});

	it("approving an inherited view is what opens it to readers: Present offers it only after the human's approval", async () => {
		const user = userEvent.setup();
		render(<StudioShell options={options} />);
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Reader views' })); // open the Lenses panel (first-class now)
		// Expand the inherited "The evidence" row, preview (the approval gate), then approve.
		await user.click(screen.getByText('The evidence'));
		await user.click(screen.getAllByRole('button', { name: /^Preview$/ }).at(-1) as HTMLElement);
		await user.click(await within(await findRegion(REGION.assistant)).findByRole('button', { name: /Approve for readers/ }));
		// NOW Present offers it.
		await user.click(screen.getByRole('button', { name: 'Present' }));
		const dialog = within(await findPopup('dialog', { name: 'Present' }));
		await user.click(dialog.getByRole('button', { name: /^Reader view: / }));
		expect(await within(await findPopup('menu')).findByRole('menuitem', { name: /The evidence/ })).toBeInTheDocument();
	});

	it('a view the deck has TAGGED sheds its Starter badge — it is being worked on (#993)', () => {
		// Seed a deck whose source already tags a slide into the inherited "Bottom line" (stored JSON-encoded,
		// the shape loadSource reads).
		localStorage.setItem('feybon-studio-src-q3-board', JSON.stringify('<!-- @meta{layout=title} -->\n<!-- @meta{lens="+brief"} -->\n\n# Q3\n\n---\n\n## Detail'));
		render(<StudioShell options={options} />);
		fireEvent.click(screen.getByRole('button', { name: 'Toggle Reader views' })); // open the Lenses panel (first-class now)
		expect(screen.getByText('Bottom line')).toBeInTheDocument();
		expect(screen.getByText('The evidence')).toBeInTheDocument();
		// brief is tagged → no longer an untouched Starter; only the untouched evidence keeps its badge.
		expect(screen.getAllByText('Starter')).toHaveLength(1);
	});
});

describe('StudioShell — Send feedback, tours and light/dark live in the ☰ menu at every width', () => {
	// 2026-12-12-studio-settings-ia.md §4: the header keeps the deck, the dial, search, Present and Share;
	// everything a person reaches for once a session moved into the one ☰ list (12 controls to 8). These
	// pin both halves: gone from the header, present in the menu, at every stop on both pointer tiers.
	const seedPosture = (posture: 'read' | 'write' | 'craft') =>
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ validation: true, pageNumbers: true, headerFooter: false, posture, lensDefaults: false }));

	it.each([
		['desktop', 'read'],
		['desktop', 'write'],
		['desktop', 'craft'],
		['tablet', 'read'],
		['tablet', 'write'],
		['tablet', 'craft'],
	] as const)('%s at the %s stop: none of them is a header button, and the menu holds them all', async (bp, posture) => {
		seedPosture(posture);
		setViewport(bp);
		const user = setup();
		for (const name of ['Send feedback', 'Show me — guided tours', 'Palette', 'Switch to dark mode', 'Switch to light mode']) {
			expect(screen.queryByRole('button', { name }), `${name} must not be a header button`).toBeNull();
		}
		// The logo stays a dropdown at every width and stop (owner, 2026-08-18).
		expect(screen.getByRole('button', { name: 'Feybon — workspace launcher' })).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'More controls' }));
		const menu = within(await findPopup('menu'));
		const feedback = await menu.findByRole('menuitem', { name: 'Send feedback' });
		expect(feedback.className, 'no header twin any more, so no width hides the row').not.toMatch(/\b(sm|md|lg|xl):hidden\b/);
		expect(menu.getByRole('menuitem', { name: 'Show me' })).toHaveAttribute('aria-haspopup', 'menu');
		// The footer: Settings with the one-tap light / dark pair at its end.
		expect(menu.getByRole('menuitem', { name: /^Settings/ })).toBeInTheDocument();
		for (const name of ['Light', 'Dark']) expect(menu.getByRole('menuitemradio', { name })).toBeInTheDocument();
	});

	it('the menu runs Deck, then Help, with Settings in the footer', async () => {
		setViewport('desktop');
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'More controls' }));
		const menu = await findPopup('menu');
		const labels = (await within(menu).findAllByText(/^(Deck|Look|Help)$/)).map((el) => el.textContent);
		expect(labels).toEqual(['Deck', 'Help']);
		const items = within(menu).getAllByRole('menuitem').map((el) => el.textContent ?? '');
		expect(items.at(-1)).toMatch(/^Settings/);
		for (const name of ['Library', 'Reader views', 'Version history', 'Live', 'Keyboard shortcuts']) expect(within(menu).getByRole('menuitem', { name })).toBeInTheDocument();
	});

	it('the tablet adds Tools (Coach, Chat, Slide & deck); the desktop, with its rail, does not', async () => {
		setViewport('tablet');
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'More controls' }));
		const menu = within(await findPopup('menu'));
		expect(menu.getByText('Tools')).toBeInTheDocument();
		for (const name of ['Coach', 'Chat', 'Slide & deck']) expect(menu.getByRole('menuitem', { name })).toBeInTheDocument();
	});

	it.each([
		['desktop', TOURS],
		['tablet', TOURS.filter((t) => !t.desktopOnly)],
	] as const)('%s: Show me opens every tour the width can run', async (bp, want) => {
		setViewport(bp);
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'More controls' }));
		await user.click(within(await findPopup('menu')).getByRole('menuitem', { name: 'Show me' }));
		await waitFor(() => expect(screen.getAllByRole('menuitem').some((el) => el.hasAttribute('data-tour'))).toBe(true));
		const rows = screen.getAllByRole('menuitem').filter((el) => el.hasAttribute('data-tour'));
		expect(rows.map((el) => el.getAttribute('data-tour')).sort()).toEqual(want.map((t) => t.id).sort());
	});

	it('a tour row starts the tour', async () => {
		setViewport('tablet');
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'More controls' }));
		await user.click(within(await findPopup('menu')).getByRole('menuitem', { name: 'Show me' }));
		const first = await waitFor(() => {
			const el = screen.getAllByRole('menuitem').find((x) => x.getAttribute('data-tour') === TOURS[0].id);
			expect(el).toBeDefined();
			return el as HTMLElement;
		});
		// fireEvent, not user.click: jsdom has no layout, so user-event's pointer move toward the item leaves
		// Radix's submenu grace area and closes the submenu before the click lands.
		fireEvent.click(first);
		// The tour takes the screen over: its stage is the observable effect.
		await waitFor(() => expect(document.querySelector('[data-vetrina-stage], [data-demo-stage], .vetrina-stage')).not.toBeNull());
	});

	it('the footer\'s light / dark pair flips the mode in one tap and keeps the menu open', async () => {
		document.documentElement.setAttribute('data-mode', 'light');
		setViewport('desktop');
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'More controls' }));
		const dark = await within(await findPopup('menu')).findByRole('menuitemradio', { name: 'Dark' });
		expect(dark).toHaveAttribute('aria-checked', 'false');
		await user.click(dark);
		await waitFor(() => expect(document.documentElement.getAttribute('data-mode')).toBe('dark'));
		await user.click(screen.getByRole('menuitemradio', { name: 'Light' }));
		await waitFor(() => expect(document.documentElement.getAttribute('data-mode')).toBe('light'));
	});

	it('desktop at Write: the menu\'s Library row reveals the Craft dock, where the Library lives', async () => {
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ validation: true, pageNumbers: true, headerFooter: false, posture: 'write', lensDefaults: false }));
		setViewport('desktop');
		const user = setup();
		expect(screen.queryByRole('button', { name: 'Open Library' })).not.toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'More controls' }));
		await user.click(within(await findPopup('menu')).getByRole('menuitem', { name: 'Library' }));
		// The rail's Library button only exists at Craft; its pressed state proves the panel opened there.
		await waitFor(() => expect(screen.getByRole('button', { name: 'Open Library' })).toHaveAttribute('aria-pressed', 'true'));
	});

	it('the phone drawer\'s Settings row opens Settings and the drawer stays closed under it', async () => {
		setViewport('mobile');
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Menu' }));
		await user.click(await within(await findPopup('dialog')).findByRole('button', { name: /^Settings/ }));
		await waitForPanels();
		expect(await findPopup('dialog', { name: /Settings/ })).toBeInTheDocument();
		// A surface the drawer return does not count re-springs the drawer in the same commit that opens
		// it, so by the time Settings is up the effect has run: the drawer must not be back.
		expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument();
	});

	it('the phone: Settings › Crash reports › View shows the report, not the drawer Settings came from', async () => {
		// Settings closes itself and opens the report (WorkspaceSheet's View). The report is a drawer child too: left
		// out of the drawer's return, the drawer re-sprang over it the moment Settings closed.
		const started = Date.now() - 20 * 60_000;
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ crashReports: true }));
		localStorage.setItem(
			'feybon-studio-session-unit-crash',
			JSON.stringify({ v: RECORD_VERSION, id: 'unit-crash', startedAt: started, lastBeat: started + 25_700, page: '/studio/', ua: 'test', nav: 'navigate', context: {}, crumbs: [], mem: [], errorCount: 0, errorGroups: [], stallCount: 0, longestStallMs: 0 }),
		);
		setViewport('mobile');
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Menu' }));
		await user.click(await within(await findPopup('dialog')).findByRole('button', { name: /^Settings/ }));
		await waitForPanels();
		const settings = within(await findPopup('dialog', { name: /Settings/ }));
		await user.click(within(settings.getByRole('navigation', { name: 'Settings sections' })).getByRole('button', { name: /^Advanced/ }));
		await user.click(await settings.findByRole('button', { name: 'View' }));
		await waitForPanels();
		expect(await findPopup('dialog', { name: /Crash report/ })).toBeInTheDocument();
		expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument();
	});

	it('the phone header is mark, deck, undo, redo and ☰; the drawer holds the rest, Settings last', async () => {
		setViewport('mobile');
		const user = setup();
		for (const name of ['Send feedback', 'Workspace settings', 'Switch to dark mode', 'Switch to light mode', 'Show me — guided tours']) {
			expect(screen.queryByRole('button', { name }), `${name} must not be in the phone header`).toBeNull();
		}
		await user.click(screen.getByRole('button', { name: 'Menu' }));
		const drawer = within(await findPopup('dialog'));
		for (const name of ['Library', 'Reader views', 'Version history', 'Live', 'Send feedback', 'Settings']) expect(await drawer.findByRole('button', { name: new RegExp(`^${name}`) })).toBeInTheDocument();
		for (const name of ['Deck', 'Help']) expect(drawer.getByRole('heading', { name })).toBeInTheDocument();
		// The pinned footer: Settings, then the light / dark pair, after every scrolling row.
		const names = drawer.getAllByRole('button').map((el) => el.getAttribute('aria-label') ?? el.textContent ?? '');
		expect(names.slice(-3)).toEqual([expect.stringMatching(/^Settings/), 'Light', 'Dark']);
	});
});

describe('StudioShell — the posture dial keeps its words at every width it renders at', () => {
	// INVERTED from "sheds its words below desktop" (#1401), deliberately kept rather
	// than deleted: this describe is the BLOCKING cover for the behavior, and the
	// behavior reversed. The icon-only dial #1381 shipped reclaimed real width (219px
	// labeled vs 116px), but it took it from the one control in the row that could not
	// survive it — on a touch tablet the words became unreachable, not merely hidden
	// (Radix's tooltip returns early on `pointerType === 'touch'`, and the tablet ⋯ menu
	// has no Read/Write/Craft rows). The 87px comes out of the row's own slack now.
	//
	// The geometry — does the row actually FIT with the words back — is not something
	// jsdom can answer: it has no layout. Two browser oracles measure it on the PR path
	// (`check:overflow`, and `e2e/studio-header-fit.spec.ts` at eight widths) and NEITHER
	// can fail a merge: the first is `continue-on-error`, and `studio-smoke` is absent
	// from the required gate's `needs` until a nightly green streak promotes it (#800).
	// So this tier is still the only blocking cover. What it holds is the part jsdom can:
	// the words are rendered at every width the dial appears at, and each stop keeps
	// its accessible name (the name never depended on the words, and still doesn't).
	const STOPS = [
		['Read — just the slides', 'Read'],
		['Write — editor + preview', 'Write'],
		['Craft — every panel', 'Craft'],
	] as const;

	it('desktop renders the words', () => {
		setViewport('desktop');
		setup();
		for (const [name, word] of STOPS) {
			expect(screen.getByRole('button', { name }).textContent).toContain(word);
		}
	});

	it('tablet renders the words too — and every stop keeps its accessible name', () => {
		setViewport('tablet');
		setup();
		for (const [name, word] of STOPS) {
			const b = screen.getByRole('button', { name }); // the name survives either way
			expect(b.textContent).toContain(word);
			// …and the word is not merely IN the DOM. jsdom has no layout, so it cannot ask
			// whether the span is visible; what it can do is refuse the two shapes that would
			// reproduce the defect while `textContent` still reads "Read". `hidden lg:inline`
			// is not hypothetical — it is exactly the idiom Present and Share use three lines
			// up in this same header, which makes it the likeliest way this regresses next.
			// The real visibility oracle is the browser spec (`e2e/studio-header-fit.spec.ts`).
			const label = [...b.querySelectorAll('span')].find((el) => el.textContent === word);
			expect(label, `${word} should render in its own span`).toBeDefined();
			// Class TOKENS, not a substring match. `/\bhidden\b/` also matches
			// `overflow-hidden` — the `-` is a word boundary — so a perfectly visible label
			// carrying that utility would have failed the blocking gate for no reason.
			const classes = (label?.className ?? '').split(/\s+/).filter(Boolean);
			const hiding = classes.filter((c) => c === 'hidden' || c === 'invisible' || c === 'sr-only' || c === 'opacity-0' || c.endsWith(':hidden'));
			expect(hiding, `${word}'s label must not carry a hiding utility`).toEqual([]);
			expect((label as HTMLElement | undefined)?.style.display ?? '', `${word}'s label must not be display:none`).not.toBe('none');
		}
	});

	it('mobile has no dial in the header at all — the pane bar carries the density there', () => {
		// The floor of this behavior: below 700 the dial is `!mobile`-gated out of the
		// header, so "words at every width" is a claim about ≥700 only. Without this the
		// suite could not tell "renders words" from "renders at all" on a phone.
		setViewport('mobile');
		setup();
		for (const [name] of STOPS) {
			expect(screen.queryByRole('button', { name })).toBeNull();
		}
	});
});

// ── Slide navigation parity: every verb, every stop, every breakpoint (#1294) ──
// The Studio must turn a deck by arrow key, by wheel and by swipe — on a tower
// with a mouse, a touchscreen laptop, a tablet with a keyboard case, and a phone
// with either paired to it. Nothing here branches on device class, and neither
// does the shell: each surface listens for all three verbs, always. The REAL
// surfaces are driven in a browser (see the #1294 verification run); these pin
// the wiring so a refactor cannot quietly drop a verb.
describe('StudioShell — slide navigation parity', () => {
	const seedStop = (posture: 'read' | 'write' | 'craft') => {
		localStorage.clear();
		localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'q3-board', title: 'Q3 Board Review', builtin: true }]));
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture, lensDefaults: false }));
	};
	// The viewed slide, read the way each stop shows it: Write/Craft carry the
	// "Slide N / M" counter in the preview header; Read strips that chrome, so the
	// filmstrip's aria-current row is the oracle there.
	const viewedSlide = () => {
		const counter = screen.queryByText(/^Slide \d+ \/ \d+$/);
		if (counter) return Number(/^Slide (\d+)/.exec(counter.textContent ?? '')?.[1]);
		const current = document.querySelector('[aria-current="true"]');
		const label = current?.getAttribute('aria-label') ?? '';
		return Number(/^Slide (\d+)/.exec(label)?.[1]);
	};
	// Gestures land on the preview; both handlers sit on the holder the slide is in,
	// so dispatching on the rendered preview and letting the event bubble is exactly
	// the path a real finger or wheel takes.
	const previewSurface = () => screen.getAllByTestId('deck-preview')[0];

	// The checker's catch on the Fuoco change: the save effect ran before the boot navigation and
	// wrote slide 0 over the slide it was about to restore.
	it('boots on the slide you left on, and does not overwrite it on the way', () => {
		seedStop('craft');
		const first = render(<StudioShell options={options} />);
		fireEvent.keyDown(window, { key: 'ArrowRight' });
		fireEvent.keyDown(window, { key: 'ArrowRight' });
		expect(viewedSlide()).toBe(3);
		const saved = JSON.parse(localStorage.getItem('feybon-studio-active') ?? 'null');
		expect(saved?.slideIndex).toBe(2);
		first.unmount();
		render(<StudioShell options={options} />);
		expect(viewedSlide()).toBe(3);
		expect(JSON.parse(localStorage.getItem('feybon-studio-active') ?? 'null')?.slideIndex).toBe(2);
	});

	for (const stop of ['read', 'write', 'craft'] as const) {
		it(`arrow keys turn the deck at the ${stop} stop`, () => {
			seedStop(stop);
			render(<StudioShell options={options} />);
			expect(viewedSlide()).toBe(1);
			fireEvent.keyDown(window, { key: 'ArrowRight' });
			expect(viewedSlide()).toBe(2);
			fireEvent.keyDown(window, { key: 'ArrowRight' });
			expect(viewedSlide()).toBe(3);
			fireEvent.keyDown(window, { key: 'ArrowLeft' });
			expect(viewedSlide()).toBe(2);
		});
	}

	for (const bp of ['desktop', 'tablet', 'mobile'] as const) {
		it(`a plain mouse wheel turns the deck on ${bp} — the regression #1294 reported`, () => {
			// deltaY ONLY: what every wheel mouse in the world emits. The shell used to
			// test `deltaX` alone, so a mouse scrolled and nothing happened.
			setViewport(bp);
			seedStop('write');
			render(<StudioShell options={options} />);
			expect(viewedSlide()).toBe(1);
			fireEvent.wheel(previewSurface(), { deltaX: 0, deltaY: 240, bubbles: true });
			expect(viewedSlide()).toBe(2);
		});

		it(`a touch swipe turns the deck on ${bp}`, () => {
			setViewport(bp);
			seedStop('write');
			render(<StudioShell options={options} />);
			const surface = previewSurface();
			// The controller counts the contacts in `touches` whose TARGET is inside the
			// surface: a finger resting on another pane must not read as a second pinch
			// finger, and a finger on a chart's hit-surface inside the slide must count. A
			// real TouchEvent always carries all three lists and every Touch its target; a
			// fixture that omits one is testing a shape the browser never produces.
			const at = (clientX: number, clientY: number) => ({ clientX, clientY, target: surface });
			fireEvent.touchStart(surface, { touches: [at(500, 300)], targetTouches: [at(500, 300)], changedTouches: [at(500, 300)], bubbles: true });
			fireEvent.touchEnd(surface, { touches: [], targetTouches: [], changedTouches: [at(300, 310)], bubbles: true });
			expect(viewedSlide()).toBe(2);
		});

		it(`arrow keys turn the deck on ${bp} — a tablet or phone may well have a keyboard`, () => {
			setViewport(bp);
			seedStop('write');
			render(<StudioShell options={options} />);
			fireEvent.keyDown(window, { key: 'ArrowRight' });
			expect(viewedSlide()).toBe(2);
		});
	}

	it('a trackpad flick still works — the wheel reads whichever axis moved further', () => {
		seedStop('write');
		render(<StudioShell options={options} />);
		fireEvent.wheel(previewSurface(), { deltaX: 240, deltaY: 0, bubbles: true });
		expect(viewedSlide()).toBe(2);
	});

	it('a soft scroll is reading, not navigating', () => {
		seedStop('write');
		render(<StudioShell options={options} />);
		fireEvent.wheel(previewSurface(), { deltaX: 0, deltaY: 8, bubbles: true });
		expect(viewedSlide()).toBe(1);
	});

	it('PageUp/PageDown work — that is what a presentation clicker emits', () => {
		seedStop('write');
		render(<StudioShell options={options} />);
		fireEvent.keyDown(window, { key: 'PageDown' });
		expect(viewedSlide()).toBe(2);
		fireEvent.keyDown(window, { key: 'PageUp' });
		expect(viewedSlide()).toBe(1);
	});

	it('the arrow keys stay out of the way while the author is typing', () => {
		seedStop('write');
		render(<StudioShell options={options} />);
		// A focused text field owns its arrows — moving the caret, not the deck.
		const input = document.createElement('input');
		document.body.append(input);
		input.focus();
		fireEvent.keyDown(window, { key: 'ArrowRight' });
		expect(viewedSlide()).toBe(1);
		input.remove();
		// And with focus back on the page, the very same key turns the deck.
		fireEvent.keyDown(window, { key: 'ArrowRight' });
		expect(viewedSlide()).toBe(2);
	});

	it('a modified chord is a shortcut, never a slide turn', () => {
		seedStop('write');
		render(<StudioShell options={options} />);
		fireEvent.keyDown(window, { key: 'ArrowRight', metaKey: true });
		fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true });
		expect(viewedSlide()).toBe(1);
	});

	it('turning the deck does not steal the caret into the editor', () => {
		// Gesture/keyboard nav passes `focus: false`: if navigating took focus, the
		// NEXT arrow press would move the caret in CodeMirror instead of the deck —
		// exactly one keystroke of working navigation.
		seedStop('write');
		render(<StudioShell options={options} />);
		const before = document.activeElement;
		fireEvent.keyDown(window, { key: 'ArrowRight' });
		expect(viewedSlide()).toBe(2);
		expect(document.activeElement).toBe(before);
		fireEvent.keyDown(window, { key: 'ArrowRight' });
		expect(viewedSlide()).toBe(3);
	});
});

// ── Regressions the #1294 checker caught (all four CONFIRMED on the real surface) ──
describe('StudioShell — navigation regressions found in review', () => {
	const seed = () => {
		localStorage.clear();
		localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'q3-board', title: 'Q3 Board Review', builtin: true }]));
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'write', lensDefaults: false }));
	};
	const viewed = () => {
		const counter = screen.queryByText(/^Slide \d+ \/ \d+$/);
		return Number(/^Slide (\d+)/.exec(counter?.textContent ?? '')?.[1]);
	};
	const total = () => {
		const counter = screen.queryByText(/^Slide \d+ \/ \d+$/);
		return Number(/\/ (\d+)$/.exec(counter?.textContent ?? '')?.[1]);
	};

	it('End jumps to the LAST slide and Home to the first — not one slide backward', () => {
		// The mover was `action === 'next' ? … : …`, a two-way collapse over a keymap that
		// carries FOUR actions, so End and Home both fell through to "prev". End on slide 4
		// went to 3, and Home went to 2 — while preventDefault stole the browser's own
		// behavior, so the key did something wrong INSTEAD of something right.
		seed();
		render(<StudioShell options={options} />);
		fireEvent.keyDown(window, { key: 'ArrowRight' });
		fireEvent.keyDown(window, { key: 'ArrowRight' });
		fireEvent.keyDown(window, { key: 'ArrowRight' });
		expect(viewed()).toBe(4);
		fireEvent.keyDown(window, { key: 'End' });
		expect(viewed()).toBe(total());
		fireEvent.keyDown(window, { key: 'Home' });
		expect(viewed()).toBe(1);
	});

	it('a key another widget already answered does not ALSO turn the deck', () => {
		// Radix's roving-focus groups (the Inspector's pill tabs, its Auto/Light/Dark and
		// size segments) call preventDefault and do NOT stop propagation, so the event still
		// reaches the window listener. One ArrowRight moved the highlight AND turned the
		// deck, which re-pointed a slide-scoped Inspector at a different slide.
		seed();
		render(<StudioShell options={options} />);
		const before = viewed();
		// act() so React flushes before we read — a raw dispatch leaves the assertion
		// reading a stale render, which would make this guard pass with or without the fix.
		act(() => {
			const consumed = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
			consumed.preventDefault(); // what the roving-focus group does before this listener runs
			window.dispatchEvent(consumed);
		});
		expect(viewed()).toBe(before);
		// An unconsumed press still navigates — the guard is not a blanket mute.
		fireEvent.keyDown(window, { key: 'ArrowRight' });
		expect(viewed()).toBe(before + 1);
	});

	it('a focused roving-tabindex widget owns the arrows even without preventDefault', () => {
		// The second line of defense: a widget that owns arrows but never calls
		// preventDefault is invisible to the check above, so the role list catches it.
		seed();
		render(<StudioShell options={options} />);
		const before = viewed();
		for (const role of ['tablist', 'radiogroup', 'slider', 'toolbar']) {
			const host = document.createElement('div');
			host.setAttribute('role', role);
			const item = document.createElement('button');
			host.append(item);
			document.body.append(host);
			item.focus();
			fireEvent.keyDown(window, { key: 'ArrowRight' });
			expect(viewed(), `a focused ${role} must keep its arrows`).toBe(before);
			host.remove();
		}
	});
});


// The preview-rect persistence must not store a box measured while the rendered layout still lags
// the viewport. Rotating a phone out of landscape flips the media queries at once, but the cinema
// morph leaves only after a `change` event and a React commit; a `pagehide` inside that window
// measured the full-bleed cinema box against portrait `innerWidth`/`innerHeight` and stored a
// portrait-shaped rect the next load's shell replayed 16px off (#2402 follow-up). jsdom cannot
// rotate, so the media queries flip WITHOUT firing `change` — exactly the lagging state.
describe('StudioShell — preview rect persistence', () => {
	const RECT_KEY = 'feybon-studio-preview-rect-v2';
	let landscape = true;
	const realRect = HTMLElement.prototype.getBoundingClientRect;
	beforeEach(() => {
		landscape = true;
		// An 844x390 phone: the width sits in the tablet band, and the cinema query matches while
		// `landscape` holds. No `change` listener ever fires, so the hooks keep what they read at mount.
		window.matchMedia = ((q: string) =>
			({
				get matches() {
					if (q.includes('orientation: landscape')) return landscape;
					if (q.includes('1099')) return landscape;
					if (q.includes('699')) return !landscape;
					return false;
				},
				media: q,
				onchange: null,
				addEventListener: () => {},
				removeEventListener: () => {},
				addListener: () => {},
				removeListener: () => {},
				dispatchEvent: () => false,
			})) as unknown as typeof window.matchMedia;
		// jsdom has no layout; give every box a real size so the measure clears its 40px floor.
		HTMLElement.prototype.getBoundingClientRect = () =>
			({ x: 0, y: 0, left: 0, top: 0, width: 800, height: 450, right: 800, bottom: 450, toJSON: () => ({}) }) as DOMRect;
	});
	afterEach(() => {
		HTMLElement.prototype.getBoundingClientRect = realRect;
	});

	it('stores the rect when the rendered cinema layout matches the viewport', () => {
		render(<StudioShell options={options} />);
		fireDeparture('pagehide');
		expect(localStorage.getItem(RECT_KEY), 'the control case stored nothing, so the drop case below proves nothing').not.toBeNull();
	});

	it.each(['pagehide', 'visibilitychange'])('a %s in the same tick as a rotation out of cinema drops the rect', (evt) => {
		render(<StudioShell options={options} />);
		localStorage.setItem(RECT_KEY, JSON.stringify({ l: 0, t: 0, w: 1, h: 0.5 }));
		landscape = false; // the viewport has rotated; React has not re-rendered yet
		fireDeparture(evt);
		expect(localStorage.getItem(RECT_KEY), 'a rect measured in the lagging cinema layout was kept').toBeNull();
	});
});

describe('the code approvals another tab can change (#3292)', () => {
	it('refreshes the stamp on the approvals key and on a cleared storage, and on nothing else', () => {
		expect(approvalsMayHaveChanged(CODE_APPROVALS_KEY)).toBe(true);
		// `localStorage.clear()` in another tab: the event's key is null, and the approvals went with it.
		expect(approvalsMayHaveChanged(null)).toBe(true);
		expect(approvalsMayHaveChanged('feybon-studio-settings')).toBe(false);
	});
});
