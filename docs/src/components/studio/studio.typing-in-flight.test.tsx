import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { flushSync } from 'react-dom';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { loadStudioPanels } from '@/test/panels';
import { type LiveCollab, type LiveShell, NO_RECORDS } from './live/live-store';

// TYPING THAT IS STILL IN FLIGHT: a key's text reaches the shell as a transition, so for a moment `source` trails the editor.
// Two things that are not a press or a key can act in that moment: a live session begins, and the chat applies an Auto edit.
// Inside one `act` React renders nothing until it ends, so the moment is held open here, not raced.

vi.mock('@/components/DeckPreview', () => import('@/test/deck-preview.stub'));
const live: { shell: LiveShell | null; begin: (c: LiveCollab | null) => void } = { shell: null, begin: () => {} };
vi.mock('./live/use-live-session', async (importOriginal) => {
	const m = await importOriginal<typeof import('./live/use-live-session')>();
	return {
		...m,
		useLiveSession: (shell: LiveShell) => {
			live.shell = shell;
			const [collab, begin] = React.useState<LiveCollab | null>(null);
			live.begin = begin;
			const session = m.useLiveSession(shell);
			return collab ? { ...session, collab } : session;
		},
	};
});
type ChatProps = { source: string; onAutoApply: (next: string, from: string) => Promise<boolean> };
const chat: { props: ChatProps | null } = { props: null };
vi.mock('./MastroChat', () => ({
	MastroChat: (props: ChatProps) => {
		chat.props = props;
		return null;
	},
}));

beforeAll(loadStudioPanels);

const DECK = '# Shared deck\n';
const TYPED = '# Shared deck\nx';
// biome-ignore lint/suspicious/noExplicitAny: CodeMirror through its DOM handle, as editor-value-echo.test.tsx does.
const editor = () => (document.querySelector('.cm-content') as any).cmTile.root.view;
const type = () => editor().dispatch({ changes: { from: DECK.length, insert: 'x' }, userEvent: 'input.type' });

beforeEach(async () => {
	localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'shared', title: 'Shared deck', builtin: false }]));
	localStorage.setItem('feybon-studio-src-shared', JSON.stringify(DECK));
	localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'shared', slideIndex: 0 }));
	localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'craft', editMode: 'source' }));
	const { default: StudioShell } = await import('./StudioShell');
	render(<StudioShell options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} />);
	await screen.findByLabelText('Deck source', undefined, { timeout: 15_000 });
	await waitFor(() => expect(live.shell?.source).toBe(DECK));
});

it('a letter in flight when a live session begins is rendered at once, before a co-editor’s change can land', async () => {
	const collab = { extension: [], key: 'room:edit', readOnly: false, seed: () => TYPED, isPeer: () => false, look: null, records: NO_RECORDS, shows: () => TYPED, slideNow: (i: number) => i, pin: () => {}, catchUp: () => {} } as unknown as LiveCollab;
	let trailing: string | undefined;
	let rendered: string | undefined;
	await act(async () => {
		type();
		flushSync(() => live.begin(collab));
		trailing = live.shell?.source;
		await Promise.resolve();
		rendered = live.shell?.source;
		// Ended again: the stub is a session with no room behind it, which the Studio cannot settle on.
		live.begin(null);
	});
	expect(trailing, 'the letter was not in flight, so this proves nothing').toBe(DECK);
	expect(rendered).toBe(TYPED);
});

it('an Auto edit made on text the author has typed past is refused, and the letter stays', async () => {
	await userEvent.setup().click(screen.getByRole('button', { name: 'Toggle Chat' }));
	await waitFor(() => expect(chat.props?.source).toBe(DECK));
	let trailing: string | undefined;
	let applied: boolean | undefined;
	await act(async () => {
		type();
		trailing = chat.props?.source;
		applied = await chat.props?.onAutoApply('# Rewritten\n', trailing as string);
	});
	expect(trailing, 'the letter was not in flight, so this proves nothing').toBe(DECK);
	expect(applied).toBe(false);
	expect(editor().state.doc.toString()).toBe(TYPED);
});
