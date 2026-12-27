// @vitest-environment node
/**
 * The desktop vault (vault slice 10a) over a fake folder: the Tauri commands of `desktop/src-tauri/src/vault.rs`,
 * played by a Map. Path confinement and atomic writes are Rust's, tested by `cargo test`; this file tests the page's
 * half: the folder holds exactly the live files, outside edits arrive as remote changes, and the Trash, moves and the
 * first-run copy behave as the browser vault's do.
 */
import { describe, expect, it } from 'vitest';
import { memoryLocks } from './backing';
import { type DesktopCommands, type FileStat, openDesktopVault } from './desktop';
import { openMemoryVault } from './memory';
import type { Change } from './types';

type File = { bytes: Uint8Array; mtime: number };

/** A folder, a stash, an index file and a watcher, in memory. `calls` counts each command. */
function fakeHost() {
	const files = new Map<string, File>();
	const stash = new Map<string, Uint8Array>();
	let index: string | null = null;
	let clock = 1_000;
	const calls: Record<string, number> = {};
	const count = (k: string) => {
		calls[k] = (calls[k] ?? 0) + 1;
	};
	const stat = (path: string): FileStat => {
		const f = files.get(path);
		if (!f) throw new Error(`no file ${path}`);
		return { path, bytes: f.bytes.byteLength, mtime: f.mtime };
	};
	let failIndexSave = false;
	const commands: DesktopCommands = {
		async open() {
			return { root: '/home/a/Documents/Feybon' };
		},
		async list(dir) {
			count('list');
			return [...files.keys()]
				.filter((p) => dir === '' || p.startsWith(`${dir}/`))
				.sort()
				.map(stat);
		},
		async read(path) {
			count('read');
			const f = files.get(path);
			if (!f) throw new Error(`no file ${path}`);
			return new Uint8Array(f.bytes);
		},
		async write(path, bytes, mustBeNew) {
			count('write');
			if (mustBeNew && files.has(path)) throw new Error(`vault: exists: ${path}`);
			files.set(path, { bytes: new Uint8Array(bytes), mtime: ++clock });
			return stat(path);
		},
		async move(from, to) {
			count('move');
			const f = files.get(from);
			if (!f) throw new Error('no file');
			if (files.has(to)) throw new Error(`vault: exists: ${to}`);
			files.delete(from);
			files.set(to, f);
			return stat(to);
		},
		async delete(path) {
			count('delete');
			if (!path.startsWith('.feybon/')) throw new Error(`vault: ${path} is a person's file`);
			files.delete(path);
		},
		async trash(path) {
			count('trash');
			files.delete(path);
		},
		async stash(path, sha) {
			count('stash');
			const f = files.get(path);
			if (f) stash.set(sha, f.bytes);
			files.delete(path);
		},
		async stashRead(sha) {
			const b = stash.get(sha);
			if (!b) throw new Error('no stash');
			return new Uint8Array(b);
		},
		async stashNames() {
			return [...stash.keys()];
		},
		async stashDrop(sha, _name) {
			count('stashDrop');
			stash.delete(sha);
		},
		async unstash(sha, path) {
			count('unstash');
			const b = stash.get(sha);
			if (!b) throw new Error('no stash');
			if (files.has(path)) throw new Error(`vault: exists: ${path}`);
			files.set(path, { bytes: new Uint8Array(b), mtime: ++clock });
			return stat(path);
		},
		async indexLoad() {
			return index;
		},
		async indexSave(text) {
			if (failIndexSave) throw new Error('the disk filled');
			index = text;
		},
		watchNext: () => new Promise(() => {}),
	};
	const enc = new TextEncoder();
	return {
		commands,
		files,
		stash,
		calls,
		get index() {
			return index;
		},
		set index(v: string | null) {
			index = v;
		},
		failSaves(on: boolean) {
			failIndexSave = on;
		},
		/** The OS touches a file: same bytes, new mtime (a backup tool, a sync client). */
		touch(path: string) {
			const f = files.get(path);
			if (f) files.set(path, { bytes: f.bytes, mtime: ++clock });
		},
		/** A person edits the folder in their file manager. */
		edit(path: string, text: string) {
			files.set(path, { bytes: enc.encode(text), mtime: ++clock });
		},
		text: (path: string) => new TextDecoder().decode(files.get(path)?.bytes),
	};
}

const open = (host: ReturnType<typeof fakeHost>, extra: Partial<Parameters<typeof openDesktopVault>[0]> = {}) => openDesktopVault({ commands: host.commands, locks: memoryLocks(), watch: false, outsideDeleteGraceMs: 0, ...extra });

describe('the desktop vault: the folder holds the live files', () => {
	it('writes a deck to its path, and a reopened vault reads it back under the same id', async () => {
		const host = fakeHost();
		const v = await open(host);
		const e = await v.write('Decks/q3.md', '# Q3\n');
		expect(host.text('Decks/q3.md')).toBe('# Q3\n');
		await v.settled();
		v.close();
		const again = await open(host);
		expect(await (await again.read('Decks/q3.md')).text()).toBe('# Q3\n');
		expect((await again.list('Decks'))[0]).toMatchObject({ id: e.id, revision: 1 });
		// The reopen found nothing new on disk, so it wrote nothing.
		expect(host.calls.write).toBe(1);
	});

	it('moves by renaming the file, never by rewriting it', async () => {
		const host = fakeHost();
		const v = await open(host);
		const e = await v.write('Decks/a.md', 'a');
		const moved = await v.move('Decks/a.md', 'Decks/b.md');
		expect(moved.id).toBe(e.id);
		expect([...host.files.keys()]).toEqual(['Decks/b.md']);
		expect(host.calls).toMatchObject({ write: 1, move: 1 });
	});

	it('a remove goes to the Trash (the stash), a restore brings it back, a purge drops it', async () => {
		const host = fakeHost();
		let now = 10_000;
		const v = await open(host, { now: () => now });
		const e = await v.write('Decks/a.md', 'keep me');
		await v.remove('Decks/a.md');
		expect(host.files.has('Decks/a.md')).toBe(false);
		expect(host.stash.get(e.sha256)).toBeDefined();
		expect(await (await v.readDeleted('Decks/a.md')).text()).toBe('keep me');
		await v.restore('Decks/a.md');
		expect(host.text('Decks/a.md')).toBe('keep me');
		await v.remove('Decks/a.md');
		now += 8 * 24 * 3600_000;
		expect(await v.purge()).toBe(1);
		expect(host.stash.size).toBe(0);
		expect(host.calls.stashDrop).toBe(1);
	});

	it('a bookkeeping remove of a person\'s file sends it to the OS trash, never erases it', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('Library/Images/p.jpg', new Uint8Array([1]));
		await v.remove('Library/Images/p.jpg', { trash: false });
		expect(host.files.size).toBe(0);
		expect(host.calls).toMatchObject({ trash: 1 });
		expect(host.calls.delete).toBeUndefined();
	});

	it('a bookkeeping remove erases the file and keeps nothing in the stash', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('.feybon/decks/x/pending/d-1.yjsu', new Uint8Array([1, 2, 3]));
		await v.remove('.feybon/decks/x/pending/d-1.yjsu', { trash: false });
		expect(host.files.size).toBe(0);
		expect(host.stash.size).toBe(0);
		expect(host.calls.delete).toBe(1);
	});

	it('refuses a second path that differs only in letter case (one file on macOS and Windows)', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('Decks/Q3.md', 'a');
		await expect(v.write('Decks/q3.md', 'b')).rejects.toMatchObject({ code: 'exists' });
		expect(host.text('Decks/Q3.md')).toBe('a');
	});
});

describe('the desktop vault: edits made outside the app', () => {
	/** Nothing changed outside since the last pass: the next one reads no file. */
	const expectQuietPass = async (v: Awaited<ReturnType<typeof open>>, host: ReturnType<typeof fakeHost>) => {
		const reads = host.calls.read ?? 0;
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 0 });
		expect(host.calls.read ?? 0).toBe(reads);
	};

	it('adopts an edited file as a remote write, without writing it back', async () => {
		const host = fakeHost();
		const v = await open(host);
		const e = await v.write('Decks/q3.md', 'old');
		const heard: Change[] = [];
		v.watch((cs) => heard.push(...cs));
		host.edit('Decks/q3.md', 'edited in a text editor');
		expect(await v.reconcile()).toEqual({ adopted: 1, removed: 0 });
		expect(await (await v.read('Decks/q3.md')).text()).toBe('edited in a text editor');
		expect(heard).toMatchObject([{ op: 'write', path: 'Decks/q3.md', origin: 'remote', entry: { id: e.id, revision: 2 } }]);
		expect(host.calls.write).toBe(1);
		// Nothing more changed: the next pass reads nothing.
		await expectQuietPass(v, host);
	});

	it('adopts a file added outside, and removes one deleted outside, both as remote changes', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('Decks/gone.md', 'bye');
		const heard: Change[] = [];
		v.watch((cs) => heard.push(...cs));
		host.edit('Decks/new.md', '# New\n');
		host.files.delete('Decks/gone.md');
		expect(await v.reconcile()).toEqual({ adopted: 1, removed: 1 });
		expect((await v.list('Decks')).map((x) => x.path)).toEqual(['Decks/new.md']);
		expect(heard.map((c) => [c.op, c.path, c.origin])).toEqual([
			['write', 'Decks/new.md', 'remote'],
			['remove', 'Decks/gone.md', 'remote'],
		]);
	});

	it('sees files already in the folder when it first opens', async () => {
		const host = fakeHost();
		host.edit('Decks/handmade.md', '# Made by hand\n');
		host.edit('Library/Images/logo.png', 'png');
		const v = await open(host);
		expect((await v.list('', { recursive: true })).map((x) => [x.path, x.kind])).toEqual([
			['Decks/handmade.md', 'markdown'],
			['Library/Images/logo.png', 'image'],
		]);
	});

	// followups.d/4566-p2 (the warm harness on windows-2025): a deck copied into the folder root, then moved into Decks/.
	it('reads a file moved inside the folder at its new path while its old path waits out the delete grace', async () => {
		const host = fakeHost();
		host.edit('board-update.md', '# Board update\n');
		const before = await open(host, { outsideDeleteGraceMs: 60_000 });
		before.close();
		const f = host.files.get('board-update.md') as File;
		host.files.delete('board-update.md');
		host.files.set('Decks/board-update.md', f);
		// Reopened (the app relaunched), and within one session (the watcher's next pass): both read the moved file.
		const v = await open(host, { outsideDeleteGraceMs: 60_000 });
		expect(await (await v.read('Decks/board-update.md')).text()).toBe('# Board update\n');
		host.edit('notes/kept.md', '# Kept\n');
		const k = host.files.get('notes/kept.md') as File;
		await v.reconcile();
		host.files.delete('notes/kept.md');
		host.files.set('Decks/kept.md', k);
		await v.reconcile();
		expect(await (await v.read('Decks/kept.md')).text()).toBe('# Kept\n');
	});

	it('adopts a file with CRLF line endings, stored LF as every text write is', async () => {
		const host = fakeHost();
		host.edit('Decks/windows.md', '# Made on Windows\r\n\r\n- one\r\n');
		const v = await open(host);
		expect((await v.list('Decks')).map((x) => x.path)).toEqual(['Decks/windows.md']);
		expect(await (await v.read('Decks/windows.md')).text()).toBe('# Made on Windows\n\n- one\n');
		expect(host.text('Decks/windows.md')).toBe('# Made on Windows\n\n- one\n');
		// Adopted once: the next pass reads nothing.
		await expectQuietPass(v, host);
	});

	it('leaves a CRLF file alone when it changes again before its LF copy is written', async () => {
		const host = fakeHost();
		const v = await open(host);
		host.edit('Decks/busy.md', 'first\r\n');
		const realList = host.commands.list;
		let lists = 0;
		host.commands.list = async (dir) => {
			// The adoption's stat check, after reconcile read the file: the person saved again in between.
			if (dir === 'Decks' && ++lists === 1) host.edit('Decks/busy.md', 'second\r\n');
			return realList(dir);
		};
		await v.reconcile();
		host.commands.list = realList;
		expect(host.text('Decks/busy.md')).toBe('second\r\n');
		await v.reconcile();
		expect(await (await v.read('Decks/busy.md')).text()).toBe('second\n');
	});

	it('leaves alone a name no vault path can hold', async () => {
		const host = fakeHost();
		host.edit('Decks/what?.md', 'x');
		const v = await open(host);
		expect(await v.list('Decks')).toEqual([]);
		expect(host.files.has('Decks/what?.md')).toBe(true);
	});

	it('a file changed on disk before the index was saved (a crash) is adopted on the next open: the folder wins', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('Decks/a.md', 'one');
		await v.settled();
		host.failSaves(true);
		await expect(v.write('Decks/a.md', 'two')).rejects.toThrow('the disk filled');
		v.close();
		host.failSaves(false);
		const again = await open(host);
		expect(await (await again.read('Decks/a.md')).text()).toBe('two');
	});

	it('a torn index is rebuilt from the folder', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('Decks/a.md', 'kept');
		await v.settled();
		v.close();
		host.index = '{"v":1,"rec';
		const again = await open(host);
		expect(await (await again.read('Decks/a.md')).text()).toBe('kept');
	});
});

describe('the desktop vault: never over a person\'s file', () => {
	it('the app\'s own write does not come back as a remote edit, even when the OS touches the file', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('Decks/q3.md', 'mine');
		const heard: Change[] = [];
		v.watch((cs) => heard.push(...cs));
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 0 });
		host.touch('Decks/q3.md');
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 0 });
		expect(heard).toEqual([]);
	});

	it('a write refuses a file the vault does not know yet, and reconcile adopts it instead', async () => {
		const host = fakeHost();
		const v = await open(host);
		host.edit('Decks/new.md', 'the person\'s file');
		await expect(v.write('Decks/new.md', 'the studio\'s', { baseRevision: 0 })).rejects.toMatchObject({ code: 'conflict' });
		expect(host.text('Decks/new.md')).toBe('the person\'s file');
		await v.reconcile();
		expect(await (await v.read('Decks/new.md')).text()).toBe('the person\'s file');
	});

	it('a move refuses to land on a file the vault does not know', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('Decks/a.md', 'studio a');
		host.edit('Decks/b.md', 'person b');
		await expect(v.move('Decks/a.md', 'Decks/b.md')).rejects.toMatchObject({ code: 'conflict' });
		expect(host.text('Decks/b.md')).toBe('person b');
		expect(host.text('Decks/a.md')).toBe('studio a');
	});

	it('a remove waits when the file was edited outside since the vault read it', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('Decks/a.md', 'old');
		host.edit('Decks/a.md', 'edited outside');
		await expect(v.remove('Decks/a.md')).rejects.toMatchObject({ code: 'conflict' });
		expect(host.text('Decks/a.md')).toBe('edited outside');
		expect(host.stash.size).toBe(0);
	});

	it('an empty folder (a drive not mounted yet) removes nothing', async () => {
		const host = fakeHost();
		const v = await open(host);
		const e = await v.write('Decks/a.md', 'a');
		const saved = new Map(host.files);
		host.files.clear();
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 0 });
		for (const [k, f] of saved) host.files.set(k, f);
		expect((await v.list('Decks'))[0]).toMatchObject({ id: e.id, revision: 1 });
	});

	it('a folder partly present (Decks missing) holds its removes, and only its own', async () => {
		const host = fakeHost();
		const v = await open(host);
		for (const n of ['a', 'b', 'c']) await v.write(`Decks/${n}.md`, n);
		await v.write('Library/Images/p.jpg', new Uint8Array([1]));
		await v.write('Library/Images/q.jpg', new Uint8Array([2]));
		const decks = [...host.files].filter(([k]) => k.startsWith('Decks/'));
		for (const [k] of decks) host.files.delete(k);
		host.files.delete('Library/Images/p.jpg');
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 1 });
		expect((await v.list('Decks')).length).toBe(3);
		for (const [k, f] of decks) host.files.set(k, f);
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 0 });
	});

	it('deleting the last file of a folder, or a file at the root, is a remove, and blocks no other', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('Decks/only.md', 'only');
		await v.write('notes.md', 'notes');
		await v.write('Library/Images/p.jpg', new Uint8Array([1]));
		await v.write('Library/Images/q.jpg', new Uint8Array([2]));
		host.files.delete('Decks/only.md');
		host.files.delete('notes.md');
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 2 });
		host.files.delete('Library/Images/p.jpg');
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 1 });
		expect((await v.list('', { recursive: true })).map((e) => e.path)).toEqual(['Library/Images/q.jpg']);
	});

	it('an iCloud-evicted file (.a.md.icloud) stays in the vault, and is read again once it is downloaded', async () => {
		const host = fakeHost();
		const v = await open(host);
		const e = await v.write('Decks/a.md', 'mine');
		const f = host.files.get('Decks/a.md') as File;
		host.files.delete('Decks/a.md');
		host.files.set('Decks/.a.md.icloud', { bytes: new Uint8Array([0]), mtime: 1 });
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 0 });
		expect((await v.list('Decks')).map((x) => x.path)).toEqual(['Decks/a.md']);
		host.files.delete('Decks/.a.md.icloud');
		host.files.set('Decks/a.md', { bytes: f.bytes, mtime: f.mtime + 1 });
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 0 });
		expect((await v.list('Decks'))[0]).toMatchObject({ id: e.id, revision: 1 });
		expect(await (await v.read('Decks/a.md')).text()).toBe('mine');
	});

	it('a deck evicted while the app was closed reads again once downloaded, with the same size and mtime', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('Decks/a.md', 'mine');
		await v.settled();
		v.close();
		const f = host.files.get('Decks/a.md') as File;
		host.files.delete('Decks/a.md');
		host.files.set('Decks/.a.md.icloud', { bytes: new Uint8Array([0]), mtime: 1 });
		const again = await open(host);
		expect(again.recovery.damaged).toEqual(['Decks/a.md']);
		host.files.delete('Decks/.a.md.icloud');
		host.files.set('Decks/a.md', f); // downloaded: the same bytes, size and mtime
		await again.reconcile();
		expect(await (await again.read('Decks/a.md')).text()).toBe('mine');
		expect((await again.list('Decks'))[0].damaged).toBeUndefined();
	});

	it('a file missing for less than the grace is not a remove; one still missing after it is', async () => {
		const host = fakeHost();
		let now = 1_000_000;
		const v = await open(host, { now: () => now, outsideDeleteGraceMs: 300_000 });
		const e = await v.write('Decks/a.md', 'a');
		await v.write('Decks/b.md', 'b');
		const f = host.files.get('Decks/a.md') as File;
		host.files.delete('Decks/a.md');
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 0 });
		now += 60_000;
		host.files.set('Decks/a.md', f); // a sync client put it back
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 0 });
		expect((await v.list('Decks'))[0]).toMatchObject({ id: e.id, revision: 1 });
		host.files.delete('Decks/a.md');
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 0 });
		now += 300_000;
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 1 });
		v.close();
	});

	it('a file away 10 minutes is a remove into the Trash, marked outside, and comes back under its id', async () => {
		const host = fakeHost();
		let now = 2_000_000;
		const v = await open(host, { now: () => now, outsideDeleteGraceMs: 300_000 });
		const e = await v.write('Decks/a.md', '# A');
		await v.write('Decks/b.md', '# B');
		const heard: Change[] = [];
		v.watch((cs) => heard.push(...cs));
		const f = host.files.get('Decks/a.md') as File;
		host.files.delete('Decks/a.md');
		await v.reconcile();
		now += 300_000;
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 1 });
		const t = (await v.list('Decks', { tombstones: true })).find((x) => x.path === 'Decks/a.md');
		expect(t).toMatchObject({ deleted: true, id: e.id });
		expect(t?.purgeAt).toBeGreaterThan(now);
		expect(heard).toMatchObject([{ op: 'remove', path: 'Decks/a.md', origin: 'remote', outside: true }]);
		now += 300_000;
		host.files.set('Decks/a.md', { bytes: f.bytes, mtime: f.mtime + 5 });
		expect(await v.reconcile()).toEqual({ adopted: 1, removed: 0 });
		expect((await v.list('Decks')).find((x) => x.path === 'Decks/a.md')).toMatchObject({ id: e.id });
		expect(heard[1]).toMatchObject({ op: 'write', path: 'Decks/a.md', origin: 'remote', outside: true });
		expect(await (await v.read('Decks/a.md')).text()).toBe('# A');
		v.close();
	});

	it('a failed index save undoes the change in memory, and reconcile adopts the file from disk', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('Decks/a.md', 'one');
		const heard: Change[] = [];
		v.watch((cs) => heard.push(...cs));
		host.failSaves(true);
		await expect(v.write('Decks/a.md', 'two')).rejects.toThrow('the disk filled');
		expect((await v.list('Decks'))[0]).toMatchObject({ revision: 1 });
		host.failSaves(false);
		await v.reconcile();
		expect(await (await v.read('Decks/a.md')).text()).toBe('two');
		expect(heard.map((c) => c.origin)).toEqual(['remote']);
	});

	it('a name spelled another way on disk (NFD) keeps its record', async () => {
		const host = fakeHost();
		const v = await open(host);
		await v.write('Decks/café.md', 'x');
		const f = host.files.get('Decks/café.md') as File;
		host.files.delete('Decks/café.md');
		host.files.set('Decks/café.md'.normalize('NFD'), f);
		expect(await v.reconcile()).toEqual({ adopted: 0, removed: 0 });
		expect((await v.list('Decks')).length).toBe(1);
	});
});

describe('the desktop vault: the first run copies the browser vault in', () => {
	it('copies every live file once, and never over a file the folder holds with other bytes', async () => {
		const host = fakeHost();
		host.edit('Decks/both.md', 'the folder copy');
		const browser = await openMemoryVault();
		await browser.write('Decks/one.md', '# One\n');
		await browser.write('Decks/both.md', 'the browser copy');
		await browser.write('Library/Images/p.jpg', new Uint8Array([9, 9]));
		await browser.write('Decks/deleted.md', 'x');
		await browser.remove('Decks/deleted.md');
		const v = await open(host, { copyFrom: async () => browser });
		expect(v.copied).toEqual({ done: true, copied: 2, kept: ['Decks/both.md'], failed: 0 });
		expect(host.text('Decks/one.md')).toBe('# One\n');
		expect(host.text('Decks/both.md')).toBe('the folder copy');
		expect(host.files.has('Decks/deleted.md')).toBe(false);
		// The browser vault is a copy source only: it still holds everything.
		expect((await browser.list('Decks')).length).toBe(2);
		await v.settled();
		v.close();
		host.files.delete('Decks/one.md');
		const again = await open(host, { copyFrom: async () => browser });
		expect(again.copied).toBeNull();
		expect(host.files.has('Decks/one.md')).toBe(false);
	});

	it('a partial copy resumes at the next open, and never brings back a deck deleted in between', async () => {
		const host = fakeHost();
		const browser = await openMemoryVault();
		await browser.write('Decks/one.md', 'one');
		await browser.write('Decks/two.md', 'two');
		let failTwo = true;
		const flaky = { list: browser.list, read: (p: string) => (failTwo && p === 'Decks/two.md' ? Promise.reject(new Error('read failed')) : browser.read(p)) };
		const v = await open(host, { copyFrom: async () => flaky });
		expect(v.copied).toMatchObject({ done: false, copied: 1, failed: 1 });
		await v.remove('Decks/one.md');
		await v.settled();
		v.close();
		failTwo = false;
		const again = await open(host, { copyFrom: async () => flaky });
		expect(again.copied).toMatchObject({ done: true, copied: 1 });
		expect(host.files.has('Decks/one.md')).toBe(false);
		expect(host.text('Decks/two.md')).toBe('two');
	});

	it('a browser vault that cannot be opened is tried again at the next open', async () => {
		const host = fakeHost();
		const browser = await openMemoryVault();
		await browser.write('Decks/one.md', 'one');
		const v = await open(host, {
			copyFrom: async () => {
				throw new Error('no database');
			},
		});
		expect(v.copied).toMatchObject({ done: false });
		await v.settled();
		v.close();
		const again = await open(host, { copyFrom: async () => browser });
		expect(again.copied).toMatchObject({ done: true, copied: 1 });
	});
});
