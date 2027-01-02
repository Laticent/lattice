// The one move of deck text from localStorage into the storage vault (design §8, slice 3), and its way back. As
// built: engineering/decisions/2026-11-28-vault-slice-3-as-built.md. The same shape as slice 2's photo move
// (media-vault-move.ts), and under the same lock, so the two moves and a backup delete never overlap.
//
// THE ORDER, and what each step leaves behind if the tab dies there:
//   1. THE BACKUP, refreshed once (storage desk D1). Slice 2 wrote ONE backup, `BACKUP_PATH`, before the photos
//      moved, and it holds the decks as they were then. Before the first deck moves, the same file is rewritten
//      with today's workspace: built, written to a temporary path, read back and checked, and only then copied
//      over `BACKUP_PATH`, which is read back and checked again. The device is never left with no backup or a
//      half-written one; a rewrite that fails keeps the old zip and STOPS the move. If the person deleted slice 2's
//      backup, no new one is written (they chose to have none). Once per device (`DECK_BACKUP_KEY`).
//   2. PER DECK: write its doc files and `Decks/<id>.md` (deck-vault.ts `moveIn`), read the text back, compare it
//      with the key's text, then, in one synchronous step, drop the key if nothing saved to it meanwhile (a save that
//      did land sends the deck round again with its new text, for `SAVED_DECK_TRIES` tries, and after
//      those when the typing pauses). A tab that dies before that leaves the key in place, and the key still wins
//      every read; the rerun brings the vault copy level and tries again.

import { normalizeSourceText } from '@/lib/normalize-source-text';
import { sha256 } from '@/lib/vault/path';
import { legacyDecks, legacyRaw, returnDeckToLocal, shelfEngine, takeDeckIntoVault, vaultDecks } from './deck-shelf-io';
import { causeOf } from './media-store';
import { studioVault, withMediaLock } from './media-vault';
import { BACKED_UP_KEY, BACKUP_PATH, forgiveAttemptOnLeave, MAX_DEAD_ATTEMPTS, settleMediaStorage } from './media-vault-move';
import { deckDirection, decksReady } from './studio-store';

const ATTEMPT_KEY = 'feybon-deck-move-attempt';
/** Set once this device has refreshed the backup for the deck move. */
export const DECK_BACKUP_KEY = 'feybon-deck-move-backed-up';
/** How many decks the last move-back could not put back (they stay readable in the vault). */
export const DECK_MOVE_BACK_LEFT_KEY = 'feybon-deck-move-back-left';
const BACKUP_TMP = `${BACKUP_PATH}.tmp`;
/** How many times one move tries a deck whose key a save changed while its copy was written (see the per-deck loop). */
const SAVED_DECK_TRIES = 3;
/** How long such a deck must go without a save before the next round of the move (`settleStorage`). */
const SAVE_PAUSE_MS = 2000;

const ls = {
	get: (k: string) => {
		try {
			return localStorage.getItem(k);
		} catch {
			return null;
		}
	},
	set: (k: string, v: string | null) => {
		try {
			if (v === null) localStorage.removeItem(k);
			else localStorage.setItem(k, v);
		} catch {
			/* no localStorage: no guard and no once-mark */
		}
	},
};

export type DeckMoveReport = {
	stopped?: 'no-vault' | 'backup-failed' | 'gave-up' | 'threw';
	/** 'rewritten': the backup now holds today's decks. 'kept': it was already refreshed, or the person deleted it. */
	backup: 'rewritten' | 'kept' | 'none';
	moved: number;
	/** Decks whose copy did not read back the same, or that were saved to during the move; tried again next start. */
	failed: number;
	/** Why each failed deck stayed in its key, one line each (`<id>: <cause>`), so a failure names its path (#33). */
	reasons?: string[];
	/** Of those, the decks a save landed in at every try: they move once the typing pauses (`settleStorage`). */
	typedIn?: string[];
	/** Why the backup step stopped the move (`stopped: 'backup-failed'`), or what it threw (`stopped: 'threw'`): one line. */
	cause?: string;
};

export type DeckMoveDeps = {
	/** Builds the backup zip. Default: `packWorkspace`, the Download backup (it reads photos from the vault). */
	pack?: (now: number) => Promise<Blob>;
	now?: number;
};

async function bytesAt(vault: { read(p: string): Promise<Blob> }, path: string): Promise<Uint8Array> {
	return new Uint8Array(await (await vault.read(path)).arrayBuffer());
}

/** Rewrite `BACKUP_PATH` with today's workspace: temp, read back, check, copy over, read back, check. Null when it is
 *  done; otherwise why it failed, as one line. */
async function refreshBackup(vault: NonNullable<Awaited<ReturnType<typeof studioVault>>>, deps: DeckMoveDeps): Promise<string | null> {
	const pack = deps.pack ?? (async (now: number) => (await import('./workspace-backup')).packWorkspace(now));
	try {
		const bytes = new Uint8Array(await (await pack(deps.now ?? Date.now())).arrayBuffer());
		const want = await sha256(bytes);
		const check = async (path: string) => {
			const got = await bytesAt(vault, path);
			if (got.byteLength !== bytes.byteLength || (await sha256(got)) !== want) throw new Error('the vault stored a different backup');
		};
		await vault.write(BACKUP_TMP, new Blob([bytes]));
		await check(BACKUP_TMP);
		await vault.write(BACKUP_PATH, new Blob([bytes]));
		await check(BACKUP_PATH);
		await vault.remove(BACKUP_TMP, { trash: false }).catch(() => {});
		return null;
	} catch (err) {
		// The old zip is untouched: a vault write replaces a file only once its new bytes are stored.
		await vault.remove(BACKUP_TMP, { trash: false }).catch(() => {});
		return causeOf(err);
	}
}

/** A move that left any deck in its key says why, once: every such exit is otherwise silent until the next start, so
 *  a failure (an e2e run under load, a person's console) names its path (#33, deck-vault.spec.ts "pre-slice-3"). */
function warnIfShort(r: DeckMoveReport): DeckMoveReport {
	const why = r.reasons?.length ? `: ${r.reasons.slice(0, 3).join('; ')}${r.reasons.length > 3 ? `; and ${r.reasons.length - 3} more` : ''}` : '';
	if (r.stopped || r.failed) console.warn(`feybon: the deck move left decks in localStorage (${r.stopped ? `stopped: ${r.stopped}${r.cause ? `: ${r.cause}` : ''}` : `${r.failed} failed, ${r.moved} moved${why}`}); it tries again ${r.typedIn ? `when the typing pauses${r.failed > r.typedIn.length ? ', the rest next start' : ''}` : 'next start'}`);
	return r;
}
/** Count a deck that stayed in its key, with why. */
function fail(report: DeckMoveReport, id: string, cause: string): void {
	report.failed++;
	(report.reasons ??= []).push(`${id}: ${cause}`);
}

export function moveDecksIntoVault(deps: DeckMoveDeps = {}): Promise<DeckMoveReport> {
	return withMediaLock<DeckMoveReport>('exclusive', async () => {
		const report: DeckMoveReport = { backup: 'none', moved: 0, failed: 0 };
		const vault = await studioVault();
		if (!vault) return { ...report, stopped: 'no-vault' };
		await decksReady();
		const pending = legacyDecks();
		if (!pending.length) return report;
		const dead = Number(ls.get(ATTEMPT_KEY)) || 0;
		if (dead >= MAX_DEAD_ATTEMPTS) return { ...report, stopped: 'gave-up' };
		// A reload or a closed tab while the backup packs is not a death: only a crash keeps the attempt counted.
		const stopForgiving = forgiveAttemptOnLeave(ATTEMPT_KEY, dead);
		ls.set(ATTEMPT_KEY, String(dead + 1));
		try {
			if (ls.get(DECK_BACKUP_KEY) !== '1') {
				// A listing that fails says nothing about the backup: stop, rather than read it as "the person deleted it" and
				// never write one (the checker's C5).
				let listFailure = 'the backup folder could not be listed';
				const listed = await vault.list('.feybon/backups').catch((err) => {
					listFailure = `the backup folder could not be listed: ${causeOf(err)}`;
					return null;
				});
				if (!listed) return { ...report, stopped: 'backup-failed', cause: listFailure };
				const have = listed.some((e) => e.path === BACKUP_PATH);
				const deletedByPerson = !have && ls.get(BACKED_UP_KEY) === '1';
				if (!deletedByPerson) {
					const failure = await refreshBackup(vault, deps);
					if (failure !== null) {
						// The attempt stays counted, so a refresh that keeps failing (no memory to pack, say) stops after
						// MAX_DEAD_ATTEMPTS instead of packing the whole workspace on every start (C5).
						return { ...report, stopped: 'backup-failed', cause: `the backup could not be rewritten: ${failure}` };
					}
					report.backup = 'rewritten';
					ls.set(BACKED_UP_KEY, '1');
				} else report.backup = 'kept';
				ls.set(DECK_BACKUP_KEY, '1');
			} else report.backup = 'kept';
			const dv = await shelfEngine();
			if (!dv) return { ...report, stopped: 'no-vault' };
			for (const first of legacyDecks()) {
				const { id } = first;
				let raw: string | null = first.raw;
				// A save that lands while the deck's copy is written changes its key, so the swap is refused. The deck goes
				// round again with the key's new text, a few times, so a deck typed into during the boot (a new deck in its
				// first seconds) reaches the vault in this session rather than at the next start.
				for (let tries = 1; raw !== null; tries++) {
					let text: string;
					try {
						const parsed = JSON.parse(raw);
						if (typeof parsed !== 'string') throw new Error('not a deck');
						text = normalizeSourceText(parsed);
					} catch {
						fail(report, id, 'its key does not hold a deck'); // a corrupt key stays where it is; the Studio reads it as it always has
						break;
					}
					try {
						const back = await dv.moveIn(id, text);
						if (back !== text) fail(report, id, back === null ? 'the vault read back nothing' : 'the vault read back different text');
						else if (takeDeckIntoVault(id, raw, text)) report.moved++;
						else if (tries < SAVED_DECK_TRIES) {
							raw = legacyRaw(id); // null: the deck left the list meanwhile (a delete), and the move leaves it alone
							continue;
						} else {
							fail(report, id, 'its key changed during the move (a save landed)');
							(report.typedIn ??= []).push(id);
						}
					} catch (err) {
						fail(report, id, `the vault write failed: ${causeOf(err)}`);
					}
					break;
				}
			}
			ls.set(ATTEMPT_KEY, null);
			return report;
		} finally {
			stopForgiving();
		}
	})
		.catch((err: unknown): DeckMoveReport => {
			// A throw outside the per-deck step (opening the vault, reading the shelf, the lock) used to vanish: the boot
			// call swallows it (`settleStorage().catch`), so the page said nothing at all (the checker on #33's PR).
			const cause = causeOf(err);
			return { backup: 'none', moved: 0, failed: 0, stopped: 'threw', cause };
		})
		.then(warnIfShort);
}

export type DeckMoveBackReport = { movedBack: number; left: number };

/** The way back (`DECK_DIRECTION = 'local'`): each vault deck into its key, read back, then its vault files go. */
export function moveDecksOutOfVault(): Promise<DeckMoveBackReport> {
	return withMediaLock('exclusive', async () => {
		const report: DeckMoveBackReport = { movedBack: 0, left: 0 };
		const vault = await studioVault();
		if (!vault) return report;
		await decksReady();
		const dv = await shelfEngine();
		if (!dv) return report;
		for (const { id, text: shelfText } of vaultDecks()) {
			try {
				const text = (await dv.fullText(id)) ?? shelfText;
				// The key is written and read back before a vault file goes, so a tab that dies in between leaves the
				// deck in both places, and the key wins.
				if (text === null || !returnDeckToLocal(id, text)) {
					report.left++;
					continue;
				}
				// The deck lives in localStorage again: the vault's copy is erased, not Trashed.
				await dv.remove(id, { trash: false });
				report.movedBack++;
			} catch {
				report.left++;
			}
		}
		ls.set(DECK_MOVE_BACK_LEFT_KEY, String(report.left));
		if (report.left) console.warn(`feybon: ${report.left} deck(s) could not move back out of the storage vault; they still read from it`);
		return report;
	});
}

/** At boot, off the paint path: the move, or the move-back on the way-back release. */
export function settleDeckStorage(): Promise<DeckMoveReport | DeckMoveBackReport> {
	return deckDirection() === 'local' ? moveDecksOutOfVault() : moveDecksIntoVault();
}

/** The Studio's one boot call: photos first (slice 2), then decks, then narration audio (slice 2b, last because it is
 *  regenerable), each under the same lock. A move that fails never stops the ones after it. Here rather than in
 *  StudioShell, so the chain stays out of the Studio's eager bundle. */
export async function settleStorage(pause = () => new Promise<void>((done) => setTimeout(done, SAVE_PAUSE_MS))): Promise<void> {
	await settleMediaStorage().catch(() => {});
	let typedIn: string[] | undefined;
	try {
		const r = await settleDeckStorage();
		typedIn = 'typedIn' in r ? r.typedIn : undefined;
	} finally {
		await import('./narration-vault-move').then((m) => m.settleNarrationStorage()).catch(() => {});
	}
	// A deck typed in all through its move: again when it has gone SAVE_PAUSE_MS without a save, outside the lock meanwhile.
	// Left for the next start, it stayed apart from the other tabs and from sync for this whole visit.
	while (typedIn) {
		const before = typedIn.map(legacyRaw);
		await pause();
		if (typedIn.every((id, i) => legacyRaw(id) === before[i])) typedIn = (await moveDecksIntoVault()).typedIn;
	}
}
