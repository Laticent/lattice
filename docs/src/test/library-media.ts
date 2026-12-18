// Shared setup for the Library's node tests (media-vault, media-sync, trash-list): a memory localStorage when the
// environment has none, and a small PNG-shaped photo with seeded bytes, so two photos differ only where a test says.
import { LIBRARY_SCOPE, type NewMedia } from '@/components/studio/media-store';

if (typeof localStorage === 'undefined') {
	const m = new Map<string, string>();
	(globalThis as { localStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> }).localStorage = {
		getItem: (k) => m.get(k) ?? null,
		setItem: (k, v) => void m.set(k, String(v)),
		removeItem: (k) => void m.delete(k),
	};
}

/** `n` bytes from `seed`: the same arguments give the same bytes. */
export const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) & 255);

/** A 4×4 PNG-typed photo in the whole Library, holding `b`. */
export const photo = (name: string, b: Uint8Array): NewMedia => ({
	kind: 'image', name, scope: LIBRARY_SCOPE, blob: new Blob([b as BlobPart], { type: 'image/png' }), mime: 'image/png',
	bytes: b.length, width: 4, height: 4, sourceName: `${name}.png`, original: true,
});
