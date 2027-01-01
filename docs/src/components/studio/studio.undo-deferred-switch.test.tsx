import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pressNotice, waitForNotice } from '@/test/notices';
import { loadStudioPanels } from '@/test/panels';

// AN UNDO WHILE THE DELETE'S SWITCH IS STILL PENDING (#4318's raise round 3). Deleting the open deck moves the Studio to
// the next deck (StudioShell `afterDeckGone`). When the shelf has not read that deck yet, the move waits for it
// (StudioShell `openAwaited`), with the deck shown as opening meanwhile. This holds that wait open on purpose, presses Undo while
// it is pending, and checks the Studio ends on the deck the Undo brought back, never on the next deck. The one e2e run
// that ended on the next deck (drive-sync-undo.spec.ts, its trace lost) pointed here.

beforeAll(loadStudioPanels);

vi.mock('@/components/DeckPreview', () => import('@/test/deck-preview.stub'));

// The shelf's read of the next deck, held by the test: `deckLoaded` says no for it, `sourceToOpen` leaves it waiting for its
// text, and `decksReady` and `deckReadable` wait on `gate`. All of them, since the store's own functions do not see a mocked export.
const held = new Set<string>();
const waits = new Set<string>();
let gate: Promise<void> | null = null;
vi.mock('./studio-store', async (importOriginal) => {
	const m = await importOriginal<typeof import('./studio-store')>();
	return {
		...m,
		deckLoaded: (id: string) => (held.has(id) ? false : m.deckLoaded(id)),
		sourceToOpen: (d: Parameters<typeof m.sourceToOpen>[0]) => {
			if (!held.has(d.id)) return m.sourceToOpen(d);
			waits.add(d.id);
			return '';
		},
		textAwaited: (id: string) => waits.has(id) || m.textAwaited(id),
		deckSourceFor: (d: Parameters<typeof m.deckSourceFor>[0]) => {
			waits.delete(d.id);
			return m.deckSourceFor(d);
		},
		decksReady: () => gate ?? m.decksReady(),
		deckReadable: async (id: string) => {
			await gate;
			await m.deckReadable(id);
		},
	};
});

const options = { themeBase: '', runtimeUrl: '', engineUrl: '' };
const DOOMED = '# Doomed deck\n\n- keep me\n';
const editorText = () => document.querySelector('.cm-content')?.textContent ?? '';

beforeEach(() => {
	held.clear();
	waits.clear();
	gate = null;
	localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'doomed', title: 'Doomed deck', builtin: false }]));
	localStorage.setItem('feybon-studio-src-doomed', JSON.stringify(DOOMED));
	localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'doomed', slideIndex: 0 }));
	// Source mode at Craft, as StudioShell.test.tsx drives it: the Markdown editor shows the deck's text.
	localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'craft', editMode: 'source' }));
});

/** Render on the doomed deck, hold the next deck's read, and delete the doomed deck: the switch is pending. */
async function deleteWithSwitchPending(): Promise<{ release: () => void }> {
	const { default: StudioShell } = await import('./StudioShell');
	const { loadDeckList } = await import('./studio-store');
	render(<StudioShell options={options} />);
	await screen.findByLabelText('Deck source', undefined, { timeout: 15_000 });
	await waitFor(() => expect(editorText()).toContain('keep me'));
	const next = loadDeckList().find((d) => d.id !== 'doomed');
	expect(next, 'a deck to move to').toBeDefined();
	held.add(next?.id as string);
	let release!: () => void;
	gate = new Promise<void>((r) => {
		release = () => {
			held.clear();
			r();
		};
	});
	await userEvent.setup().click(document.querySelector('[data-demo="deck-switcher"]') as HTMLElement);
	// The row's trash button shows on hover: the click goes to the button itself (decks.spec.ts does the same).
	await waitFor(() => expect(document.querySelector('button[aria-label="Delete Doomed deck"]')).not.toBeNull());
	fireEvent.click(document.querySelector('button[aria-label="Delete Doomed deck"]') as HTMLElement);
	await waitForNotice(/^Deleted “Doomed deck”/);
	// The switch really is pending: the deck shows as opening until the shelf has it.
	await waitFor(() => expect(document.querySelector('[data-deck-wait="loading"]')).not.toBeNull());
	expect(editorText()).toBe('');
	return { release };
}

describe('an Undo while the delete is still moving to the next deck', () => {
	// The ordinary order: it passes with the old guard too, and guards that this order stays right. The next case is the one
	// that fails without the fix.
	it('ends on the deck the Undo brought back when the next deck arrives after the Undo', async () => {
		const { release } = await deleteWithSwitchPending();
		act(() => pressNotice(/^Deleted “Doomed deck”/, 'Undo'));
		await waitFor(() => expect(editorText()).toContain('keep me'));
		await act(async () => {
			release();
			await gate;
		});
		// The next deck's late arrival must not move the Studio off the deck the person just brought back.
		await new Promise((r) => setTimeout(r, 0)); // flaky-ok: one task for the released wait's `.then` to run, a hand-off, not a time
		expect(editorText()).toContain('keep me');
	});

	it('ends on the deck the Undo brought back when the next deck arrives in the same moment as the Undo', async () => {
		const { release } = await deleteWithSwitchPending();
		// The tightest order: the wait settles in the same task as the Undo, before React commits the Undo's switch.
		await act(async () => {
			pressNotice(/^Deleted “Doomed deck”/, 'Undo');
			release();
			await gate;
		});
		await new Promise((r) => setTimeout(r, 0)); // flaky-ok: one task for the released wait's `.then` to run, a hand-off, not a time
		await waitFor(() => expect(editorText()).toContain('keep me'));
		// And the next keystroke lands in the deck the Undo brought back. Before the fix the editor held the next deck's text
		// under this deck's id, and this keystroke saved that text over it.
		const user = userEvent.setup({ pointerEventsCheck: 0 });
		await user.keyboard('{Escape}');
		await user.click(document.querySelector('.cm-content') as HTMLElement);
		await user.keyboard('{Control>}{End}{/Control}Z');
		act(() => {
			window.dispatchEvent(new Event('pagehide')); // the Studio saves the open deck at once on leaving
		});
		const stored = JSON.parse(localStorage.getItem('feybon-studio-src-doomed') ?? 'null') as string;
		expect(stored).toContain('- keep me');
		expect(stored).toContain('Z');
		expect(stored).not.toContain('finish: nimbus');
	});
});

it('two decks picked one after the other before the vault is read: the last one picked opens', async () => {
	const names = ['bee', 'cee'];
	localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'doomed', title: 'Doomed deck', builtin: false }, ...names.map((id) => ({ id, title: `${id} deck`, builtin: false }))]));
	for (const id of names) localStorage.setItem(`feybon-studio-src-${id}`, JSON.stringify(`# ${id} deck\n\n- text of ${id}\n`));
	const { default: StudioShell } = await import('./StudioShell');
	render(<StudioShell options={options} />);
	await screen.findByLabelText('Deck source', undefined, { timeout: 15_000 });
	await waitFor(() => expect(editorText()).toContain('keep me'));
	for (const id of names) held.add(id);
	let release!: () => void;
	gate = new Promise<void>((done) => {
		release = () => {
			held.clear();
			done();
		};
	});
	for (const id of names) {
		await userEvent.setup().click(document.querySelector('[data-demo="deck-switcher"]') as HTMLElement);
		fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`${id} deck`) }));
	}
	await act(async () => release());
	await waitFor(() => expect(editorText()).toContain('text of '));
	expect(editorText()).toContain('text of cee');
});
