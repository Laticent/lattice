// Where the person's files are, in words that stay true with Drive sync on and off (§9.1 of
// engineering/decisions/2026-11-22-local-first-drive-storage.md: "your files live on your devices and, if you connect
// it, in your own Google Drive. Lattice has no server that stores them"). Strings that promised nothing leaves the
// device read from here, so connecting Drive never leaves one of them false (HARD RULE #18).
//
// Read from localStorage only (the flag and the connected account, lib/drive-auth/account-store.ts), so no caller loads
// sync to say where decks are.

import { ACCOUNT_KEY, DRIVE_FLAG_KEY } from '@/lib/drive-auth/account-store';

/** What the tab that syncs last reported (drive-sync.ts writes it). */
export const SYNC_PHASE_KEY = 'lattice:drive-sync-phase';

/** True when this browser has Drive sync on, an account connected, and sync has reported `synced` with no stopped
 *  phase since (drive-sync.ts keeps `synced` through later cycles' `syncing`): then the decks also live in that Drive. Paused, offline, a full Drive, a missing folder or a newer format mean
 *  Drive may not hold them, so the words (and the backup reminder) fall back to "this browser" (the checker's finding 9). */
export function driveConnected(): boolean {
	try {
		const phase = localStorage.getItem(SYNC_PHASE_KEY);
		return localStorage.getItem(DRIVE_FLAG_KEY) === 'on' && !!localStorage.getItem(ACCOUNT_KEY) && phase === 'synced';
	} catch {
		return false;
	}
}

/** One sentence: where the decks are, and that a backup is still worth having. */
export function decksLiveLine(): string {
	return driveConnected()
		? 'Your decks live in this browser and in your own Google Drive. Lattice has no server that keeps them.'
		: 'Your decks live in this browser, private to this device. Lattice has no server that keeps them.';
}

/** The backup nudge: how many decks only this browser holds. With Drive connected, they are in Drive too. */
export function backupNudgeLine(edited: number): string | null {
	return driveConnected() ? null : `${edited} decks live only in this browser.`;
}

/** The "stored in this browser" panel's lead. */
export function storedHereLine(): string {
	return driveConnected()
		? "Everything the Studio has stored in this browser: clear one thing, or start over completely. Your decks and Library also sync to your own Google Drive: clearing decks here deletes them on your other devices too, and Drive keeps them in its trash for 30 days. Your preferences (language, placement handles, etc.) are never touched here."
		: "Everything the Studio has stored in this browser: clear one thing, or start over completely. Nothing here reaches a server; it's all local to this device. Your preferences (language, placement handles, etc.) are never touched here.";
}

/** "3:42 PM" today, "Dec 12, 3:42 PM" before today: when Drive last held every edit made in this browser. */
export function savedTime(at: number, now = Date.now(), locale?: string): string {
	const d = new Date(at);
	const today = new Date(now).toDateString() === d.toDateString();
	return new Intl.DateTimeFormat(locale, today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
}

/**
 * The recovery point line (S6c): when Drive last held every edit made in this browser. Paused or stopped, edits made since
 * stay here until sync resumes, and the line says so, so it never reads as if they had gone up. Null before the first.
 */
export function savedLine(at: number | null, phase: string, sync: string, now = Date.now(), locale?: string): string | null {
	if (at === null) return null;
	const words = `Saved to Drive at ${savedTime(at, now, locale)}`;
	const stopped = phase !== 'connected' || sync === 'paused' || sync === 'offline' || sync === 'quota' || sync === 'folder-missing' || sync === 'update-required' || sync === 'error' || sync === 'mismatch';
	return stopped ? `${words} · edits after that stay in this browser until sync resumes` : words;
}
