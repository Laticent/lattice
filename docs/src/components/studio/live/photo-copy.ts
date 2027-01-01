import { decode, encodeAs, type PhotoFormat, webpSupported } from '../media-import';
import { MAX_SENT_BYTES, SENT_EDGE } from './photo-limits';

// The copy of a Library photo that goes to the others in a live session (#4901). The Library often keeps the original, 3 to 6 MB
// of a phone photo; a slide needs about 1.3 MB of it. The Library's own photo is not touched.

export type PhotoCopy = { blob: Blob; mime: string; width: number; height: number };

/** The formats to try for a photo of this type, best first. A photo that can be see-through never becomes a JPEG, which has no
 *  see-through. A browser that can't write WebP sends a smaller PNG instead. */
export function copyFormats(mime: string, webp: boolean): PhotoFormat[] {
	if (mime === 'image/png') return webp ? ['png', 'webp'] : ['png'];
	if (mime === 'image/jpeg') return ['jpeg'];
	return webp ? ['webp'] : ['png'];
}

/** Each size to try, largest first, until the copy fits. */
export function* copyEdges(long: number): Generator<number> {
	for (let edge = Math.min(long, SENT_EDGE); edge >= 320; edge = Math.round(edge * 0.75)) yield edge;
}

/** A copy of `blob` that may travel, or null when this browser can't read the photo. */
export async function copyToSend(blob: Blob, mime: string): Promise<PhotoCopy | null> {
	const file = new File([blob], 'photo', { type: mime });
	let bitmap: ImageBitmap | undefined;
	try {
		bitmap = await decode(file);
		const formats = copyFormats(mime, webpSupported());
		for (const edge of copyEdges(Math.max(bitmap.width, bitmap.height, 320))) {
			for (const format of formats) {
				// The importer refuses a GIF. The Library may hold one from before that rule: its first picture goes.
				const made = await encodeAs(file, bitmap, mime === 'image/gif' ? 'image/bmp' : mime, format, edge);
				if (made.blob.size <= MAX_SENT_BYTES) return { blob: made.blob, mime: made.mime, width: made.width, height: made.height };
			}
		}
		return null;
	} catch {
		return null;
	} finally {
		bitmap?.close();
	}
}
