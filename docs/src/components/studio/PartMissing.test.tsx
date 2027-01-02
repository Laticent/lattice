import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ settled: vi.fn(), held: vi.fn(() => false), refuse: (_: unknown) => {} }));
vi.mock('./studio-store', () => ({
	deckVaultSettled: store.settled,
	shellWritesHeld: store.held,
	onSourceWriteError: (fn: () => void) => {
		store.refuse = fn;
	},
}));

const error = new TypeError('Failed to fetch dynamically imported module: https://feybon.studio/_astro/Editor.x.js');
const look = vi.fn(() => true);

async function show() {
	const { PartMissing } = await import('./PartMissing');
	await act(async () => void render(<PartMissing error={error} />));
}

describe('PartMissing', () => {
	beforeEach(() => {
		vi.resetModules();
		vi.useFakeTimers();
		look.mockClear();
		store.held.mockReturnValue(false);
		store.settled.mockReset().mockResolvedValue(undefined);
		(window as { __feybonPartFailed?: unknown }).__feybonPartFailed = look;
		document.documentElement.removeAttribute('data-start-wait');
	});
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it('looks for a whole version once everything is saved, and says so', async () => {
		let saved = () => {};
		store.settled.mockReturnValue(new Promise<void>((resolve) => (saved = resolve)));
		await show();
		expect(screen.getByRole('status')).toHaveTextContent('getting a complete copy');
		expect(look).not.toHaveBeenCalled();
		await act(async () => saved());
		expect(look).toHaveBeenCalledWith(error.message);
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('stays and says so when a save was refused', async () => {
		const { PartMissing } = await import('./PartMissing');
		store.refuse({ deckId: 'd1', error: new Error('full') });
		await act(async () => void render(<PartMissing error={error} />));
		expect(look).not.toHaveBeenCalled();
		expect(screen.getByRole('status')).toHaveTextContent('Your last changes could not be saved.');
		expect(screen.getByRole('status')).not.toHaveTextContent('safe');
	});

	it('does not hold an old refusal against a deck that was saved since', async () => {
		const { PartMissing } = await import('./PartMissing');
		store.refuse({ deckId: 'd1', error: new Error('full') });
		vi.advanceTimersByTime(60_000);
		await act(async () => void render(<PartMissing error={error} />));
		expect(look).toHaveBeenCalledOnce();
	});

	it('names a save that takes more than 5 s, and looks once it is done', async () => {
		let saved = () => {};
		store.settled.mockReturnValue(new Promise<void>((resolve) => (saved = resolve)));
		await show();
		await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
		expect(screen.getByRole('status')).toHaveTextContent('still saving your last changes');
		expect(look).not.toHaveBeenCalled();
		await act(async () => saved());
		expect(look).toHaveBeenCalledOnce();
		expect(screen.getByRole('status')).toHaveTextContent('getting a complete copy');
	});

	it('says a restore is under way, and leaves it alone', async () => {
		store.held.mockReturnValue(true);
		await show();
		expect(screen.getByRole('status')).toHaveTextContent('restoring your backup');
		expect(look).not.toHaveBeenCalled();
	});

	it('says it is offline, and gives the plain card when the page stops looking', async () => {
		const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
		await show();
		expect(screen.getByRole('status')).toHaveTextContent("You're offline.");
		online.mockReturnValue(true);
		await act(async () => void window.dispatchEvent(new Event('online')));
		expect(screen.getByRole('status')).toHaveTextContent('getting a complete copy');
		await act(async () => document.documentElement.setAttribute('data-start-wait', 'stopped'));
		expect(screen.getByRole('alert')).toHaveTextContent('Reload to continue');
	});
});
