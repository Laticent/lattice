// The photo import loop, shared by the Library (Library.tsx `importPicked`) and the photo picker
// (PhotoPicker.tsx), so a photo added from either lands through the same checks: classify, decode and
// re-encode to the chosen format (none: the importer's picture policy), name it against the shelf and against its own batch, save it.
// A failure costs that file, never the batch. followups.d/2846-p3.

import { classifyMedia, importImage, MediaImportError, MediaStalledError, type PhotoFormat, uniqueName } from './media-import';
import { listMedia, MEDIA_REFUSAL_PREFIX, MediaStorageStalledError, namesOf, saveMedia } from './media-store';

export interface PhotoBatchResult {
	/** The names the saved photos took, in the order the files were given. */
	saved: string[];
	/** One line per photo whose wanted name was taken, saying the name it got instead. */
	renamed: string[];
	/** One line per file that could not be added, in words a person can act on. */
	failed: string[];
	/** How many saved photos arrived with a description in the file. */
	described: number;
}

/** A file that could not be added, as one line a person can act on: our own refusal as it is, anything else by the file's name. */
export function refusalLine(e: unknown, file: File): string {
	const msg = String((e as Error)?.message ?? '');
	return e instanceof MediaImportError || msg.startsWith(MEDIA_REFUSAL_PREFIX) ? msg : `${file.name}: could not be added.`;
}

/** Note that file in `failed`. True when the batch must stop: the browser went silent, and it is silent for the next file
 *  too, so the line also counts the `left` files it never reached. */
export function refuse(failed: string[], e: unknown, file: File, left: number): boolean {
	const stop = e instanceof MediaStalledError || e instanceof MediaStorageStalledError;
	failed.push(refusalLine(e, file) + (stop && left > 0 ? ` ${left} more ${left === 1 ? 'was' : 'were'} not added either.` : ''));
	return stop;
}

/** `webSource`: for a picture imported from another site, the address it came from (MediaRecord `webSource`). */
export async function importPhotoBatch(files: File[], scope: string, format: PhotoFormat | undefined, opts: { webSource?: (file: File) => string | undefined } = {}): Promise<PhotoBatchResult> {
	const taken = new Set((await listMedia()).flatMap(namesOf));
	const out: PhotoBatchResult = { saved: [], renamed: [], failed: [], described: 0 };
	for (const [i, file] of files.entries()) {
		try {
			if (classifyMedia(file) !== 'image') throw new MediaImportError(`${file.name} isn't an image.`);
			const rec = await importImage(file, scope, format);
			const wanted = rec.name;
			rec.name = uniqueName(rec.name, taken);
			if (rec.name !== wanted) out.renamed.push(`“${wanted}” was taken, so ${file.name} is “${rec.name}”`);
			const webSource = opts.webSource?.(file);
			await saveMedia(webSource ? { ...rec, webSource } : rec, Date.now());
			taken.add(rec.name);
			out.saved.push(rec.name);
			if (rec.fileCaption) out.described++;
		} catch (e) {
			// The person is told by the caller; the cause goes to the console for whoever has to debug a browser
			// that refuses (a private window, a full quota, an engine that cannot store a Blob).
			console.warn('feybon: could not add an image', file.name, e);
			if (refuse(out.failed, e, file, files.length - i - 1)) break;
		}
	}
	return out;
}
