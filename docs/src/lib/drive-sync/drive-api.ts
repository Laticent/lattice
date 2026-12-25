/**
 * The Drive v3 calls sync makes, over one injected `call(path, init)`: the token worker's `drive` op in the
 * browser (the token never leaves the worker, design §9.2), a `TokenCore` over the fake Drive in tests.
 *
 * Retries live here (design §6.3, "The journal and the offline queue" and "Quotas and cost"): a 429, a 403
 * `rateLimitExceeded` / `userRateLimitExceeded`, a 5xx or a dropped network retries with truncated exponential
 * backoff, capped at 64 s, with jitter from a SEEDED generator (HARD RULE #32), and honors `Retry-After`. A full
 * Drive (`storageQuotaExceeded`) never retries: it is a sync state, not an error to wait out.
 */

export const FOLDER_MIME = 'application/vnd.google-apps.folder';
/** The `appProperties` key that marks the folder Feybon made as its root. */
export const ROOT_PROP = 'feybonRoot';
/** The root's `appProperties` key for the Drive format version (engine `FORMAT`). */
export const FORMAT_PROP = 'feybonFormat';
/** A stated `Retry-After` longer than this is held to it: a cycle never sleeps for an hour on one header. */
export const RETRY_AFTER_MAX_S = 300;
/** Backoff cap (§6.3). */
export const BACKOFF_CAP_MS = 64_000;
/** Attempts per call before the cycle gives up and tries again on the next trigger. */
export const MAX_ATTEMPTS = 6;

export type DriveCall = (path: string, init?: RequestInit) => Promise<Response>;

/** What every file call asks for: the default fields omit `headRevisionId` and the checksums (the fake keeps that rule). */
export const FILE_FIELDS = 'id,name,mimeType,parents,trashed,appProperties,headRevisionId,sha256Checksum,size,createdTime';

export type DriveFile = {
	id: string;
	name: string;
	mimeType: string;
	parents?: string[];
	trashed?: boolean;
	appProperties?: Record<string, string>;
	headRevisionId?: string;
	sha256Checksum?: string;
	size?: string;
	createdTime?: string;
};
export type DriveChange = { fileId: string; removed?: boolean; file?: DriveFile };

export type SyncErrorCode = 'quota' | 'offline' | 'auth' | 'mismatch' | 'folder-missing' | 'format' | 'http';

export class SyncError extends Error {
	constructor(
		readonly code: SyncErrorCode,
		message: string,
		readonly status = 0,
	) {
		super(message);
		this.name = 'SyncError';
	}
}

/** mulberry32: a small seeded generator, so a backoff sequence replays from its printed seed. */
export function seeded(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** The wait before retry `n` (1-based): equal jitter, between half and all of min(cap, 1 s · 2^(n-1)), never below a stated Retry-After. */
export function backoffMs(n: number, rand: () => number, retryAfterS: number | null): number {
	const ceiling = Math.min(BACKOFF_CAP_MS, 1000 * 2 ** (n - 1));
	const jittered = Math.floor(ceiling / 2 + rand() * (ceiling / 2));
	return Math.max(jittered, retryAfterS !== null ? retryAfterS * 1000 : 0);
}

/** `Retry-After` as seconds or as an HTTP date, held to RETRY_AFTER_MAX_S; null when absent or unreadable. */
export function retryAfterS(h: string | null, now: number): number | null {
	if (!h) return null;
	const n = Number(h);
	const s = Number.isFinite(n) ? n : (Date.parse(h) - now) / 1000;
	return Number.isFinite(s) && s > 0 ? Math.min(Math.ceil(s), RETRY_AFTER_MAX_S) : null;
}

export type ApiDeps = {
	call: DriveCall;
	sleep: (ms: number) => Promise<void>;
	rand: () => number;
};

const enc = new TextEncoder();
const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

async function reasonOf(res: Response): Promise<string> {
	try {
		const j = (await res.clone().json()) as { error?: { errors?: { reason?: string }[]; status?: string } };
		return j.error?.errors?.[0]?.reason ?? j.error?.status ?? '';
	} catch {
		return '';
	}
}

export class DriveApi {
	/** Waits slept by backoff, for the tests' budget and the seeded-jitter proof. */
	readonly waits: number[] = [];
	private uploads = 0;
	constructor(private readonly d: ApiDeps) {}

	/** One call with the retry rules. Returns the response of a 2xx; throws a `SyncError` otherwise. */
	async req(path: string, init: RequestInit = {}): Promise<Response> {
		for (let attempt = 1; ; attempt++) {
			let res: Response | null = null;
			let netErr: unknown = null;
			try {
				res = await this.d.call(path, init);
			} catch (err) {
				const code = (err as { code?: string } | null)?.code;
				// The token worker's own refusals. None is retried here: a lapsed or revoked sign-in pauses (renew on the next
				// storage tap), a different account asks first (ruling 10), anything else is a fault in this code.
				if (code === 'no-token' || code === 'expired' || code === 'revoked' || code === 'scope') throw new SyncError('auth', (err as Error).message);
				if (code === 'mismatch') throw new SyncError('mismatch', (err as Error).message);
				if (code && code !== 'network') throw new SyncError('http', (err as Error).message);
				netErr = err;
			}
			if (res?.ok) return res;
			let retryAfter: number | null = null;
			if (res) {
				const reason = await reasonOf(res);
				if (reason === 'storageQuotaExceeded') throw new SyncError('quota', 'Google Drive is full', res.status);
				const rate = res.status === 429 || (res.status === 403 && /rateLimitExceeded/i.test(reason));
				if (!rate && res.status < 500) throw new SyncError('http', `${init.method ?? 'GET'} ${path.split('?')[0]}: ${res.status} ${reason}`, res.status);
				retryAfter = retryAfterS(res.headers.get('retry-after'), Date.now());
			}
			if (attempt >= MAX_ATTEMPTS) throw netErr ? new SyncError('offline', 'Drive is unreachable') : new SyncError('http', `${path.split('?')[0]}: ${res?.status}`, res?.status ?? 0);
			const wait = backoffMs(attempt, this.d.rand, retryAfter);
			this.waits.push(wait);
			await this.d.sleep(wait);
		}
	}

	async json<T>(path: string, init?: RequestInit): Promise<T> {
		return (await (await this.req(path, init)).json()) as T;
	}

	/** The oldest live folder Feybon made as its root (§6.3: chosen deterministically), or null. */
	async findRoot(prop: string = ROOT_PROP): Promise<DriveFile | null> {
		const query = `appProperties has { key='${prop}' and value='1' } and trashed = false`;
		const r = await this.json<{ files: DriveFile[] }>(`/drive/v3/files?q=${encodeURIComponent(query)}&orderBy=createdTime&pageSize=10&fields=${encodeURIComponent(`files(${FILE_FIELDS})`)}`);
		return r.files[0] ?? null;
	}

	createFolder(name: string, parent: string | null, props: Record<string, string> = {}): Promise<DriveFile> {
		const body = { name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}), ...(Object.keys(props).length ? { appProperties: props } : {}) };
		return this.json<DriveFile>(`/drive/v3/files?fields=${encodeURIComponent(FILE_FIELDS)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	}

	get(id: string): Promise<DriveFile> {
		return this.json<DriveFile>(`/drive/v3/files/${encodeURIComponent(id)}?fields=${encodeURIComponent(FILE_FIELDS)}`);
	}

	async download(id: string, revision?: string): Promise<Uint8Array> {
		const path = revision ? `/drive/v3/files/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revision)}?alt=media` : `/drive/v3/files/${encodeURIComponent(id)}?alt=media`;
		return new Uint8Array(await (await this.req(path)).arrayBuffer());
	}

	/** Every child of `folder`, folders included, paged. */
	async children(folder: string): Promise<DriveFile[]> {
		const out: DriveFile[] = [];
		let page: string | undefined;
		do {
			const r = await this.json<{ files: DriveFile[]; nextPageToken?: string }>(
				`/drive/v3/files?q=${encodeURIComponent(`${q(folder)} in parents and trashed = false`)}&pageSize=1000&fields=${encodeURIComponent(`nextPageToken,files(${FILE_FIELDS})`)}${page ? `&pageToken=${page}` : ''}`,
			);
			out.push(...r.files);
			page = r.nextPageToken;
		} while (page);
		return out;
	}

	/** A create with metadata and bytes in one multipart request; an update when `id` is given. */
	upload(o: { id?: string; name?: string; parent?: string; bytes: Uint8Array; mime?: string; props?: Record<string, string> }): Promise<DriveFile> {
		// A counter, not the jitter generator: an upload must not shift the seeded backoff sequence.
		const boundary = `feybon-boundary-${++this.uploads}`;
		const meta: Record<string, unknown> = {};
		if (!o.id) {
			meta.name = o.name;
			if (o.parent) meta.parents = [o.parent];
		}
		if (o.props) meta.appProperties = o.props;
		const mime = o.mime ?? 'application/octet-stream';
		const head = enc.encode(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\ncontent-type: ${mime}\r\n\r\n`);
		const tail = enc.encode(`\r\n--${boundary}--`);
		const body = new Uint8Array(head.length + o.bytes.length + tail.length);
		body.set(head, 0);
		body.set(o.bytes, head.length);
		body.set(tail, head.length + o.bytes.length);
		const path = o.id ? `/upload/drive/v3/files/${encodeURIComponent(o.id)}?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}` : `/upload/drive/v3/files?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}`;
		// Bytes, never a Blob: Playwright's WebKit route drops a Blob body (fake-drive README).
		return this.json<DriveFile>(path, { method: o.id ? 'PATCH' : 'POST', headers: { 'content-type': `multipart/related; boundary=${boundary}` }, body });
	}

	/** Set `appProperties` on a file or folder, metadata only (one write): the format mark and the compaction lease. */
	setProps(id: string, props: Record<string, string>): Promise<DriveFile> {
		return this.json<DriveFile>(`/drive/v3/files/${encodeURIComponent(id)}?fields=${encodeURIComponent(FILE_FIELDS)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ appProperties: props }) });
	}

	/** Rename a file or folder and change its `appProperties` (a null value removes one), metadata only (one write). */
	patch(id: string, meta: { name?: string; appProperties?: Record<string, string | null> }): Promise<DriveFile> {
		return this.json<DriveFile>(`/drive/v3/files/${encodeURIComponent(id)}?fields=${encodeURIComponent(FILE_FIELDS)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(meta) });
	}

	/** A file's revisions, oldest first (Drive keeps them; §6.4 walks every one since the last Feybon wrote). */
	async revisions(id: string): Promise<{ id: string }[]> {
		const r = await this.json<{ revisions?: { id: string }[] }>(`/drive/v3/files/${encodeURIComponent(id)}/revisions?pageSize=200&fields=${encodeURIComponent('revisions(id)')}`);
		return r.revisions ?? [];
	}

	/** To the trash, never a delete: Drive keeps it 30 days (§6.3, Deletes). */
	trash(id: string): Promise<DriveFile> {
		return this.json<DriveFile>(`/drive/v3/files/${encodeURIComponent(id)}?fields=${encodeURIComponent(FILE_FIELDS)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
	}

	async startPageToken(): Promise<string> {
		return (await this.json<{ startPageToken: string }>('/drive/v3/changes/startPageToken')).startPageToken;
	}

	/** Every change since `token`, paged to the end, and the token to poll from next. */
	async changes(token: string): Promise<{ changes: DriveChange[]; next: string }> {
		const out: DriveChange[] = [];
		let page = token;
		for (;;) {
			const r = await this.json<{ changes: DriveChange[]; nextPageToken?: string; newStartPageToken?: string }>(
				`/drive/v3/changes?pageToken=${encodeURIComponent(page)}&pageSize=1000&includeRemoved=true&fields=${encodeURIComponent(`nextPageToken,newStartPageToken,changes(fileId,removed,file(${FILE_FIELDS}))`)}`,
			);
			out.push(...r.changes);
			if (r.newStartPageToken) return { changes: out, next: r.newStartPageToken };
			if (!r.nextPageToken) return { changes: out, next: page };
			page = r.nextPageToken;
		}
	}
}
