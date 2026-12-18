// Big Library files that stay in Drive until opened (§6.3 of engineering/decisions/2026-11-22-local-first-drive-storage.md,
// "Large media downloads on open"). Another device sent the record (media-sync.ts), but a photo or video over 5 MB keeps
// its bytes in Drive: the shelf shows its thumbnail or poster, and the bytes come down when someone opens or plays it,
// or a deck uses it. Only the tab that syncs can fetch (drive-sync.ts holds the engine); in another tab the record
// stays as it is until that tab fetches it or the person opens it there.

import { useEffect, useState } from 'react';
import { hydrate, type MediaRecord, type MediaRow } from './media-store';

/** The flag Drive sync sits behind (lib/drive-auth/account-store.ts `DRIVE_FLAG_KEY`), read without loading sync. */
const driveOn = (): boolean => {
	try {
		return localStorage.getItem('lattice:drive') === 'on';
	} catch {
		return false;
	}
};

/** True when the record names a vault file whose bytes are not here yet. */
export const bytesElsewhere = (m: Pick<MediaRecord, 'blob' | 'vault' | 'bytes'>): boolean => m.blob.size === 0 && !!m.vault && m.bytes > 0;

/** The record with its bytes: as given when they are here, else fetched from Drive and read again. As given when Drive
 *  sync is off, this tab does not sync, or the fetch fails (the card stays as it is; a later open tries again). */
export async function withBytes(m: MediaRecord): Promise<MediaRecord> {
	if (!bytesElsewhere(m) || !driveOn() || !m.vault) return m;
	try {
		const { driveSync } = await import('./drive-sync');
		if (!(await driveSync.fetchRemote(m.vault))) return m;
		const { blob: _blob, ...row } = m;
		return await hydrate(row as MediaRow);
	} catch {
		return m;
	}
}

/** `m` with its bytes once `wanted` (opened, played): fetched from Drive when they stayed there. */
export function useBytesWhen(m: MediaRecord | null, wanted: boolean): MediaRecord | null {
	const [got, setGot] = useState<MediaRecord | null>(null);
	useEffect(() => {
		setGot(null);
		if (!m || !wanted || !bytesElsewhere(m)) return;
		let live = true;
		void withBytes(m).then((r) => {
			if (live && r !== m) setGot(r);
		});
		return () => {
			live = false;
		};
	}, [m, wanted]);
	return got && m && got.id === m.id ? got : m;
}
