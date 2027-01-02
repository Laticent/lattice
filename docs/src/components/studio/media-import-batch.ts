// The photo import loop, shared by the Library (Library.tsx `importPicked`) and the photo picker
// (PhotoPicker.tsx), so a photo added from either lands through the same checks: classify, decode and
// re-encode to the chosen format (none: the importer's picture policy), name it against the shelf and against its own batch, save it.
// A failure costs that file, never the batch. followups.d/2846-p3.

import { answerWithin } from '@/lib/answer-within';
import { classifyMedia, importImage, MediaImportError, type PhotoFormat, uniqueName } from './media-import';
import { MEDIA_REFUSAL_PREFIX, MediaStalledError, saveMedia, takenNames } from './media-store';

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
	if (e instanceof MediaStalledError) return e.about(file.name);
	const msg = String((e as Error)?.message ?? '');
	return e instanceof MediaImportError || msg.startsWith(MEDIA_REFUSAL_PREFIX) ? msg : `${file.name}: could not be added.`;
}

/** Note that file in `failed`. True when the batch must stop, because the browser went silent: that line also counts the
 *  `left` files never reached, and goes first, since a caller shows only the first two. */
export function refuse(failed: string[], e: unknown, file: File, left: number): boolean {
	const stop = e instanceof MediaStalledError;
	if (stop) failed.unshift(refusalLine(e, file) + (left > 0 ? ` ${left} more ${left === 1 ? 'was' : 'were'} not added either.` : ''));
	else failed.push(refusalLine(e, file));
	return stop;
}

/** What shows a photo just saved (the decks' addresses for it). The photo is in by then, so a silence here says that. */
export const showSaved = <T,>(work: Promise<T>): Promise<T> => answerWithin(work, 60, () => new Error('The photo is in your Library, but this browser stopped answering before it could be shown. Reload the page to see it.'));

/** `webSource`: for a picture imported from another site, the address it came from (MediaRecord `webSource`). */
export async function importPhotoBatch(files: File[], scope: string, format: PhotoFormat | undefined, opts: { webSource?: (file: File) => string | undefined } = {}): Promise<PhotoBatchResult> {
	let taken: Set<string> | undefined;
	const out: PhotoBatchResult = { saved: [], renamed: [], failed: [], described: 0 };
	for (const [i, file] of files.entries()) {
		try {
			taken ??= await takenNames();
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
