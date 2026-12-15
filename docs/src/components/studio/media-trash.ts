// A deleted photo or video goes to the vault's Trash with its record (lib/vault/README.md §The Trash), so the Deleted
// tab can say what it was and bring it back: the file holds the bytes, and `.lattice/media/<id>.json` holds the name,
// scope, size and thumbnail. With Drive sync on, sync already keeps that record (media-sync.ts `publish`); without it,
// nothing had written one, and a deleted photo would sit in the Trash as bytes with no name. So the delete writes the
// record first when none is live, then removes both (media-vault.ts `removeMediaFiles`).
//
// Its own module, not media-vault.ts: media-sync.ts imports media-vault.ts, and the docs tree keeps 0 import cycles.
// It takes the record format from the leaf media-record.ts, not media-sync.ts, whose imports lead back to asset-store.js.

import { recordPath, toRecord } from './media-record';
import type { MediaRow } from './media-store';
import { MEDIA_RECORD_DIR, removeMediaFiles, studioVault } from './media-vault';

/** Delete a photo's files to the vault's Trash, its record with them. `rows` lists the records of its kind. */
export async function removeMediaToTrash(row: MediaRow & { vault: string }, rows: () => Promise<readonly { vault?: unknown }[]>): Promise<void> {
	const rec = toRecord(row);
	const v = rec ? await studioVault() : null;
	if (v && rec) {
		const path = recordPath(row.id);
		// A live record (sync's, perhaps with a thumbnail sync made) already says it; never write over it. The listing
		// reads entries, not bytes, so a delete never waits on (or pays for) a photo's read.
		const live = await v.list(MEDIA_RECORD_DIR).then(
			(es) => es.some((e) => e.path === path),
			() => false,
		);
		// A record that cannot be written costs the Deleted tab its name for this photo, never the delete itself.
		if (!live) await v.write(path, JSON.stringify(rec)).catch(() => {});
	}
	await removeMediaFiles(row, rows);
}
