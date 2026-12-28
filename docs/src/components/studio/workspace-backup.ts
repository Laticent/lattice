// Whole-workspace backup & restore — the durability half of "your decks live
// in this browser". Browser storage is best-effort everywhere (WebKit's 7-day
// tab eviction is just the loudest case; clearing browsing data is the common
// one), so the workspace needs a file the USER holds. One zip:
//
//   feybon-workspace.zip
//     manifest.json     { format: 'feybon-workspace/1', exportedAt, counts }
//     workspace.json    the Studio store snapshot (decks/checkpoints/chats/settings)
//     decks/<slug>.md   a readable copy of every deck — the backup stays useful
//                       even opened by hand, with no Feybon at all
//     library.zip       the saved palettes/components/finishes, as a NESTED
//                       library bundle (package folders since 2026-09) — restore feeds it straight back
//                       through unpackBundle, zero new parsing code
//     refdocs.json      the Library's reference docs (kind:'refdoc' records —
//                       JSON-safe, PDFs ride as data URLs); restore upserts by
//                       name through saveRefDoc, the same path Library import uses
//
// Deliberately EXCLUDED: the OpenRouter key + PKCE verifier (a backup file gets
// emailed and synced; secrets don't belong in it) and theme showcase PDFs
// (re-renderable weight). See engineering/decisions/2026-07-02-workspace-backup.md.
//
// Like asset-bundle.ts, this module is pure data + JSZip; collectors read the
// stores, pack/parse are testable without a browser beyond localStorage.

import { type ParsedBundle, packBundle, unpackBundle } from './asset-bundle';
import { applyImportRenames } from './asset-rename';
import { chatsSettled, hydrateAllChats } from './chat-store';
import { checkpointsSettled, hydrateCheckpoints } from './checkpoint-store';
import { listStudioComponents, saveStudioComponent, toMeta } from './component-library';
import { listStudioFinishes, saveStudioFinish } from './finish-library';
import type { ImportRefusal } from './import-gate';
import { causeOf, LIBRARY_SCOPE, warnStorage } from './media-store';
import { blobToDataUrl, dataUrlToBlob, MAX_DOC_BYTES } from './reference-doc';
import { listRefDocs, MAX_DECK_REF_BYTES, type RefDocRecord, refDocBlob, saveRefDoc } from './reference-doc-store';
import { listStoredScenes, putUnreadableScene, type StudioScene, saveStudioScene, type UnreadableScene, unreadableSceneShelf } from './scene-library';
import { decksReady, deckVaultSettled, exportStudioState, holdShellWrites, type ImportSummary, importStudioState, loadSource, mapCheckpointSources, onSourceWriteError, requestSourceFlush, resolvedSources, type StudioExport, saveSource, titleFromSource } from './studio-store';
import { listStudioThemes, saveStudioTheme } from './theme-library';
import { MAX_MEDIA_RESTORE_BYTES, MAX_MEDIA_ROWS, packMedia, renameAssetRefs, restoreMedia } from './workspace-media';
import { declaredInflatedBytes, jsonGuard, MAX_INFLATED_BYTES, MAX_ZIP_BYTES, MAX_ZIP_ENTRIES, readBudget, readBytesBudget } from './zip-limits';

export const WORKSPACE_FORMAT = 'feybon-workspace/1';
// The light helpers the Studio needs on first paint live in workspace-backup-meta.ts, so this
// module (pack and restore) loads only when a backup is made or restored.

export type WorkspaceManifest = {
	format: typeof WORKSPACE_FORMAT;
	exportedAt: string; // ISO — provenance for the human opening the zip
	// `refdocs` is absent from pre-refdoc backups — read with ?? 0.
	// `scenes` is absent from pre-scene backups — read with ?? 0.
	counts: { decks: number; themes: number; components: number; finishes: number; scenes?: number; unreadableScenes?: number; refdocs?: number; media?: number };
	/** Set only when the scene shelf could not be READ. Distinguishes "no scenes" from "we could
	 *  not see the scenes", which the old `catch { return [] }` collapsed into a silent `0`. */
	scenesUnavailable?: true;
};

/** `refused`: library packages the backup held that could not be read back, each with the reason. */
/** Does this `data:` URL decode? A backup row is untrusted, so the answer is found out, not assumed. */
function canDecode(dataUrl: string): boolean {
	try {
		dataUrlToBlob(dataUrl); // an empty PDF is a valid row: old backups hold them
		return true;
	} catch {
		return false;
	}
}

export type RestoreSummary = ImportSummary & { themes: number; components: number; finishes: number; scenes: number; unreadableScenes: number; refdocs: number; media: number; mediaRenamed: number; refused: { name: string; why: string }[] };

// biome-ignore lint/suspicious/noExplicitAny: JSZip is dynamically imported.
async function jszip(): Promise<any> {
	const { default: JSZip } = await import('jszip');
	return new JSZip();
}

const fileSlug = (title: string, id: string) =>
	`${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || id}`;

/**
 * Pack the whole workspace → a `.zip` Blob. `now` is passed in (provenance
 * stamp) so the module stays clock-free and deterministic under test.
 */
/** What `packWorkspace` measured while writing, for the caller's message. */
export type PackReport = {
	/** Photos written to `media/`, and their bytes. */
	mediaRows?: number;
	mediaBytes?: number;
	/** Photos the Library holds in a type a backup does not carry. Always 0 for photos added by this
	 *  version, which stores only types it can write; non-zero means one from before. */
	mediaSkipped?: number;
	/** Names of photos or videos this browser could not read back, so they are not in the file. */
	mediaUnreadable?: string[];
	/** Why no photo is in the file, when packing them failed as a whole (the backup is still written, without them). */
	mediaError?: string;
	/** UTF-8 bytes of the `refdocs.json` written. */
	refdocsBytes: number;
	/** Rows in it, one per reference doc. */
	refdocRows?: number;
	/** Names of saved PDFs and deck files this browser could not read back, so they are not in the file. */
	refdocsUnreadable?: string[];
	/** Bytes of the deck files written to `refdoc-decks/` (a deck kept in the Library as reference). */
	refdocDeckBytes?: number;
	/** Bytes and entries of the nested `library.zip`, and what its files inflate to. */
	libraryBytes?: number;
	libraryEntries?: number;
	libraryInflatedBytes?: number;
	/** UTF-8 bytes of `workspace.json` plus `manifest.json`. */
	stateBytes?: number;
};

export async function packWorkspace(now: number, report?: PackReport): Promise<Blob> {
	// The shell persists the active deck on a 400ms debounce — flush it first,
	// or a backup taken mid-keystroke misses the newest edits (and a JUST-edited
	// built-in would have no stored source at all and drop out entirely).
	requestSourceFlush();
	// Decks in the storage vault are on the shelf only once it has read them (vault slice 3): before that a vault
	// deck reads as null and would drop out of the backup.
	await decksReady();
	// Checkpoints and chats load from IndexedDB after boot; a backup taken first must still carry them.
	await hydrateCheckpoints();
	await hydrateAllChats();
	const state = exportStudioState();
	// Scenes come through the RAW reader, not `listStudioScenes`. That list drops any record whose
	// spec no longer validates, and this function is what turns that drop into permanent data loss:
	// the backup is built from the list, so a tightened schema erased the user's scenes from their
	// only copy (2026-09-02-frame-model-for-motion.md §7c). `listStoredScenes` also THROWS rather
	// than returning [] on a store failure, so a backup can no longer claim `0 scene(s)` because
	// IndexedDB hiccuped — the rejection surfaces instead of a quietly incomplete file.
	const [themes, components, finishes, storedScenes, refdocs] = await Promise.all([listStudioThemes(), listStudioComponents(), listStudioFinishes(), listStoredScenes().catch(() => null), listRefDocs()]);
	// A shelf we could not read is NOT a shelf with nothing on it, and the difference decides what
	// this file may claim. `null` here means the read failed; it is recorded in the manifest and the
	// README so the backup never reports `0 scene(s)` for scenes it simply could not see. It does
	// NOT abort the backup: a browser with no IndexedDB at all (private mode, an SSR/jsdom context)
	// has no scenes to lose, and refusing to back up the decks in that case would trade a small
	// reporting lie for a much larger loss.
	const scenesUnavailable = storedScenes === null;
	const scenes = (storedScenes ?? []).filter((s): s is { valid: true; scene: StudioScene } => s.valid).map((s) => s.scene);
	const unreadableScenes = (storedScenes ?? []).filter((s): s is UnreadableScene => !s.valid);

	const zip = await jszip();
	const stateJson = JSON.stringify(state, null, 2);
	zip.file('workspace.json', stateJson);
	if (report) report.stateBytes = utf8Length(stateJson);

	// Readable copies — EVERY deck in the switcher, at its current source
	// (edited override or the canonical built-in). workspace.json still carries
	// edited sources only (untouched built-ins re-seed on restore); decks/ is
	// for the human inspecting the file, and it must match the deck list.
	const seen = new Set<string>();
	for (const { entry, source } of resolvedSources()) {
		// Derive from the SOURCE, not the index label: the label is a creation record, so
		// a deck renamed by its heading (or never opened since) would export as
		// `untitled-deck.md` — a readable copy that reads nothing like the deck.
		let name = fileSlug(titleFromSource(source, entry.title), entry.id);
		while (seen.has(name)) name = `${name}-2`;
		seen.add(name);
		zip.file(`decks/${name}.md`, source);
	}

	// The Library rides as a nested library bundle (package folders; a pre-2026-09 backup holds a feybon-asset/1 one) (no showcase PDFs).
	if (themes.length || components.length || finishes.length || scenes.length) {
		const assets = await packBundle(themes.map((theme) => ({ theme })), components, finishes, scenes);
		zip.file('library.zip', assets);
		if (report) {
			// Reading a zip's directory inflates nothing, so counting its entries is cheap.
			const { default: JSZip } = await import('jszip');
			const lib = await JSZip.loadAsync(assets);
			report.libraryBytes = assets.size;
			const files = Object.values(lib.files).filter((f) => !f.dir);
			report.libraryEntries = files.length;
			// Summed the way `unpackPackages` sums it: package folders only, not the loose README.
			report.libraryInflatedBytes = files.filter((f) => f.name.includes('/') && !f.name.startsWith('showcases/')).reduce((n, f) => n + declaredInflatedBytes(f), 0);
		}
	}
	// Scenes we could not parse ride in their OWN file, verbatim. They cannot go through
	// `packBundle` — it takes `StudioScene[]`, which requires a spec that validates, and coercing
	// one to fit would be inventing content the author never wrote. A separate lane keeps
	// `packBundle`'s type honest AND keeps the bytes, which is the whole obligation §7c names.
	if (unreadableScenes.length) {
		zip.file('library-unreadable-scenes.json', JSON.stringify(unreadableScenes.map((s) => ({ name: s.name, label: s.label, reason: s.reason, specVersion: s.specVersion, record: s.raw })), null, 2));
	}
	// Reference docs are user-imported content (Mastro's brand guidelines
	// etc.) — as much "the workspace" as the decks are.
	if (refdocs.length) {
		// A PDF is binary in the Library but base64 text in this file: the format older versions read, so a backup
		// made now still restores there. The text is made one doc at a time, so only one PDF is ever held twice, and it
		// deflates back to about the PDF's size. A PDF the browser can no longer read (IndexedDB lost the file behind
		// the Blob) is left out and named in the report: it must not cost the whole backup.
		const rows: unknown[] = [];
		let deckNo = 0;
		let deckBytes = 0;
		for (const r of refdocs) {
			const { blob: _blob, data: _data, deck: _deck, deckData: _deckData, ...bare } = r;
			// A deck kept as reference (library-deck-ref.ts) carries its FILE as a binary entry under `refdoc-decks/`, the
			// way photos ride under `media/`, never as base64 in this JSON: a 50 MB deck would be 70 MB of text, a few would
			// push the lane past what a restore reads (and lose every doc in it), and a few more past the longest string
			// the browser can build. The row names its entry. A file the browser cannot read costs only "Open as deck": the
			// row keeps its reference text, and the file is named in the report.
			let rest: typeof bare & { deckFile?: string } = bare;
			if (r.deck) {
				try {
					const data = new Uint8Array(await r.deck.arrayBuffer());
					const deckFile = `${REFDOC_DECKS_DIR}d${++deckNo}.bin`;
					// STORED: a `.feybon`, a PowerPoint and a PDF are already compressed.
					zip.file(deckFile, data, { compression: 'STORE' });
					deckBytes += data.byteLength;
					rest = { ...bare, deckFile };
				} catch {
					if (report) (report.refdocsUnreadable ??= []).push(r.name);
				}
			}
			if (r.dataUrl) {
				rows.push({ ...rest, dataUrl: r.dataUrl });
				continue;
			}
			const bytes = refDocBlob(r);
			if (!bytes) {
				rows.push(rest);
				continue;
			}
			try {
				rows.push({ ...rest, dataUrl: await blobToDataUrl(bytes) });
			} catch {
				if (report) (report.refdocsUnreadable ??= []).push(r.name);
			}
		}
		const json = JSON.stringify(rows, null, 2);
		zip.file('refdocs.json', json);
		// In UTF-8 bytes: the restore's first check reads the size the zip declares, which is UTF-8,
		// and a UTF-8 length is never shorter than the UTF-16 one its read budget counts.
		if (report) {
			report.refdocsBytes = utf8Length(json);
			report.refdocRows = refdocs.length;
			if (deckBytes) report.refdocDeckBytes = deckBytes;
		}
	}

	// Photos: `media/` holds the bytes and `media.json` indexes them (workspace-media.ts). A shelf that
	// cannot be read yields none, like a browser with no IndexedDB, and never aborts the backup.
	const media = await packMedia(zip).catch((err) => {
		warnStorage('packWorkspace', 'the photos could not be packed, so this backup holds none', err);
		if (report) report.mediaError = causeOf(err);
		return { rows: 0, bytes: 0, skipped: 0, unreadable: [] as string[] };
	});
	if (report) {
		report.mediaRows = media.rows;
		report.mediaBytes = media.bytes;
		report.mediaSkipped = media.skipped;
		if (media.unreadable.length) report.mediaUnreadable = media.unreadable;
	}

	const manifest: WorkspaceManifest = {
		format: WORKSPACE_FORMAT,
		exportedAt: new Date(now).toISOString(),
		counts: { decks: state.index.length, themes: themes.length, components: components.length, finishes: finishes.length, scenes: scenes.length, unreadableScenes: unreadableScenes.length, refdocs: refdocs.length, media: media.rows },
		...(scenesUnavailable ? { scenesUnavailable: true as const } : {}),
	};
	const manifestJson = JSON.stringify(manifest, null, 2);
	zip.file('manifest.json', manifestJson);
	if (report) report.stateBytes = (report.stateBytes ?? 0) + utf8Length(manifestJson);
	zip.file(
		'README.md',
		`# Feybon workspace backup\n\nExported ${manifest.exportedAt}. ${manifest.counts.decks} deck(s), ${manifest.counts.themes} palette(s), ${manifest.counts.components} layout(s), ${manifest.counts.finishes} finish(es), ${scenes.length} scene(s), ${refdocs.length} reference doc(s), ${media.rows} photo(s).\n\n- \`decks/*.md\` — your decks, readable anywhere.\n- \`media/\` + \`media.json\` — your Library photos (a deck names one as \`asset:<name>\`).\n- \`workspace.json\` + \`library.zip\` + \`refdocs.json\` + \`refdoc-decks/\` — the full workspace; restore via Studio → Settings → Storage and backup → Restore backup.\n${unreadableScenes.length ? `- \`library-unreadable-scenes.json\` — ${unreadableScenes.length} saved scene(s) this version could not read. They are kept here exactly as stored, and a restore puts them back untouched. Nothing was discarded.\n` : ''}${scenesUnavailable ? `\n**Scenes are not in this backup.** The scene shelf could not be read when this file was written, so this backup makes no claim about your saved scenes — it does not mean you have none. Take another backup once the Studio opens normally.\n` : ''}\nYour OpenRouter connection is deliberately NOT in this file — reconnect with one click after a restore.\n`,
	);
	return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

/** Where a backup keeps the files of decks saved in the Library as reference, one binary entry each. */
export const REFDOC_DECKS_DIR = 'refdoc-decks/';
const REFDOC_DECK_FILE = /^refdoc-decks\/d[1-9][0-9]{0,5}\.bin$/;
/** The most deck-file bytes a restore reads in total, the budget photos get (workspace-media.ts): at the 50 MB a
 *  Library keeps per deck, twenty full-size decks. A row whose file would pass it comes back as its text alone. */
export const MAX_REFDOC_DECKS_RESTORE_BYTES = 1024 * 1024 * 1024;

/**
 * The most `refdocs.json` may inflate to. It holds TEXT only: a reference doc's text, and a PDF's
 * bytes as base64 (the format older versions read). A deck's file is NOT here: it rides as a binary
 * entry under `refdoc-decks/` with its own budget (`MAX_REFDOC_DECKS_RESTORE_BYTES`), so a deck saved
 * in the Library adds only its capped text to this lane. A PDF is capped at 5 MB (`reference-doc.ts`)
 * but the Library holds any number, and a 5 MB PDF rides as a 6.7 MiB data URL. Measured (2026-09-25, Node, random-byte
 * PDFs): 8 of them make a 53 MiB file, 36 make 240 MiB and take about 6 s and 1.8 GB to read
 * and parse. 256 MiB keeps 38 maximum-size docs (far more typical ones) and is half of
 * Chrome's longest string (about 512 MiB), above which the export could not write the file at
 * all. A backup between the two still downloads, and the Workspace sheet warns that it will not
 * restore (`backupRestoreGaps`).
 */
export const MAX_REFDOCS_BYTES = 256 * 1024 * 1024;

/**
 * Read one side lane of a backup (`refdocs.json`, `library-unreadable-scenes.json`): its rows, or
 * nothing with the reason pushed to `skipped`. Never throws, so a lane that is oversized, not
 * JSON, not a list, or longer than `MAX_BACKUP_ROWS` cannot stop the rest of a restore.
 */
async function readLane(entry: object | null, max: number, what: string, parseJsonCapped: (text: string, message: string) => unknown, skipped: NonNullable<ImportRefusal>[]): Promise<unknown[]> {
	if (!entry) return [];
	const skip = (why: string) => {
		skipped.push({ name: what, why });
		return [];
	};
	const over = `over the ${Math.floor(max / 1_048_576)} MB a restore reads`;
	if (declaredInflatedBytes(entry) > max) return skip(over);
	let rows: unknown;
	try {
		rows = parseJsonCapped((await readBudget(over, max)(entry)) as string, 'more values than a Library holds');
	} catch (e) {
		return skip(e instanceof SyntaxError ? 'the file is not readable' : (e as Error).message);
	}
	if (!Array.isArray(rows)) return skip('the file is not readable');
	// Each row is an IndexedDB write, so under the value cap a 3 MB file could still ask for half
	// a million of them.
	if (rows.length > MAX_BACKUP_ROWS) return skip(`more than ${MAX_BACKUP_ROWS.toLocaleString('en-US')} rows`);
	return rows;
}

/**
 * A deck file a `refdocs.json` row names, read from its binary entry, or null (and `refuse(why)` when the row named one
 * that cannot come back). The row is untrusted: the path must be one `packWorkspace` writes, the entry must declare no
 * more than one deck may be, and the shared `budget` stops the lane's total. A row with no `deckFile` is a plain doc.
 */
async function readDeckEntry(zip: { file: (path: string) => object | null }, deckFile: unknown, total: { used: number; max: number }, refuse: (why: string) => void): Promise<Blob | null> {
	if (deckFile === undefined) return null;
	if (typeof deckFile !== 'string' || !REFDOC_DECK_FILE.test(deckFile)) {
		refuse('its path is not one Feybon writes');
		return null;
	}
	const entry = zip.file(deckFile);
	if (!entry) {
		refuse('the file is missing from the backup');
		return null;
	}
	if (declaredInflatedBytes(entry) > MAX_DECK_REF_BYTES) {
		refuse(`over the ${Math.floor(MAX_DECK_REF_BYTES / 1_048_576)} MB the Library keeps for one deck`);
		return null;
	}
	// Two budgets. This entry's own, so one that understates its size stops at one deck's cap, not at the restore's whole
	// deck budget; and the restore's total, charged with what this entry actually held.
	const perDeck = `over the ${Math.floor(MAX_DECK_REF_BYTES / 1_048_576)} MB the Library keeps for one deck`;
	const totalLimit = `over the ${Math.floor(total.max / 1_048_576)} MB of deck files a restore reads`;
	if (total.used >= total.max) {
		refuse(totalLimit);
		return null;
	}
	try {
		const read = readBytesBudget(perDeck, MAX_DECK_REF_BYTES);
		const bytes = await read(entry as Parameters<typeof read>[0]);
		if (!bytes) return null;
		total.used += bytes.byteLength;
		if (total.used > total.max) {
			refuse(totalLimit);
			return null;
		}
		return new Blob([bytes]);
	} catch (e) {
		const why = e instanceof Error ? e.message : String(e);
		// The budget's own refusal reads as it is; anything else (JSZip's "uncompressed data size mismatch") is a damaged entry.
		refuse(why === perDeck ? why : 'the file in the backup is damaged');
		return null;
	}
}

/** UTF-8 length of `s` without encoding it (a backup's refdocs can be hundreds of MB). */
function utf8Length(s: string): number {
	let n = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		if (c < 0x80) n += 1;
		else if (c < 0x800) n += 2;
		else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
			n += 4; // a surrogate pair is one 4-byte character
			i++;
		} else n += 3;
	}
	return n;
}

/**
 * Most rows `refdocs.json` or `library-unreadable-scenes.json` may hold. Each row is one
 * IndexedDB write, so the value cap alone still lets a 3 MB file ask for half a million of them.
 * Both lanes hold things a person adds by hand (a reference doc is a file you attached; an
 * unreadable scene is one a schema change stranded), so a real Library holds tens, not thousands.
 */
export const MAX_BACKUP_ROWS = 2_000;

/**
 * What a restore of this backup would not bring back, in words, or `[]`. A backup is still written
 * whatever this says, because a file you hold beats none (the owner's call, followups.d/2336 item
 * 17b), but it must not look like one that restores in full when it won't. Every limit
 * SIZE limit `restoreWorkspace` applies to what `packWorkspace` writes is checked here: the packed
 * and unpacked size and file count of the library, the size of the state and of the reference
 * docs, and the reference-doc row count. So no warning means no size limit will refuse the file.
 * The value cap is not checked: it counts JSON values, and nothing the Studio writes comes near it.
 */
export function backupRestoreGaps(report: PackReport): string[] {
	const mb = (n: number) => `${Math.ceil(n / 1_048_576)} MB`;
	const limit = (n: number) => `${Math.floor(n / 1_048_576)} MB`;
	const gaps: string[] = [];
	if ((report.libraryBytes ?? 0) > MAX_ZIP_BYTES || (report.libraryEntries ?? 0) > MAX_ZIP_ENTRIES || (report.libraryInflatedBytes ?? 0) > MAX_INFLATED_BYTES) {
		gaps.push(`your saved palettes, layouts and finishes (${mb(report.libraryBytes ?? 0)} packed, ${mb(report.libraryInflatedBytes ?? 0)} unpacked, ${report.libraryEntries ?? 0} files) are over what a restore reads (${limit(MAX_ZIP_BYTES)} packed, ${limit(MAX_INFLATED_BYTES)} unpacked, ${MAX_ZIP_ENTRIES.toLocaleString('en-US')} files), so this backup will not restore at all`);
	}
	if ((report.stateBytes ?? 0) > MAX_INFLATED_BYTES) gaps.push(`your decks, chats and settings (${mb(report.stateBytes ?? 0)}) are over the ${limit(MAX_INFLATED_BYTES)} a restore reads, so this backup will not restore at all`);
	if (report.refdocsBytes > MAX_REFDOCS_BYTES) gaps.push(`your reference docs (${mb(report.refdocsBytes)}) are over the ${limit(MAX_REFDOCS_BYTES)} a restore reads, so they will not come back from it`);
	else if ((report.refdocRows ?? 0) > MAX_BACKUP_ROWS) gaps.push(`you have more than ${MAX_BACKUP_ROWS.toLocaleString('en-US')} reference docs, more than a restore reads, so they will not come back from it`);
	if ((report.refdocDeckBytes ?? 0) > MAX_REFDOC_DECKS_RESTORE_BYTES) gaps.push(`the decks saved in your Library (${mb(report.refdocDeckBytes ?? 0)}) are over the ${limit(MAX_REFDOC_DECKS_RESTORE_BYTES)} a restore reads, so some will come back as reference text without "Open as deck"`);
	if (report.refdocsUnreadable?.length) gaps.push(`${report.refdocsUnreadable.length} saved file${report.refdocsUnreadable.length === 1 ? '' : 's'} (${report.refdocsUnreadable.slice(0, 3).join(', ')}) could not be read from this browser, so ${report.refdocsUnreadable.length === 1 ? 'it is' : 'they are'} not in this file`);
	if (report.mediaUnreadable?.length) gaps.push(`${report.mediaUnreadable.length} of your photos or videos (${report.mediaUnreadable.slice(0, 3).join(', ')}) could not be read from this browser, so ${report.mediaUnreadable.length === 1 ? 'it is' : 'they are'} not in this file`);
	if ((report.mediaSkipped ?? 0) > 0) gaps.push(`${report.mediaSkipped} of your photos are in a type a backup does not carry, so they are not in this file`);
	if ((report.mediaBytes ?? 0) > MAX_MEDIA_RESTORE_BYTES) gaps.push(`your photos (${mb(report.mediaBytes ?? 0)}) are over the ${limit(MAX_MEDIA_RESTORE_BYTES)} a restore reads, so some will not come back from it`);
	else if ((report.mediaRows ?? 0) > MAX_MEDIA_ROWS) gaps.push(`you have more than ${MAX_MEDIA_ROWS.toLocaleString('en-US')} photos, more than a restore reads, so they will not come back from it`);
	return gaps;
}

/**
 * Restore a workspace zip into the current browser. Merge-by-default (see
 * importStudioState: nothing local is ever overwritten; diverged decks come
 * back as "(restored)" copies; library assets upsert by name).
 */
/**
 * What is wrong with a parsed `workspace.json`, in words a person can act on, or null when its
 * shape is one `importStudioState` can walk. The file comes from outside (a backup can be
 * hand-edited, truncated by a tool, or someone else's), and `importStudioState` trusts the
 * shape: `"chats": null` used to surface as "Cannot read properties of null (reading
 * 'welcome')". Checked before anything is written, so a refusal leaves the workspace as it was.
 * The optional fields a pre-split backup lacks (`settings`, `instructions`,
 * `onDeviceInstructions`) may be absent, but not the wrong type.
 */
export function malformedWorkspaceState(state: unknown): string | null {
	const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
	const what = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'a list' : typeof v === 'object' ? 'an object' : `a ${typeof v}`);
	if (!isRecord(state)) return `it holds ${what(state)}, not a workspace.`;
	if (!Array.isArray(state.index)) return `"index" should be the list of decks, but it is ${state.index === undefined ? 'missing' : what(state.index)}.`;
	const bad = state.index.findIndex((e) => !isRecord(e) || typeof e.id !== 'string' || typeof e.title !== 'string');
	if (bad >= 0) return `deck ${bad + 1} in "index" has no id or title.`;
	const maps: [string, string, (v: unknown) => boolean][] = [
		['sources', 'deck sources', (v) => typeof v === 'string'],
		['checkpoints', 'checkpoint lists', Array.isArray],
		['chats', 'chat histories', Array.isArray],
	];
	for (const [key, noun, ok] of maps) {
		const v = state[key];
		if (!isRecord(v)) return `"${key}" should be an object of ${noun} by deck, but it is ${v === undefined ? 'missing' : what(v)}.`;
		const deck = Object.keys(v).find((id) => v[id] != null && !ok(v[id]));
		if (deck !== undefined) return `"${key}" has ${what(v[deck])} for deck "${deck}".`;
	}
	if (state.settings !== undefined && !isRecord(state.settings)) return `"settings" should be an object, but it is ${what(state.settings)}.`;
	for (const key of ['instructions', 'onDeviceInstructions']) {
		if (state[key] !== undefined && typeof state[key] !== 'string') return `"${key}" should be text, but it is ${what(state[key])}.`;
	}
	return null;
}

export async function restoreWorkspace(file: Blob, now: number): Promise<RestoreSummary> {
	const { default: JSZip } = await import('jszip');
	const zip = await JSZip.loadAsync(file);
	const manifestFile = zip.file('manifest.json');
	if (!manifestFile) throw new Error('Not a Feybon workspace backup — manifest.json missing.');
	const stateFile = zip.file('workspace.json');
	const libraryFile = zip.file('library.zip');
	const unreadableFile = zip.file('library-unreadable-scenes.json');
	const refdocsFile = zip.file('refdocs.json');

	// Size caps, BEFORE anything inflates or any state is imported (followups.d/2336 item 15).
	// A backup is a file from anyone, and a few-KB `workspace.json` can inflate to gigabytes.
	// The budgets differ by entry because what is legitimate differs by orders of magnitude: the
	// text the Studio store wrote gets the 64 MB package cap (it came out of localStorage, whose
	// quota is 5–10 MB); `library.zip` gets the asset-zip cap `unpackBundle` enforces anyway; the
	// reference docs get their own, larger number. Declared sizes refuse an honest bomb before a
	// byte inflates; the running budgets stop a liar at the cap (`zip-limits.ts`). Every parse
	// counts its values first (`parseJsonCapped`): the byte caps bound the inflate, not what
	// `JSON.parse` builds.
	//
	// Two kinds of entry, and they fail differently. The CORE (manifest, `workspace.json`,
	// `library.zip`) refuses the whole restore, before anything is written: without it there is
	// nothing coherent to restore. The two SIDE LANES (reference docs, unreadable scenes) are
	// skipped and named instead, and everything else restores: a backup is most needed when the
	// browser's copy is gone, and oversized reference docs must not cost you your decks.
	const { parseJsonCapped } = await jsonGuard();
	const tooLarge = (what: string) => `That workspace backup's ${what} is too large to restore.`;
	const declared = (e: unknown) => (e ? declaredInflatedBytes(e) : 0);
	if (declared(manifestFile) + declared(stateFile) > MAX_INFLATED_BYTES) throw new Error(tooLarge('workspace.json'));
	if (declared(libraryFile) > MAX_ZIP_BYTES) throw new Error(tooLarge('library'));
	const readText = readBudget(tooLarge('workspace.json'));

	const manifest = parseJsonCapped((await readText(manifestFile)) as string, tooLarge('manifest')) as WorkspaceManifest;
	if (manifest.format !== WORKSPACE_FORMAT) throw new Error(`Unsupported backup format: ${manifest.format}`);
	if (!stateFile) throw new Error('Backup is missing workspace.json.');
	const state = parseJsonCapped((await readText(stateFile)) as string, tooLarge('workspace.json')) as StudioExport;
	const malformed = malformedWorkspaceState(state);
	if (malformed) throw new Error(`That workspace backup's workspace.json can't be restored: ${malformed} Nothing was changed.`);

	// Parse the asset library BEFORE importing any state: `unpackBundle` refuses an
	// oversized archive (`zip-limits.ts`), and refusing it after the decks and settings
	// had already been replaced left a half-restored workspace. The side lanes are read here too,
	// so nothing about them is decided after the decks are in.
	const libraryBytes = await readBytesBudget(tooLarge('library'), MAX_ZIP_BYTES)(libraryFile);
	let parsed: ParsedBundle | null = null;
	if (libraryBytes) {
		try {
			parsed = await unpackBundle(new Blob([libraryBytes]));
		} catch (e) {
			// `unpackBundle` speaks of "that asset zip"; here it is the backup's library.
			throw new Error(/too large/i.test((e as Error).message) ? tooLarge('library') : `That workspace backup's library could not be read: ${(e as Error).message}`);
		}
	}
	const lanes: NonNullable<ImportRefusal>[] = [];
	const refdocRecords = await readLane(refdocsFile, MAX_REFDOCS_BYTES, 'Reference docs', parseJsonCapped, lanes);
	const unreadableRows = await readLane(unreadableFile, MAX_INFLATED_BYTES, 'Unreadable scenes', parseJsonCapped, lanes);

	// A backup is a file, and a file can come from someone else. The themes and components in
	// it meet the SAME gates as a Library `.zip` import (`import-gate.ts`), one item at a time:
	// a refused item is skipped and named in `refused`, and every other item still restores.
	// Per item, never a hard refusal of the whole file, because `import-gate.ts` measured the
	// gate's false positives and one of them in your OWN backup must not cost you the rest of
	// it; the skipped item is still in the file you hold. The verdicts are taken BEFORE any
	// state is imported, so a gate that throws (its core failed to load) aborts the restore
	// with nothing half-written, as an oversized library already does.
	const { refuseImportedComponent, refuseImportedTheme } = await import('./import-gate');
	const refused: NonNullable<ImportRefusal>[] = [...lanes, ...(parsed?.refused ?? [])];
	const themes: ParsedBundle['themes'] = [];
	const components: ParsedBundle['components'] = [];
	for (const t of parsed?.themes ?? []) {
		const no = await refuseImportedTheme(t.css, t.label || t.name);
		if (no) refused.push(no);
		else themes.push(t);
	}
	for (const c of parsed?.components ?? []) {
		const no = await refuseImportedComponent(c.css, c.name, c.skeleton);
		if (no) refused.push(no);
		else components.push(c);
	}

	// A backup made before shipped names were reserved can hold a saved `indaco`. The save
	// below stores it as `indaco-custom`, so the backed-up decks that said `palette: indaco`
	// are pointed at that name before they are restored — or they would quietly render the
	// shipped theme instead of the one they were made with.
	// Only the items that passed the gate: a refused `indaco` is not saved as `indaco-custom`,
	// so pointing a deck at that name would point it at nothing.
	if (parsed && state.sources) {
		const { backupRenames } = await import('./library/import-parsed');
		const renames = await backupRenames({ ...parsed, themes, components });
		if (renames.length) state.sources = Object.fromEntries(Object.entries(state.sources).map(([id, src]) => [id, applyImportRenames(src, renames)]));
	}

	// Restore merges checkpoints and chats only where this browser has none, so it must see the stored ones first.
	await hydrateCheckpoints();
	await hydrateAllChats();
	await decksReady(); // a restore merges into vault decks, so the shelf must hold them first (vault slice 3)
	// A vault deck's write lands after `saveSource` returns, so a refusal (a full disk) arrives later: hear it, and
	// name the deck in the summary like a refusal the write reported at once.
	const vaultRefused = new Set<string>();
	const stopHearing = onSourceWriteError(({ deckId }) => vaultRefused.add(deckId));
	// From here the decks are rewritten under the open editor: flush its newest edits, so the import compares against
	// them, then hold its writes until the reload (studio-store.ts `holdShellWrites`). Synchronous with the import, so no
	// save lands between them.
	holdShellWrites();
	const decks = importStudioState(state, now);
	const summary: RestoreSummary = { ...decks, themes: 0, components: 0, finishes: 0, scenes: 0, unreadableScenes: 0, refdocs: 0, media: 0, mediaRenamed: 0, refused: [...decks.refused, ...refused] };

	if (parsed) {
		for (const t of themes) {
			await saveStudioTheme({ name: t.name, label: t.label, essentials: t.essentials ?? {}, css: t.css, ...(t.overrides ? { overrides: t.overrides } : {}), ...(t.rampStrategy ? { rampStrategy: t.rampStrategy } : {}), ...(t.pkg ? { pkg: t.pkg } : {}) });
			summary.themes++;
		}
		for (const c of components) {
			// The library zip is package folders, so a component's full manifest survives a
			// backup round trip (a legacy backup carried no meta at all).
			await saveStudioComponent({ name: c.name, css: c.css, skeleton: c.skeleton, ...(c.manifest ? { meta: toMeta(c.manifest) } : {}), ...(c.pkg ? { pkg: c.pkg } : {}) });
			summary.components++;
		}
		// A finish needs no gate: `saveStudioFinish` discards the carried CSS and regenerates it
		// from the recipe, which `coerceRecipe` clamps (the same reasoning as import-parsed.ts).
		for (const f of parsed.finishes) {
			await saveStudioFinish({ name: f.name, label: f.label, css: f.css, recipe: f.recipe, ...(f.pkg ? { pkg: f.pkg } : {}) });
			summary.finishes++;
		}
		for (const s of parsed.scenes) {
			// unpackBundle already dropped any scene whose spec didn't re-validate, so every
			// scene here is renderable. saveStudioScene sanitizes the untrusted poster/art at
			// the store boundary — so restoring a hand-crafted backup can't persist raw markup.
			// A scene the store will not take is skipped and named, like a refused theme, rather
			// than aborting a restore whose decks are already in.
			try {
				await saveStudioScene({ name: s.name, label: s.label, description: s.description, spec: s.spec, poster: s.poster, art: s.art, ...(s.pkg ? { pkg: s.pkg } : {}) });
				summary.scenes++;
			} catch {
				summary.refused.push({ name: s.label || s.name, why: 'its motion plan is not valid' });
			}
		}
	}

	// Scenes this version could not read go back exactly as they came out. A restore that put back
	// only the readable ones would lose them on the round trip — the same defect as the export half,
	// just one step later.
	const rows = unreadableRows as { name?: unknown; record?: unknown }[];
	const shelf = rows.length ? await unreadableSceneShelf() : undefined;
	for (const row of rows) {
		// Count what was actually STORED. `putUnreadableScene` declines a row with no name or
		// no object, and incrementing regardless would report "N restored" having written
		// zero — the same "could not read" / "nothing there" conflation this whole change is
		// about, one file over.
		if (await putUnreadableScene(row?.record, shelf)) summary.unreadableScenes++;
		// Declined rows are named, not dropped in silence. The bytes stay in the file you hold.
		else {
			const rec = row?.record && typeof row.record === 'object' ? (row.record as { name?: unknown }) : null;
			const name = typeof rec?.name === 'string' ? rec.name : typeof row?.name === 'string' ? row.name : '(unnamed)';
			summary.refused.push({ name: `scene ${name.slice(0, 60)}`, why: rec ? 'a working scene of this name is already here, or its name is not one Feybon writes' : 'the row is not a scene record' });
		}
	}

	const deckBudget = { used: 0, max: MAX_REFDOC_DECKS_RESTORE_BYTES };
	for (const rec of refdocRecords as RefDocRecord[]) {
		// A row that is not a named record is junk, not a doc: skip it without a write.
		if (!rec || typeof rec !== 'object' || typeof rec.name !== 'string' || !rec.name) continue;
		// A backup is a file from anyone. A PDF row must be base64 and within what intake allows: text that does not
		// decode, or is over the cap, is skipped (and named), never stored for a request to send later.
		const pdf = rec.docKind === 'pdf';
		if (pdf && !(typeof rec.dataUrl === 'string' && rec.dataUrl.length <= Math.ceil((MAX_DOC_BYTES * 4) / 3) + 64 && canDecode(rec.dataUrl))) {
			summary.refused.push({ name: `reference doc ${rec.name.slice(0, 60)}`, why: 'its PDF is not readable base64 data, or is over the size a reference doc may be' });
			continue;
		}
		// A deck's file comes back only from a `refdoc-decks/` entry this backup holds, within one deck's cap and the
		// lane's running budget; otherwise the doc returns as its reference text alone, which is what it grounds a call
		// in either way, and the restore names what it left out.
		const deck = await readDeckEntry(zip, (rec as { deckFile?: unknown }).deckFile, deckBudget, (why) => summary.refused.push({ name: `deck file of ${rec.name.slice(0, 60)}`, why }));
		// saveRefDoc upserts by name — the same path Library import uses; it stores the PDF as binary.
		await saveRefDoc({ id: rec.id, name: rec.name, kind: pdf ? 'pdf' : 'text', text: rec.text, dataUrl: rec.dataUrl, bytes: rec.bytes }, rec.addedAt ?? now, { deck, sourceExact: (rec as { sourceExact?: unknown }).sourceExact === true });
		summary.refdocs++;
	}

	// Photos last. A deck-scoped one returns only for a deck the BACKUP holds, and follows a deck that came
	// back as a copy. Nothing already on this device is deleted or overwritten: a different photo under
	// the same name comes back under a new name, and the decks THIS restore wrote are rewritten to name it.
	// Never throws into the caller: the decks are already written, and a photo lane that failed must be named, not
	// turn a restore that worked into one that reports failure.
	const photos = await restoreMedia(zip, now, { // A deck this browser refused to store is not here: its photos would land on a deck of the same
		// id that is not it, or on none, in a restore that already ran out of room.
		backupDeckIds: new Set((state.index ?? []).map((e) => e.id).filter((id) => !summary.refusedIds.includes(id))), copies: summary.copies, refusedDeckIds: new Set(summary.refusedIds) }).catch((e: unknown) => ({
		restored: 0,
		shared: 0,
		refused: [{ name: 'photos', why: `could not be restored (${String((e as Error)?.message || 'unknown error').slice(0, 80)})` }],
		renames: [],
	}));
	summary.media = photos.restored;
	summary.mediaRenamed = photos.renames.length;
	summary.refused.push(...photos.refused);
	// One name map per deck, applied in ONE pass, so a rename is never renamed again. A shared photo is
	// named by any deck the restore wrote; a deck's own photo, by that deck only. `hasOwn`: the deck id is
	// text from the backup.
	for (const id of summary.written) {
		const map = new Map<string, string>();
		for (const r of photos.renames) {
			const owner = r.scope === LIBRARY_SCOPE ? null : Object.hasOwn(summary.copies, r.scope) ? summary.copies[r.scope] : r.scope;
			if (owner && id !== owner) continue;
			map.set(r.from, r.to);
		}
		if (!map.size) continue;
		const src = loadSource(id);
		if (src != null) {
			const next = renameAssetRefs(src, map);
			if (next !== src) saveSource(id, next);
		}
		// Its saved versions too: restoring one must not bring back a name that now means another photo.
		void mapCheckpointSources(id, (c) => renameAssetRefs(c, map));
	}
	// Checkpoint and chat writes are asynchronous (IndexedDB), and the caller reloads the page after a
	// restore: wait for them to land, or a large restore could be cut off by that reload.
	await checkpointsSettled();
	await deckVaultSettled();
	stopHearing();
	for (const id of vaultRefused) {
		const title = state.index?.find((e) => e.id === id)?.title ?? Object.entries(decks.copies ?? {}).find(([, c]) => c === id)?.[0] ?? id;
		summary.refused.push({ name: `deck ${String(title).slice(0, 60)}`, why: "this browser's storage would not take it" });
	}
	await chatsSettled();
	return summary;
}

/** Load what a backup, and a restore of decks, ask for along the way, so both work offline (studio-warm.ts). The package
 *  writer (`package-zip`) packs the Library, so without it a backup fails once anything is saved there. The video cleaner belongs here: a restore reads it after it has rewritten the decks, and drops a clip it cannot clean. The iOS
 *  save gives the file its name on an iPhone or iPad. */
export const warmBackup = () =>
	Promise.all([
		import('jszip'),
		import('./chat-engine'),
		import('./download-ios.js'),
		import('./import-gate'),
		import('./package-zip'),
		import('./video-scrub'),
		import('../../../../lib/packages/json-guard.js'),
		import('../../../../lib/packages/zip-read.js'),
	]);

/** Load what a restore adds when the backup holds Library items: the package reader and the checks each item meets. */
export const warmLibraryRestore = () =>
	Promise.all([
		import('./library/import-parsed'),
		import('./library/reserved-classes'),
		import('./library/gallery-gate'),
		import('@/playground/packages-core.generated.js'),
		import('@/playground/theme-core.generated.js'),
		import('@/playground/layout-core.generated.js'),
		import('../../../../lib/packages/plugin-css.mjs'),
		import('../../../../lib/core/code-syntax.mjs'),
	]);
