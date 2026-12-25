// The Studio's half of the one-time move to the Feybon names (#4223, question 7; the owner's round-3 answers).
//
// The inline move (src/lib/storage-move.js) renames every store before the app runs. What it cannot do is change a
// file's CONTENT, because the vault names files by their hash and keeps each deck's history. Three things inside the
// owner's files still carry the old names, and this module fixes each through the app's own write paths:
//
//   1. THE DECKS. A deck's version line moved from the `lfm:` key to `ffm:` (storage-move.js `fixVersionKey`: the
//      default value's line is deleted, any other renamed). Each vault deck is fixed as an outside change through the
//      deck engine (deck-shelf-io `fixVaultDeck`), so its history stays whole, an open editor takes it as one undo
//      step, and Drive gets it as an ordinary synced edit. At every start, after the deck move, so a deck pulled from
//      Drive later is fixed too. The head move already fixed decks kept in localStorage.
//   2. THE LIBRARY'S DECK FILES. A project file kept in the Library (library-deck-ref.ts) carries the old format tag
//      and extension, which the reader refuses. Each is rewritten: its manifest tag, its deck's version line and its
//      name. On every Library open, beside `migrateLegacyRefDocs`, so a restored backup's files are caught too.
//   3. THE BACKUP the vault keeps for the undo path (`BACKUP_PATH`): its manifest's format tag, which a restore checks.
//
// S8 deletes this file, its two call sites and its test with the rest of the move.

import { fixVersionKey as fixWith, NEW_NAME, OLD_NAME, RENAME_PASS_KEY } from '@/lib/storage-move.js';
import deckSettings from '../../../../lib/core/deck-settings.js';

/** The deck version key the engine reads now: `ffm` once it does, else null (the fix then changes nothing, so the move
 *  never writes a key nothing reads). The plugin reads the same table for the head move (plugins/storage-move.mjs). */
export const VERSION_KEY: string | null = deckSettings.isDeckSettingKey('ffm') ? 'ffm' : null;
/** One fix for every copy of a deck: the head move applies it to decks in localStorage, this module to the rest. */
export const fixVersionKey = (text: string, key: string | null = VERSION_KEY): string => fixWith(text, key);


/**
 * A project file under the old format tag, rewritten under the new one (its manifest, and its deck's version line);
 * null for any other file. The bytes are a file the deck reader already accepted when the Library kept it.
 */
export async function convertProjectFile(file: Blob): Promise<Blob | null> {
	const { default: JSZip } = await import('jszip');
	let zip: InstanceType<typeof JSZip>;
	try {
		zip = await JSZip.loadAsync(await file.arrayBuffer());
	} catch {
		return null;
	}
	const entry = zip.file('manifest.json');
	if (!entry) return null;
	let manifest: Record<string, unknown>;
	try {
		manifest = JSON.parse(await entry.async('string'));
	} catch {
		return null;
	}
	if (manifest?.format !== OLD_NAME) return null;
	manifest.format = NEW_NAME;
	if (manifest.engine === OLD_NAME) manifest.engine = NEW_NAME;
	// As lib/core/reopenable.js writes it.
	zip.file('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
	const deck = zip.file('deck.md');
	if (deck) {
		const text = await deck.async('string');
		const fixed = fixVersionKey(text);
		if (fixed !== text) zip.file('deck.md', fixed);
	}
	return new Blob([(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })) as Uint8Array<ArrayBuffer>], { type: file.type || 'application/zip' });
}

/** The name a converted project file takes: the old extension becomes the new one. */
export const convertedName = (name: string): string => name.replace(new RegExp(`\\.${OLD_NAME}$`, 'i'), `.${NEW_NAME}`);

const isMarkdown = (name: string) => /\.(md|markdown)$/i.test(name);

/** A Markdown deck file with its version line fixed; null when it needs nothing, or is not plain UTF-8 text. */
async function convertMarkdownFile(file: Blob): Promise<Blob | null> {
	const raw = new Uint8Array(await file.arrayBuffer());
	let text: string;
	try {
		text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
	} catch {
		return null;
	}
	const fixed = fixVersionKey(text);
	return fixed === text ? null : new Blob([fixed], { type: file.type || 'text/markdown' });
}

/**
 * Convert what the Library keeps from before the rename: each old-format project file (format tag, deck version line,
 * extension), and each Markdown deck's version line, in its kept file or in its text when that text is the file
 * (`sourceExact`). Idempotent; resolves how many records changed.
 */
export async function convertLibraryDecks(): Promise<number> {
	const { listRefDocs, swapRefDoc } = await import('./reference-doc-store');
	let n = 0;
	for (const rec of await listRefDocs()) {
		// The kept file (`listRefDocs` hands a stored ArrayBuffer back as a Blob too), never one rebuilt from the text.
		const file = rec.deck ?? null;
		let patch: { deck?: Blob; name?: string; text?: string } | null = null;
		if (file && isMarkdown(rec.name)) {
			const deck = await convertMarkdownFile(file).catch(() => null);
			if (deck) patch = { deck };
		} else if (file) {
			const deck = await convertProjectFile(file).catch(() => null);
			if (deck) patch = { deck, name: convertedName(rec.name) };
		} else if (rec.sourceExact && typeof rec.text === 'string' && isMarkdown(rec.name)) {
			const text = fixVersionKey(rec.text);
			if (text !== rec.text) patch = { text };
		}
		if (patch && (await swapRefDoc(rec, patch).catch(() => false))) n++;
	}
	return n;
}

/** The vault's undo backup under the old format tag, re-tagged; true when it changed. */
export async function retagBackup(): Promise<boolean> {
	const [{ studioVault }, { BACKUP_PATH }, { WORKSPACE_FORMAT }, { default: JSZip }] = await Promise.all([import('./media-vault'), import('./media-vault-move'), import('./workspace-backup'), import('jszip')]);
	const vault = await studioVault();
	if (!vault) return false;
	const listed = await vault.list(BACKUP_PATH.slice(0, BACKUP_PATH.lastIndexOf('/')));
	if (!listed.some((e) => e.path === BACKUP_PATH)) return false;
	const zip = await JSZip.loadAsync(await (await vault.read(BACKUP_PATH)).arrayBuffer());
	const entry = zip.file('manifest.json');
	if (!entry) return false;
	const manifest = JSON.parse(await entry.async('string')) as Record<string, unknown>;
	if (manifest.format !== WORKSPACE_FORMAT.replace(NEW_NAME, OLD_NAME)) return false;
	manifest.format = WORKSPACE_FORMAT;
	zip.file('manifest.json', JSON.stringify(manifest, null, 2));
	await vault.write(BACKUP_PATH, await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }));
	return true;
}

/**
 * Fix every vault deck's version line (decks in localStorage were fixed by the head move, before any app code ran:
 * their editor saves whole texts, with no merge, so a later fix would be overwritten). Only decks whose text still has
 * the old key are queued, so a start with nothing to fix costs one string scan per deck. A deck with an unsaved edit is
 * left for the next start.
 */
async function fixDecks(): Promise<void> {
	const store = await import('./studio-store');
	await store.decksReady();
	if (store.deckDirection() !== 'vault') return;
	const io = await import('./deck-shelf-io');
	for (const { id, text } of io.vaultDecks()) if (text != null && fixVersionKey(text) !== text) await io.fixVaultDeck(id, fixVersionKey);
}

/**
 * Called from deck-vault-move `settleStorage`, after the deck move. The deck pass runs at EVERY start, not once: a deck
 * this device pulls from Drive after its first start (a new phone joining the owner's Drive) arrives with the old key,
 * and is fixed at the next start here, whichever device wrote it. The backup re-tag runs once (`RENAME_PASS_KEY`).
 */
export async function settleRenameMove(): Promise<void> {
	await fixDecks();
	try {
		if (localStorage.getItem(RENAME_PASS_KEY) === '1') return;
	} catch {
		return;
	}
	await retagBackup();
	try {
		localStorage.setItem(RENAME_PASS_KEY, '1');
	} catch {
		/* the re-tag runs again next start; it is idempotent */
	}
}
