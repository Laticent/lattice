// @vitest-environment jsdom
/**
 * The Live name's default (ruling 14 of engineering/decisions/2026-11-22-local-first-drive-storage.md): a name
 * the person typed wins, even an empty one; with none, the connected Google account's name fills the field;
 * with the Drive flag off, the account is never read.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { ACCOUNT_KEY, accountName, DRIVE_FLAG_KEY } from '@/lib/drive-auth/account-store';
import { DRIVE_KEYS, driveAccountName, saveName, storedLiveName } from './live-store';

const account = (name: string) => JSON.stringify({ v: 1, name, photo: null, permissionId: 'p1', connectedAt: 1 });

afterEach(() => localStorage.clear());

describe('the Live name default', () => {
	it('is empty with nothing kept', () => {
		expect(storedLiveName()).toBe('');
	});

	it('is the account name when the person never typed one', () => {
		localStorage.setItem(DRIVE_FLAG_KEY, 'on');
		localStorage.setItem(ACCOUNT_KEY, account('Ada Lovelace'));
		expect(storedLiveName()).toBe('Ada Lovelace');
	});

	it('is what the person typed, even an empty name, over the account name', () => {
		localStorage.setItem(DRIVE_FLAG_KEY, 'on');
		localStorage.setItem(ACCOUNT_KEY, account('Ada Lovelace'));
		saveName('Ada');
		expect(storedLiveName()).toBe('Ada');
		saveName('');
		expect(storedLiveName()).toBe('');
	});

	it('reads the account exactly as the account store does (the keys are copied, not imported)', () => {
		expect(DRIVE_KEYS).toEqual({ flag: DRIVE_FLAG_KEY, account: ACCOUNT_KEY });
		for (const raw of [account('Ada Lovelace'), account(''), '{', 'null', JSON.stringify({ v: 2, name: 'x', permissionId: 'p', connectedAt: 1, photo: null })]) {
			localStorage.setItem(DRIVE_FLAG_KEY, 'on');
			localStorage.setItem(ACCOUNT_KEY, raw);
			expect(driveAccountName(), raw).toBe(accountName());
		}
	});

	it('never saves the account’s own name, so Disconnect leaves no copy of it', () => {
		localStorage.setItem(DRIVE_FLAG_KEY, 'on');
		localStorage.setItem(ACCOUNT_KEY, account('Ada Lovelace'));
		saveName(storedLiveName()); // starting a session with the default untouched
		expect(localStorage.getItem('lattice-live-name')).toBeNull();
		localStorage.removeItem(ACCOUNT_KEY); // Disconnect
		expect(storedLiveName()).toBe('');
		// A name the person typed is still kept.
		saveName('Ada');
		expect(localStorage.getItem('lattice-live-name')).toBe('Ada');
	});

	it('ignores the account with the Drive flag off', () => {
		localStorage.setItem(ACCOUNT_KEY, account('Ada Lovelace'));
		expect(storedLiveName()).toBe('');
	});
});
