import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { flushSync } from 'react-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadStudioPanels } from '@/test/panels';
import { type LiveCollab, type LiveShell, NO_RECORDS } from './live/live-store';

// THE COPY A LIVE SESSION KEEPS (`LiveHost.keepCopy`, #4759): typing that has no place left in the shared deck. Only a rare
// fault asks for it, so nothing else in the unit suite runs it.
//
// TYPING THAT IS STILL IN FLIGHT: a key's text reaches the shell as a transition, so for a moment `source` trails the editor.
// Two things that are not a press or a key can act in that moment: a live session begins, and the chat applies an Auto edit.
// Inside one `act` React renders nothing until it ends, so the moment is held open here, not raced.

beforeAll(loadStudioPanels);
vi.mock('@/components/DeckPreview', () => import('@/test/deck-preview.stub'));
const handed: { shell: LiveShell | null; begin: (c: LiveCollab | null) => void } = { shell: null, begin: () => {} };
vi.mock('./live/use-live-session', async (importOriginal) => {
	const m = await importOriginal<typeof import('./live/use-live-session')>();
	return {
		...m,
		useLiveSession: (shell: LiveShell) => {
			handed.shell = shell;
			const [collab, begin] = React.useState<LiveCollab | null>(null);
			handed.begin = begin;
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

const options = { themeBase: '', runtimeUrl: '', engineUrl: '' };
const copies = async () => (await import('./studio-store')).loadDeckList().filter((d) => d.title.includes('(my copy)'));

beforeEach(async () => {
	localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'shared', title: 'Shared deck', builtin: false }]));
	localStorage.setItem('feybon-studio-src-shared', JSON.stringify('# Shared deck\n'));
	localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'shared', slideIndex: 0 }));
	localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'craft', editMode: 'source' }));
	const { default: StudioShell } = await import('./StudioShell');
	render(<StudioShell options={options} />);
	await screen.findByLabelText('Deck source', undefined, { timeout: 15_000 });
	await waitFor(() => expect(handed.shell?.deckId).toBe('shared'));
});

describe('a copy a live session asks for', () => {
	it('is a deck of its own, and typing that goes on lands in the same one', async () => {
		const { loadSource } = await import('./studio-store');
		const id = handed.shell?.keepCopy?.('# Shared deck\n\nmine\n');
		expect(await copies()).toMatchObject([{ id, title: 'Shared deck (my copy)' }]);
		expect(handed.shell?.keepCopy?.('# Shared deck\n\nmine, and more\n', id)).toBe(id);
		expect(await copies()).toHaveLength(1);
		expect(loadSource(id as string)).toContain('mine, and more');
		expect(loadSource('shared')).toBe('# Shared deck\n');
	});

	it('leaves no empty deck behind when it cannot be saved, and says so', async () => {
		const set = Storage.prototype.setItem;
		const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
			if (k.startsWith('feybon-studio-src-')) throw new DOMException('full', 'QuotaExceededError');
			set.call(this, k, v);
		});
		try {
			expect(handed.shell?.keepCopy?.('# Shared deck\n\nmine\n')).toBeUndefined();
			expect(await copies()).toEqual([]);
		} finally {
			full.mockRestore();
		}
	});
});

describe('a letter in flight', () => {
	const DECK = '# Shared deck\n';
	const TYPED = `${DECK}x`;
	// biome-ignore lint/suspicious/noExplicitAny: CodeMirror through its DOM handle, as editor-value-echo.test.tsx does.
	const editor = () => (document.querySelector('.cm-content') as any).cmTile.root.view;
	const type = () => editor().dispatch({ changes: { from: DECK.length, insert: 'x' }, userEvent: 'input.type' });

	it('is rendered at once when a live session begins, before a co-editor’s change can land', async () => {
		const collab = { extension: [], key: 'room:edit', readOnly: false, seed: () => TYPED, isPeer: () => false, look: null, records: NO_RECORDS, shows: () => TYPED, slideNow: (i: number) => i, pin: () => {}, catchUp: () => {} } as unknown as LiveCollab;
		let trailing: string | undefined;
		let rendered: string | undefined;
		await act(async () => {
			type();
			flushSync(() => handed.begin(collab));
			trailing = handed.shell?.source;
			await Promise.resolve();
			rendered = handed.shell?.source;
			// Ended again: the stub is a session with no room behind it, which the Studio cannot settle on.
			handed.begin(null);
		});
		expect(trailing, 'the letter was not in flight, so this proves nothing').toBe(DECK);
		expect(rendered).toBe(TYPED);
	});

	it('stays when the chat applies an Auto edit made on the text before it', async () => {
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
});
