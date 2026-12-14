/**
 * The sync engine (slice 6 of engineering/decisions/2026-11-22-local-first-drive-storage.md, §6.3 and §6.4).
 * It mirrors the vault's synced paths (`scope.ts`) to a `Lattice/` folder in the person's Drive, both ways.
 *
 * WHY A FILE MIRROR IS ENOUGH. Every device writes only its own deck update files (`updates/<device>-<seq>.yjsu`),
 * bases are named by their content, and assets never change after they are written. So pulling another device's
 * files into the vault IS the merge: the deck engine (`DeckVault`) applies whatever doc files it finds. The one file
 * every device writes is `Decks/<id>.md`, the readable copy, and it follows the doc: a deck.md that Lattice wrote
 * (its sha256 is the `ls` stamp in its `appProperties`) is never copied in; the deck is refreshed from its doc files
 * instead. A deck.md whose bytes do not match its stamp was edited outside Lattice, and is adopted as a Yjs edit on a
 * fork at the doc state the stamp names (`heads/<device>.json`), keyed by that state and the new text, so two devices
 * adopting it make the same items and the text appears once (§6.4, Outside edits).
 *
 * WHEN IT RUNS (§6.3, "Required in slice 6"): a cycle on start, on focus, two seconds after a local write, on a
 * storage action the person takes (`syncNow`), and on a poll: every 60 s while the tab is visible and used in the last
 * 5 minutes, every 5 minutes after that, never while hidden. All on the injected clock, so tests control time.
 *
 * "SYNCED" IS EARNED (§6.3, An honest "Synced"): nothing left to push, nothing left to download, the token valid
 * and for the right account (the worker's `status()`, never the chip's phase), and a poll since the tab last gained
 * focus.
 */
import type { TokenStatus } from '../drive-auth/protocol';
import type { Entry, VaultHandle } from '../vault/types';
import { DriveApi, type DriveCall, type DriveChange, type DriveFile, FOLDER_MIME, FORMAT_PROP, ROOT_PROP, SyncError, seeded } from './drive-api';
import { byRank, DECK_FILE_RE, DECK_MD_RE, dirOf, HEADS_RE, nameOf, PENDING_RE, REVIEW_RE, syncs, TOMB_RE, tombPath, triggers } from './scope';
import { emptyState, type SyncState, type SyncStore } from './store';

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
	/** Turn each open deck's pending edits into an update file once its minute is up (§6.4, at most one a minute). */
	promoteDue(): Promise<void>;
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

export type SyncPhase = 'off' | 'syncing' | 'synced' | 'paused' | 'mismatch' | 'offline' | 'quota' | 'folder-missing' | 'update-required' | 'error';

export type SyncStatus = {
	phase: SyncPhase;
	/** Paths waiting to go up. */
	pending: number;
	/** Big files that stay in Drive until opened (§6.3). Not counted against "Synced". */
	remoteOnly: number;
	lastSyncAt: number | null;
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
	clock?: Clock;
	/** Seeds the backoff jitter; printed by tests (HARD RULE #32). */
	seed?: number;
	visible?: () => boolean;
	/** Files above this many bytes, outside `.lattice/`, stay in Drive until opened (§6.3: 5 MB). */
	bigBytes?: number;
};

export const POLL_ACTIVE_MS = 60_000;
export const POLL_IDLE_MS = 5 * 60_000;
export const ACTIVE_WINDOW_MS = 5 * 60_000;
export const WRITE_DEBOUNCE_MS = 2_000;
export const BIG_BYTES = 5 * 1024 * 1024;
/** A cycle a write started polls only when the last poll is at least this old. */
export const POLL_FLOOR_MS = 30_000;
/** The Drive format this engine writes. A root marked higher means a newer Lattice wrote it: sync stops and says so. */
export const FORMAT = 2;
/** How many Drive revisions back an outside edit's walk goes looking for the one Lattice wrote. */
export const OUTSIDE_WALK = 20;
/** A deck is compacted once this many of its update files are in Drive (§6.4). A new device's first walk then
 *  downloads at most about this many per deck, not a year's worth (lib/drive-sync/README.md, Compaction). */
export const COMPACT_AT = 32;
/** How long a device holds a deck's compaction lease. A lease past this is free; a clock skew that frees one early
 *  costs a second base, never an edit, because compaction is lossless and keeps whatever it cannot confirm. */
export const LEASE_MS = 10 * 60_000;
export const LEASE_PROP = 'latticeLease';
/** For this long after a root is chosen, each cycle checks Drive still names it the oldest. */
export const ROOT_SETTLE_MS = 10 * 60_000;

const DOC_FILE_RE = /^\.lattice\/decks\/[^/]+\/(?:base-[0-9a-f]+\.yjs|updates\/[^/]+\.yjsu)$/;
const UPDATE_FILE_RE = /^\.lattice\/decks\/([^/]+)\/updates\/[^/]+\.yjsu$/;

const realClock: Clock = { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
const enc = new TextEncoder();

async function sha256Hex(bytes: Uint8Array): Promise<string> {
	const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
	return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

/** A root a newer Lattice marked with a higher format: stop rather than fight its files (a compaction, a rename). */
function checkFormat(root: DriveFile): void {
	const v = Number(root.appProperties?.[FORMAT_PROP] ?? 1);
	if (Number.isFinite(v) && v > FORMAT) throw new SyncError('format', 'A newer version of Lattice wrote this Drive folder');
}

export class SyncEngine {
	private readonly api: DriveApi;
	private readonly clock: Clock;
	private readonly decks: DeckHooks | null;
	private readonly visible: () => boolean;
	private readonly bigBytes: number;
	private state: SyncState | null = null;
	private st: SyncStatus = { phase: 'off', pending: 0, remoteOnly: 0, lastSyncAt: null, error: null };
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
	/** When `changes.list` last ran: a cycle a write started skips the poll inside POLL_FLOOR_MS of it (§6.3, quota). */
	private lastPollAt = Number.NEGATIVE_INFINITY;
	/** Backoff sleeps in progress, so a test can tell a cycle that waits on the clock from one still working. */
	private sleeping = 0;
	/** The root's format mark was checked this run (`compactOne`). */
	private formatChecked = false;
	/** Decks whose compaction removed nothing, by the update-file count then: tried again once the count changes. */
	private readonly stuck = new Map<string, number>();

	constructor(private readonly d: EngineDeps) {
		this.clock = d.clock ?? realClock;
		this.decks = d.decks ?? null;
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
			// Only a write that can go up starts a cycle: an update file, a base, a Library file. A save writes the pending file
			// and deck.md every 400 ms, and neither can go up until the update file exists (§6.4), so they would only spend
			// polls; the regular poll promotes pending edits once their minute is up (`promoteDue`).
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

	/** Visibility changed: a hidden tab stops polling; a shown one polls now. */
	onVisibility(): void {
		if (this.visible()) void this.kick();
		else this.schedule();
	}

	/** The person used the tab (a key, a click): keeps the 60 s cadence. */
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

	private schedule() {
		if (this.timer !== null) this.clock.clearTimeout(this.timer);
		this.timer = null;
		if (!this.started || !this.visible()) return;
		const active = this.clock.now() - this.lastUsed < ACTIVE_WINDOW_MS;
		this.timer = this.clock.setTimeout(
			() => {
				this.timer = null;
				void this.kick();
			},
			active ? POLL_ACTIVE_MS : POLL_IDLE_MS,
		);
	}

	// ── One cycle ────────────────────────────────────────────────────────────────────────────────────────────

	private async cycle(why: 'poll' | 'write'): Promise<void> {
		const tok = await this.d.token().catch(() => null);
		if (!tok?.valid) return this.set({ phase: 'paused', error: null });
		if (!tok.matches || !tok.account) return this.set({ phase: 'mismatch', error: null });
		if (!this.state || this.state.account !== tok.account) {
			this.state = (await this.d.store.get(tok.account)) ?? emptyState(tok.account);
			this.state.tombs ??= {};
			this.scanned = false;
		}
		const state = this.state;
		this.device ??= await this.d.vault.deviceId();
		const epoch = this.focusEpoch;
		this.set({ phase: 'syncing', error: null });
		try {
			// The Library's records first, so a record changed here counts as changed here when the pull meets Drive's copy.
			await this.d.library?.publish();
			await this.ensureRoot(state);
			if (why === 'poll' || !state.token || this.clock.now() - this.lastPollAt >= POLL_FLOOR_MS) {
				await this.pull(state);
				this.lastPollAt = this.clock.now();
				this.polledEpoch = epoch;
				await this.d.store.put(state);
			}
			await this.decks?.promoteDue();
			let waiting = 0;
			if (!this.quotaHold) {
				waiting = await this.push(state);
				if (!state.dirty.length) await this.compactOne(state);
			}
			await this.d.store.put(state);
			// Honest (§6.3): pending edits in this browser that are not in an update file yet are not synced either.
			const pending = state.dirty.length + waiting;
			const done = pending === 0 && this.polledEpoch === this.focusEpoch && !this.quotaHold;
			this.set({ phase: this.quotaHold ? 'quota' : done ? 'synced' : 'syncing', pending, remoteOnly: Object.keys(state.remote).length, lastSyncAt: this.clock.now() });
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

	/** The `Lattice/` root: the stored one, else the oldest Lattice made, else a new one (§6.3). */
	private async ensureRoot(state: SyncState): Promise<void> {
		if (state.root && this.clock.now() - (state.rootAt ?? 0) >= ROOT_SETTLE_MS) return;
		if (state.root) {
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
			const made = await this.api.createFolder('Lattice', null, { [ROOT_PROP]: '1', [FORMAT_PROP]: String(FORMAT) });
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

	/** Mark a root an older Lattice made with this format, before any compaction: a v1 device would send compacted files
	 *  up again, so it stops at the mark instead (`update-required`). */
	private async markFormat(root: DriveFile): Promise<void> {
		if (Number(root.appProperties?.[FORMAT_PROP] ?? 1) < FORMAT) await this.api.setProps(root.id, { [FORMAT_PROP]: String(FORMAT) });
	}

	/** "Lattice/ folder missing or in trash" is a state of its own; its way out is a fresh root and a full re-upload. */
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

	/** A folder's path under the root, walking parents Drive names; null when it is not under `Lattice/`. */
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
				if (c.removed || c.file?.trashed) throw new SyncError('folder-missing', 'The Lattice folder in Drive is missing or in the trash');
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
				// Moved out of Lattice/ (or never in it): to us, gone.
				const p = byId.get(f.id);
				if (p !== undefined) items.push({ path: p, file: null, id: f.id });
				continue;
			}
			// A file Lattice knows keeps its path by id: a rename in Drive is not a new deck or a second copy (the red team's
			// finding 5). Lattice goes on writing to it under the name Drive shows.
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
						continue;
					}
					state.tombs[tomb] = it.id;
					const paths = [...local.keys()].filter((p) => DECK_MD_RE.exec(p)?.[1] === tomb || DECK_FILE_RE.exec(p)?.[1] === tomb);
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
					for (const p of paths) delete state.files[p];
					if (paths.length) await this.decks?.remove(tomb);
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
					// A file gone from Drive without a tombstone (trashed, moved, a rebuilt .lattice/) is never deleted here: the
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
				if (cur && cur.sha256 === remoteSha) {
					state.files[it.path] = { id: it.id, remote: remoteSha, local: cur.sha256, created: f.createdTime ?? '' };
					continue;
				}
				if (cur && known && cur.sha256 !== known.local) continue; // changed here since the last sync: ours goes up, Drive keeps the old revision
				const size = Number(f.size ?? 0);
				if (size > this.bigBytes && !it.path.startsWith('.lattice/')) {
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
			// Lattice wrote it from a doc whose files arrived first: refresh from them, never copy it in.
			await this.decks.refresh(id);
			const after = (await this.localMap(path)).get(path);
			state.files[path] = { id: f.id, remote: remoteSha, local: after?.sha256 === remoteSha ? remoteSha : (prev?.local ?? ''), created: f.createdTime ?? '' };
			if (after && after.sha256 !== state.files[path].local) this.markDirty(state, path);
			return;
		}
		// Edited outside Lattice (§6.4): adopt every revision since the one Lattice last wrote, in order, chained from the
		// stamp's doc state, each keyed by its revision id. Then deck.md goes up again with a fresh stamp, even when its
		// bytes match Drive's, so the next outside edit chains from here.
		const steps = await this.outsideSteps(f, props.ls);
		await this.decks.adopt(id, steps, await this.headFor(id, props));
		state.files[path] = { id: f.id, remote: remoteSha, local: '', created: f.createdTime ?? '' };
		this.markDirty(state, path);
	}

	private markDirty(state: SyncState, path: string) {
		if (!state.dirty.includes(path)) state.dirty.push(path);
	}

	/** The revisions of an outside-edited deck.md after the newest one whose bytes Lattice wrote (`ls`), oldest first. At
	 *  most OUTSIDE_WALK back; with no Lattice revision found, the newest alone. */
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
		const fileId = this.state?.heads[`.lattice/decks/${id}/heads/${props.lh}.json`];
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
		const dirs = only ? [dirOf(only)] : ['Decks', 'Library', '.lattice/decks', '.lattice/media', '.lattice/reviews'];
		for (const dir of dirs) {
			const list = await this.d.vault.list(dir, { recursive: !only }).catch(() => [] as Entry[]);
			for (const e of list) if (!e.deleted && !e.damaged) m.set(e.path, e);
		}
		return m;
	}

	// ── Push ─────────────────────────────────────────────────────────────────────────────────────────────────

	/** Push what changed. Returns how many pending edit files wait here for their update file (not synced yet). */
	private async push(state: SyncState): Promise<number> {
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
		let waiting = 0;
		for (const p of local.keys()) {
			const m = PENDING_RE.exec(p);
			if (m) {
				pendingDecks.add(m[1]);
				waiting++;
			}
		}
		const left: string[] = [];
		// Every write before any trash (the checker's finding 4): a compaction's new base reaches Drive before an old base
		// whose name sorts ahead of it is trashed, so no other device ever sees a deck with neither.
		const order = [...dirty].filter(syncs).sort((x, y) => Number(!local.has(x)) - Number(!local.has(y)) || byRank(x, y));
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
		return waiting;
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
		if (deck) {
			// deck.md goes up only once the doc files hold its text: no pending edits, and a stamp that matches it.
			if (pendingDecks.has(deck)) return false;
			const head = await this.decks?.head(deck);
			if (this.decks && (!head || (JSON.parse(head) as { sha256?: string }).sha256 !== e.sha256)) return false;
			if (mine) {
				// Writing to Drive safely (§6.3): Drive has no compare-and-swap, so read the head first. A copy we have not
				// seen is pulled and merged before ours goes up.
				const now = await this.api.get(mine.id).catch((err) => (err instanceof SyncError && err.status === 404 ? null : Promise.reject(err)));
				if (now && !now.trashed && now.sha256Checksum !== mine.remote) {
					this.again = true;
					return false;
				}
				if (!now || now.trashed) delete state.files[path];
			}
			props = { ls: e.sha256 };
			if (head) {
				stamped = head;
				props.lh = this.device as string;
				props.lhs = await sha256Hex(enc.encode(head));
			}
		}
		if (deck && state.tombs[deck]) {
			// The deck exists here again (made anew, or brought back): its tombstone goes.
			await this.api.trash(state.tombs[deck]).catch(() => {});
			delete state.tombs[deck];
		}
		const bytes = await bytesOf(await this.d.vault.read(path));
		const cur = state.files[path];
		const res = cur ? await this.api.upload({ id: cur.id, bytes, props }) : await this.api.upload({ name: nameOf(path), parent: await this.folderFor(state, dirOf(path)), bytes, props });
		state.files[path] = { id: res.id, remote: res.sha256Checksum ?? e.sha256, local: e.sha256, created: res.createdTime ?? cur?.created ?? '' };
		if (deck && stamped !== null) {
			// The head file AFTER deck.md (the red team's finding 7): a deck.md that failed to go up never leaves a head
			// file its stamp does not name. A head file that fails here makes deck.md go up again with it next time.
			// The very text the stamp's `lhs` hashed: a save since may have rewritten head.json.
			const headBytes = enc.encode(stamped);
			const hp = `.lattice/decks/${deck}/heads/${this.device}.json`;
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
			.filter(([d, n]) => n >= COMPACT_AT && this.stuck.get(d) !== n && state.folders[`.lattice/decks/${d}`])
			.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
		if (!id) return;
		const folder = state.folders[`.lattice/decks/${id}`];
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
