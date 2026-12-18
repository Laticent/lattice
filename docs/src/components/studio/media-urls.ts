// The Studio's live name → URL map for `asset:<name>` Library photos, handed to the engine as
// `opts.assetUrls` (lib/core/bg-image.js resolveAssetUrl). Decision note:
// engineering/decisions/2026-10-12-library-media-assets.md §2.
//
// A photo's bytes live in IndexedDB, so a render needs a URL the browser can load. Each record
// gets ONE object URL, kept for the session and revoked only when the record is deleted: a
// preview, a presenter window or an export that is still painting a slide must never lose its
// picture because the shelf was re-read. A scope flip keeps the id, so it keeps the URL.
//
// WHAT THE MAP HOLDS is the assets the open deck may see: every shared asset plus that deck's
// own. Another deck's asset is deliberately absent, so a reference to it renders the missing-image
// stand-in rather than quietly working.

import { samplesBaseFor } from '@/lib/samples-base';
import type { AssetChoice } from './editor-complete';
import { hydrate, listMediaRows, type MediaRecord, type MediaRow, namesOf, onMediaSynced, readable, visibleMedia } from './media-store';

const urlById = new Map<string, string>();
// The visible assets' bytes by name, kept beside the URLs so an export can read them as `data:` URIs.
// The visible photos by every name they answer to, read from their rows WITHOUT a vault file's bytes (#3644): building
// the map costs a metadata read, and bytes are read per name, only for the photos something shows (`loadBytes`).
const rowByName = new Map<string, MediaRow>();
// The bytes read so far, by record id, and the reads in flight (one per record, however many callers ask).
const blobById = new Map<string, Blob>();
const pendingById = new Map<string, Promise<void>>();
// What the map's revision tracks: the names, the records they point at, and the descriptions. Reading a photo's bytes
// does not change it, so loading one slide's photo never re-renders every preview.
let metaSig = '';
const dataUriById = new Map<string, Promise<string>>();
// Photos whose bytes could not be read for the last export, so the Share sheet can name them.
const failedIds = new Set<string>();
let current: Record<string, string> = {};
// name → description, for the photos that have one. The engine fills an EMPTY alt from it (`opts.assetAlts`).
let currentAlts: Record<string, string> = {};
// name → the photo's pixel size, read when it was added, so a figure's box is known before its bytes (media note §4.11).
let currentSizes: Record<string, { w: number; h: number }> = {};
// What the editor offers when you type an image reference: the visible photos, newest first.
let choices: AssetChoice[] = [];
let activeDeckId: string | null = null;
let rev = 0;
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();

// Photos another device sent (Drive sync, media-sync.ts): read the rows again, and re-render even when no name changed,
// because a photo's bytes may have arrived for a name the map already had without a picture.
onMediaSynced(() => {
	metaSig = '';
	void refreshAssetUrls();
});

const signature = (m: Record<string, string>) => Object.keys(m).sort().map((k) => `${k}=${m[k]}`).join('|');

function urlFor(rec: MediaRecord): string {
	let u = urlById.get(rec.id);
	if (!u) {
		u = URL.createObjectURL(rec.blob);
		urlById.set(rec.id, u);
	}
	return u;
}

/** Re-read the shelf's rows and rebuild the map. Reads no vault file: a row that holds its own bytes gets its URL at
 *  once (an object URL reads nothing until drawn), and a vault row gets one when something asks for it by name
 *  (`ensureAssetUrlsFor`, or `ensureAssetUrls` for every name). Bumps the revision (and tells listeners) only when the
 *  names, their records or the descriptions changed, so an unrelated Library refresh does not re-render every preview. */
export async function refreshAssetUrls(): Promise<void> {
	const all = await listMediaRows();
	// Free the URL and bytes of any record that no longer exists on the shelf.
	const live = new Set(all.map((m) => m.id));
	for (const [id, u] of urlById) {
		if (!live.has(id)) {
			URL.revokeObjectURL(u);
			urlById.delete(id);
			dataUriById.delete(id);
		}
	}
	for (const id of blobById.keys()) if (!live.has(id)) blobById.delete(id);
	const nextAlts: Record<string, string> = {};
	const nextSizes: Record<string, { w: number; h: number }> = {};
	rowByName.clear();
	// Photos only: a deck cannot show a video through `![](asset:x)` yet, so a video name resolves to the
	// missing-image stand-in rather than a broken <img> (and is not offered by editor completion).
	const seen = visibleMedia(all, activeDeckId).filter((m) => m.kind === 'image');
	choices = seen.map((m) => ({ name: m.name, scope: m.scope, width: m.width, height: m.height, sourceName: m.sourceName }));
	for (const m of seen) {
		// A row that holds its own bytes needs no vault read: its URL and blob are ready now. Empty bytes are no picture:
		// like an empty vault read, the photo gets no URL and an export names it.
		if ((m.blob || m.data) && !blobById.has(m.id)) {
			const rec = readable(m);
			if (rec.blob.size > 0) {
				blobById.set(m.id, rec.blob);
				urlFor(rec);
			}
		}
		// Aliases resolve to the same bytes: a renamed photo keeps working under every name it has had.
		for (const n of namesOf(m)) {
			rowByName.set(n, m);
			if (m.caption) nextAlts[n] = m.caption;
			if (m.width && m.height) nextSizes[n] = { w: m.width, h: m.height };
		}
	}
	const next: Record<string, string> = {};
	for (const [n, row] of rowByName) {
		const u = urlById.get(row.id);
		if (u) next[n] = u;
	}
	current = next;
	currentAlts = nextAlts;
	currentSizes = nextSizes;
	// A description edit changes what a slide says, so it re-renders the slides like a changed photo does.
	const sig = rowByName.size ? `${[...rowByName].map(([n, r]) => `${n}=${r.id}`).sort().join('|')}#${signature(nextAlts)}` : '';
	if (sig !== metaSig) {
		metaSig = sig;
		rev++;
		for (const cb of listeners) cb();
	}
}

/** Read the bytes of the photos these names point at, once per record, and give each its URL. A name the shelf does
 *  not hold is skipped (the engine draws the stand-in for it).
 *
 *  A read that fails, or a vault file that comes back empty (media-store.ts `hydrate` returns an empty blob when the
 *  vault cannot read it), is NOT kept: the photo gets no URL, an export names it (`failedIds`), and the next ask reads
 *  it again.
 *  Keeping it made every later export of the photo a 0-byte picture for the rest of the session (the checker's
 *  findings 1 and 2 on #3692). */
async function loadBytes(names: Iterable<string>): Promise<void> {
	const wanted = [...names].map((n) => n.toLowerCase());
	const jobs: Promise<void>[] = [];
	for (const n of wanted) {
		const row = rowByName.get(n);
		if (!row || blobById.has(row.id)) continue;
		let job = pendingById.get(row.id);
		if (!job) {
			const id = row.id;
			job = hydrate(row)
				// A deck that uses a big photo another device sent fetches it from Drive (§6.3; media-remote.ts).
				.then((rec) => (rec.blob.size === 0 ? import('./media-remote').then((r) => r.withBytes(rec)) : rec))
				.then((rec) => {
					// Kept only for a record still on the visible shelf. One deleted, or moved out of view by a deck switch or a
					// scope flip, while it loaded is not kept at all: keeping its bytes without a URL left it drawn as the
					// stand-in for the rest of the session once it came back (the checker's finding on 45279d56).
					if (rec.blob.size === 0 || ![...rowByName.values()].some((r) => r.id === id)) return;
					blobById.set(id, rec.blob);
					urlFor(rec);
				})
				// The vault module or store is unavailable: leave the name without a URL (the engine draws the stand-in)
				// rather than fail the render that asked.
				.catch(() => {})
				.finally(() => pendingById.delete(id));
			pendingById.set(id, job);
		}
		jobs.push(job);
	}
	await Promise.all(jobs);
	// Every name now on the shelf for a photo whose bytes are read gets its URL: a name renamed while the read ran,
	// and one asked for after its bytes were already read, included.
	const add: Record<string, string> = {};
	for (const [n, row] of rowByName) {
		const u = urlById.get(row.id);
		if (u && current[n] !== u) add[n] = u;
	}
	if (Object.keys(add).length) current = { ...current, ...add };
}

/** The deck whose own assets the map includes. Changing it re-reads the shelf. */
export function setActiveAssetDeck(deckId: string | null): Promise<void> {
	if (deckId === activeDeckId && loaded) return loaded;
	activeDeckId = deckId;
	loaded = refreshAssetUrls().catch(() => {});
	return loaded;
}

/** The map, after the first read has finished. A render awaits this once; it is a cached promise
 *  afterwards. An unavailable store yields an empty map: every reference shows the stand-in. */
export async function ensureAssetUrls(): Promise<Record<string, string>> {
	if (!loaded) loaded = refreshAssetUrls().catch(() => {});
	await loaded;
	// Every visible photo: the picker and the chat show them all. A render asks only for its own (below).
	await loadBytes(rowByName.keys());
	return current;
}

/** The map with the photos `source` names loaded, and only those: what a render awaits (asset-render-hook.ts). A
 *  deck's render reads that deck's photos, not the whole Library (#3644). `source` may also be a list of names. */
export async function ensureAssetUrlsFor(source: string | readonly string[]): Promise<Record<string, string>> {
	if (!loaded) loaded = refreshAssetUrls().catch(() => {});
	await loaded;
	await loadBytes(typeof source === 'string' ? assetNamesIn(source) : source);
	return current;
}

/** The descriptions the preview fills into an empty alt, after the first read. Empty for a Library with none. */
export async function ensureAssetAlts(): Promise<Record<string, string>> {
	if (!loaded) loaded = refreshAssetUrls().catch(() => {});
	await loaded;
	return currentAlts;
}

/** The engine's `imageSize(url, ref)` for `asset:<name>` photos: keyed by the NAME the author wrote, so the preview's `blob:`
 *  URL and an export's `data:` URI get the same answer. Null for any other reference. */
export async function ensureAssetImageSize(): Promise<(url: string, ref?: string) => { w: number; h: number } | null> {
	if (!loaded) loaded = refreshAssetUrls().catch(() => {});
	await loaded;
	const sizes = currentSizes;
	return (_url, ref) => {
		const raw = String(ref ?? '').trim();
		if (!raw.startsWith('asset:')) return null;
		const name = raw.slice(6);
		return Object.hasOwn(sizes, name) ? sizes[name] : null;
	};
}

/** A CSS-comment stamp that changes when the map does. It rides in the preview's extra CSS,
 *  which every preview and export cache already keys on (the code-package stamp does the same),
 *  so adding, deleting or re-scoping an image re-renders the slides that showed the old state. */
export function assetStamp(): string {
	return rev > 0 ? `/* lattice assets: ${rev} */` : '';
}

/** The id of the deck whose own assets are visible, or null. The chat reads the same shelf. */
export function activeAssetDeckId(): string | null {
	return activeDeckId;
}

/** Whether the visible shelf holds a photo by this name, its bytes read or not. Read after `ensureAssetUrlsFor`. */
export function hasAssetName(name: string): boolean {
	return rowByName.has(name.toLowerCase());
}

/** The photos the open deck may name, for the editor's completion. Read after `ensureAssetUrls`. */
export function assetChoices(): AssetChoice[] {
	return choices;
}

/** Hear about map changes. Returns the unsubscribe. */
export function onAssetUrlsChanged(cb: () => void): () => void {
	listeners.add(cb);
	return () => listeners.delete(cb);
}

/** Does this source name a Library photo? The cheap test that keeps a deck without one from
 *  loading this module's data at all. */
export function sourceUsesAssets(source: string): boolean {
	return /\basset:[a-z0-9]/i.test(source);
}

/** A Blob as a `data:` URI, with the record's own type in the header. The browser's `FileReader` does the
 *  base64 natively, off this thread: the chunked `String.fromCharCode` + `btoa` it replaces held the main thread
 *  ~50 ms per phone photo, 0.9 s for 18 of them on every first export or Present (profiled). Without a
 *  `FileReader` (Node, a test) the chunked encoder runs instead; both are RFC 4648 base64 of the same bytes,
 *  so the URI is the same string either way (media-urls.test.ts). */
export async function blobToDataUri(blob: Blob, mime: string): Promise<string> {
	// The record's own type, not the Blob's: a Blob that lost its type would otherwise ship as a mystery download.
	const head = `data:${mime || blob.type || 'application/octet-stream'};base64,`;
	if (typeof FileReader === 'function') {
		const read = await new Promise<string>((resolve, reject) => {
			const r = new FileReader();
			r.onload = () => resolve(String(r.result));
			r.onerror = () => reject(r.error ?? new Error('FileReader failed'));
			r.readAsDataURL(blob);
		});
		// `readAsDataURL` writes the BLOB's type (or none) into its header; only the base64 after the comma is kept.
		return head + read.slice(read.indexOf(',') + 1);
	}
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let bin = '';
	for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return head + btoa(bin);
}

/** The names a source writes as `asset:<name>`, lowercased and de-duplicated. The kernel
 *  (lib/core/remote-ref.js `assetName`) accepts a whole reference only when it is a plain name, so
 *  `asset:team-photo.jpg` is NOT the photo `team-photo`: it renders the stand-in. This reads the whole
 *  token, dots included, so such a reference is reported as the missing photo it is rather than
 *  counted as a use of `team-photo`. A trailing dot is sentence punctuation, not part of the name. */
export function assetNamesIn(source: string): string[] {
	const out = new Set<string>();
	for (const m of source.matchAll(/\basset:([a-z0-9][a-z0-9._-]*)/gi)) out.add(m[1].replace(/\.+$/, '').toLowerCase());
	return [...out];
}

/**
 * The name → `data:` URI map an EXPORT renders with, for the photos `source` names and the open deck
 * may see. A `blob:` URL cannot be used here: it dies with the tab, so a saved file would ship a dead
 * link. (A capture frame on its own can draw one: the camera reads a `blob:` picture's bytes itself,
 * lib/core/slide-camera.mjs `toDataUri`, which is how Mastro's fit check and `render_slide` draw
 * with the live map, share-export.ts `DeckPhotos`.) Only
 * the photos the deck names are read, and each is encoded once per session. A name the shelf does
 * not hold is left out, so the engine draws the missing-image stand-in for it.
 */
export async function dataUrlsFor(source: string): Promise<Record<string, string>> {
	// One read of the shelf per export, so a photo added in another tab a moment ago is not reported as missing.
	await refreshAssetUrls();
	const names = assetNamesIn(source);
	// Every photo the deck uses, in full, before the export renders: the bytes no first paint needed are read here.
	await loadBytes(names);
	const out: Record<string, string> = {};
	for (const name of names) {
		const row = rowByName.get(name);
		if (!row) continue;
		const blob = blobById.get(row.id);
		// The bytes could not be read: the engine draws the stand-in, and the Share sheet names the photo.
		if (!blob) {
			failedIds.add(row.id);
			continue;
		}
		const rec = { id: row.id, blob, mime: row.mime };
		let p = dataUriById.get(rec.id);
		if (!p) {
			p = blobToDataUri(rec.blob, rec.mime);
			dataUriById.set(rec.id, p);
			// A read that failed (a photo deleted mid-export, a decode out of memory) must not be remembered:
			// the next export would fail the same way for the rest of the session.
			p.catch(() => dataUriById.delete(rec.id));
		}
		// ONE photo that cannot be read costs that photo, not the whole export: it is left out of the map (the
		// engine draws the stand-in for it), and named to the Share sheet.
		try {
			out[name] = await p;
			failedIds.delete(rec.id);
		} catch {
			failedIds.add(rec.id);
		}
	}
	return out;
}

/** The descriptions an EXPORT fills into an empty alt: only the photos `source` names. Read after `dataUrlsFor`,
 *  which refreshes the shelf. */
export async function altsFor(source: string): Promise<Record<string, string>> {
	await refreshAssetUrls();
	const out: Record<string, string> = {};
	for (const name of assetNamesIn(source)) {
		const alt = rowByName.get(name)?.caption;
		if (alt) out[name] = alt;
	}
	return out;
}

/** The names `source` writes that the open deck cannot see (deleted, or another deck's). An export
 *  says so, so a stand-in in the file is never a surprise. */
export async function missingAssetNames(source: string): Promise<string[]> {
	await refreshAssetUrls();
	return assetNamesIn(source).filter((n) => {
		const row = rowByName.get(n);
		return !row || failedIds.has(row.id);
	});
}

/** Test seam: forget everything. */
export function resetAssetUrlsForTests(): void {
	for (const u of urlById.values()) URL.revokeObjectURL(u);
	urlById.clear();
	rowByName.clear();
	blobById.clear();
	pendingById.clear();
	metaSig = '';
	dataUriById.clear();
	failedIds.clear();
	current = {};
	currentAlts = {};
	currentSizes = {};
	choices = [];
	activeDeckId = null;
	rev = 0;
	loaded = null;
	listeners.clear();
}

/** The Studio page's sample folder, from the boot data it publishes (studio.astro), or null off the Studio. The one reader for
 *  every Studio surface that draws a `sample:` picture outside the engine (Compose's image node, the photo-ink read). It lives
 *  here, Studio-only, and not in lib/samples-base.ts: the home page and the playground load that module eagerly, and CI's
 *  route budget measured 62 bytes there for code they never run. */
export function studioSamplesBase(): string | null {
	try {
		const boot = JSON.parse(document.querySelector('script[data-studio-boot]')?.textContent ?? 'null') as { themeBase?: string } | null;
		return boot?.themeBase ? (samplesBaseFor(boot.themeBase) ?? null) : null;
	} catch {
		return null;
	}
}
