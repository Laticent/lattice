// @vitest-environment node
/**
 * The fake Drive server's contract (storage plan slice S6f): the calls the sync engine makes, the `drive.file`
 * view, the changes feed, the failures it must survive, the quota units it spends, and that the fake itself is
 * deterministic. The Playwright transport runs in real browsers in docs/e2e/fake-drive.spec.ts.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { rng } from '../lastra/decode/test-support';
import { type FakeDrive, type FakeDriveDevice, FOLDER, fakeDrive } from './fake-drive.test-helper';

const API = 'https://www.googleapis.com';
const dec = (b: ArrayBuffer) => new TextDecoder().decode(new Uint8Array(b));

/** A tiny Drive client over one device and one token: the shape the sync engine's calls will take. */
function client(dev: FakeDriveDevice, token: string) {
	const call = (path: string, init: RequestInit = {}) =>
		dev.fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers as Record<string, string>) } });
	const ok = async (r: Response) => {
		const body = await r.json();
		if (!r.ok) throw Object.assign(new Error(`${r.status} ${JSON.stringify(body)}`), { status: r.status, body });
		return body;
	};
	const multipart = (meta: object, data: string, type = 'text/markdown') => {
		const b = 'BOUNDARY-xyz';
		return {
			headers: { 'Content-Type': `multipart/related; boundary=${b}` },
			body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n${data}\r\n--${b}--`,
		};
	};
	return {
		call,
		folder: async (name: string, parents?: string[]) =>
			(await ok(await call('/drive/v3/files', { method: 'POST', body: JSON.stringify({ name, mimeType: FOLDER, parents }) }))).id as string,
		upload: async (meta: object, data: string, fields = 'id,headRevisionId') =>
			ok(await call(`/upload/drive/v3/files?uploadType=multipart&fields=${fields}`, { method: 'POST', ...multipart(meta, data) })),
		update: async (id: string, data: string, fields = 'id,headRevisionId') =>
			ok(await call(`/upload/drive/v3/files/${id}?uploadType=media&fields=${fields}`, { method: 'PATCH', body: data, headers: { 'Content-Type': 'text/markdown' } })),
		patch: async (id: string, meta: object, query = '') =>
			ok(await call(`/drive/v3/files/${id}?fields=id,name,parents,trashed,appProperties${query}`, { method: 'PATCH', body: JSON.stringify(meta) })),
		get: async (id: string, fields: string) => ok(await call(`/drive/v3/files/${id}?fields=${encodeURIComponent(fields)}`)),
		text: async (id: string) => dec(await (await call(`/drive/v3/files/${id}?alt=media`)).arrayBuffer()),
		list: async (q: string, extra = '') => ok(await call(`/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name),nextPageToken${extra}`)),
		startToken: async () => (await ok(await call('/drive/v3/changes/startPageToken'))).startPageToken as string,
		changes: async (token: string, extra = '') =>
			ok(await call(`/drive/v3/changes?pageToken=${token}&fields=${encodeURIComponent('changes(fileId,removed,file(name,parents,trashed,headRevisionId)),nextPageToken,newStartPageToken')}${extra}`)),
		ok,
	};
}

const setup = () => {
	const drive = fakeDrive();
	const a = client(drive.device('a'), drive.token());
	return { drive, a };
};

describe('auth', () => {
	it('refuses a missing, unknown, expired or revoked token with 401', async () => {
		const drive = fakeDrive();
		const dev = drive.device('a');
		const about = '/drive/v3/about?fields=user(permissionId)';
		expect((await dev.fetch(`${API}${about}`)).status).toBe(401);
		expect((await client(dev, 'fake-token-nope').call(about)).status).toBe(401);
		const t = drive.token('me', 1000);
		expect((await client(dev, t).call(about)).status).toBe(200);
		drive.advance(1000);
		const res = await client(dev, t).call(about);
		expect(res.status).toBe(401);
		expect((await res.json()).error.errors[0].reason).toBe('authError');
		const t2 = drive.token();
		drive.revoke(t2);
		expect((await client(dev, t2).call(about)).status).toBe(401);
	});

	it("reports each account's permissionId, and about.get needs fields", async () => {
		const drive = fakeDrive();
		const dev = drive.device('a');
		const me = client(dev, drive.token('me'));
		const other = client(dev, drive.token('other'));
		expect((await me.call('/drive/v3/about')).status).toBe(400);
		const p = async (c: typeof me) => (await c.ok(await c.call('/drive/v3/about?fields=user(permissionId)'))).user.permissionId;
		expect(await p(me)).toBe(drive.permissionId('me'));
		expect(await p(other)).toBe(drive.permissionId('other'));
		expect(await p(me)).not.toBe(await p(other));
	});

	it("keeps each account's files apart", async () => {
		const drive = fakeDrive();
		const dev = drive.device('a');
		const me = client(dev, drive.token('me'));
		const other = client(dev, drive.token('other'));
		const { id } = await me.upload({ name: 'a.md' }, 'x');
		expect((await other.call(`/drive/v3/files/${id}`)).status).toBe(404);
		expect(drive.files('other')).toEqual([]);
	});
});

describe('files', () => {
	it('creates a folder tree and uploads into it, with checksums and appProperties', async () => {
		const { drive, a } = setup();
		const root = await a.folder('Lattice');
		const decks = await a.folder('Decks', [root]);
		const up = await a.upload({ name: 'Q3.md', parents: [decks], appProperties: { latticeId: 'd1' } }, '# Q3\n');
		const meta = await a.get(up.id, 'id,name,parents,appProperties,headRevisionId,md5Checksum,sha256Checksum,size,mimeType');
		expect(meta).toMatchObject({ name: 'Q3.md', parents: [decks], appProperties: { latticeId: 'd1' }, size: '5', mimeType: 'text/markdown' });
		expect(meta.sha256Checksum).toBe(createHash('sha256').update('# Q3\n').digest('hex'));
		expect(meta.md5Checksum).toBe(createHash('md5').update('# Q3\n').digest('hex'));
		expect(meta.headRevisionId).toBe(up.headRevisionId);
		expect(await a.text(up.id)).toBe('# Q3\n');
		expect(drive.files().map((f) => f.path)).toEqual(['Lattice', 'Lattice/Decks', 'Lattice/Decks/Q3.md']);
	});

	it('returns only the default fields when none are asked for, as Drive does', async () => {
		const { a } = setup();
		const { id } = await a.upload({ name: 'a.md' }, 'x');
		const res = await a.ok(await a.call(`/drive/v3/files/${id}`));
		expect(res).toEqual({ kind: 'drive#file', id, name: 'a.md', mimeType: 'text/markdown' });
	});

	it('keeps every revision, and serves an old one by id', async () => {
		const { a } = setup();
		const v1 = await a.upload({ name: 'a.md' }, 'one');
		const v2 = await a.update(v1.id, 'two');
		expect(v2.headRevisionId).not.toBe(v1.headRevisionId);
		const revs = await a.ok(await a.call(`/drive/v3/files/${v1.id}/revisions?fields=revisions(id,size)`));
		expect(revs.revisions.map((r: { id: string }) => r.id)).toEqual([v1.headRevisionId, v2.headRevisionId]);
		const old = await a.call(`/drive/v3/files/${v1.id}/revisions/${v1.headRevisionId}?alt=media`);
		expect(dec(await old.arrayBuffer())).toBe('one');
		expect(await a.text(v1.id)).toBe('two');
	});

	it('moves with addParents/removeParents, and refuses parents in the body', async () => {
		const { a } = setup();
		const x = await a.folder('X');
		const y = await a.folder('Y');
		const { id } = await a.upload({ name: 'a.md', parents: [x] }, 'a');
		const moved = await a.patch(id, { name: 'b.md' }, `&addParents=${y}&removeParents=${x}`);
		expect(moved).toMatchObject({ name: 'b.md', parents: [y] });
		const res = await a.call(`/drive/v3/files/${id}`, { method: 'PATCH', body: JSON.stringify({ parents: [x] }) });
		expect(res.status).toBe(403);
		expect((await res.json()).error.errors[0].reason).toBe('fieldNotWritable');
	});

	it('merges appProperties, deletes a key set to null, and refuses one over 124 bytes', async () => {
		const { a } = setup();
		const { id } = await a.upload({ name: 'a.md', appProperties: { latticeId: 'd1', sha256: 'aa' } }, 'a');
		expect((await a.patch(id, { appProperties: { sha256: null, extra: 'e' } })).appProperties).toEqual({ latticeId: 'd1', extra: 'e' });
		const res = await a.call(`/drive/v3/files/${id}`, { method: 'PATCH', body: JSON.stringify({ appProperties: { k: 'v'.repeat(124) } }) });
		expect(res.status).toBe(400);
	});

	it('trashes a folder and everything under it, and untrashes it', async () => {
		const { drive, a } = setup();
		const root = await a.folder('Lattice');
		const { id } = await a.upload({ name: 'a.md', parents: [root] }, 'a');
		await a.patch(root, { trashed: true });
		expect(await a.get(id, 'trashed,explicitlyTrashed')).toEqual({ trashed: true, explicitlyTrashed: false });
		expect((await a.list("trashed = false")).files).toEqual([]);
		drive.web().untrash(root);
		expect((await a.list("trashed = false")).files.map((f: { name: string }) => f.name).sort()).toEqual(['Lattice', 'a.md']);
	});

	it('refuses a request whole: a refused update stores no content, no name and no change', async () => {
		const { drive, a } = setup();
		const x = await a.folder('X');
		const { id } = await a.upload({ name: 'a.md' }, 'ONE');
		const t = await a.startToken();
		const b = 'BB';
		const res = await a.call(`/upload/drive/v3/files/${id}?uploadType=multipart`, {
			method: 'PATCH',
			headers: { 'Content-Type': `multipart/related; boundary=${b}` },
			body: `--${b}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ parents: [x] })}\r\n--${b}\r\nContent-Type: text/markdown\r\n\r\nTWO\r\n--${b}--`,
		});
		expect(res.status).toBe(403);
		const big = await a.call(`/drive/v3/files/${id}`, { method: 'PATCH', body: JSON.stringify({ name: 'renamed.md', appProperties: { k: 'v'.repeat(124) } }) });
		expect(big.status).toBe(400);
		expect(await a.text(id)).toBe('ONE');
		expect(drive.files().find((f) => f.id === id)).toMatchObject({ name: 'a.md', revisions: 1 });
		expect((await a.changes(t)).changes).toEqual([]);
	});

	it('keeps one parent per file, and no folder under itself or under a file', async () => {
		const { a } = setup();
		const x = await a.folder('X');
		const y = await a.folder('Y', [x]);
		const { id } = await a.upload({ name: 'a.md', parents: [x] }, 'a');
		const reason = async (r: Response) => [r.status, (await r.json()).error.errors[0].reason];
		const multi = 'BB';
		expect(
			await reason(
				await a.call('/upload/drive/v3/files?uploadType=multipart', {
					method: 'POST',
					headers: { 'Content-Type': `multipart/related; boundary=${multi}` },
					body: `--${multi}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ name: 'b.md', parents: [x, y] })}\r\n--${multi}\r\nContent-Type: text/plain\r\n\r\nb\r\n--${multi}--`,
				}),
			),
		).toEqual([403, 'cannotAddParent']);
		const patch = (target: string, q: string) => a.call(`/drive/v3/files/${target}?${q}`, { method: 'PATCH', body: '{}' });
		expect(await reason(await patch(id, `addParents=${y}`))).toEqual([403, 'cannotAddParent']);
		expect(await reason(await patch(x, `addParents=${x}&removeParents=root`))).toEqual([400, 'invalid']);
		expect(await reason(await patch(x, `addParents=${y}&removeParents=root`))).toEqual([400, 'invalid']);
		expect(await reason(await patch(y, `addParents=${id}&removeParents=${x}`))).toEqual([400, 'invalid']);
		expect((await a.get(id, 'parents')).parents).toEqual([x]);
	});

	it('serves My Drive as files/root, and refuses to download a Google-native document', async () => {
		const { drive, a } = setup();
		expect(await a.get('root', 'id,name,mimeType')).toEqual({ id: expect.any(String), name: 'My Drive', mimeType: FOLDER });
		const doc = await a.ok(
			await a.call('/drive/v3/files?fields=id,md5Checksum,size', { method: 'POST', body: JSON.stringify({ name: 'Notes', mimeType: 'application/vnd.google-apps.document' }) }),
		);
		expect(doc).toEqual({ id: doc.id });
		const res = await a.call(`/drive/v3/files/${doc.id}?alt=media`);
		expect([res.status, (await res.json()).error.errors[0].reason]).toEqual([403, 'fileNotDownloadable']);
		expect(drive.files()[0].bytes).toBeNull();
	});

	it('creates with a generated id once; a retry with the same id is a 409, not a second file', async () => {
		const { drive, a } = setup();
		const { ids } = await a.ok(await a.call('/drive/v3/files/generateIds?count=2'));
		await a.upload({ id: ids[0], name: 'a.md' }, 'a');
		await expect(a.upload({ id: ids[0], name: 'a.md' }, 'a')).rejects.toMatchObject({ status: 409 });
		await expect(a.upload({ id: 'made-up', name: 'b.md' }, 'b')).rejects.toMatchObject({ status: 400 });
		for (const count of ['0', 'abc', '1001']) expect((await a.call(`/drive/v3/files/generateIds?count=${count}`)).status).toBe(400);
		expect(drive.files()).toHaveLength(1);
	});

	it('uploads in resumable chunks, answers a status query with 308 and Range, and resumes', async () => {
		const { drive, a } = setup();
		const init = await a.call('/upload/drive/v3/files?uploadType=resumable', {
			method: 'POST',
			body: JSON.stringify({ name: 'v.mp4' }),
			headers: { 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': '10' },
		});
		expect(init.status).toBe(200);
		const at = init.headers.get('location') as string;
		const put = (body: string, range: string) => drive.device('a').fetch(at, { method: 'PUT', body, headers: { Authorization: `Bearer ${drive.token()}`, 'Content-Range': range } });
		const first = await put('01234', 'bytes 0-4/10');
		expect(first.status).toBe(308);
		expect(first.headers.get('range')).toBe('bytes=0-4');
		const status = await put('', 'bytes */10');
		expect(status.headers.get('range')).toBe('bytes=0-4');
		const done = await put('56789', 'bytes 5-9/10');
		expect(done.status).toBe(200);
		expect(drive.files()[0]).toMatchObject({ name: 'v.mp4', mimeType: 'video/mp4' });
		expect(dec((drive.files()[0].bytes as Uint8Array).buffer as ArrayBuffer)).toBe('0123456789');
	});

	it('answers a finished session with the file when the last reply was lost, and refuses more bytes than declared', async () => {
		const { drive, a } = setup();
		const start = async (len: string) =>
			(
				await a.call('/upload/drive/v3/files?uploadType=resumable', {
					method: 'POST',
					body: JSON.stringify({ name: 'v.mp4' }),
					headers: { 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': len },
				})
			).headers.get('location') as string;
		const put = (at: string, body: string, range: string) => a.call(at.slice(API.length), { method: 'PUT', body, headers: { 'Content-Range': range } });
		const at = await start('3');
		drive.fault({ method: 'PUT', network: 'after' });
		await expect(put(at, 'abc', 'bytes 0-2/3')).rejects.toThrow(TypeError);
		const status = await put(at, '', 'bytes */3');
		expect(status.status).toBe(200);
		expect((await status.json()).name).toBe('v.mp4');
		expect(drive.files()).toHaveLength(1);
		const over = await start('3');
		expect((await put(over, 'abcdef', 'bytes 0-5/6')).status).toBe(400);
		expect(drive.files()).toHaveLength(1);
	});

	it('refuses an upload past the storage quota with storageQuotaExceeded, and changes nothing', async () => {
		const { drive, a } = setup();
		drive.setQuota('me', 8);
		await a.upload({ name: 'a.md' }, '12345');
		const err = await a.upload({ name: 'b.md' }, '12345').catch((e) => e);
		expect(err.status).toBe(403);
		expect(err.body.error.errors[0].reason).toBe('storageQuotaExceeded');
		expect(drive.files().map((f) => f.name)).toEqual(['a.md']);
	});
});

describe('search', () => {
	it('finds the Lattice root deterministically: by name, type, parent and not trashed, oldest first', async () => {
		const { drive, a } = setup();
		const first = await a.folder('Lattice');
		drive.advance(1000);
		await a.folder('Lattice');
		const q = "name = 'Lattice' and mimeType = 'application/vnd.google-apps.folder' and 'root' in parents and trashed = false";
		const res = await a.list(q, '&orderBy=createdTime');
		expect(res.files.map((f: { id: string }) => f.id)[0]).toBe(first);
		expect(res.files).toHaveLength(2);
	});

	it('finds by appProperties and pages with pageSize', async () => {
		const { a } = setup();
		for (const n of [1, 2, 3]) await a.upload({ name: `${n}.md`, appProperties: { kind: 'deck' } }, `${n}`);
		const q = "appProperties has { key='kind' and value='deck' }";
		const p1 = await a.list(q, '&pageSize=2&orderBy=name');
		expect(p1.files.map((f: { name: string }) => f.name)).toEqual(['1.md', '2.md']);
		const p2 = await a.list(q, `&pageSize=2&orderBy=name&pageToken=${p1.nextPageToken}`);
		expect(p2.files.map((f: { name: string }) => f.name)).toEqual(['3.md']);
		expect(p2.nextPageToken).toBeUndefined();
	});

	it("answers a clause it does not model with a 400 naming it, never a silent wrong answer", async () => {
		const { a } = setup();
		const res = await a.call(`/drive/v3/files?q=${encodeURIComponent("fullText contains 'x'")}`);
		expect(res.status).toBe(400);
		expect((await res.json()).error.message).toContain("fullText contains 'x'");
	});

	it("sees only what drive.file lets the app see: its own files and ones opened to it", async () => {
		const { drive, a } = setup();
		const mine = await a.upload({ name: 'mine.md' }, 'm');
		const theirs = drive.web().create({ name: 'theirs.md', data: 't' });
		expect((await a.list("trashed = false")).files.map((f: { id: string }) => f.id)).toEqual([mine.id]);
		expect((await a.call(`/drive/v3/files/${theirs}`)).status).toBe(404);
		drive.web().grant(theirs);
		expect(await a.text(theirs)).toBe('t');
	});
});

describe('changes', () => {
	it('lists one entry per file at its latest state, then hands back a new start token', async () => {
		const { drive, a } = setup();
		const t0 = await a.startToken();
		const { id } = await a.upload({ name: 'a.md' }, 'one');
		await a.update(id, 'two');
		const b = await a.upload({ name: 'b.md' }, 'b');
		drive.web().update(id, 'three');
		const page = await a.changes(t0);
		expect(page.changes.map((c: { fileId: string }) => c.fileId)).toEqual([b.id, id]);
		expect(page.changes[1].file.headRevisionId).toBe(drive.files().find((f) => f.id === id)?.headRevisionId);
		expect(page.nextPageToken).toBeUndefined();
		expect((await a.changes(page.newStartPageToken)).changes).toEqual([]);
	});

	it("shows the same account's edit in Drive itself as a revision the app did not write, still by `me`", async () => {
		const { drive, a } = setup();
		const { id, headRevisionId } = await a.upload({ name: 'a.md' }, 'one');
		const t = await a.startToken();
		drive.web().update(id, 'outside');
		const page = await a.ok(await a.call(`/drive/v3/changes?pageToken=${t}&fields=changes(file(headRevisionId,lastModifyingUser(me,permissionId)))`));
		expect(page.changes[0].file.lastModifyingUser).toEqual({ me: true, permissionId: drive.permissionId() });
		expect(page.changes[0].file.headRevisionId).not.toBe(headRevisionId);
	});

	it('lists what is under a folder that moves into the trash, since each is now trashed', async () => {
		const { a } = setup();
		const bin = await a.folder('Bin');
		const m = await a.folder('M');
		const { id: child } = await a.upload({ name: 'c.md', parents: [m] }, 'c');
		await a.patch(bin, { trashed: true });
		const t = await a.startToken();
		await a.patch(m, {}, `&addParents=${bin}&removeParents=root`);
		const page = await a.changes(t);
		expect(page.changes.map((c: { fileId: string; file: { trashed: boolean } }) => [c.fileId, c.file.trashed])).toEqual([
			[m, true],
			[child, true],
		]);
	});

	it('lists a trash as a change with trashed set, and a delete as removed', async () => {
		const { drive, a } = setup();
		const { id } = await a.upload({ name: 'a.md' }, 'a');
		const t = await a.startToken();
		await a.patch(id, { trashed: true });
		expect((await a.changes(t)).changes).toEqual([{ fileId: id, removed: false, file: expect.objectContaining({ trashed: true }) }]);
		const t2 = await a.startToken();
		drive.web().remove(id);
		expect((await a.changes(t2)).changes).toEqual([{ fileId: id, removed: true }]);
	});

	it('pages a long feed with nextPageToken, and refuses a token from the future', async () => {
		const { a } = setup();
		const t = await a.startToken();
		for (const n of [1, 2, 3, 4, 5]) await a.upload({ name: `${n}.md` }, `${n}`);
		const seen: string[] = [];
		let page = await a.changes(t, '&pageSize=2');
		while (page.nextPageToken) {
			seen.push(...page.changes.map((c: { file: { name: string } }) => c.file.name));
			page = await a.changes(page.nextPageToken, '&pageSize=2');
		}
		seen.push(...page.changes.map((c: { file: { name: string } }) => c.file.name));
		expect(seen).toEqual(['1.md', '2.md', '3.md', '4.md', '5.md']);
		expect((await a.call('/drive/v3/changes?pageToken=999')).status).toBe(400);
	});
});

describe('failures', () => {
	it('answers a scripted 429 with Retry-After once, changes nothing, then serves normally', async () => {
		const { drive, a } = setup();
		const f = drive.fault({ method: 'POST', path: '/upload/', status: 429, retryAfter: 7 });
		const res = await a.call('/upload/drive/v3/files?uploadType=media', { method: 'POST', body: 'x' });
		expect(res.status).toBe(429);
		expect(res.headers.get('retry-after')).toBe('7');
		expect((await res.json()).error.errors[0].reason).toBe('rateLimitExceeded');
		expect(drive.files()).toEqual([]);
		await a.upload({ name: 'a.md' }, 'a');
		expect(f.hits).toBe(1);
		expect(drive.files()).toHaveLength(1);
	});

	it('scripts 403 userRateLimitExceeded for one device only', async () => {
		const drive = fakeDrive();
		const t = drive.token();
		const a = client(drive.device('a'), t);
		const b = client(drive.device('b'), t);
		drive.fault({ device: 'a', status: 403, reason: 'userRateLimitExceeded', times: 2 });
		expect((await a.call('/drive/v3/changes/startPageToken')).status).toBe(403);
		expect((await b.call('/drive/v3/changes/startPageToken')).status).toBe(200);
		expect((await a.call('/drive/v3/changes/startPageToken')).status).toBe(403);
		expect((await a.call('/drive/v3/changes/startPageToken')).status).toBe(200);
	});

	it("drops a request before it lands ('before'), or after the work is done ('after')", async () => {
		const { drive, a } = setup();
		drive.fault({ network: 'before' });
		await expect(a.upload({ name: 'a.md' }, 'a')).rejects.toThrow(TypeError);
		expect(drive.files()).toEqual([]);
		expect(drive.units(), 'a request that never arrived costs nothing').toBe(0);
		drive.fault({ network: 'after' });
		await expect(a.upload({ name: 'a.md' }, 'a')).rejects.toThrow(TypeError);
		expect(drive.files().map((f) => f.name)).toEqual(['a.md']);
	});

	it('takes one device offline while the other keeps working, and logs nothing for the offline one', async () => {
		const drive = fakeDrive();
		const t = drive.token();
		const devA = drive.device('a');
		const a = client(devA, t);
		const b = client(drive.device('b'), t);
		devA.offline = true;
		await expect(a.startToken()).rejects.toThrow(TypeError);
		await b.upload({ name: 'b.md' }, 'b');
		devA.offline = false;
		expect((await a.list('trashed = false')).files.map((f: { name: string }) => f.name)).toEqual(['b.md']);
		expect(drive.calls.filter((c) => c.device === 'a').map((c) => c.status)).toEqual([200]);
	});
});

describe('quota units', () => {
	it('charges each call by its kind, per device (§6.3)', async () => {
		const drive = fakeDrive();
		const t = drive.token();
		const a = client(drive.device('a'), t);
		const b = client(drive.device('b'), t);
		const { id } = await a.upload({ name: 'a.md' }, 'a'); // write 50
		await a.get(id, 'id'); // metadata 5
		await a.text(id); // download 200
		await b.list('trashed = false'); // list 100
		await b.changes(await b.startToken()); // startPageToken 5 + changes 100
		expect(drive.units((c) => c.device === 'a')).toBe(255);
		expect(drive.units((c) => c.device === 'b')).toBe(205);
		expect(drive.units()).toBe(460);
		expect(fakeDrive({ units: { write: 1 } }).units()).toBe(0);
	});

	it('takes measured costs in place of the assumed ones', async () => {
		const drive = fakeDrive({ units: { write: 1, startPageToken: 0 } });
		const a = client(drive.device('a'), drive.token());
		await a.upload({ name: 'a.md' }, 'a');
		await a.startToken();
		expect(drive.units()).toBe(1);
	});
});

/**
 * The property the sync engine leans on: a device that starts from a start token and applies every change it is
 * handed ends with the server's state. The ops cover the app's writes, moves of files and folders (a refused one
 * included), folder trash, the user's own edits and deletes in Drive, and files the user creates and later opens
 * to the app. Ops come from a seeded generator, its seed in each test's name (#32).
 */
describe('a seeded changes-feed model test', () => {
	const run = async (seed: number, drive: FakeDrive) => {
		const rnd = rng(seed);
		const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
		const a = client(drive.device('a'), drive.token());
		const t0 = await a.startToken();
		const root = await a.folder('Lattice');
		const sub = [await a.folder('X', [root]), await a.folder('Y', [root])];
		const folders = [root, ...sub];
		const parentOf = (id: string) => drive.files().find((f) => f.id === id)?.parents[0] as string;
		const ids: string[] = [];
		const hidden: string[] = [];
		// The replica polls as the engine will: after every step it reads the feed from its token, a page of 3 at a time,
		// and must then match the server. Checking only at the end would miss a change a later one happens to repair.
		type Seen = { name: string; parents: string[]; trashed: boolean; head: string | null };
		const replica = new Map<string, Seen>();
		let token = t0;
		const poll = async () => {
			for (;;) {
				const page = await a.changes(token, '&pageSize=3');
				for (const c of page.changes) {
					if (c.removed) replica.delete(c.fileId);
					else replica.set(c.fileId, { name: c.file.name, parents: c.file.parents, trashed: c.file.trashed, head: c.file.headRevisionId ?? null });
				}
				token = page.nextPageToken ?? page.newStartPageToken;
				if (!page.nextPageToken) return;
			}
		};
		const truth = () =>
			new Map(drive.files().filter((f) => f.visible).map((f): [string, Seen] => [f.id, { name: f.name, parents: f.parents, trashed: f.trashed, head: f.headRevisionId }]));
		const mismatches: string[] = [];
		const ops = ['create', 'create', 'update', 'rename', 'trash', 'untrash', 'webEdit', 'remove', 'tick', 'move', 'moveFolder', 'trashFolder', 'untrashFolder', 'webCreate', 'grant'];
		for (let step = 0; step < 80; step++) {
			const op = pick(ops);
			const id = ids.length ? pick(ids) : null;
			const folder = pick(sub);
			if (op === 'create' || !id) ids.push((await a.upload({ name: `f${step}.md`, parents: [pick(folders)] }, `s${step}`)).id);
			else if (op === 'update') await a.update(id, `u${step}`);
			else if (op === 'rename') await a.patch(id, { name: `r${step}.md` });
			else if (op === 'trash') await a.patch(id, { trashed: true });
			else if (op === 'untrash') drive.web().untrash(id);
			else if (op === 'webEdit') drive.web().update(id, `w${step}`);
			else if (op === 'remove') {
				drive.web().remove(id);
				ids.splice(ids.indexOf(id), 1);
			} else if (op === 'move') await a.patch(id, {}, `&addParents=${pick(folders)}&removeParents=${parentOf(id)}`);
			else if (op === 'moveFolder') {
				const dest = pick(folders.filter((f) => f !== folder));
				// A move under itself is refused (400) and must change nothing; the replay below would see any change.
				await a.patch(folder, {}, `&addParents=${dest}&removeParents=${parentOf(folder)}`).catch((e) => {
					if (e.status !== 400) throw e;
				});
			} else if (op === 'trashFolder') await a.patch(folder, { trashed: true });
			else if (op === 'untrashFolder') drive.web().untrash(folder);
			else if (op === 'webCreate') hidden.push(drive.web().create({ name: `h${step}.md`, parents: [pick(folders)], data: `h${step}` }));
			else if (op === 'grant' && hidden.length) {
				const g = hidden.shift() as string;
				drive.web().grant(g);
				ids.push(g);
			} else drive.advance(Math.floor(rnd() * 120_000));
			await poll();
			const want = truth();
			const wrong = [...new Set([...want.keys(), ...replica.keys()])].filter((k) => JSON.stringify(want.get(k)) !== JSON.stringify(replica.get(k)));
			if (wrong.length) mismatches.push(`step ${step} (${op}): ${wrong.length} file(s) differ, e.g. ${wrong[0]}`);
		}
		return { mismatches, replica, truth: truth() };
	};

	// 24 seeds: a folder move that recorded no children was caught by 6 of them (measured 2026-11-30), by 1 of the first 5.
	for (const seed of Array.from({ length: 24 }, (_, i) => i + 1)) {
		it(`replays to the server's state (seed ${seed})`, async () => {
			const { mismatches, replica, truth } = await run(seed, fakeDrive());
			expect(mismatches, `seed ${seed}: the replica after each poll`).toEqual([]);
			expect(replica, `seed ${seed}: the replica at the end`).toEqual(truth);
		});
	}

	it('is deterministic: the same seed makes the same calls and the same files', async () => {
		const d1 = fakeDrive();
		const d2 = fakeDrive();
		await run(42, d1);
		await run(42, d2);
		expect(d2.calls).toEqual(d1.calls);
		expect(d2.files()).toEqual(d1.files());
	});
});
