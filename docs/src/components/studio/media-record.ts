// A Library item's record, `.lattice/media/<id>.json`: the fields it carries and where it lives. A leaf module, so the
// delete path (media-trash.ts, reached from library/asset-store.js) can write one without importing media-sync.ts, whose
// imports lead back to asset-store.js. media-sync.ts re-exports all three and owns reading a record (`parseRecord`).
import type { MediaRow } from './media-store';
import { MEDIA_RECORD_DIR } from './media-vault';

export const recordPath = (id: string) => `${MEDIA_RECORD_DIR}/${id}.json`;

/** The fields a record carries, in a fixed order, so the same record always writes the same bytes (no upload for
 *  nothing). The bytes themselves (`blob`, `data`) and this device's vault entry id never go. */
export type SyncedRecord = Omit<MediaRow, 'blob' | 'data' | 'vaultId'> & { v: 1; vault: string };

export function toRecord(row: MediaRow, thumb?: string): SyncedRecord | null {
	if (!row.vault) return null; // a photo kept in its row (no vault here) has no file to sync
	const r: SyncedRecord = { v: 1, id: row.id, kind: row.kind, name: row.name, scope: row.scope, mime: row.mime, bytes: row.bytes, width: row.width, height: row.height, sourceName: row.sourceName, original: row.original, addedAt: row.addedAt, vault: row.vault };
	if (row.kind === 'video') {
		r.durationMs = row.durationMs ?? 0;
		if (row.poster) r.poster = row.poster;
	}
	const t = thumb ?? row.thumb;
	if (row.kind === 'image' && t) r.thumb = t;
	for (const k of ['caption', 'aliases', 'credit', 'taken', 'fileCaption', 'hadLocation', 'webSource'] as const) {
		const v = row[k];
		if (v !== undefined && !(Array.isArray(v) && !v.length)) (r as Record<string, unknown>)[k] = v;
	}
	return r;
}
