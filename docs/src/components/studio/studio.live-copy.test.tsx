import { render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadStudioPanels } from '@/test/panels';
import type { LiveShell } from './live/live-store';

// THE COPY A LIVE SESSION KEEPS (`LiveHost.keepCopy`, #4759): typing that has no place left in the shared deck. Only a rare
// fault asks for it, so nothing else in the unit suite runs it, and a merge once dropped an import it needs unseen (#4742).

beforeAll(loadStudioPanels);
vi.mock('@/components/DeckPreview', () => import('@/test/deck-preview.stub'));
const handed: { shell: LiveShell | null } = { shell: null };
vi.mock('./live/use-live-session', async (importOriginal) => {
	const m = await importOriginal<typeof import('./live/use-live-session')>();
	return {
		...m,
		useLiveSession: (shell: LiveShell) => {
			handed.shell = shell;
			return m.useLiveSession(shell);
		},
	};
});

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
