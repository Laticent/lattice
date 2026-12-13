import { beforeEach, describe, expect, it, vi } from 'vitest';

// The desktop update prompt: what the person sees for each answer the release feed gives.
const notify = vi.fn();
const notifySticky = vi.fn();
vi.mock('./notify', () => ({ notify: (...a: unknown[]) => notify(...a), notifySticky: (...a: unknown[]) => notifySticky(...a) }));

const { offerUpdate } = await import('./desktop-update.js');

type Sticky = { label: string; onClick: () => void };
const lastSticky = () => notifySticky.mock.calls.at(-1) as [string, Sticky];

describe('offerUpdate', () => {
	beforeEach(() => {
		notify.mockReset();
		notifySticky.mockReset();
	});

	it('says nothing when this is the newest, or the feed cannot be reached', async () => {
		await offerUpdate({ check: async () => null });
		expect(notifySticky).not.toHaveBeenCalled();
		expect(notify).not.toHaveBeenCalled();
	});

	it('offers a restart where the app replaces itself, and installs on the press', async () => {
		const install = vi.fn(async () => true);
		await offerUpdate({ check: async () => ({ version: '0.2.0', installsItself: true, page: 'https://x/0.2.0' }), install });
		const [message, opts] = lastSticky();
		expect(message).toBe('Lattice Studio 0.2.0 is ready.');
		expect(opts.label).toBe('Restart to update');
		expect(install).not.toHaveBeenCalled();
		opts.onClick();
		expect(install).toHaveBeenCalledTimes(1);
	});

	it('a failed install says so', async () => {
		await offerUpdate({ check: async () => ({ version: '0.2.0', installsItself: true, page: '' }), install: async () => false });
		lastSticky()[1].onClick();
		await vi.waitFor(() => expect(notify).toHaveBeenCalledWith('The update failed. Try again later.', { tone: 'error' }));
	});

	it('a deb or rpm install gets the release page, never a self-update', async () => {
		const install = vi.fn(async () => true);
		const open = vi.fn();
		await offerUpdate({ check: async () => ({ version: '0.2.0', installsItself: false, page: 'https://github.com/Laticent/lattice/releases/tag/lattice-studio-desktop-v0.2.0' }), install, open });
		const [message, opts] = lastSticky();
		expect(message).toBe('Lattice Studio 0.2.0 is out.');
		expect(opts.label).toBe('Download');
		opts.onClick();
		expect(open).toHaveBeenCalledWith('https://github.com/Laticent/lattice/releases/tag/lattice-studio-desktop-v0.2.0');
		expect(install).not.toHaveBeenCalled();
	});
});
