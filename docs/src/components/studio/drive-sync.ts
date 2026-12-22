// Google Drive sync in the Studio (slice 6 of engineering/decisions/2026-11-22-local-first-drive-storage.md; the
// engine is lib/drive-sync/engine.ts). Loaded with the account chip, so only behind the `lattice:drive` flag.
//
// ONE TAB SYNCS: the tab holding the `lattice-drive-sync` Web Lock runs the engine; another tab waits on the lock and
// takes over when that tab closes. Other tabs hear the decks it pulls through the vault's own cross-tab channel.
// The engine starts when the account store reads `connected` in this tab, and stops on anything else: a lapsed
// sign-in is the quiet pause (ruling 9), and the chip's tap renews it.

import { driveAccount } from '@/lib/drive-auth/account';
import { tokenContext } from '@/lib/drive-auth/client';
import type { SyncEngine, SyncStatus } from '@/lib/drive-sync/engine';
import { anyVisible, setLeader, wirePresence } from './drive-presence';
import { SYNC_PHASE_KEY } from './storage-copy';

export type StudioSync = SyncStatus & { leader: boolean };

const IDLE: StudioSync = { phase: 'off', pending: 0, remoteOnly: 0, lastSyncAt: null, savedAt: null, error: null, leader: false };
/** The recovery point the tab that syncs last reported (S6c): read by every tab, and while sync is paused or stopped,
 *  so "Saved to Drive at" stays true when no engine runs. */
export const SAVED_AT_KEY = 'lattice:drive-saved-at';
let current: StudioSync = IDLE;
const listeners = new Set<() => void>();
let engine: SyncEngine | null = null;
let starting: Promise<void> | null = null;
let wired = false;
let releaseLock: (() => void) | null = null;
/** Stops the chat hook's listener (chat-sync.ts) with the engine. */
let stopChats: (() => void) | null = null;
/** Bumped by every stop: a start that a stop overtook while it awaited the lock or its imports builds nothing. */
let generation = 0;

// What the tab that syncs last reported, for words that must not claim Drive holds the decks when it does not
// (storage-copy.ts). Only the syncing tab knows; another tab reads what it wrote.
function publish(s: StudioSync) {
	current = s;
	// `synced` is written once earned and kept through the `syncing` of later cycles; any stopped phase replaces it. So the
	// first cycle, before anything reached Drive, never counts as Drive holding the decks (the checker's N3).
	if ((s.leader || s.phase === 'off') && s.phase !== 'syncing') {
		try {
			localStorage.setItem(SYNC_PHASE_KEY, s.phase);
		} catch {
			// No storage: the copy then reads as without Drive, which is never false.
		}
	}
	if (s.leader && s.savedAt !== null && s.savedAt > (savedAt() ?? Number.NEGATIVE_INFINITY)) {
		try {
			localStorage.setItem(SAVED_AT_KEY, String(s.savedAt));
		} catch {
			// No storage: other tabs and a paused tab show no time, which claims nothing.
		}
	}
	for (const fn of listeners) fn();
}

/** The newest recovery point any tab of this browser reported, or null. */
export function savedAt(): number | null {
	try {
		const n = Number(localStorage.getItem(SAVED_AT_KEY));
		return Number.isFinite(n) && n > 0 ? n : null;
	} catch {
		return null;
	}
}

export const driveSync = {
	get: (): StudioSync => current,
	subscribe(fn: () => void): () => void {
		listeners.add(fn);
		return () => listeners.delete(fn);
	},
	/** A storage action (Sync now, Resume): renews a paused sign-in inside the tap, then syncs. */
	async syncNow(): Promise<void> {
		const a = driveAccount();
		if (a.get().phase === 'paused') await a.renew();
		await engine?.syncNow();
	},
	/** "Lattice folder missing": make a fresh one and upload everything again. */
	recreateFolder: () => engine?.recreateFolder() ?? Promise.resolve(),
	/** A big file that stayed in Drive (§6.3), fetched when someone opens it. Null when there is none. */
	fetchRemote: (path: string) => engine?.fetchRemote(path) ?? Promise.resolve(null),
};

/** Start following the account store. Idempotent; called by the account chip. */
export function wireDriveSync(): void {
	if (wired || typeof window === 'undefined') return;
	wired = true;
	const a = driveAccount();
	const follow = () => {
		if (a.get().phase === 'connected') void start();
		else stop();
	};
	a.subscribe(follow);
	follow();
	addEventListener('focus', () => engine?.onFocus());
	// Hidden or closing: the engine starts nothing, since iOS freezes or tears a hidden page down mid-write and the next
	// Studio page then hung on that write (#4314; the owner's "A′+4", command center event 260d038e-c9df-4e9d-9609-
	// 81b2288d53e9, 2026-12-18, which changes #4203's "sent on leave"). Shown again: every pending edit goes up at once.
	document.addEventListener('visibilitychange', () => void engine?.onVisibility());
	wirePresence();
	// Another tab's sync moved the recovery point: this tab's chip shows it too.
	addEventListener('storage', (e) => {
		if (e.key !== SAVED_AT_KEY) return;
		current = { ...current }; // a new snapshot, or React keeps the old render (useSyncExternalStore compares it)
		for (const fn of listeners) fn();
	});
	for (const ev of ['keydown', 'pointerdown'] as const)
		addEventListener(
			ev,
			() => engine?.noteActivity(),
			{ passive: true, capture: true },
		);
}

function start(): Promise<void> {
	starting ??= (async () => {
		const gen = generation;
		const live = () => gen === generation && driveAccount().get().phase === 'connected';
		try {
			const locks = navigator.locks;
			if (locks?.request) {
				// Wait for leadership; publish "another tab syncs" meanwhile.
				publish({ ...IDLE, phase: 'syncing', leader: false });
				await new Promise<void>((resolve) => {
					void locks.request('lattice-drive-sync', () => {
						resolve();
						return new Promise<void>((release) => {
							releaseLock = release;
						});
					});
				});
			}
			if (!live()) return releaseNow();
			const [{ SyncEngine }, { idbStore }, { studioVault }, { shelfEngine }, { mediaSyncHooks }, chatSync, settingsSync, { loadDeckList }] = await Promise.all([
				import('@/lib/drive-sync/engine'),
				import('@/lib/drive-sync/store'),
				import('./media-vault'),
				import('./deck-shelf-io'),
				import('./media-sync'),
				import('./chat-sync'),
				import('./settings-sync'),
				import('./studio-store'),
			]);
			const [vault, decks] = await Promise.all([studioVault(), shelfEngine()]);
			if (!live() || engine) {
				if (!engine) releaseNow(); // the lock this start took; no engine holds it
				return;
			}
			if (!vault) {
				publish({ ...IDLE, phase: 'error', error: 'This browser cannot keep files for sync' });
				return releaseNow();
			}
			// Chats and the settings that roam (storage slice 8): files every device writes, merged, never overwritten.
			const chats = chatSync.chatSyncHooks(vault, await chatSync.studioChatSyncStore((id) => loadDeckList().some((d) => d.id === id)));
			stopChats = chats.stop;
			const settings = settingsSync.settingsSyncHooks(vault, await settingsSync.studioSettingsIo());
			engine = new SyncEngine({
				vault,
				call: (path, init) => tokenContext.drive(path, init),
				token: () => tokenContext.status(),
				store: idbStore(),
				decks: decks?.syncHooks() ?? null,
				library: mediaSyncHooks(vault),
				merges: [chats, settings],
				seed: (Math.random() * 2 ** 31) >>> 0,
				visible: anyVisible,
			});
			engine.subscribe((s) => publish({ ...s, leader: true }));
			const e = engine;
			setLeader({
				onPeer(used, appeared) {
					if (used) e.noteActivity();
					if (appeared) void e.onVisibility(); // this tab is hidden and another became visible: poll again
				},
			});
			engine.start();
		} finally {
			starting = null;
			// A stop and a reconnect while this start waited: the reconnect's start joined this one, so start again.
			if (!engine && gen !== generation && driveAccount().get().phase === 'connected') void start();
		}
	})();
	return starting;
}

function releaseNow() {
	releaseLock?.();
	releaseLock = null;
}

function stop() {
	generation++;
	setLeader(null);
	// A sign-out forgets the recovery point: it named the account's Drive. A pause keeps it (the chip still shows it).
	if (driveAccount().get().phase === 'disconnected') {
		try {
			localStorage.removeItem(SAVED_AT_KEY);
		} catch {
			// Nothing to forget.
		}
	}
	engine?.stop();
	engine = null;
	stopChats?.();
	stopChats = null;
	releaseNow();
	publish(IDLE);
}
