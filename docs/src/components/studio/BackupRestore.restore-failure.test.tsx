import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chunkLoadMessage } from '@/lib/chunk-load';

// A RESTORE THAT FAILS AFTER IT BEGAN WRITING DECKS STILL RELOADS. `restoreWorkspace` holds the open editor's writes
// just before it writes the decks (studio-store.ts `holdShellWrites`). A throw after that point leaves this tab's deck
// stale; letting the editor write again would save it over the deck just restored, the loss the hold exists to stop
// (the checker on #4409). So such a failure keeps the hold, says it stopped partway, and reloads. A throw before
// any deck is written changes nothing, and the tab carries on.

const notify = vi.fn();
vi.mock('@/lib/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }));

afterEach(() => {
	vi.useRealTimers();
	vi.resetModules();
	vi.doUnmock('./workspace-backup');
	notify.mockReset();
});

async function restoreThatThrows(afterDecks: boolean, error: Error = new Error('the theme store is full')) {
	vi.doMock('./workspace-backup', () => ({
		restoreWorkspace: async () => {
			if (afterDecks) (await import('./studio-store')).holdShellWrites();
			throw error;
		},
	}));
	const { BackupRestore } = await import('./BackupRestore');
	const store = await import('./studio-store');
	const onBusyChange = vi.fn();
	const reload = vi.fn();
	vi.stubGlobal('location', { ...window.location, reload });
	vi.useFakeTimers();
	render(<BackupRestore open busy={null} onBusyChange={onBusyChange} />);
	fireEvent.change(screen.getByLabelText('Restore a workspace backup'), { target: { files: [new File(['x'], 'b.zip')] } });
	await vi.waitFor(() => expect(notify).toHaveBeenCalled());
	await vi.advanceTimersByTimeAsync(2000);
	vi.unstubAllGlobals();
	return { said: String(notify.mock.calls.at(-1)?.[0]), reload, onBusyChange, held: store.shellWritesHeld() };
}

describe('a restore that fails', () => {
	it('before writing any deck says it failed, frees the buttons and does not reload', async () => {
		const r = await restoreThatThrows(false);
		expect(r.said).toBe('Restore failed: the theme store is full');
		expect(r.held).toBe(false);
		expect(r.reload).not.toHaveBeenCalled();
		expect(r.onBusyChange).toHaveBeenLastCalledWith(null);
	});

	it('says part of the app did not load, not the file name, when its code cannot be fetched', async () => {
		const r = await restoreThatThrows(false, new TypeError('Failed to fetch dynamically imported module: https://x/_astro/a.js'));
		expect(r.said).toBe(`Restore failed: ${chunkLoadMessage()}`);
	});

	it('after writing decks keeps the editor held, says it stopped partway and reloads', async () => {
		const r = await restoreThatThrows(true);
		expect(r.said).toBe('Restore stopped partway. Reloading…');
		expect(notify.mock.calls.at(-1)?.[1]).toMatchObject({ description: 'the theme store is full' });
		expect(r.held).toBe(true);
		expect(r.reload).toHaveBeenCalledOnce();
		expect(r.onBusyChange).not.toHaveBeenLastCalledWith(null);
	});
});

describe('a backup that fails', () => {
	it('says part of the app did not load, not the file name, when its code cannot be fetched', async () => {
		vi.doMock('./workspace-backup', () => ({
			backupRestoreGaps: () => [],
			packWorkspace: async () => {
				throw new TypeError('Failed to fetch dynamically imported module: https://x/_astro/package-zip.js');
			},
		}));
		const { BackupRestore } = await import('./BackupRestore');
		const onBusyChange = vi.fn();
		render(<BackupRestore open busy={null} onBusyChange={onBusyChange} />);
		fireEvent.click(screen.getByRole('button', { name: 'Download backup' }));
		await vi.waitFor(() => expect(notify).toHaveBeenCalled());
		expect(notify.mock.calls.at(-1)?.[0]).toBe(`Backup failed: ${chunkLoadMessage()}`);
		await vi.waitFor(() => expect(onBusyChange).toHaveBeenLastCalledWith(null));
	});
});
