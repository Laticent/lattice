/**
 * The sync engine (slice 6 of engineering/decisions/2026-11-22-local-first-drive-storage.md, §6.3 and §6.4).
 * It mirrors the vault's synced paths (`scope.ts`) to a `Feybon/` folder in the person's Drive, both ways.
 *
 * WHY A FILE MIRROR IS ENOUGH. Every device writes only its own deck update files (`updates/<device>-<seq>.yjsu`),
 * bases are named by their content, and assets never change after they are written. So pulling another device's
 * files into the vault IS the merge: the deck engine (`DeckVault`) applies whatever doc files it finds. The one file
 * every device writes is `Decks/<id>.md`, the readable copy, and it follows the doc: a deck.md that Feybon wrote
 * (its sha256 is the `ls` stamp in its `appProperties`) is never copied in; the deck is refreshed from its doc files
 * instead. A deck.md whose bytes do not match its stamp was edited outside Feybon, and is adopted as a Yjs edit on a
 * fork at the doc state the stamp names (`heads/<device>.json`), keyed by that state and the new text, so two devices
 * adopting it make the same items and the text appears once (§6.4, Outside edits).
 *
 * WHEN IT RUNS (§6.3, "Required in slice 6", as S6c amended it): a cycle on start, on focus, a second after a local
 * write that can go up while a tab is visible, at once when the tab is shown again (`onVisibility`, since #4314; never as
 * it hides), on a storage action the person takes (`syncNow`), and on a poll: every 10 s while the tab is visible and used in the last 5 minutes, every 5 minutes after that, never while
 * hidden. A poll is due that long after the last one, whatever cycles ran between, so writes never starve it. All on
 * the injected clock, so tests control time.
 *
 * "SYNCED" IS EARNED (§6.3, An honest "Synced"): nothing left to push, nothing left to download, the token valid
 * and for the right account (the worker's `status()`, never the chip's phase), and a poll since the tab last gained
 * focus.
 */
import type { TokenStatus } from '../drive-auth/protocol';
import { OLD_NAME } from '../storage-move.js';
import type { Entry, VaultHandle } from '../vault/types';
import { DriveApi, type DriveCall, type DriveChange, type DriveFile, FOLDER_MIME, FORMAT_PROP, ROOT_PROP, SyncError, seeded } from './drive-api';
import { byRank, DECK_FILE_RE, DECK_MD_RE, dirOf, HEADS_RE, mergeable, nameOf, PENDING_RE, REVIEW_RE, syncs, TOMB_RE, tombPath, triggers } from './scope';
import { emptyState, type Synced, type SyncState, type SyncStore } from './store';

/** What the deck engine does for sync. `DeckVault` implements it (`components/studio/deck-vault.ts`). */
export interface DeckHooks {
	/** Apply every doc file of `id` and rewrite its deck.md from the merged doc. Creates the deck when it is new here. */
	refresh(id: string): Promise<void>;
	/** Adopt outside edits of deck.md, oldest first, each keyed by its Drive revision: `head` is the stamp's doc snapshot
	 *  (base64) the first is diffed from, or null when it was not found. */
	adopt(id: string, steps: readonly { text: string; key: string }[], head: string | null): Promise<void>;
	/** Another device deleted the deck: remove its files here. */
	remove(id: string): Promise<void>;
	/** This device's `head.json` for `id`, as stored, or null. */
	head(id: string): Promise<string | null>;
	/** Turn each open deck's pending edits into an update file once the oldest has waited `PROMOTE_MS` (§6.4, S6c). */
	promoteDue(): Promise<void>;
	/** Turn every open deck's pending edits into an update file now: the tab is shown again (since #4314; a hidden page promotes nothing). */
	promoteAll?(): Promise<void>;
	/** This tab's edits not in an update file yet: the oldest one's save time and this tab's pending files (S6c). */
	unsaved?(): { since: number | null; paths: readonly string[] };
	/** Compact the deck's doc files into one base (§6.4); true when files went. Called only under the deck's lease. */
	compact?(id: string): Promise<boolean>;
	/** Another device compacted `path` away: remove it here when this device's bases hold it. False keeps it (it goes up again). */
	dropCompacted?(id: string, path: string): Promise<boolean>;
}

/** What the Library does for sync: its photo and video records (`components/studio/media-sync.ts`). */
export interface LibraryHooks {
	/** Before each pull: write a record file for every photo or video whose record changed here. */
	publish(): Promise<void>;
	/** After a pull: these Library files and records arrived (or stayed in Drive as big files). List them here. */
	arrived(paths: readonly string[]): Promise<void>;
	/** A Library file left Drive: the paths to send up again so a photo record here never points at a file only Drive's
	 *  trash holds: the file AND every record here that names it, so record and file come back as a pair. Empty when no
	 *  record names it. */
	keeps?(path: string): Promise<readonly string[]>;
}

/**
 * A file every device writes at one path (a deck's chat, the settings that roam; scope.ts `mergeable`; storage slice 8).
 * Drive has no compare-and-swap, so the engine never overwrites one blind: a changed Drive copy is merged in, and the
 * result goes up only when it holds something Drive's copy lacks; a push reads Drive's head first and merges a copy it
 * has not seen before overwriting it. An upload another device overwrote in the race Drive cannot stop (§6.3, "Writing
 * to Drive safely") is still a revision: a device that pulls a head it did not write merges every revision since the
 * one it last merged (`MERGE_WALK` at most), so the overwritten device's state comes back even if it never does.
 */
export interface MergeHooks {
	/** The paths this hook merges. */
	owns(path: string): boolean;
	/** Before each pull: write this device's state of every file it owns that changed here (only those). */
	publish(): Promise<void>;
	/** Drive's copy of `path` changed: merge it in here. `bytes` is the merged file and `ahead` whether it holds anything
	 *  Drive's copy lacks (then it goes up). Null refuses it (malformed, too big, or a chat dropped here): nothing changes.
	 *  Throws when it could not try (storage failed): the cycle fails and the same change is merged on the next one. */
	merge(path: string, remote: Uint8Array): Promise<{ bytes: Uint8Array; ahead: boolean } | null>;
	/** Another device deleted deck `deck` (its tombstone arrived): forget what this hook holds for it. */
	dropDeck?(deck: string): Promise<void>;
}

export type SyncPhase = 'off' | 'syncing' | 'synced' | 'paused' | 'mismatch' | 'offline' | 'quota' | 'folder-missing' | 'update-required' | 'error';

export type SyncStatus = {
	phase: SyncPhase;
	/** Paths waiting to go up. */
	pending: number;
	/** Big files that stay in Drive until opened (§6.3). Not counted against "Synced". */
	remoteOnly: number;
	lastSyncAt: number | null;
	/** The recovery point (S6c): every edit this browser saved before this time is in Drive. Null until the first. */
	savedAt: number | null;
	error: string | null;
};

export type Clock = {
	now(): number;
	setTimeout(fn: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
};

export type EngineDeps = {
	vault: VaultHandle;
	/** One Drive call, authorized by the token context. */
	call: DriveCall;
	token: () => Promise<TokenStatus>;
	store: SyncStore;
	decks?: DeckHooks | null;
	library?: LibraryHooks | null;
	/** The mergeable files' hooks (chats, settings). */
	merges?: readonly MergeHooks[];
	clock?: Clock;
	/** Seeds the backoff jitter; printed by tests (HARD RULE #32). */
	seed?: number;
	visible?: () => boolean;
	/** Files above this many bytes, outside `.feybon/`, stay in Drive until opened (§6.3: 5 MB). */
	bigBytes?: number;
};

/** While the tab is visible and used in the last ACTIVE_WINDOW_MS: another device's edit shows here within about this
 *  long of reaching Drive (S6c: other devices see a change in about 10 to 15 s). Was 60 s. */
export const POLL_ACTIVE_MS = 10_000;
export const POLL_IDLE_MS = 5 * 60_000;
export const ACTIVE_WINDOW_MS = 5 * 60_000;
/** A write that can go up starts a cycle this long after the last such write, so a burst goes up in one. Was 2 s. */
export const WRITE_DEBOUNCE_MS = 1_000;
export const BIG_BYTES = 5 * 1024 * 1024;
/** The Drive format this engine writes. A root marked higher means a newer Feybon wrote it: sync stops and says so. */
export const FORMAT = 2;
/** How many Drive revisions back an outside edit's walk goes looking for the one Feybon wrote. */
export const OUTSIDE_WALK = 20;
/** A mergeable file: at most this many revisions back to the one this device last merged (§6.3, the overwrite race). */
export const MERGE_WALK = 10;
/** A deck is compacted once this many of its update files are in Drive (§6.4). A new device's first walk then
 *  downloads at most about this many per deck, not a year's worth (lib/drive-sync/README.md, Compaction). */
export const COMPACT_AT = 32;
/** How long a device holds a deck's compaction lease. A lease past this is free; a clock skew that frees one early
 *  costs a second base, never an edit, because compaction is lossless and keeps whatever it cannot confirm. */
export const LEASE_MS = 10 * 60_000;
export const LEASE_PROP = 'feybonLease';
/** The root's tags as builds before the product rename wrote them (the one-time move, `adoptOldRoot`). */
const OLD_ROOT_PROP = `${OLD_NAME}Root`;
const OLD_FORMAT_PROP = `${OLD_NAME}Format`;
/** For this long after a root is chosen, a cycle checks Drive still names it the oldest. */
export const ROOT_SETTLE_MS = 10 * 60_000;
/** At most once this often (a search costs 100 units): with S6c's faster cycles, every cycle would be 6 times the cost. */
export const ROOT_CHECK_MS = 60_000;

const DOC_FILE_RE = /^\.feybon\/decks\/[^/]+\/(?:base-[0-9a-f]+\.yjs|updates\/[^/]+\.yjsu)$/;
const UPDATE_FILE_RE = /^\.feybon\/decks\/([^/]+)\/updates\/[^/]+\.yjsu$/;

const realClock: Clock = { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
const enc = new TextEncoder();

async function sha256Hex(bytes: Uint8Array): Promise<string> {
	const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
	return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

/** A root a newer Feybon marked with a higher format: stop rather than fight its files (a compaction, a rename). */
function checkFormat(root: DriveFile): void {
	const v = Number(root.appProperties?.[FORMAT_PROP] ?? 1);
	if (Number.isFinite(v) && v > FORMAT) throw new SyncError('format', 'A newer version of Feybon wrote this Drive folder');
}

export class SyncEngine {
	private readonly api: DriveApi;
	private readonly clock: Clock;
	private readonly decks: DeckHooks | null;
	private readonly merges: readonly MergeHooks[];
	private readonly visible: () => boolean;
	private readonly bigBytes: number;
	private state: SyncState | null = null;
	private st: SyncStatus = { phase: 'off', pending: 0, remoteOnly: 0, lastSyncAt: null, savedAt: null, error: null };
	private readonly listeners = new Set<(s: SyncStatus) => void>();
	private running: Promise<void> | null = null;
	private again = false;
	private timer: unknown = null;
	private debounce: unknown = null;
	private stopWatch: (() => void) | null = null;
	private started = false;
	/** Bumped on every focus; "Synced" needs a poll from the current one. */
	private focusEpoch = 0;
	private polledEpoch = -1;
	private lastUsed: number;
	/** A full scan of the vault on the first cycle catches a write that never reached the journal (§6.3, startup scan). */
	private scanned = false;
	private quotaHold = false;
	private applying = false;
	private device: string | null = null;
	/** When the last poll started (whether or not it reached Drive): the next is due a poll interval later (§6.3, S6c). */
	private lastPollAt = Number.NEGATIVE_INFINITY;
	/** Backoff sleeps in progress, so a test can tell a cycle that waits on the clock from one still working. */
	private sleeping = 0;
	/** The root's format mark was checked this run (`compactOne`). */
	private formatChecked = false;
	/** When a young root was last checked against Drive's oldest (ROOT_CHECK_MS). */
	private rootCheckedAt = Number.NEGATIVE_INFINITY;
	/** Whether this engine has looked once for a root still under the old product name (`adoptOldRoot`). */
	private oldRootChecked = false;
	/** Decks whose compaction removed nothing, by the update-file count then: tried again once the count changes. */
	private readonly stuck = new Map<string, number>();

	constructor(private readonly d: EngineDeps) {
		this.clock = d.clock ?? realClock;
		this.decks = d.decks ?? null;
		this.merges = d.merges ?? [];
		this.visible = d.visible ?? (() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
		this.bigBytes = d.bigBytes ?? BIG_BYTES;
		this.lastUsed = this.clock.now();
		const sleep = (ms: number) => {
			this.sleeping++;
			return new Promise<void>((r) =>
				this.clock.setTimeout(() => {
					this.sleeping--;
					r();
				}, ms),
			);
		};
		this.api = new DriveApi({ call: d.call, sleep, rand: seeded(d.seed ?? 20261213) });
	}

	/** Backoff waits so far (ms), for the tests. */
	get waits(): readonly number[] {
		return this.api.waits;
	}

	status(): SyncStatus {
		return this.st;
	}

	subscribe(fn: (s: SyncStatus) => void): () => void {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}

	private set(patch: Partial<SyncStatus>) {
		this.st = { ...this.st, ...patch };
		for (const fn of this.listeners) fn(this.st);
	}

	start(): void {
		if (this.started) return;
		this.started = true;
		this.stopWatch = this.d.vault.watch((changes) => {
			if (this.applying) return; // the engine's own pulls; the journal still names them, and the push skips them by sha
			// A save writes this tab's pending file: from that moment Drive lacks an edit, so "Synced" stops now, not at the
			// next cycle (S6c, Synced stays honest). It starts no cycle: the promotion's update file does, within PROMOTE_MS.
			if (this.st.phase === 'synced' && changes.some((c) => PENDING_RE.test(c.path))) this.set({ phase: 'syncing' });
			// Only a write that can go up starts a cycle: an update file, a base, a Library file. A save writes the pending file
			// and deck.md every 400 ms, and neither can go up until the update file exists (§6.4), so they would only spend
			// polls; the tab promotes pending edits 4 s after the oldest, and that update file starts a cycle (S6c).
			if (changes.some((c) => triggers(c.path) || (c.from !== undefined && triggers(c.from)))) this.noteWrite();
		});
		void this.kick();
	}

	stop(): void {
		this.started = false;
		this.stopWatch?.();
		this.stopWatch = null;
		if (this.timer !== null) this.clock.clearTimeout(this.timer);
		if (this.debounce !== null) this.clock.clearTimeout(this.debounce);
		this.timer = this.debounce = null;
		this.set({ phase: 'off' });
	}

	/** The tab gained focus: poll now, and "Synced" waits for that poll. */
	onFocus(): void {
		this.focusEpoch++;
		this.lastUsed = this.clock.now();
		if (this.st.phase === 'synced') this.set({ phase: 'syncing' });
		void this.kick();
	}

	/** Visibility changed: a hidden tab stops polling and starts nothing; a shown one sends what it held and polls now
	 *  (#4314: a hidden page starts no promotion and no push, since iOS freezes or tears it down mid-write). */
	async onVisibility(): Promise<void> {
		if (!this.visible()) {
			// Stop polling (the armed poll is cleared) and start nothing else: no promotion, and no push, so a push armed
			// by a promotion just before the tab hid is dropped too. Shown again, the poll sends it.
			if (this.debounce !== null) this.clock.clearTimeout(this.debounce);
			this.debounce = null;
			this.schedule();
			return;
		}
		// Every edit the hidden page held becomes an update file now; this poll sends it.
		await this.decks?.promoteAll?.().catch(() => {});
		await this.kick();
	}

	/**
	 * The tab is shown again (S6c; since #4314 on return, not on leave): every pending edit becomes an update file and
	 * goes up now, with no debounce and no poll unless one is due. A hidden or closing tab starts nothing: what it holds
	 * stays in its pending and update files, and goes up when it is shown again or on the next start (lib/drive-sync/
	 * README.md, Leaving a tab).
	 */
	async flush(): Promise<void> {
		if (!this.started) return;
		if (this.debounce !== null) this.clock.clearTimeout(this.debounce);
		this.debounce = null;
		await this.decks?.promoteAll?.().catch(() => {});
		await this.kick('write');
	}

	/** The person used the tab (a key, a click), or another visible tab of this browser was (drive-presence.ts): keeps the 10 s cadence. */
	noteActivity(): void {
		const idle = this.clock.now() - this.lastUsed >= ACTIVE_WINDOW_MS;
		this.lastUsed = this.clock.now();
		if (idle) this.schedule();
	}

	/** A storage action the person took: Sync now, Resume. Clears a full-Drive hold so the push tries again. */
	syncNow(): Promise<void> {
		this.quotaHold = false;
		this.lastUsed = this.clock.now();
		return this.kick();
	}

	/** True while a cycle is working (not waiting on the clock): tests wait for this to clear before moving time. */
	busy(): boolean {
		return this.running !== null && this.sleeping === 0;
	}

	/** Wait for the running cycle and any it queued. */
	async idle(): Promise<void> {
		while (this.running) await this.running;
	}

	private noteWrite() {
		this.lastUsed = this.clock.now();
		if (this.debounce !== null) this.clock.clearTimeout(this.debounce);
		this.debounce = this.clock.setTimeout(() => {
			this.debounce = null;
			// No tab of this browser is visible now (the last one hid within the second): the write goes up when one is
			// shown, since every cycle pushes the whole journal (#4314).
			if (!this.visible()) return;
			void this.kick('write');
		}, WRITE_DEBOUNCE_MS);
	}

	private kick(reason: 'poll' | 'write' = 'poll'): Promise<void> {
		if (!this.started) return Promise.resolve();
		if (this.running) {
			this.again = true;
			return this.running;
		}
		this.running = (async () => {
			try {
				// At most one cycle more than asked: a cycle that asks for another (a Drive head it has not seen yet) gets one,
				// then waits for the next trigger, so a changes feed that lags never spins the engine (quota).
				let rounds = 0;
				let why = reason;
				do {
					this.again = false;
					await this.cycle(why);
					why = 'poll';
				} while (this.again && this.started && ++rounds < 2);
			} finally {
				this.running = null;
				this.schedule();
			}
		})();
		return this.running;
	}

	/** The poll interval now: 10 s while used in the last 5 minutes, 5 minutes after that. */
	private interval(): number {
		return this.clock.now() - this.lastUsed < ACTIVE_WINDOW_MS ? POLL_ACTIVE_MS : POLL_IDLE_MS;
	}

	/** Arm the next poll, an interval after the last one started: a write's cycle in between never pushes it back. */
	private schedule() {
		if (this.timer !== null) this.clock.clearTimeout(this.timer);
		this.timer = null;
		if (!this.started || !this.visible()) return;
		const every = this.interval();
		const wait = Math.min(every, Math.max(0, this.lastPollAt + every - this.clock.now()));
		this.timer = this.clock.setTimeout(() => {
			this.timer = null;
			if (this.visible()) void this.kick(); // else the last visible tab hid meanwhile: its return polls (#4314)
		}, wait);
	}

	// ── One cycle ────────────────────────────────────────────────────────────────────────────────────────────

	private async cycle(why: 'poll' | 'write'): Promise<void> {
		// A poll counts from when it starts, even one a lapsed sign-in or a Drive error stops early: the next is due an
		// interval later, never at once (no tight loop on a cycle that cannot reach Drive).
		if (why === 'poll') this.lastPollAt = this.clock.now();
		const tok = await this.d.token().catch(() => null);
		if (!tok?.valid) return this.set({ phase: 'paused', error: null });
		if (!tok.matches || !tok.account) return this.set({ phase: 'mismatch', error: null });
		if (!this.state || this.state.account !== tok.account) {
			this.state = (await this.d.store.get(tok.account)) ?? emptyState(tok.account);
			this.state.tombs ??= {};
			this.scanned = false;
		}
		const state = this.state;
		if (this.st.savedAt === null && state.savedAt !== undefined) this.set({ savedAt: state.savedAt });
		this.device ??= await this.d.vault.deviceId();
		const epoch = this.focusEpoch;
		this.set({ phase: 'syncing', error: null });
		try {
			// The Library's records first, so a record changed here counts as changed here when the pull meets Drive's copy.
			await this.d.library?.publish();
			// Chats and settings: a hook that fails costs its own files this cycle, never the decks' sync.
			await this.eachMerge((m) => m.publish());
			await this.ensureRoot(state);
			// A write's cycle polls only when a poll is due anyway, so typing costs no extra polls and never delays one (quota).
			if (why === 'poll' || !state.token || this.clock.now() - this.lastPollAt >= this.interval()) {
				this.lastPollAt = this.clock.now();
				await this.pull(state);
				this.polledEpoch = epoch;
				await this.d.store.put(state);
			}
			await this.decks?.promoteDue();
			let waiting: string[] = [];
			let saved: number | null = null;
			if (!this.quotaHold) {
				// The recovery point is read BEFORE the push reads the journal: each edit saved before `since` is then in an
				// update file this push sends, and an edit promoted while it runs is newer than `since`.
				const cut = this.clock.now();
				const mine = this.decks?.unsaved?.() ?? { since: null, paths: [] };
				const pushed = await this.push(state);
				waiting = pushed.waiting;
				// Every doc and Library file is up (a deck.md waiting on its update file is only the readable copy), and no
				// other tab of this browser holds edits of an age this tab cannot know.
				const left = pushed.unsent || state.dirty.some((p) => !DECK_MD_RE.test(p));
				if (!left && waiting.every((p) => mine.paths.includes(p))) saved = Math.min(cut, mine.since ?? cut);
				if (!state.dirty.length) await this.compactOne(state);
			}
			if (saved !== null && saved > (state.savedAt ?? Number.NEGATIVE_INFINITY)) state.savedAt = saved;
			await this.d.store.put(state);
			// Honest (§6.3): pending edits in this browser that are not in an update file yet are not synced either.
			const pending = state.dirty.length + waiting.length;
			const done = pending === 0 && this.polledEpoch === this.focusEpoch && !this.quotaHold;
			this.set({ phase: this.quotaHold ? 'quota' : done ? 'synced' : 'syncing', pending, remoteOnly: Object.keys(state.remote).length, lastSyncAt: this.clock.now(), savedAt: state.savedAt ?? null });
		} catch (err) {
			await this.d.store.put(state).catch(() => {});
			this.set({ phase: this.phaseOf(err), pending: state.dirty.length, error: (err as Error)?.message ?? String(err) });
		}
	}

	private phaseOf(err: unknown): SyncPhase {
		if (!(err instanceof SyncError)) return 'error';
		if (err.code === 'quota') {
			this.quotaHold = true;
			return 'quota';
		}
		if (err.code === 'auth') return 'paused';
		if (err.code === 'mismatch') return 'mismatch';
		if (err.code === 'format') return 'update-required';
		if (err.code === 'offline') return 'offline';
		if (err.code === 'folder-missing') return 'folder-missing';
		return 'error';
	}

	/** The `Feybon/` root: the stored one, else the oldest Feybon made, else a new one (§6.3). */
	private async ensureRoot(state: SyncState): Promise<void> {
		if (!this.oldRootChecked && state.root) {
			// A device that synced before the rename keeps its root's id (the one-time move renamed its local state), so
			// finish that root's move here, once per engine: one read, and nothing more unless it still has the old tags.
			// A failed read leaves it unchecked: the next cycle reads again (a network blip must not skip the move).
			const known = await this.api.get(state.root).catch(() => null);
			if (known) {
				if (known.appProperties?.[OLD_ROOT_PROP] === '1') await this.adoptOldRoot(known);
				this.oldRootChecked = true;
			}
		}
		if (state.root && this.clock.now() - (state.rootAt ?? 0) >= ROOT_SETTLE_MS) return;
		if (state.root) {
			if (this.clock.now() - this.rootCheckedAt < ROOT_CHECK_MS) return;
			this.rootCheckedAt = this.clock.now();
			// A young root: Drive's search may not have shown another device's older folder when this one was made. Look
			// again; on finding an older one, move to it and send everything there (the red team's finding 6).
			const oldest = await this.api.findRoot();
			if (oldest && oldest.id !== state.root) {
				checkFormat(oldest);
				await this.markFormat(oldest);
				const seq = state.seq;
				Object.assign(state, emptyState(state.account), { seq, root: oldest.id, rootAt: this.clock.now(), folders: { '': oldest.id } });
				this.scanned = false;
			}
			return;
		}
		let root = await this.api.findRoot();
		if (!root) {
			const old = await this.api.findRoot(OLD_ROOT_PROP);
			if (old) root = await this.adoptOldRoot(old);
		}
		if (!root) {
			const made = await this.api.createFolder('Feybon', null, { [ROOT_PROP]: '1', [FORMAT_PROP]: String(FORMAT) });
			// Two devices connecting at once each make one. Both look again, and both keep the oldest (ties by id), so
			// they agree; the one that lost moves its empty folder to the trash.
			root = (await this.api.findRoot()) ?? made;
			if (root.id !== made.id) await this.api.trash(made.id).catch(() => {});
		}
		checkFormat(root);
		await this.markFormat(root);
		state.root = root.id;
		state.rootAt = this.clock.now();
		state.folders[''] = root.id;
	}

	/**
	 * The one-time move of the owner's saved data (#4223, question 7), in Drive: a root an older build made under the
	 * product's old name becomes this one, in place, with nothing copied. Its hidden records folder takes the new name,
	 * then the root its new tags (and its new name, unless the owner renamed it). The root goes last, so a move cut off
	 * halfway is found and finished by the next device that looks. Both steps are idempotent: two devices may run them
	 * at once. S8 deletes this with the rest of the move.
	 */
	private async adoptOldRoot(old: DriveFile): Promise<DriveFile> {
		const hidden = (await this.api.children(old.id)).find((f) => f.mimeType === FOLDER_MIME && f.name === `.${OLD_NAME}`);
		if (hidden) await this.api.patch(hidden.id, { name: '.feybon' });
		const oldCap = OLD_NAME[0].toUpperCase() + OLD_NAME.slice(1);
		return this.api.patch(old.id, {
			...(old.name === oldCap ? { name: 'Feybon' } : {}),
			appProperties: { [ROOT_PROP]: '1', [FORMAT_PROP]: old.appProperties?.[OLD_FORMAT_PROP] ?? '1', [OLD_ROOT_PROP]: null, [OLD_FORMAT_PROP]: null },
		});
	}

	/** Mark a root an older Feybon made with this format, before any compaction: a v1 device would send compacted files
	 *  up again, so it stops at the mark instead (`update-required`). */
	private async markFormat(root: DriveFile): Promise<void> {
		if (Number(root.appProperties?.[FORMAT_PROP] ?? 1) < FORMAT) await this.api.setProps(root.id, { [FORMAT_PROP]: String(FORMAT) });
	}

	/** "Feybon/ folder missing or in trash" is a state of its own; its way out is a fresh root and a full re-upload. */
	async recreateFolder(): Promise<void> {
		const s = this.state;
		if (!s) return;
		this.state = { ...emptyState(s.account), seq: s.seq };
		this.scanned = false;
		await this.d.store.put(this.state);
		await this.kick();
	}

	// ── Pull ─────────────────────────────────────────────────────────────────────────────────────────────────

	private idToPath(state: SyncState): Map<string, string> {
		const m = new Map<string, string>();
		for (const [p, s] of Object.entries(state.files)) m.set(s.id, p);
		for (const [p, id] of Object.entries(state.heads)) m.set(id, p);
		for (const [p, r] of Object.entries(state.remote)) m.set(r.id, p);
		return m;
	}

	/** A folder's path under the root, walking parents Drive names; null when it is not under `Feybon/`. */
	private async folderPath(state: SyncState, id: string, byId: Map<string, string | null>, depth = 0): Promise<string | null> {
		if (id === state.root) return '';
		const known = byId.get(id);
		if (known !== undefined) return known;
		if (depth > 32) return null;
		const out = (): null => {
			byId.set(id, null);
			return null;
		};
		let f: DriveFile;
		try {
			f = await this.api.get(id);
		} catch (err) {
			if (err instanceof SyncError && err.status === 404) return out(); // outside what drive.file sees: not ours
			throw err;
		}
		const parent = f.parents?.[0];
		if (!parent || f.mimeType !== FOLDER_MIME) return out();
		const up = await this.folderPath(state, parent, byId, depth + 1);
		if (up === null) return out();
		const path = up ? `${up}/${f.name}` : f.name;
		byId.set(id, path);
		if (!f.trashed) state.folders[path] ??= id;
		return path;
	}

	private async pull(state: SyncState): Promise<void> {
		const folderIds = new Map<string, string | null>();
		for (const [p, id] of Object.entries(state.folders)) folderIds.set(id, p);
		const items: { path: string; file: DriveFile | null; id: string }[] = [];
		if (!state.token) {
			// The token first, so a change made during the walk is in the next poll, not lost.
			const token = await this.api.startPageToken();
			const walk = async (folder: string, path: string) => {
				for (const f of await this.api.children(folder)) {
					const p = path ? `${path}/${f.name}` : f.name;
					if (f.mimeType === FOLDER_MIME) {
						state.folders[p] ??= f.id;
						folderIds.set(f.id, p);
						await walk(f.id, p);
					} else items.push({ path: p, file: f, id: f.id });
				}
			};
			await walk(state.root as string, '');
			await this.apply(state, items);
			state.token = token;
			return;
		}
		const { changes, next } = await this.api.changes(state.token);
		const byId = this.idToPath(state);
		for (const c of changes as DriveChange[]) {
			if (c.fileId === state.root) {
				if (c.removed || c.file?.trashed) throw new SyncError('folder-missing', 'The Feybon folder in Drive is missing or in the trash');
				if (c.file) checkFormat(c.file);
				continue;
			}
			const f = c.file;
			if (c.removed || !f) {
				const p = byId.get(c.fileId);
				if (p !== undefined) items.push({ path: p, file: null, id: c.fileId });
				continue;
			}
			if (f.mimeType === FOLDER_MIME) {
				// A folder: learn its path. A trashed one is forgotten with everything under it, so what goes up again makes
				// fresh folders instead of landing in the trash. Its files arrive as their own changes.
				const known = folderIds.get(f.id);
				if (f.trashed && known) {
					for (const [p, id] of Object.entries(state.folders)) {
						if (p === known || p.startsWith(`${known}/`)) {
							delete state.folders[p];
							folderIds.delete(id);
						}
					}
					continue;
				}
				if (!f.trashed) await this.folderPath(state, f.id, folderIds);
				continue;
			}
			const parent = f.parents?.[0];
			const dir = parent ? await this.folderPath(state, parent, folderIds) : null;
			if (dir === null) {
				// Moved out of Feybon/ (or never in it): to us, gone.
				const p = byId.get(f.id);
				if (p !== undefined) items.push({ path: p, file: null, id: f.id });
				continue;
			}
			// A file Feybon knows keeps its path by id: a rename in Drive is not a new deck or a second copy (the red team's
			// finding 5). Feybon goes on writing to it under the name Drive shows.
			const knownPath = byId.get(f.id);
			items.push({ path: knownPath ?? (dir ? `${dir}/${f.name}` : f.name), file: f.trashed ? null : f, id: f.id });
		}
		await this.apply(state, items);
		state.token = next;
	}

	/** Bring Drive's files into the vault: tombstones, doc files, then assets, then each deck. */
	private async apply(state: SyncState, items: { path: string; file: DriveFile | null; id: string }[]): Promise<void> {
		items.sort((a, b) => byRank(a.path, b.path));
		const local = await this.localMap();
		const touched = new Set<string>();
		const deckMd: { id: string; path: string; file: DriveFile }[] = [];
		// A deck changed here since the last sync keeps ALL its files when another device deletes it: deck.md and its doc
		// files come back together (§6.3, "A deck edited offline after another device deleted it comes back").
		const changedDecks = new Set<string>();
		for (const [p, e] of local) {
			const id = DECK_MD_RE.exec(p)?.[1] ?? DECK_FILE_RE.exec(p)?.[1];
			if (id && (PENDING_RE.test(p) || (syncs(p) && state.files[p]?.local !== e.sha256))) changedDecks.add(id);
		}
		const deleted = new Set<string>();
		/** Library files and records that arrived, for the Library to list (`LibraryHooks.arrived`). */
		const arrived: string[] = [];
		/** Doc files another device compacted away, decided once this pull's downloads are in. */
		const drops: { deck: string; path: string }[] = [];
		const again = (path: string) => {
			if (!state.dirty.includes(path)) state.dirty.push(path);
		};
		this.applying = true;
		try {
			for (const it of items) {
				if (HEADS_RE.test(it.path)) {
					if (it.file) state.heads[it.path] = it.id;
					else if (state.heads[it.path] === it.id) delete state.heads[it.path];
					continue;
				}
				const tomb = TOMB_RE.exec(it.path)?.[1];
				if (tomb) {
					if (!it.file) {
						if (state.tombs[tomb] === it.id) delete state.tombs[tomb];
						if (state.ownTombs?.[tomb] === it.id) delete state.ownTombs[tomb];
						continue;
					}
					// This device's own tombstone, back through the changes feed: its files went when it deleted the deck, and a file
					// that arrived since is another device's edit, which that device brings back (below). Recorded apart from
					// `tombs`, so a pull that fails after taking a tombstone never mistakes it for its own on the retry.
					if (state.ownTombs?.[tomb] === it.id) continue;
					state.tombs[tomb] = it.id;
					const paths = [...local.keys()].filter((p) => DECK_MD_RE.exec(p)?.[1] === tomb || DECK_FILE_RE.exec(p)?.[1] === tomb);
					// An update file of this device's that reached Drive at or after the tombstone is an edit made here that the
					// delete could not have seen, even when it already went up before the tombstone came down (a 4 s promotion
					// makes that likely): the deck comes back. Both times are Drive's clock. Bases are left out: a compaction
					// writes one with no new edit in it (S6c's review).
					const mine = `.feybon/decks/${tomb}/updates/${this.device}-`;
					const at = it.file.createdTime ?? '';
					if (at && paths.some((p) => p.startsWith(mine) && (state.files[p]?.created ?? '') >= at)) changedDecks.add(tomb);
					if (changedDecks.has(tomb)) {
						// Edited here after another device deleted it: it comes back, whole. The tombstone goes, every file goes up again.
						await this.api.trash(it.id).catch(() => {});
						delete state.tombs[tomb];
						for (const p of paths) {
							delete state.files[p];
							if (syncs(p)) again(p);
						}
						continue;
					}
					deleted.add(tomb);
					await this.dropDeck(state, tomb, paths);
					continue;
				}
				if (!syncs(it.path)) continue;
				const mine = state.files[it.path];
				const cur = local.get(it.path);
				const deck = DECK_MD_RE.exec(it.path)?.[1] ?? DECK_FILE_RE.exec(it.path)?.[1];
				if (deck && deleted.has(deck)) continue;
				if (!it.file) {
					if (state.remote[it.path]?.id === it.id) delete state.remote[it.path];
					if (!mine || mine.id !== it.id) continue;
					delete state.files[it.path];
					// A review answered on the device that asked it: closed here too, so a later edit starts a fresh one.
					// Only the record this device last synced: a newer one written here (a later outside edit) stays and goes up.
					if (cur && REVIEW_RE.test(it.path)) {
						if (cur.sha256 === mine.local) await this.d.vault.remove(it.path, { trash: false }).catch(() => {});
						else again(it.path);
						continue;
					}
					// A doc file another device compacted away (§6.4): decided after every download of this pull, so the new
					// base is here first even when its name sorts after the file it replaces (the checker's finding 4).
					if (deck && cur && DOC_FILE_RE.test(it.path) && this.decks?.dropCompacted) {
						drops.push({ deck, path: it.path });
						continue;
					}
					// A Library file a photo record here still names (a photo deleted on another device that this one still lists,
					// or the same photo under two names deleted under one): the file and the records that name it go up again
					// together, so Drive never holds a record without its file or a file without its record.
					const back = cur && !deck && it.path.startsWith('Library/') ? ((await this.d.library?.keeps?.(it.path)) ?? []) : [];
					if (back.length) {
						for (const p of back) {
							delete state.files[p];
							again(p);
						}
						continue;
					}
					// A file gone from Drive without a tombstone (trashed, moved, a rebuilt .feybon/) is never deleted here: the
					// delete never spreads to the decks (§6.4). A deck's files go up again; a Library file goes up again only if
					// it changed here, and is otherwise left alone.
					if (cur && (deck || cur.sha256 !== mine.local)) again(it.path);
					continue;
				}
				const f = it.file;
				const remoteSha = f.sha256Checksum ?? '';
				if (mine && mine.id !== it.id) {
					// Two files at one path: two devices made it before either saw the other's. The older wins on every device;
					// the device that made the newer one moves it to the trash (only when it is ours, so no two devices trash each other).
					const theirsOlder = (f.createdTime ?? '') < mine.created || ((f.createdTime ?? '') === mine.created && f.id < mine.id);
					if (!theirsOlder) continue;
					await this.api.trash(mine.id).catch(() => {});
					delete state.files[it.path];
				}
				const known = state.files[it.path];
				if (known && known.remote === remoteSha) continue; // our own upload, or nothing new
				if (DECK_MD_RE.test(it.path)) {
					deckMd.push({ id: deck as string, path: it.path, file: f });
					continue;
				}
				const merger = this.mergerFor(it.path);
				if (merger) {
					await this.mergeIn(state, merger, it.path, it.id, f, cur, again);
					continue;
				}
				if (cur && cur.sha256 === remoteSha) {
					state.files[it.path] = { id: it.id, remote: remoteSha, local: cur.sha256, created: f.createdTime ?? '' };
					continue;
				}
				if (cur && known && cur.sha256 !== known.local) continue; // changed here since the last sync: ours goes up, Drive keeps the old revision
				const size = Number(f.size ?? 0);
				if (size > this.bigBytes && !it.path.startsWith('.feybon/')) {
					state.remote[it.path] = { id: it.id, sha: remoteSha, bytes: size };
					arrived.push(it.path);
					continue;
				}
				const bytes = await this.api.download(it.id);
				const e = await this.d.vault.write(it.path, bytes);
				state.files[it.path] = { id: it.id, remote: remoteSha, local: e.sha256, created: f.createdTime ?? '' };
				if (deck) touched.add(deck);
				else arrived.push(it.path);
			}
			for (const d of drops) if (!(await this.decks?.dropCompacted?.(d.deck, d.path))) again(d.path);
			for (const m of deckMd) {
				touched.delete(m.id);
				await this.applyDeckMd(state, m.id, m.path, m.file);
			}
			// A deck is made here only once its deck.md is live in Drive: doc files that arrive ahead of it (another device's
			// push in flight) wait, so a half-arrived deck never writes a deck.md of its own (the red team's finding 2).
			for (const id of touched) if (local.has(`Decks/${id}.md`) || state.files[`Decks/${id}.md`]) await this.decks?.refresh(id);
		} finally {
			this.applying = false;
		}
		if (arrived.length) await this.d.library?.arrived(arrived);
	}

	private async applyDeckMd(state: SyncState, id: string, path: string, f: DriveFile): Promise<void> {
		const remoteSha = f.sha256Checksum ?? '';
		const props = f.appProperties ?? {};
		const prev = state.files[path];
		if (!this.decks) {
			const e = await this.d.vault.write(path, await this.api.download(f.id));
			state.files[path] = { id: f.id, remote: remoteSha, local: e.sha256, created: f.createdTime ?? '' };
			return;
		}
		if (props.ls !== undefined && props.ls === remoteSha) {
			// Feybon wrote it from a doc whose files arrived first: refresh from them, never copy it in.
			await this.decks.refresh(id);
			const after = (await this.localMap(path)).get(path);
			state.files[path] = { id: f.id, remote: remoteSha, local: after?.sha256 === remoteSha ? remoteSha : (prev?.local ?? ''), created: f.createdTime ?? '' };
			if (after && after.sha256 !== state.files[path].local) this.markDirty(state, path);
			return;
		}
		// Edited outside Feybon (§6.4): adopt every revision since the one Feybon last wrote, in order, chained from the
		// stamp's doc state, each keyed by its revision id. Then deck.md goes up again with a fresh stamp, even when its
		// bytes match Drive's, so the next outside edit chains from here.
		const steps = await this.outsideSteps(f, props.ls);
		await this.decks.adopt(id, steps, await this.headFor(id, props));
		state.files[path] = { id: f.id, remote: remoteSha, local: '', created: f.createdTime ?? '' };
		this.markDirty(state, path);
	}

	/** A deck another device deleted: its files leave the state and the doc store, and its chat goes with it (dropped
	 *  here, and its vault file with it, so the next push trashes Drive's copy). */
	private async dropDeck(state: SyncState, tomb: string, paths: string[]): Promise<void> {
		for (const p of paths) delete state.files[p];
		if (paths.length) await this.decks?.remove(tomb);
		await this.eachMerge((m) => m.dropDeck?.(tomb));
	}

	/** Each merge hook in turn; one that fails costs only its own files this cycle, never the decks' sync. */
	private async eachMerge(fn: (m: MergeHooks) => Promise<void> | undefined): Promise<void> {
		for (const m of this.merges) await Promise.resolve(fn(m)).catch(() => {});
	}

	/** Read Drive's head of a file this device knows: true (and another cycle) when it holds a copy not seen here. A
	 *  file gone or trashed in Drive is forgotten, so this device's copy goes up as a new one. */
	private async headMoved(state: SyncState, path: string, mine: { id: string; remote: string }): Promise<boolean> {
		const now = await this.api.get(mine.id).catch((err) => (err instanceof SyncError && err.status === 404 ? null : Promise.reject(err)));
		if (now && !now.trashed && now.sha256Checksum !== mine.remote) {
			this.again = true;
			return true;
		}
		if (!now || now.trashed) delete state.files[path];
		return false;
	}

	private mergerFor(path: string): MergeHooks | undefined {
		return mergeable(path) ? this.merges.find((m) => m.owns(path)) : undefined;
	}

	/** A mergeable file Drive holds a copy of that this device has not merged: merge it, and send the result back up when
	 *  it holds more than Drive's copy. A copy this device holds all of is written byte for byte, so it never goes up. */
	private async mergeIn(state: SyncState, merger: MergeHooks, path: string, id: string, f: DriveFile, cur: Entry | undefined, again: (p: string) => void): Promise<void> {
		const remoteSha = f.sha256Checksum ?? '';
		const mine = state.files[path]?.id === id ? state.files[path] : undefined;
		const older = mine?.remote && mine.remote !== remoteSha ? await this.walkSince(id, mine) : [];
		const head = await this.api.download(id);
		// Older revisions first, each merged in; a refused one is passed over. The head's merge decides what is written.
		for (const b of older.reverse()) {
			const o = await merger.merge(path, b);
			if (o) await this.d.vault.write(path, o.bytes); // the next step merges onto it (a hook may read the vault copy)
		}
		const r = await merger.merge(path, head);
		// Refused: what this device holds (if anything) goes up in its place; nothing is read from Drive's copy.
		const e = r ? await this.d.vault.write(path, r.ahead ? r.bytes : head) : null;
		state.files[path] = { id, remote: remoteSha, local: e && !r?.ahead ? e.sha256 : '', created: f.createdTime ?? '', rev: f.headRevisionId };
		if (r ? r.ahead : cur) again(path);
	}

	/** Every revision between the one this device last merged or sent and the head (not the head), newest first: one
	 *  another device's upload overwrote is among them (§6.3). Found by revision id, so the usual case (the head sits right
	 *  on the copy this device knows) costs one list and no download; without one (older state, or pruned), by content. */
	private async walkSince(id: string, mine: Synced): Promise<Uint8Array[]> {
		const revs = await this.api.revisions(id).catch(() => [] as { id: string }[]);
		const at = mine.rev ? revs.findIndex((r) => r.id === mine.rev) : -1;
		const steps: Uint8Array[] = [];
		for (let i = revs.length - 2; i > at && steps.length < MERGE_WALK - 1; i--) {
			const b = await this.api.download(id, revs[i].id);
			if (at < 0 && (await sha256Hex(b)) === mine.remote) break;
			steps.push(b);
		}
		return steps;
	}

	private markDirty(state: SyncState, path: string) {
		if (!state.dirty.includes(path)) state.dirty.push(path);
	}

	/** The revisions of an outside-edited deck.md after the newest one whose bytes Feybon wrote (`ls`), oldest first. At
	 *  most OUTSIDE_WALK back; with no Feybon revision found, the newest alone. */
	private async outsideSteps(f: DriveFile, ls: string | undefined): Promise<{ text: string; key: string }[]> {
		const dec = new TextDecoder();
		const revs = await this.api.revisions(f.id).catch(() => [] as { id: string }[]);
		const steps: { text: string; key: string }[] = [];
		for (let i = revs.length - 1; i >= 0 && steps.length < OUTSIDE_WALK; i--) {
			const bytes = await this.api.download(f.id, revs[i].id);
			if (ls && (await sha256Hex(bytes)) === ls) return steps.reverse();
			steps.push({ text: dec.decode(bytes), key: `drive:${f.id}:${revs[i].id}` });
		}
		if (steps.length) return [steps[0]];
		return [{ text: dec.decode(await this.api.download(f.id)), key: `drive:${f.id}:${f.headRevisionId ?? 'head'}` }];
	}

	/** The doc snapshot an outside edit is adopted from: the `heads/<device>.json` the deck.md's stamp names, checked by its sha256. */
	private async headFor(id: string, props: Record<string, string>): Promise<string | null> {
		if (!props.lh || !props.lhs) return null;
		const fileId = this.state?.heads[`.feybon/decks/${id}/heads/${props.lh}.json`];
		if (!fileId) return null;
		try {
			const bytes = await this.api.download(fileId);
			if ((await sha256Hex(bytes)) !== props.lhs) return null;
			const h = JSON.parse(new TextDecoder().decode(bytes)) as { head?: unknown };
			return typeof h.head === 'string' ? h.head : null;
		} catch {
			return null;
		}
	}

	/** The vault's live entries under the synced roots (or one path), by path. */
	private async localMap(only?: string): Promise<Map<string, Entry>> {
		const m = new Map<string, Entry>();
		const dirs = only ? [dirOf(only)] : ['Decks', 'Library', '.feybon/decks', '.feybon/media', '.feybon/reviews', '.feybon/chats'];
		for (const dir of dirs) {
			const list = await this.d.vault.list(dir, { recursive: !only }).catch(() => [] as Entry[]);
			for (const e of list) if (!e.deleted && !e.damaged) m.set(e.path, e);
		}
		if (!only) {
			// `.feybon/settings.json` sits in `.feybon/` itself, which holds the backups: listed one level only.
			const top = await this.d.vault.list('.feybon', { recursive: false }).catch(() => [] as Entry[]);
			for (const e of top) if (!e.deleted && !e.damaged && mergeable(e.path)) m.set(e.path, e);
		}
		return m;
	}

	// ── Push ─────────────────────────────────────────────────────────────────────────────────────────────────

	/** Push what changed. Returns the pending edit files that wait here for their update file (not synced yet), and
	 *  whether any synced file here is still not what Drive holds (`unsent`): one another tab wrote while this ran. */
	private async push(state: SyncState): Promise<{ waiting: string[]; unsent: boolean }> {
		const recs = await this.d.vault.journal(state.seq);
		const dirty = new Set(state.dirty);
		for (const r of recs) {
			dirty.add(r.path);
			if (r.from) dirty.add(r.from);
		}
		const local = await this.localMap();
		if (!this.scanned) {
			for (const p of local.keys()) dirty.add(p);
			for (const p of Object.keys(state.files)) dirty.add(p);
		}
		const maxSeq = recs.length ? recs[recs.length - 1].seq : state.seq;
		const pendingDecks = new Set<string>();
		const waiting: string[] = [];
		for (const p of local.keys()) {
			const m = PENDING_RE.exec(p);
			if (m) {
				pendingDecks.add(m[1]);
				waiting.push(p);
			}
		}
		const left: string[] = [];
		// Every write before any trash (the checker's finding 4): a compaction's new base reaches Drive before an old base
		// whose name sorts ahead of it is trashed, so no other device ever sees a deck with neither.
		// Among the removals, a deck's deck.md first (S6c's review): its tombstone goes up before any doc file goes to the
		// trash, so a push cut off midway never leaves another device seeing the doc files go with no tombstone, which
		// reads as a trashed folder and sends them all back.
		const gone = (x: string) => !local.has(x);
		const order = [...dirty].filter(syncs).sort((x, y) => Number(gone(x)) - Number(gone(y)) || (gone(x) ? Number(!DECK_MD_RE.test(x)) - Number(!DECK_MD_RE.test(y)) : 0) || byRank(x, y));
		let failure: unknown = null;
		for (const path of order) {
			if (failure) {
				left.push(path);
				continue;
			}
			try {
				if (!(await this.pushOne(state, path, local.get(path), pendingDecks))) left.push(path);
			} catch (err) {
				failure = err;
				left.push(path);
			}
		}
		state.dirty = left;
		state.seq = maxSeq;
		this.scanned = true;
		if (maxSeq > 0) await this.d.vault.trimJournal(maxSeq).catch(() => {});
		if (failure) throw failure;
		// A file another tab promoted while this push ran: too late for the journal read, so not sent, while its pending file
		// was already gone from the listing. It is in `local`, and Drive does not hold it yet (the inversion review's finding 2).
		const unsent = [...local].some(([p, e]) => syncs(p) && !DECK_MD_RE.test(p) && !state.remote[p] && state.files[p]?.local !== e.sha256);
		return { waiting, unsent };
	}

	/** One path up. Returns false when it must wait (a deck.md whose doc files are not up yet). */
	private async pushOne(state: SyncState, path: string, e: Entry | undefined, pendingDecks: Set<string>): Promise<boolean> {
		const mine = state.files[path];
		if (!e) {
			if (state.remote[path]) delete state.remote[path];
			if (!mine) return true;
			const gone = DECK_MD_RE.exec(path)?.[1];
			// A deck deleted here: its tombstone first, so another device that sees deck.md go never mistakes it for a file
			// moved or trashed in Drive (which never deletes a deck), then the file itself to the trash.
			if (gone && !state.tombs[gone]) {
				const tp = tombPath(gone);
				const t = await this.api.upload({ name: nameOf(tp), parent: await this.folderFor(state, dirOf(tp)), bytes: enc.encode(JSON.stringify({ deck: gone, by: this.device })), mime: 'application/json' });
				state.tombs[gone] = t.id;
				(state.ownTombs ??= {})[gone] = t.id;
			}
			await this.api.trash(mine.id).catch((err) => (err instanceof SyncError && err.status === 404 ? undefined : Promise.reject(err)));
			delete state.files[path];
			return true;
		}
		if (mine && mine.local === e.sha256) return true;
		if (state.remote[path]?.sha === e.sha256) return true;
		const deck = DECK_MD_RE.exec(path)?.[1];
		let props: Record<string, string> | undefined;
		let stamped: string | null = null;
		let bytes: Uint8Array | null = null;
		let local = e.sha256;
		if (deck) {
			const ready = await this.deckReady(path, deck, pendingDecks);
			if (!ready) return false;
			({ bytes, local, props, stamped } = ready);
		}
		// Writing to Drive safely (§6.3): Drive has no compare-and-swap, so deck.md and a mergeable file read the head
		// first. A copy this device has not seen is pulled and merged before its own goes up.
		if (mine && (deck || mergeable(path)) && (await this.headMoved(state, path, mine))) return false;
		if (deck && state.tombs[deck]) {
			// The deck exists here again (made anew, or brought back): its tombstone goes.
			await this.api.trash(state.tombs[deck]).catch(() => {});
			delete state.tombs[deck];
		}
		bytes ??= await bytesOf(await this.d.vault.read(path));
		const cur = state.files[path];
		const res = cur ? await this.api.upload({ id: cur.id, bytes, props }) : await this.api.upload({ name: nameOf(path), parent: await this.folderFor(state, dirOf(path)), bytes, props });
		state.files[path] = { id: res.id, remote: res.sha256Checksum ?? local, local, created: res.createdTime ?? cur?.created ?? '', ...(mergeable(path) && res.headRevisionId ? { rev: res.headRevisionId } : {}) };
		if (deck && stamped !== null) {
			// The head file AFTER deck.md (the red team's finding 7): a deck.md that failed to go up never leaves a head
			// file its stamp does not name. A head file that fails here makes deck.md go up again with it next time.
			// The very text the stamp's `lhs` hashed: a save since may have rewritten head.json.
			const headBytes = enc.encode(stamped);
			const hp = `.feybon/decks/${deck}/heads/${this.device}.json`;
			try {
				const hid = state.heads[hp];
				const up = hid ? await this.api.upload({ id: hid, bytes: headBytes, mime: 'application/json' }) : await this.api.upload({ name: nameOf(hp), parent: await this.folderFor(state, dirOf(hp)), bytes: headBytes, mime: 'application/json' });
				state.heads[hp] = up.id;
			} catch (err) {
				state.files[path].local = '';
				throw err;
			}
		}
		return true;
	}

	/**
	 * deck.md's bytes and the props it goes up with, or null while it must wait. It goes up only under a stamp that names
	 * its bytes, and with no pending edits. An update file promoted after this push listed the vault can still trail it by
	 * a cycle: the other device refreshes from its doc files meanwhile (an `ls` that matches), so nothing is lost or doubled.
	 *
	 * The bytes first, hashed here, then the stamp, then the pending files. A save writes its pending file, then the stamp,
	 * then deck.md, so bytes read first are named by the stamp read after them, or the push waits. Checked against the
	 * listing's hash and read later, a save in between sent the new bytes under the old `ls`: Feybon's own write read as
	 * an outside edit on the next device to pull it, which adopted it again and doubled its new lines (S6c's close
	 * property test, seed 79).
	 */
	private async deckReady(path: string, deck: string, pendingDecks: Set<string>): Promise<{ bytes: Uint8Array; local: string; props: Record<string, string>; stamped: string | null } | null> {
		if (pendingDecks.has(deck)) return null;
		// Gone since the listing (removed, or moved to the Trash): the next cycle sends the removal; this one waits.
		const blob = await this.d.vault.read(path).catch(() => null);
		if (!blob) return null;
		const bytes = await bytesOf(blob);
		const local = await sha256Hex(bytes);
		const head = await this.decks?.head(deck);
		if (this.decks && (!head || (JSON.parse(head) as { sha256?: string }).sha256 !== local)) return null;
		const pend = await this.d.vault.list(`.feybon/decks/${deck}/pending`).catch(() => [] as Entry[]);
		if (pend.some((p) => !p.deleted && !p.damaged && PENDING_RE.test(p.path))) return null;
		const props: Record<string, string> = { ls: local };
		if (head) {
			props.lh = this.device as string;
			props.lhs = await sha256Hex(enc.encode(head));
		}
		return { bytes, local, props, stamped: head ?? null };
	}

	/** The Drive folder for a vault directory, made on first use. Looks before making, so two devices share one. */
	private async folderFor(state: SyncState, dir: string): Promise<string> {
		const have = state.folders[dir];
		if (have) return have;
		const parent = await this.folderFor(state, dirOf(dir));
		const name = nameOf(dir);
		const existing = (await this.api.children(parent)).filter((f) => f.mimeType === FOLDER_MIME && f.name === name).sort((a, b) => ((a.createdTime ?? '') < (b.createdTime ?? '') ? -1 : 1))[0];
		const id = existing?.id ?? (await this.api.createFolder(name, parent)).id;
		state.folders[dir] = id;
		return id;
	}

	// ── Compaction (§6.4) ─────────────────────────────────────────────────────────────────────────────────────

	/**
	 * Compact at most one deck a cycle: the one with the most update files in Drive, once it has COMPACT_AT. One device
	 * compacts, elected by a lease in the deck folder's `appProperties` (`<device>:<until>`): write it, read it back, and
	 * go on only while it names this device. Drive has no compare-and-swap, so two devices can both win a race; that
	 * costs a second base, never an edit (`DeckVault.syncCompact` removes only what its read-back base holds, and
	 * `dropCompacted` only what a base here holds). The removals reach the journal and go up on the next cycle: every write
	 * (the new base) before any trash (`push`).
	 */
	private async compactOne(state: SyncState): Promise<void> {
		const decks = this.decks;
		if (!decks?.compact || !this.device) return;
		const counts = new Map<string, number>();
		for (const p of Object.keys(state.files)) {
			const id = UPDATE_FILE_RE.exec(p)?.[1];
			if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
		}
		// The deck with the most update files that can be tried: one that compacted nothing at this count (its updates
		// sit pending) or has no known folder is passed over until its count changes, so it never blocks the rest.
		const id = [...counts]
			.filter(([d, n]) => n >= COMPACT_AT && this.stuck.get(d) !== n && state.folders[`.feybon/decks/${d}`])
			.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
		if (!id) return;
		const folder = state.folders[`.feybon/decks/${id}`];
		// A root synced before compaction existed is marked before the first compaction (the checker's finding 3):
		// `ensureRoot` returns early for a settled root, so the mark is checked here, once per engine.
		if (!this.formatChecked && state.root) {
			const root = await this.api.get(state.root);
			checkFormat(root);
			await this.markFormat(root);
			this.formatChecked = true;
		}
		const now = this.clock.now();
		const held = (f: DriveFile) => {
			const [who, until] = (f.appProperties?.[LEASE_PROP] ?? '').split(':');
			return { who, until: Number(until) || 0 };
		};
		const cur = held(await this.api.get(folder));
		if (cur.who && cur.who !== this.device && cur.until > now) return;
		await this.api.setProps(folder, { [LEASE_PROP]: `${this.device}:${now + LEASE_MS}` });
		const back = held(await this.api.get(folder));
		if (back.who !== this.device) return;
		if (!(await decks.compact(id))) this.stuck.set(id, counts.get(id) ?? 0);
	}

	// ── Big media (§6.3) ─────────────────────────────────────────────────────────────────────────────────────

	/** Bring a big file that stayed in Drive into the vault: when someone opens or plays it. */
	async fetchRemote(path: string): Promise<Entry | null> {
		const s = this.state;
		const r = s?.remote[path];
		if (!s || !r) return null;
		const bytes = await this.api.download(r.id);
		this.applying = true;
		try {
			const e = await this.d.vault.write(path, bytes);
			s.files[path] = { id: r.id, remote: r.sha, local: e.sha256, created: '' };
			delete s.remote[path];
			await this.d.store.put(s);
			this.set({ remoteOnly: Object.keys(s.remote).length });
			return e;
		} finally {
			this.applying = false;
		}
	}
}
