import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { findNotice } from '@/test/notices';
import { loadStudioPanels } from '@/test/panels';
import { findPopup, findRegion, REGION } from '@/test/regions';
import StudioShell from './StudioShell';

// The Studio's panels load on first open; load them up front so no test races a shell.
beforeAll(loadStudioPanels);

// Slice: Mastro selection Refine. With a model connected, selecting text in the
// editor reveals a "Refine" control (Polish / Formalize / Elaborate / Shorten);
// picking an action rewrites JUST the selection via the model and applies it as one
// undoable edit, checkpointing first. Honest with no model. CodeMirror selection
// can't be driven in jsdom, so we stub the Editor to a controllable surface and
// assert the StudioShell ORCHESTRATION (gating, apply, checkpoint, degradation).

vi.mock('@/components/DeckPreview', () => ({
	default: ({ 'aria-label': label }: { 'aria-label'?: string }) => <div data-testid="deck-preview">{label}</div>,
}));

// A controllable Editor stub: a textarea bound to value/onChange, a button that
// fakes a selection (the whole doc) and notifies the shell, and a ref handle whose
// getSelection/replaceSelection act over that fake selection.
vi.mock('./Editor', async () => {
	const React = await import('react');
	const Editor = React.forwardRef(
		(
			{ value, onChange, onSelectionChange }: { value: string; onChange: (v: string) => void; onSelectionChange?: (h: boolean) => void },
			ref: React.Ref<unknown>,
		) => {
			const selRef = React.useRef<{ from: number; to: number }>({ from: 0, to: 0 });
			React.useImperativeHandle(ref, () => ({
				fixAll() {},
				revealSlide() {},
				getSelection() {
					const { from, to } = selRef.current;
					return { empty: from === to, text: value.slice(from, to), from, to };
				},
				replaceSelection(text: string) {
					const { from, to } = selRef.current;
					onChange(value.slice(0, from) + text + value.slice(to));
				},
			}));
			return (
				<div>
					<textarea aria-label="Deck source" value={value} onChange={(e) => onChange(e.target.value)} />
					<button
						type="button"
						onClick={() => {
							selRef.current = { from: 0, to: value.length };
							onSelectionChange?.(true);
						}}
					>
						stub-select-all
					</button>
				</div>
			);
		},
	);
	return { Editor, suggestFor: () => 'kpi' };
});

// The Mastro layer — the model is the unit under integration here; mock it so we
// control the outcome (ready model, a real rewrite) without a backend.
const refineSpy = vi.hoisted(() => vi.fn(async (_action: string, _text: string, _deckLang?: string) => ({ status: 'ok', text: 'REFINED COPY' })));
const statusSpy = vi.hoisted(() => vi.fn((): { ready: boolean; generation: string; modelName: string | null; remaining: number | null } => ({ ready: true, generation: 'openrouter', modelName: 'test', remaining: null })));
// The shell reads the refine actions from ai/refine.js (#3644).
vi.mock('./ai/refine.js', async (importOriginal) => ({
	...(await importOriginal<object>()),
	REFINE_ACTIONS: [
		{ id: 'polish', label: 'Polish', hint: 'tighten and clarify' },
		{ id: 'shorten', label: 'Shorten', hint: 'cut to the essential' },
	],
}));
vi.mock('./mastro', async () => {
	const React = await import('react');
	return {
	MastroStatusProbe: ({ onStatus }: { onStatus: (s: unknown) => void }) => {
		// The real hook returns a stable state object; the spy returns a fresh one per call, so key on its content.
		const s = statusSpy();
		const key = JSON.stringify(s);
		React.useEffect(() => onStatus(s), [key, onStatus]);
		return null;
	},
	refineSelection: refineSpy,
	REFINE_ACTIONS: [
		{ id: 'polish', label: 'Polish', hint: 'tighten and clarify' },
		{ id: 'shorten', label: 'Shorten', hint: 'cut to the essential' },
	],
	useMastroStatus: statusSpy,
	runMastro: vi.fn(async () => ({ status: 'offline' })),
	resumePendingAuth: vi.fn(async () => false),
	mastroSpend: () => ({ total: 0, session: 0, totalTokens: 0, sessionTokens: 0, cap: 0, mode: 'alert', status: { level: 'ok', blocked: false, message: null } }),
	setBudget: vi.fn(),
	connectOpenRouter: vi.fn(),
	disconnectOpenRouter: vi.fn(),
	listStudioModels: vi.fn(async () => []),
	currentStudioModel: vi.fn(async () => null),
	setStudioModel: vi.fn(async () => {}),
	setStudioTier: vi.fn(async () => {}),
	summonWebLLM: vi.fn(async () => false),
	loadUniversalModel: vi.fn(async () => false),
	mastroAccount: vi.fn(async () => null),
	};
});

const options = { themeBase: '', runtimeUrl: '', engineUrl: '' };

afterEach(() => {
	document.documentElement.removeAttribute('data-palette');
	vi.clearAllMocks();
	statusSpy.mockReturnValue({ ready: true, generation: 'openrouter', modelName: 'test', remaining: null });
	try {
		localStorage.clear();
	} catch {
		/* no storage */
	}
});

// StudioShell loads the Editor through `React.lazy` (StudioShell.tsx:127) behind a Suspense
// fallback, and React.lazy memoizes its resolution on a MODULE-scope object. So only the FIRST
// test in this file to mount the Studio pays the cold import and sees `EditorSkeleton`; every
// later one finds the stub already resolved. A synchronous query for a stub control therefore
// passed or failed on which test vitest happened to run first. Await the stub here and each
// test stands on its own, in any order (#1324).
async function setup() {
	const user = userEvent.setup();
	// These drive the stubbed Markdown editor, so open in Source (Compose is the default, 2026-11-10-compose-first.md).
	localStorage.setItem('lattice-studio-settings', JSON.stringify({ editMode: 'source' }));
	render(<StudioShell options={options} />);
	// Explicit budget: this waits on Vite transforming the stub Editor module, ~0.4s idle but
	// measured past the 1000ms `asyncUtilTimeout` default under CPU contention (#1806).
	await within(await findRegion(REGION.editor, { timeout: 15000 })).findByRole('button', { name: 'stub-select-all' }, { timeout: 15000 });
	return user;
}

describe('Studio — Mastro selection Refine', () => {
	it('hides the Refine control until there is a selection', async () => {
		await setup();
		expect(screen.queryByRole('button', { name: 'Refine selection' })).not.toBeInTheDocument();
	});

	it('reveals Refine on a selection and applies the model rewrite to the editor', async () => {
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'stub-select-all' }));
		const refineBtn = await within(await findRegion(REGION.editor)).findByRole('button', { name: 'Refine selection' });
		await user.click(refineBtn);
		const menu = await findPopup('menu');
		await user.click(within(menu).getByText('Polish'));
		// The model was asked to refine the selected text (a 3rd arg threads the deck's
		// `lang:` so a refine keeps the deck's dialect — absent here, so it's undefined).
		const [act, txt] = refineSpy.mock.calls[0];
		expect(act).toBe('polish');
		expect(typeof txt).toBe('string');
		// …and the rewrite landed in the editor (replaceSelection → onChange → source).
		expect(await screen.findByDisplayValue(/REFINED COPY/)).toBeInTheDocument();
		// A pre-edit checkpoint makes it reversible from History.
		expect(findNotice(/Polish applied/)).toBeDefined();
	});

	it('offers a connect path instead of actions when no model is ready', async () => {
		statusSpy.mockReturnValue({ ready: false, generation: 'floor', modelName: null, remaining: null });
		const user = await setup();
		await user.click(screen.getByRole('button', { name: 'stub-select-all' }));
		await user.click(await within(await findRegion(REGION.editor)).findByRole('button', { name: 'Refine selection' }));
		const menu = await findPopup('menu');
		expect(within(menu).getByText(/Connect a model to refine/)).toBeInTheDocument();
		expect(within(menu).queryByText('Polish')).not.toBeInTheDocument();
	});
});
