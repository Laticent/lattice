import { cleanAsync, readImage } from '@laticent/lastra';
import { sniffImageMime } from '../media-store';
import type { PhotoCopy } from './photo-copy';
import { MAX_SENT_BYTES, SENT_EDGE } from './photo-limits';

// A photo that came from somebody else's browser, before anything here draws or keeps it (#4901, HARD RULE #22). The checks are those
// for a photo in a `.feybon` (workspace-media.ts `restoreMedia`): the type by its bytes, never an SVG or a video, and the metadata
// taken out. Two more, because a live session can ask for them: it is the photo that was announced, and no larger than one that
// this version sends.

/** The fingerprint a photo is announced with: SHA-256, in hex. */
export async function fingerprint(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
	return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** `bytes` as a photo this browser may keep, or null. `hash`: the fingerprint it was announced with. */
export async function checkArrived(bytes: Uint8Array<ArrayBuffer>, hash: string): Promise<PhotoCopy | null> {
	if (!bytes.length || bytes.length > MAX_SENT_BYTES || (await fingerprint(bytes)) !== hash) return null;
	const mime = sniffImageMime(bytes);
	if (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp') return null;
	// A few KB can unpack to a picture that takes all the memory there is, so its size is read before it is drawn.
	const size = readImage(bytes);
	if (!size?.width || !size.height || Math.max(size.width, size.height) > SENT_EDGE) return null;
	const clean = await cleanAsync(mime, bytes).catch(() => null);
	if (!clean) return null;
	// A browser draws an orientation of 5 to 8 on its side.
	const [width, height] = size.orientation > 4 ? [size.height, size.width] : [size.width, size.height];
	return { blob: new Blob([clean as BlobPart], { type: mime }), mime, width, height };
}
