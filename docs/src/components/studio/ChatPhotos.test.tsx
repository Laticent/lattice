// @vitest-environment jsdom
// #3644: the chat reads the bytes of the photos it shows, and nothing for a closed Library menu.
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
	setActiveAssetDeck: vi.fn(async () => {}),
	ensureAssetUrls: vi.fn(async () => ({ a: 'blob:a', b: 'blob:b' })),
	ensureAssetUrlsFor: vi.fn(async (names: readonly string[]) => Object.fromEntries(names.map((n) => [n, `blob:${n}`]))),
	onAssetUrlsChanged: vi.fn(() => () => {}),
}));
vi.mock('./media-urls', () => m);

import { useAssetUrls } from './ChatPhotos';

beforeEach(() => vi.clearAllMocks());

describe('useAssetUrls', () => {
	it('reads only the photos the caller names', async () => {
		const { result } = renderHook(() => useAssetUrls('deck-1', ['a']));
		await waitFor(() => expect(result.current).toEqual({ a: 'blob:a' }));
		expect(m.ensureAssetUrlsFor).toHaveBeenCalledWith(['a']);
		expect(m.ensureAssetUrls).not.toHaveBeenCalled();
	});

	it('reads nothing for an empty list (the closed Library menu), and every photo once it opens', async () => {
		const { result, rerender } = renderHook(({ open }) => useAssetUrls('deck-1', open ? 'all' : []), { initialProps: { open: false } });
		await waitFor(() => expect(m.ensureAssetUrlsFor).toHaveBeenCalledWith([]));
		expect(m.ensureAssetUrls).not.toHaveBeenCalled();
		rerender({ open: true });
		await waitFor(() => expect(result.current).toEqual({ a: 'blob:a', b: 'blob:b' }));
		expect(m.ensureAssetUrls).toHaveBeenCalledTimes(1);
	});

	it('does not read again when a caller rebuilds the same names each render', async () => {
		const { rerender } = renderHook(() => useAssetUrls('deck-1', ['a', 'b']));
		await waitFor(() => expect(m.ensureAssetUrlsFor).toHaveBeenCalledTimes(1));
		rerender();
		rerender();
		// The effect starts every read with this call, synchronously: a re-run effect would have made it again by now.
		expect(m.setActiveAssetDeck).toHaveBeenCalledTimes(1);
		expect(m.ensureAssetUrlsFor).toHaveBeenCalledTimes(1);
	});
});
