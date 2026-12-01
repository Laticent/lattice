// Narration audio keeps its BYTES in the storage vault (vault slice 2b, design §10 slice 2, "narration audio"), and
// only its index in IndexedDB `lattice-narration` (`meta`: key, size, recency, type, and now the vault path). As built:
// engineering/decisions/2026-11-30-vault-slice-2b-as-built.md.
//
// This module is the seam narration-store.js reaches through a dynamic import: narration-store.js stays plain,
// node-safe JS (voice-model.js imports it), and this file carries the TypeScript and the vault. Keep it SMALL: the
// library pages that speak (Cadenza, Suono) load it through voice-model.js too, so it must not reach the Studio's media
// graph (that is the boot move's, in docs/src/components/studio/narration-vault-move.ts). It sits in the playground
// layer beside the store, below the Studio, and reaches the tab's one vault through docs/src/lib/vault/shared.ts. Loaded on first use, so no eager bundle carries it.
//
// THE PATH IS THE KEY'S HASH: `Library/Audio/<sha256 of the cache key>.<ext>`. The cache key is
// `rung | model·voice | speed | sentence`, which no file system can hold as a name. A clip's file never changes
// after it is written: the WAV-to-Ogg swap (voice-model.js `replaceClip`) writes a new file under the new extension
// and removes the old one.
import type { Vault } from '@/lib/vault';
import { sha256 } from '@/lib/vault/path';
import { sharedVault } from '@/lib/vault/shared';

export const NARRATION_DIR = 'Library/Audio';

const EXT: Record<string, string> = {
	'audio/mpeg': 'mp3',
	'audio/mp3': 'mp3',
	'audio/wav': 'wav',
	'audio/x-wav': 'wav',
	'audio/wave': 'wav',
	'audio/ogg': 'ogg',
	'audio/opus': 'ogg',
	'audio/webm': 'webm',
	'audio/mp4': 'm4a',
	'audio/aac': 'm4a',
	'audio/flac': 'flac',
};

/** The extension a clip of `type` is stored under; `bin` for a type this table does not know. */
export function clipExt(type: string | undefined): string {
	const base = String(type || 'audio/mpeg')
		.split(';')[0]
		.trim()
		.toLowerCase();
	return EXT[base] ?? 'bin';
}

/** Where the clip for cache key `key`, typed `type`, lives in the vault. */
export async function clipPath(key: string, type: string | undefined): Promise<string> {
	return `${NARRATION_DIR}/${await sha256(new TextEncoder().encode(key))}.${clipExt(type)}`;
}

/**
 * WHICH WAY NARRATION GOES: the undo path for this slice, the same shape as `MEDIA_DIRECTION` (media-vault.ts).
 * `'vault'` is the shipped direction: new clips are written to the vault, and clips still in `lattice-narration`'s
 * `clips` store move in at boot. `'rows'` is the way back: new clips are written to `clips` as before this slice, and
 * clips in the vault move BACK at boot (`narration-store.js` `moveClipsOutOfVault`). Undoing the slice is two releases:
 * one with `'rows'`, then the code revert, keeping the vault reader (`getClip`'s vault branch and this seam) for one
 * more release. `lattice-narration-storage: rows` in localStorage turns the way back on for one browser.
 */
export const NARRATION_DIRECTION: 'vault' | 'rows' = 'vault';
export const NARRATION_DIRECTION_KEY = 'lattice-narration-storage';

export function narrationDirection(): 'vault' | 'rows' {
	try {
		if (localStorage.getItem(NARRATION_DIRECTION_KEY) === 'rows') return 'rows';
	} catch {
		/* no localStorage: the shipped direction */
	}
	return NARRATION_DIRECTION;
}

/** What narration-store.js asks of the vault. A test hands it one over `openMemoryVault()`. */
export type NarrationSeam = {
	direction(): 'vault' | 'rows';
	vault(): Promise<Vault | null>;
	path(key: string, type: string | undefined): Promise<string>;
	sha256(bytes: Uint8Array): Promise<string>;
	dir: string;
};

export function seamOver(vault: () => Promise<Vault | null>, direction: () => 'vault' | 'rows' = narrationDirection): NarrationSeam {
	return { direction, vault, path: clipPath, sha256, dir: NARRATION_DIR };
}

export const narrationSeam: NarrationSeam = seamOver(sharedVault);
