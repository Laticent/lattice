// A Studio workspace as one value, and back: what a backup packs (`exportStudioState`) and what a restore merges
// (`importStudioState`). The store's own functions do every read and write. Apart from studio-store.ts so it loads with
// workspace-backup.ts, only when a backup is made or restored.
import { normalizeSourceText } from '@/lib/normalize-source-text';
import { type Checkpoint, replaceCheckpoints, SNAP_CAP } from './checkpoint-store';
import { type ChatMessage, type IndexEntry, loadChat, loadCheckpoints, loadInstructions, loadOnDeviceInstructions, loadSettings, loadSource, type StudioSettings, saveChat, saveInstructions, saveOnDeviceInstructions, saveSettings, saveSource, shelfInternals } from './studio-store';

const { loadIndex, saveIndex } = shelfInternals;

export type StudioExport = {
	index: IndexEntry[];
	/** EDITED sources only, by deck id — built-ins that were never touched
	 *  restore from their canonical source, so a backup can't pin stale copies. */
	sources: Record<string, string>;
	checkpoints: Record<string, Checkpoint[]>;
	chats: Record<string, ChatMessage[]>;
	settings: StudioSettings;
	/** CLOUD standing instructions — unlimited. */
	instructions: string;
	/** ON-DEVICE standing instructions — separate from the cloud field, capped at
	 *  ON_DEVICE_INSTRUCTIONS_MAX (see below). */
	onDeviceInstructions: string;
};

/** Snapshot everything user-authored in the Studio's localStorage. */
export function exportStudioState(): StudioExport {
	const index = loadIndex();
	const sources: Record<string, string> = {};
	const checkpoints: Record<string, Checkpoint[]> = {};
	const chats: Record<string, ChatMessage[]> = {};
	for (const e of index) {
		const src = loadSource(e.id);
		if (src != null) sources[e.id] = src;
		const cps = loadCheckpoints(e.id);
		if (cps.length) checkpoints[e.id] = cps;
		const chat = loadChat(e.id);
		if (chat.length) chats[e.id] = chat;
	}
	return { index, sources, checkpoints, chats, settings: loadSettings(), instructions: loadInstructions(), onDeviceInstructions: loadOnDeviceInstructions() };
}

export type ImportSummary = {
	added: number;
	restoredCopies: number;
	skipped: number;
	/** Every deck id this import WROTE (added as-is, restored in place, or a new copy). A deck it
	 *  skipped because the same source was already here is not in it. */
	written: string[];
	/** Backup deck id → the new id its copy was stored under, for a deck that diverged. */
	copies: Record<string, string>;
	/** Decks this browser refused to store (a full quota, most often): not restored, not counted
	 *  above, each named with the reason, the shape the restore report lists. */
	refused: { name: string; why: string }[];
	/** The backup deck ids behind `refused`, so the photo lane skips their deck-scoped photos. */
	refusedIds: string[];
};

/** A backup's versions, capped, without their stored slide counts: a backup is outside input, and a
 *  count it carries is not checked against the text, so the row counts from the text instead. */
// `pinned` is not taken from a file either: a backup that pinned every version would grow the history without end.
const fromBackup = (list: Checkpoint[]): Checkpoint[] => list.slice(0, SNAP_CAP).map(({ slides: _untrusted, pinned: _pin, ...c }) => c);

/**
 * Merge a backup into the current workspace (never destructive):
 *   · a deck id we don't have → added as-is (source, checkpoints, chat ride along);
 *   · a deck id we DO have with the same source (or none) → skipped, but its
 *     checkpoints/chat fill in wherever ours are empty;
 *   · a deck id we have with a DIFFERENT source → imported as a NEW deck titled
 *     "<title> (restored)" so nothing on this device is overwritten.
 * Settings + instructions are restored from the backup (they're the user's own
 * values either way). `ts` is passed in so the store stays free of Date.now.
 */
export function importStudioState(data: StudioExport, ts: number): ImportSummary {
	const summary: ImportSummary = { added: 0, restoredCopies: 0, skipped: 0, written: [], copies: {}, refused: [], refusedIds: [] };
	// A deck whose source this browser will not store is not restored: no index row (it would list
	// an empty deck), no history, and it is named rather than counted as added.
	const refuse = (entry: IndexEntry) => {
		summary.refused.push({ name: `deck ${entry.title.slice(0, 60)}`, why: "this browser's storage would not take it" });
		summary.refusedIds.push(entry.id);
	};
	const index = loadIndex();
	const have = new Map(index.map((e) => [e.id, e]));
	let n = 0;
	for (const entry of data.index) {
		// LINE ENDINGS: a backup is EXTERNAL INPUT — a `.json` that traveled through another
		// machine, possibly a Windows editor — so it crosses the same boundary an imported `.md`
		// does and normalizes here, at the ingest, rather than in `saveSource` (whose byte-faithful
		// contract for editor writes must stay untouched).
		const incomingSrc = normalizeSourceText(data.sources[entry.id]);
		const existing = have.get(entry.id);
		if (!existing) {
			// TRUST IS NOT RESTORABLE, for the reason `crashReports` is not (below): a backup can
			// be someone else's file, and "load this deck's web images" is a choice the reader
			// makes on this device. The deck arrives with its images blocked.
			const { webOrigins: _untrusted, ...incoming } = entry;
			if (incomingSrc != null && !saveSource(entry.id, incomingSrc)) {
				refuse(entry);
				continue;
			}
			index.push(incoming);
			if (data.checkpoints[entry.id]?.length) void replaceCheckpoints(entry.id, fromBackup(data.checkpoints[entry.id]));
			if (data.chats[entry.id]?.length) saveChat(entry.id, data.chats[entry.id]);
			summary.added++;
			summary.written.push(entry.id);
			continue;
		}
		const currentSrc = loadSource(entry.id);
		// COMPARE LIKE WITH LIKE, OR THIS FORKS THE DECK. `incomingSrc` is normalized above and
		// `currentSrc` is whatever is in localStorage — which for a deck stored before these
		// boundaries landed is CRLF, since no ingest re-crosses persisted source. A raw `===` is
		// therefore ASYMMETRIC, and it does not merely fail to fix the old fork: it MOVES it.
		// A first cut normalized only the incoming side, which fixed local-LF-vs-backup-CRLF and
		// newly BROKE local-CRLF-vs-backup-CRLF — identical content, restored as a duplicate
		// "(restored)" deck. Normalize both sides for the identity test; the STORED bytes are
		// still whatever each side already had, so nothing is rewritten under the user.
		if (incomingSrc == null || incomingSrc === normalizeSourceText(currentSrc)) {
			// Same deck — take the backup's history wherever ours is missing.
			if (data.checkpoints[entry.id]?.length && !loadCheckpoints(entry.id).length) void replaceCheckpoints(entry.id, fromBackup(data.checkpoints[entry.id]));
			if (data.chats[entry.id]?.length && !loadChat(entry.id).length) saveChat(entry.id, data.chats[entry.id]);
			summary.skipped++;
			continue;
		}
		if (currentSrc == null) {
			// The id exists (a built-in seeded into every fresh index) but carries no
			// local edits — there is nothing to protect, so the backup's source
			// restores IN PLACE. This is the whole-point case: a fresh browser after
			// storage loss, where every built-in id is present but untouched.
			if (!saveSource(entry.id, incomingSrc)) {
				refuse(entry);
				continue;
			}
			if (data.checkpoints[entry.id]?.length && !loadCheckpoints(entry.id).length) void replaceCheckpoints(entry.id, fromBackup(data.checkpoints[entry.id]));
			if (data.chats[entry.id]?.length && !loadChat(entry.id).length) saveChat(entry.id, data.chats[entry.id]);
			summary.added++;
			summary.written.push(entry.id);
			continue;
		}
		// Truly diverged (both sides carry edits) — restore beside, never over. The source is
		// stored as it arrived apart from the LF normalization at ingest above: restore fidelity
		// is the whole point of this path, and
		// the `(restored)` marker is a display tag on the index row instead (see
		// IndexEntry.restored). Writing the marker into the copy's heading — which this
		// briefly did — corrupted the very content the user asked us to restore: it
		// stripped inline markdown, truncated mid-word against a DISPLAY cap, could split
		// a surrogate pair, and on a deck whose cover is heading-less by design
		// (big-number) it rewrote a body slide's H2 instead of the cover.
		const newId = `deck-${ts.toString(36)}-r${(n++).toString(36)}`;
		if (!saveSource(newId, incomingSrc)) {
			refuse(entry);
			continue;
		}
		index.push({ id: newId, title: `${entry.title} (restored)`, builtin: false, restored: true });
		if (data.checkpoints[entry.id]?.length) void replaceCheckpoints(newId, fromBackup(data.checkpoints[entry.id]));
		if (data.chats[entry.id]?.length) saveChat(newId, data.chats[entry.id]);
		summary.restoredCopies++;
		summary.written.push(newId);
		summary.copies[entry.id] = newId;
	}
	saveIndex(index);
	// CONSENT IS NOT RESTORABLE. Every other field in `settings` is a preference
	// about how the Studio behaves, and restoring it is the point of a backup.
	// `crashReports` is not that: it is permission for a background process to
	// start writing a diary of this session — including whatever a third-party
	// library passes to `console.error` — to THIS device. A `.json` a person was
	// handed must not be able to switch that on for them, and this function
	// already treats a backup as attacker-adjacent input (see `asPosture` and the
	// line-ending normalization above). Dropping the key leaves the local answer
	// standing, because `saveSettings` merges over `loadSettings()`.
	const importedSettings: Partial<StudioSettings> = { ...data.settings };
	delete importedSettings.crashReports;
	// The model that looks at the person's photos is a consent too: it decides which provider receives them. Like the chat's model
	// (never in a backup), it is not restorable from a file; the local choice stands. The look dial is only a cost knob and does restore.
	delete importedSettings.imageModel;
	saveSettings(importedSettings);
	saveInstructions(data.instructions);
	saveOnDeviceInstructions(data.onDeviceInstructions ?? ''); // absent in a pre-split backup — restores empty, never throws
	return summary;
}
