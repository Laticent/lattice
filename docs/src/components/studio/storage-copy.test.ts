// @vitest-environment node
// Where the decks are, in words true with Drive sync on and off (§9.1 of the local-first storage design).
import { beforeEach, describe, expect, it } from 'vitest';
import { backupNudgeLine, decksLiveLine, driveConnected, storedHereLine } from './storage-copy';

const m = new Map<string, string>();
(globalThis as { localStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'clear'> }).localStorage = {
	getItem: (k) => m.get(k) ?? null,
	setItem: (k, v) => void m.set(k, String(v)),
	removeItem: (k) => void m.delete(k),
	clear: () => m.clear(),
};
beforeEach(() => m.clear());

describe('storage copy', () => {
	it.each(['syncing', 'paused', 'offline', 'quota', 'folder-missing', 'update-required', 'mismatch', 'error', 'off'])('with Drive connected but sync %s: the words and the backup reminder are the ones without Drive', (phase) => {
		m.set('lattice:drive', 'on');
		m.set('lattice:drive-account', JSON.stringify({ v: 1 }));
		m.set('lattice:drive-sync-phase', phase);
		expect(driveConnected()).toBe(false);
		expect(backupNudgeLine(2)).toBe('2 decks live only in this browser.');
	});

	it('without Drive: the decks are in this browser only, and the nudge says so', () => {
		expect(driveConnected()).toBe(false);
		expect(decksLiveLine()).toMatch(/this browser, private to this device/);
		expect(backupNudgeLine(3)).toBe('3 decks live only in this browser.');
		expect(storedHereLine()).toMatch(/Nothing here reaches a server/);
	});

	it('with the flag on but no account connected: the same as without Drive', () => {
		m.set('lattice:drive', 'on');
		expect(driveConnected()).toBe(false);
		expect(backupNudgeLine(3)).not.toBeNull();
	});

	it('with Drive connected: no line claims the decks never leave the device', () => {
		m.set('lattice:drive', 'on');
		m.set('lattice:drive-account', JSON.stringify({ v: 1 }));
		m.set('lattice:drive-sync-phase', 'synced');
		expect(driveConnected()).toBe(true);
		expect(decksLiveLine()).toMatch(/your own Google Drive/);
		expect(backupNudgeLine(3)).toBeNull();
		const stored = storedHereLine();
		expect(stored).not.toMatch(/Nothing here reaches a server|local to this device/);
		expect(stored).toMatch(/deletes them on your other devices/);
	});
});
