/**
 * The memory backing: a vault that lives in one JavaScript realm. For tests, and for any host that has
 * no durable storage. Each store is a plain object, so a test can keep the stores, drop the vault, and
 * open a new vault over them: that is a restart, and the startup scan runs again.
 */
import { type BlobStore, dueInTrash, holds, type IndexStore, memoryLocks } from './backing';
import { type OpenOptions, openVault } from './core';
import type { JournalRecord, Rec, VaultHandle } from './types';

export interface MemoryBlobStore extends BlobStore {
	/** The raw bytes by blob name: a test reaches in here to tear or drop a blob. */
	readonly raw: Map<string, Uint8Array>;
}

export function memoryBlobs(): MemoryBlobStore {
	const raw = new Map<string, Uint8Array>();
	return {
		raw,
		async put(sha, bytes) {
			raw.set(sha, new Uint8Array(bytes));
		},
		async get(sha) {
			const b = raw.get(sha);
			return b ? new Blob([new Uint8Array(b)]) : null;
		},
		async delete(sha) {
			raw.delete(sha);
		},
		async names() {
			return [...raw.keys()];
		},
	};
}

export interface MemoryIndexStore extends IndexStore {
	readonly records: Map<string, Rec>;
	readonly log: JournalRecord[];
	readonly meta: Map<string, unknown>;
	/** The last journal sequence number handed out. */
	readonly seq: number;
}

const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));

/** What a memory index starts from: a saved one (the desktop vault keeps its index as one JSON file). */
export interface MemoryIndexSeed {
	readonly records?: readonly Rec[];
	readonly log?: readonly JournalRecord[];
	readonly meta?: Readonly<Record<string, unknown>>;
	readonly seq?: number;
}

/** Hooks a host adds around a memory index (the desktop vault, `desktop.ts`). */
export interface MemoryIndexHooks {
	/** Runs after a change is planned and before it commits; a throw refuses the change, and nothing is committed. */
	beforeCommit?(puts: readonly Rec[]): Promise<void>;
	/** Runs after every change, to make it durable; `apply` passes the records it committed. A throw from `apply` undoes
	 *  that change in memory. */
	persist?(puts?: readonly Rec[]): Promise<void>;
}

export function memoryIndex(seed: MemoryIndexSeed = {}, hooks: MemoryIndexHooks = {}): MemoryIndexStore {
	const records = new Map<string, Rec>((seed.records ?? []).map((r) => [r.path, r]));
	const log: JournalRecord[] = [...(seed.log ?? [])];
	const meta = new Map<string, unknown>(Object.entries(seed.meta ?? {}));
	let seq = seed.seq ?? 0;
	const persist = async (puts?: readonly Rec[]) => hooks.persist?.(puts);
	return {
		records,
		log,
		meta,
		get seq() {
			return seq;
		},
		async get(path) {
			return clone(records.get(path));
		},
		async under(dir) {
			return [...records.values()].filter((r) => dir === '' || r.path.startsWith(`${dir}/`)).map(clone);
		},
		async apply(paths, plan) {
			const { puts, journal, result } = plan(paths.map((p) => clone(records.get(p))));
			await hooks.beforeCommit?.(puts);
			const before = puts.map((r) => records.get(r.path));
			const [logLength, seqBefore] = [log.length, seq];
			for (const r of puts) records.set(r.path, clone(r));
			for (const j of journal) log.push({ ...j, seq: ++seq });
			try {
				await persist(puts);
			} catch (err) {
				// All or nothing (backing.ts): a change that could not be made durable is undone.
				puts.forEach((r, i) => {
					const was = before[i];
					if (was) records.set(r.path, was);
					else records.delete(r.path);
				});
				log.length = logLength;
				seq = seqBefore;
				throw err;
			}
			return result;
		},
		async mark(recs) {
			for (const r of recs) records.set(r.path, clone(r));
			await persist();
		},
		async refs(sha) {
			let n = 0;
			for (const r of records.values()) if (holds(r) && r.sha256 === sha) n++;
			return n;
		},
		async purgeable(before, limit) {
			return dueInTrash([...records.values()], before, limit).map(clone);
		},
		async journal(after) {
			return log.filter((j) => j.seq > after).map(clone);
		},
		async trimJournal(through) {
			let i = 0;
			while (i < log.length && log[i].seq <= through) i++;
			log.splice(0, i);
			await persist();
		},
		async getMeta<T>(key: string) {
			return clone(meta.get(key)) as T | undefined;
		},
		async setMeta(key, value) {
			meta.set(key, clone(value));
			await persist();
		},
		async metaOnce<T>(key: string, make: () => T) {
			if (!meta.has(key)) {
				meta.set(key, make());
				await persist();
			}
			return clone(meta.get(key)) as T;
		},
		async bump(key) {
			const n = ((meta.get(key) as number | undefined) ?? 0) + 1;
			meta.set(key, n);
			await persist();
			return n;
		},
		close() {},
	};
}

/** A memory vault. Pass `blobs` and `index` from an earlier one to reopen it (a simulated restart). */
export function openMemoryVault(opts: Partial<OpenOptions> = {}): Promise<VaultHandle> {
	return openVault({ blobs: memoryBlobs(), index: memoryIndex(), locks: memoryLocks(), ...opts });
}
