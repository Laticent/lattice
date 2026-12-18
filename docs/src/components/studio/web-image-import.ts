// Bring a deck's pictures from other sites into the Library, by the owner's ruling (#3581, 2026-12-11: "Image import:
// Yes, hidden frame"). The Studio's own policy admits no other site's picture (docs/scripts/csp.mjs), so "load them"
// can no longer mean "let the preview fetch them". It means: fetch each one ONCE, through the sealed picture frame
// (lib/packages/image-fetch-shell.mjs), keep the original picture in the Library tagged with where it came from
// (MediaRecord `webSource`), and point the deck at the copy (`asset:<name>`). From then on the deck contacts no site.
//
// Where the site does not share its pictures with other sites (no CORS), nothing can read them from a page without a
// server in between, and the owner ruled out new infrastructure: the author is told to download the picture and drop
// it into the Library. A video, an audio clip or a picture named in the deck's own stylesheet is not imported either:
// an `asset:` name resolves in a picture and an inline style, not in those, so those are named the same way.

import { type FetchFailure, fetchWebPicture } from '@/lib/web-image-fetch';
// The importer's own checks (decode, metadata cut, name, save), exactly as a photo the person dropped.
import { importPhotoBatch } from './media-import-batch';
import { LIBRARY_SCOPE } from './media-store';
import { refreshAssetUrls } from './media-urls';

export type WebPictureRef = { url: string; origin: string; kind: string };
export type ImportFailure = FetchFailure | 'not-a-picture' | 'not-saved';
export type WebImportResult = {
	/** Each picture brought in, and the Library name the deck now writes for it. */
	imported: { url: string; name: string }[];
	/** Each address left as it was, and why. */
	failed: { url: string; origin: string; reason: ImportFailure }[];
};

/** A file name for the copy, from the address's last path segment (the importer turns it into an asset name). */
export function fileNameFor(url: string, type: string): string {
	const ext = type === 'image/jpeg' ? 'jpg' : 'png';
	let stem = 'web-picture';
	try {
		const last = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
		const bare = decodeURIComponent(last).replace(/\.[a-z0-9]{1,5}$/i, '');
		if (bare) stem = bare;
	} catch {
		// keep the default
	}
	return `${stem}.${ext}`;
}

/**
 * Fetch, check and keep each picture from the `origins` the author chose. One at a time: a deck rarely names
 * more than a few, and the frame is one thread. Never throws; each address ends imported or failed.
 */
export async function importWebPictures(refs: WebPictureRef[], origins: string[]): Promise<WebImportResult> {
	const out: WebImportResult = { imported: [], failed: [] };
	const chosen = new Set(origins);
	for (const ref of refs) {
		if (!chosen.has(ref.origin)) continue;
		if (ref.kind !== 'image') {
			out.failed.push({ ...ref, reason: 'not-a-picture' });
			continue;
		}
		const got = await fetchWebPicture(ref.url, { origins: [ref.origin] });
		if (!got.ok) {
			out.failed.push({ ...ref, reason: got.reason });
			continue;
		}
		const file = new File([got.bytes], fileNameFor(ref.url, got.type), { type: got.type });
		// No format: the importer's own picture policy, one rule for every picture that arrives without a person's choice
		// (the owner, 2026-12-12: the frame posts the original bytes, and the Library holds them to the policy).
		const saved = await importPhotoBatch([file], LIBRARY_SCOPE, undefined, { webSource: () => ref.url });
		if (saved.saved[0]) out.imported.push({ url: ref.url, name: saved.saved[0] });
		else out.failed.push({ ...ref, reason: 'not-saved' });
	}
	if (out.imported.length) await refreshAssetUrls();
	return out;
}

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * `source` with every imported address pointing at its Library copy, where the address stands WHOLE as a reference: in
 * a markdown image or link `(…)`, a quoted attribute or `url('…')`, or `url(…)` unquoted. So `x.png` is not rewritten
 * inside `x.png?v=2`, nor in prose, a code span or a note that mentions it (found by the slice's checker). The address
 * is matched as written, and with its `&` escaped as HTML writes it.
 */
export function withImportedPictures(source: string, imported: { url: string; name: string }[]): string {
	let out = source;
	for (const { url, name } of imported) {
		const ref = `asset:${name}`;
		for (const spelling of new Set([url, url.replace(/&/g, '&amp;')])) {
			// Opened by `(`, `"`, `'` or `url(`, and closed by the matching delimiter, whitespace (a markdown title), or `)`.
			const re = new RegExp(`([("'])${escapeRe(spelling)}(?=[)"'\\s])`, 'g');
			out = out.replace(re, (_m, open: string) => `${open}${ref}`);
		}
	}
	return out;
}

const hostOf = (origin: string) => origin.replace(/^https?:\/\//, '');

/** What to tell the author: a one-line title (a notice says one short sentence, HARD-gated at 60 characters) and the
 *  detail, which names the sites to download from, by reason. */
export function describeImport({ imported, failed }: WebImportResult): { title: string; detail: string } {
	const total = imported.length + failed.length;
	const title = !total ? '' : !failed.length ? `Imported ${imported.length} picture${imported.length === 1 ? '' : 's'}.` : imported.length ? `Imported ${imported.length} of ${total} pictures.` : 'No pictures imported.';
	const parts: string[] = [];
	const sites = (reasons: ImportFailure[]) => [...new Set(failed.filter((f) => reasons.includes(f.reason)).map((f) => hostOf(f.origin)))];
	const count = (reasons: ImportFailure[]) => failed.filter((f) => reasons.includes(f.reason)).length;
	const shut: ImportFailure[] = ['refused', 'http', 'timeout', 'unavailable'];
	if (count(shut)) parts.push(`${count(shut)} from ${sites(shut).join(', ')}: that site doesn't share its pictures. Download each one and drop it into the Library.`);
	const odd: ImportFailure[] = ['not-image', 'too-large', 'undecodable', 'not-a-picture'];
	if (count(odd)) parts.push(`${count(odd)} from ${sites(odd).join(', ')} isn't a picture the Library can keep (a video, a stylesheet background, an unusual format, or too large). Download it and drop it in.`);
	// GIF is refused from every source (the owner's call, 2026-12-12).
	const gifs: ImportFailure[] = ['gif'];
	if (count(gifs)) parts.push(`${count(gifs)} from ${sites(gifs).join(', ')} is a GIF, which Lattice doesn't use. Save it as a PNG, JPEG or WebP and drop it into the Library.`);
	const lost: ImportFailure[] = ['not-saved', 'not-allowed'];
	if (count(lost)) parts.push(`${count(lost)} couldn't be saved in this browser.`);
	return { title, detail: parts.join(' ') };
}
