// Library photos and videos on every device (the follow-on to Drive sync slice 6;
// engineering/decisions/2026-11-22-local-first-drive-storage.md §6.3 and §7). The engine is lib/drive-sync/engine.ts;
// this module is its `LibraryHooks`. Loaded only by the tab that syncs (drive-sync.ts), so only behind the flag.
//
// WHY A RECORD FILE. A photo's bytes live in the vault (`Library/Images/<id>.<ext>`) and sync like any file, but its
// record (name, scope, size, description) lives in the Workbench `assets` store, which does not sync. So each record
// is also written to the vault as `.lattice/media/<id>.json`, which does, and another device that pulls one lists the
// photo (`putSyncedRow`). The record arrives before the bytes (scope.ts `rank`), so a card can show before its photo.
//
// A RECORD FROM DRIVE IS UNTRUSTED. Anyone with the Drive folder can edit the file, so every field is checked as a
// backup's is (`workspace-media.ts` `restoredMeta`, the same rules), and `vault` must name a media file of the
// record's own kind: never a deck, never a path outside the two media folders.
//
// WHAT DOES NOT SPREAD. Deleting a photo removes its record here, and the engine moves Drive's copy to the trash; a
// device that already lists it keeps it (a file gone from Drive never deletes anything, README §Deletes). A record
// whose name another photo here already holds is not listed: a deck here already means that name (ONE NAME, ONE
// ASSET). Both are in lib/drive-sync/README.md, Known gaps.
//
// BIG FILES (§6.3). A photo over the engine's big-file size stays in Drive until opened. Its record carries a small
// thumbnail (`thumb`) the sending device draws, so the shelf shows it; opening it fetches the bytes (media-remote.ts).

import type { LibraryHooks } from '@/lib/drive-sync/engine';
import type { VaultHandle } from '@/lib/vault/types';
import { isMediaName, isPosterDataUrl, KINDS, LIBRARY_SCOPE, listMediaRows, MAX_MEDIA_FILE_BYTES, MEDIA_SYNCED_EVENT, type MediaKind, type MediaRow, putSyncedRow } from './media-store';
import { MEDIA_DIRS, MEDIA_RECORD_DIR } from './media-vault';
import { restoredMeta } from './workspace-media';

export const recordPath = (id: string) => `${MEDIA_RECORD_DIR}/${id}.json`;
const RECORD_RE = /^\.lattice\/media\/([A-Za-z0-9_-]{1,64})\.json$/;
const ID_OK = /^[A-Za-z0-9_-]{1,64}$/;
const SCOPE_OK = /^[A-Za-z0-9_-]{1,128}$/;
/** The MIME types the Library stores (media-vault.ts `EXT`), by kind. */
const MIMES: Record<MediaKind, readonly string[]> = {
	image: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic'],
	video: ['video/mp4', 'video/webm', 'video/quicktime'],
};
const MAX_SIDE = 100_000;
const MAX_DURATION_MS = 24 * 3600_000;
/** The thumbnail's longest side, and the size over which a photo gets one (the engine's BIG_BYTES, 5 MB). */
const THUMB_SIDE = 320;
export const THUMB_OVER_BYTES = 5 * 1024 * 1024;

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

/** A record file's text, checked field by field; null when anything is off. `id` is the file's own id. */
export function parseRecord(text: string, id: string): MediaRow | null {
	let raw: Record<string, unknown>;
	try {
		raw = JSON.parse(text);
	} catch {
		return null;
	}
	if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 1 || raw.id !== id || !ID_OK.test(id)) return null;
	const kind = raw.kind as MediaKind;
	if (!KINDS.includes(kind)) return null;
	const name = raw.name;
	if (typeof name !== 'string' || !isMediaName(name)) return null;
	const scope = raw.scope;
	if (typeof scope !== 'string' || !(scope === LIBRARY_SCOPE || SCOPE_OK.test(scope))) return null;
	const mime = raw.mime;
	if (typeof mime !== 'string' || !MIMES[kind].includes(mime)) return null;
	const vault = raw.vault;
	const dir = MEDIA_DIRS[kind].replace('/', '\\/');
	if (typeof vault !== 'string' || !new RegExp(`^${dir}\\/[A-Za-z0-9_-]{1,64}\\.[a-z0-9]{2,5}$`).test(vault)) return null;
	const int = (v: unknown, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : null);
	const bytes = int(raw.bytes, MAX_MEDIA_FILE_BYTES);
	const width = int(raw.width, MAX_SIDE);
	const height = int(raw.height, MAX_SIDE);
	const addedAt = typeof raw.addedAt === 'number' && Number.isFinite(raw.addedAt) ? raw.addedAt : null;
	if (bytes === null || width === null || height === null || addedAt === null) return null;
	if (typeof raw.original !== 'boolean') return null;
	const sourceName = typeof raw.sourceName === 'string' ? raw.sourceName.slice(0, 256) : '';
	const row: MediaRow = { id, kind, name, scope, mime, bytes, width, height, sourceName, original: raw.original, addedAt, vault };
	if (kind === 'video') {
		const d = int(raw.durationMs, MAX_DURATION_MS);
		if (d === null) return null;
		row.durationMs = d;
		if (raw.poster !== undefined) {
			if (!isPosterDataUrl(raw.poster)) return null;
			row.poster = raw.poster;
		}
	} else if (raw.thumb !== undefined) {
		if (!isPosterDataUrl(raw.thumb)) return null;
		row.thumb = raw.thumb;
	}
	const { dropped: _dropped, ...meta } = restoredMeta(raw as Partial<MediaRow>, name, new Set([name]));
	return { ...row, ...meta };
}

/** A small JPEG of a big photo, so another device can show it before downloading it. Null where the browser cannot
 *  draw one (no `createImageBitmap` or `OffscreenCanvas`, a format it cannot decode): the card then shows no picture. */
async function makeThumb(blob: Blob): Promise<string | null> {
	try {
		if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return null;
		const bmp = await createImageBitmap(blob);
		const k = Math.min(1, THUMB_SIDE / Math.max(bmp.width, bmp.height));
		const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
		c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height);
		bmp.close();
		const jpg = await c.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
		const b64 = btoa(String.fromCharCode(...new Uint8Array(await jpg.arrayBuffer())));
		const url = `data:image/jpeg;base64,${b64}`;
		return isPosterDataUrl(url) ? url : null;
	} catch {
		return null;
	}
}

/** The sync engine's Library hooks over `vault`. `onArrived` hears that the shelf changed (the Studio refreshes it). */
export function mediaSyncHooks(vault: VaultHandle, onArrived: () => void = announce): LibraryHooks {
	/** What this tab last wrote or read for each record, so an unchanged shelf costs no vault read or write. */
	const written = new Map<string, string>();
	const thumbs = new Map<string, string | null>();
	const read = async (path: string) => {
		try {
			return await (await vault.read(path)).text();
		} catch {
			return null;
		}
	};
	return {
		async publish() {
			for (const row of await listMediaRows()) {
				if (!row.vault) continue;
				let thumb: string | undefined;
				if (row.kind === 'image' && !row.thumb && row.bytes > THUMB_OVER_BYTES) {
					if (!thumbs.has(row.id)) {
						const b = await vault.read(row.vault).catch(() => null);
						thumbs.set(row.id, b ? await makeThumb(b) : null);
					}
					thumb = thumbs.get(row.id) ?? undefined;
				}
				const rec = toRecord(row, thumb);
				if (!rec) continue;
				const text = JSON.stringify(rec);
				if (written.get(row.id) === text) continue;
				const path = recordPath(row.id);
				if ((await read(path)) !== text) await vault.write(path, text);
				written.set(row.id, text);
			}
		},
		async keeps(path) {
			const ids = (await listMediaRows()).filter((r) => r.vault === path).map((r) => r.id);
			return ids.length ? [path, ...ids.map(recordPath)] : [];
		},
		async arrived(paths) {
			let changed = false;
			for (const p of paths) {
				const id = RECORD_RE.exec(p)?.[1];
				if (!id) {
					if (p.startsWith('Library/')) changed = true; // bytes for a card already listed
					continue;
				}
				const text = await read(p);
				const row = text === null ? null : parseRecord(text, id);
				if (!row) continue;
				const out = await putSyncedRow(row).catch(() => 'clash' as const);
				if (out === 'clash') continue;
				written.set(id, JSON.stringify(toRecord(row)));
				changed = true;
			}
			if (changed) onArrived();
		},
	};
}

/** Photos arrived (from another device, or back from the Trash): this tab and every other tab of the Studio read the
 *  shelf again. */
export function announce() {
	if (typeof window === 'undefined') return;
	window.dispatchEvent(new Event(MEDIA_SYNCED_EVENT));
	try {
		const ch = new BroadcastChannel(MEDIA_SYNCED_EVENT);
		ch.postMessage(1);
		ch.close();
	} catch {
		// No BroadcastChannel: only this tab hears it; another tab reads the shelf on its next open.
	}
}
