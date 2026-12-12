/**
 * A fake Google Drive v3 server for sync tests (storage plan slice S6f; design:
 * engineering/decisions/2026-11-22-local-first-drive-storage.md §6.3 and §10, slice 6's proof).
 *
 * It answers the Drive calls the sync engine makes, from memory, over two transports: `device.fetch` (a `fetch`
 * for unit tests) and `device.route(pageOrContext)` (Playwright, so two browser contexts are two devices). Nothing
 * reaches Google, and no real credential exists: a token is a string this server issued.
 *
 * It is deterministic (HARD RULE #32): its clock moves only when a test calls `advance`, ids count up, and it
 * draws no random number. Failure is scripted (`fault`), never random, so a test that wants chaos draws it from
 * its own seeded generator and prints the seed.
 *
 * What it models, and where it is knowingly simpler than Drive, is in the README beside it (§Fake Drive).
 */
import { createHash } from 'node:crypto';

export const FOLDER = 'application/vnd.google-apps.folder';
const API = 'https://www.googleapis.com';
const NATIVE = /^application\/vnd\.google-apps\./;

/**
 * Quota units per call kind. Write, list, metadata and download come from Google's usage-limits page as the design
 * doc quotes it (§6.3, read 2026-11-22); the rest are this fake's assumptions until slice 0 measures them.
 */
export const DEFAULT_UNITS = {
	write: 50,
	list: 100,
	changes: 100,
	metadata: 5,
	download: 200,
	/** Assumed: a metadata read. */
	about: 5,
	/** Assumed: a metadata read. */
	startPageToken: 5,
	/** Assumed: a metadata read. */
	generateIds: 5,
	/** Assumed: a resumable session's chunks are free; its start is one write. */
	uploadChunk: 0,
} as const;
export type CallKind = keyof typeof DEFAULT_UNITS;

/** One request the server answered (or a fault answered for it). */
export interface Call {
	seq: number;
	device: string;
	account: string | null;
	method: string;
	path: string;
	kind: CallKind;
	units: number;
	status: number;
	/** Set when a fault answered: its reason, or `network-before` / `network-after`. */
	fault?: string;
}

/** A scripted failure. It matches the next request(s) that fit every given field, `times` times (default 1). */
export interface FaultSpec {
	device?: string;
	method?: string;
	/** Tested against the path plus the query string. */
	path?: string | RegExp;
	times?: number;
	/** An HTTP error answers instead of the server, and nothing changes. */
	status?: number;
	reason?: string;
	/** Seconds, sent as `Retry-After`. */
	retryAfter?: number;
	/**
	 * A transport failure. `before`: the request never arrives, nothing changes. `after`: the server does the work
	 * and the reply is lost, the case a retry must survive.
	 */
	network?: 'before' | 'after';
}
export interface Fault extends Required<Pick<FaultSpec, 'times'>> {
	readonly spec: FaultSpec;
	/** How many requests it has answered. */
	hits: number;
}

/** The structural slice of a Playwright `Page` or `BrowserContext` the route adapter needs. */
export interface Routable {
	route(url: RegExp, handler: (route: RouteLike) => Promise<void>): Promise<unknown>;
	unroute(url: RegExp, handler?: (route: RouteLike) => Promise<void>): Promise<void>;
	/** A context names its browser; a page reaches it through its context. Used to know the engine. */
	browser?(): { browserType(): { name(): string } } | null;
	context?(): { browser(): { browserType(): { name(): string } } | null };
}
export interface RouteLike {
	request(): { url(): string; method(): string; headers(): Record<string, string>; postDataBuffer(): Buffer | null };
	fulfill(o: { status: number; headers: Record<string, string>; body: Buffer }): Promise<void>;
	abort(code?: string): Promise<void>;
}

export interface FakeDriveDevice {
	readonly name: string;
	/** While true, every request from this device fails at the transport, as a dropped network does. */
	offline: boolean;
	fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
	/** Serves `https://www.googleapis.com/**` to a Playwright page or context; resolves to its undo. */
	route(target: Routable): Promise<() => Promise<void>>;
}

/** What the user does in Drive's own web UI: not through the app, not counted, not app-created. */
export interface DriveWeb {
	create(o: { name: string; parents?: string[]; mimeType?: string; data?: string | Uint8Array; appProperties?: Record<string, string> }): string;
	update(id: string, data: string | Uint8Array): void;
	rename(id: string, name: string): void;
	trash(id: string): void;
	untrash(id: string): void;
	/** Deletes for good, as emptying the trash does. */
	remove(id: string): void;
	/** Opens a file to the app through the Picker, so `drive.file` sees it. */
	grant(id: string): void;
}

export interface FileView {
	id: string;
	name: string;
	/** Names from My Drive down, `/`-joined. */
	path: string;
	mimeType: string;
	parents: string[];
	trashed: boolean;
	/** Whether the app can see it under `drive.file`. */
	visible: boolean;
	appProperties: Record<string, string>;
	headRevisionId: string | null;
	revisions: number;
	bytes: Uint8Array | null;
}

export interface FakeDrive {
	device(name: string): FakeDriveDevice;
	/** Issues a token for `account` (default `me`) valid for `ttlMs` of this server's clock (default an hour). */
	token(account?: string, ttlMs?: number): string;
	revoke(token: string): void;
	/** The server's clock, in ms since the epoch. It starts at 2026-01-01T00:00:00Z. */
	now(): number;
	advance(ms: number): void;
	fault(spec: FaultSpec): Fault;
	readonly calls: readonly Call[];
	/** Replies the Playwright transport could not deliver as Drive would. A test that expects none asserts it is empty. */
	readonly transportErrors: readonly string[];
	/** Quota units spent, optionally only by calls that pass `where`. */
	units(where?: (c: Call) => boolean): number;
	web(account?: string): DriveWeb;
	/** Every file of `account` but its My Drive root, sorted by path then id. */
	files(account?: string): FileView[];
	/** The permissionId `about.get` reports for `account`. */
	permissionId(account?: string): string;
	/** Bytes the account's quota allows; uploads that would pass it get `storageQuotaExceeded`. */
	setQuota(account: string, bytes: number): void;
	/** What `about.get` reports as the account's `displayName` (default: the account's name) and `photoLink` (default: none, as Drive omits it). */
	setProfile(account: string, profile: { displayName?: string; photoLink?: string | null }): void;
}

export interface FakeDriveOptions {
	/** Override any unit cost (§6.3); slice 0 replaces the assumed ones with measured ones. */
	units?: Partial<Record<CallKind, number>>;
	/** Default byte quota per account (default 15 GB, a free account). */
	quotaBytes?: number;
}

// ── The model ──────────────────────────────────────────────────────────────────────────────────────────────

interface Rev {
	id: string;
	bytes: Uint8Array;
	mimeType: string;
	time: number;
	md5: string;
	sha256: string;
	by: string;
}
interface DFile {
	id: string;
	name: string;
	mimeType: string;
	parents: string[];
	appProperties: Record<string, string>;
	trashed: boolean;
	created: number;
	modified: number;
	version: number;
	revisions: Rev[];
	/** Created by the app, or opened to it: what `drive.file` sees. */
	app: boolean;
	by: string;
}
interface Account {
	name: string;
	permissionId: string;
	root: string;
	files: Map<string, DFile>;
	/** Ids deleted for good, and whether the app could see each when it went. */
	gone: Map<string, boolean>;
	changes: { seq: number; fileId: string; time: number }[];
	quota: number;
	generated: Set<string>;
	displayName: string;
	photoLink: string | null;
}
interface Upload {
	account: Account;
	fileId: string | null;
	meta: Record<string, unknown>;
	mimeType: string;
	total: number | null;
	chunks: Uint8Array[];
	received: number;
}

class HttpError extends Error {
	constructor(
		readonly status: number,
		readonly reason: string,
		message: string,
		readonly domain = 'global',
		readonly headers: Record<string, string> = {},
	) {
		super(message);
	}
}

const enc = new TextEncoder();
const bytesOf = (d: string | Uint8Array) => (typeof d === 'string' ? enc.encode(d) : new Uint8Array(d));
const hash = (algo: string, b: Uint8Array) => createHash(algo).update(b).digest('hex');
const iso = (ms: number) => new Date(ms).toISOString();
const ROOT_ALIAS = 'root';

export function fakeDrive(options: FakeDriveOptions = {}): FakeDrive {
	const unitCost: Record<CallKind, number> = { ...DEFAULT_UNITS, ...options.units };
	const quotaDefault = options.quotaBytes ?? 15 * 1024 ** 3;
	let clock = Date.UTC(2026, 0, 1);
	let ids = 0;
	let callSeq = 0;
	const calls: Call[] = [];
	const transportErrors: string[] = [];
	const faults: Fault[] = [];
	const accounts = new Map<string, Account>();
	const tokens = new Map<string, { account: string; expires: number }>();
	const uploads = new Map<string, Upload>();
	const completed = new Map<string, { account: Account; fileId: string }>();

	const nextId = (prefix: string) => `${prefix}${(++ids).toString(36).padStart(8, '0')}`;

	const account = (name: string): Account => {
		let a = accounts.get(name);
		if (!a) {
			a = {
				name,
				permissionId: `perm-${name}`,
				root: nextId('0AroOt'),
				files: new Map(),
				gone: new Map(),
				changes: [],
				quota: quotaDefault,
				generated: new Set(),
				displayName: name,
				photoLink: null,
			};
			accounts.set(name, a);
		}
		return a;
	};

	// ── File-tree rules ──

	const resolveParent = (a: Account, id: string) => (id === ROOT_ALIAS ? a.root : id);
	const ancestorsTrashed = (a: Account, f: DFile): boolean => {
		const seen = new Set<string>();
		const walk = (x: DFile): boolean => {
			if (x.trashed) return true;
			for (const p of x.parents) {
				const pf = a.files.get(p);
				if (pf && !seen.has(p)) {
					seen.add(p);
					if (walk(pf)) return true;
				}
			}
			return false;
		};
		return walk(f);
	};
	const descendants = (a: Account, id: string): DFile[] => {
		const out: DFile[] = [];
		const queue = [id];
		const seen = new Set(queue);
		while (queue.length) {
			const cur = queue.shift() as string;
			for (const f of a.files.values()) {
				if (f.parents.includes(cur) && !seen.has(f.id)) {
					seen.add(f.id);
					out.push(f);
					queue.push(f.id);
				}
			}
		}
		return out;
	};
	const usage = (a: Account) => {
		let n = 0;
		for (const f of a.files.values()) for (const r of f.revisions) n += r.bytes.byteLength;
		return n;
	};
	const recordChange = (a: Account, f: DFile, withDescendants = false) => {
		const ids = [f.id, ...(withDescendants ? descendants(a, f.id).map((d) => d.id) : [])];
		for (const id of ids) a.changes.push({ seq: a.changes.length + 1, fileId: id, time: clock });
	};
	/** Folders and Google-native documents (`application/vnd.google-apps.*`) hold no bytes; only export reads them. */
	const holdsBytes = (mimeType: string) => !NATIVE.test(mimeType);
	const addRevision = (a: Account, f: DFile, data: Uint8Array, mimeType: string, by: string) => {
		if (usage(a) + data.byteLength > a.quota) {
			throw new HttpError(403, 'storageQuotaExceeded', 'The user has exceeded their Drive storage quota', 'usageLimits');
		}
		f.revisions.push({ id: nextId('0Brev'), bytes: data, mimeType, time: clock, md5: hash('md5', data), sha256: hash('sha256', data), by });
		f.mimeType = mimeType;
	};
	const touch = (f: DFile, by: string) => {
		f.modified = clock;
		f.version += 1;
		f.by = by;
	};
	/** Checks an `appProperties` patch without applying it, so a refused request changes nothing. */
	const checkProps = (props: unknown) => {
		if (props == null) return;
		if (typeof props !== 'object') throw new HttpError(400, 'invalid', 'appProperties must be an object');
		for (const [k, v] of Object.entries(props as Record<string, unknown>)) {
			if (v === null) continue;
			if (enc.encode(k).byteLength + enc.encode(String(v)).byteLength > 124) {
				throw new HttpError(400, 'invalid', `The property ${k} exceeds the maximum size of 124 bytes (key and value).`);
			}
		}
	};
	const applyProps = (target: Record<string, string>, props: unknown) => {
		if (props == null) return;
		for (const [k, v] of Object.entries(props as Record<string, unknown>)) {
			if (v === null) delete target[k];
			else target[k] = String(v);
		}
	};
	/** A parent must be My Drive or a folder the caller can see. */
	const checkParent = (a: Account, p: string, app: boolean) => {
		if (p === a.root) return;
		const pf = a.files.get(p);
		if (!pf || (app && !pf.app)) throw new HttpError(404, 'notFound', `File not found: ${p}.`);
		if (pf.mimeType !== FOLDER) throw new HttpError(400, 'invalid', `The parent ${p} is not a folder.`);
	};
	const ONE_PARENT = () => new HttpError(403, 'cannotAddParent', 'Increasing the number of parents is not allowed.');

	const createFile = (
		a: Account,
		meta: Record<string, unknown>,
		content: { data: Uint8Array; mimeType: string } | null,
		by: string,
		app: boolean,
	): DFile => {
		let id: string;
		if (typeof meta.id === 'string') {
			if (a.files.has(meta.id) || a.gone.has(meta.id)) throw new HttpError(409, 'duplicate', 'A file already exists with the provided ID.');
			if (!a.generated.has(meta.id)) throw new HttpError(400, 'invalid', 'The provided file ID is not usable.');
			id = meta.id;
		} else id = nextId('1F');
		const parents = Array.isArray(meta.parents) ? (meta.parents as string[]).map((p) => resolveParent(a, p)) : [a.root];
		if (parents.length > 1) throw ONE_PARENT();
		for (const p of parents) checkParent(a, p, app);
		checkProps(meta.appProperties);
		const mimeType = typeof meta.mimeType === 'string' ? meta.mimeType : (content?.mimeType ?? 'application/octet-stream');
		const f: DFile = { id, name: typeof meta.name === 'string' ? meta.name : 'Untitled', mimeType, parents, appProperties: {}, trashed: false, created: clock, modified: clock, version: 1, revisions: [], app, by };
		if (holdsBytes(mimeType)) addRevision(a, f, content?.data ?? new Uint8Array(), mimeType, by);
		applyProps(f.appProperties, meta.appProperties);
		a.files.set(id, f);
		a.generated.delete(id);
		recordChange(a, f);
		return f;
	};

	/**
	 * Every check an update makes, before it changes anything: Drive refuses a request whole. Returns the file's next
	 * parents. One parent per file, as Drive has enforced since 2020, and no folder under itself.
	 */
	const planUpdate = (a: Account, f: DFile, meta: Record<string, unknown>, params: URLSearchParams, app: boolean): string[] => {
		if ('parents' in meta) {
			throw new HttpError(403, 'fieldNotWritable', 'The resource body includes fields which are not directly writable. Use addParents and removeParents.');
		}
		const list = (k: string) => (params.get(k) ?? '').split(',').filter(Boolean).map((p) => resolveParent(a, p));
		const add = list('addParents');
		const remove = list('removeParents');
		const under = new Set([f.id, ...descendants(a, f.id).map((d) => d.id)]);
		for (const p of add) {
			checkParent(a, p, app);
			if (under.has(p)) throw new HttpError(400, 'invalid', `A folder cannot move into itself or a folder under it: ${p}.`);
		}
		const next = [...f.parents.filter((p) => !remove.includes(p)), ...add.filter((p) => !f.parents.includes(p))];
		if (next.length > 1) throw ONE_PARENT();
		checkProps(meta.appProperties);
		return next;
	};
	const applyUpdate = (a: Account, f: DFile, meta: Record<string, unknown>, parents: string[], by: string) => {
		const moved = parents.join() !== f.parents.join();
		const trashChanged = typeof meta.trashed === 'boolean' && meta.trashed !== f.trashed;
		if (typeof meta.name === 'string') f.name = meta.name;
		if (typeof meta.mimeType === 'string' && holdsBytes(f.mimeType) && holdsBytes(meta.mimeType)) f.mimeType = meta.mimeType;
		applyProps(f.appProperties, meta.appProperties);
		f.parents = parents;
		if (typeof meta.trashed === 'boolean') f.trashed = meta.trashed;
		touch(f, by);
		// A folder that moves or (un)trashes changes what is under it: whether each is trashed, through its ancestors.
		recordChange(a, f, f.mimeType === FOLDER && (moved || trashChanged));
	};
	const updateMeta = (a: Account, f: DFile, meta: Record<string, unknown>, params: URLSearchParams, by: string, app = true) =>
		applyUpdate(a, f, meta, planUpdate(a, f, meta, params, app), by);
	/** A content update: every check first, then the revision (which checks the quota), then the metadata. */
	const updateContent = (a: Account, f: DFile, meta: Record<string, unknown>, data: Uint8Array, mimeType: string, params: URLSearchParams, by: string) => {
		if (!holdsBytes(f.mimeType)) throw new HttpError(400, 'invalid', 'A folder or a Google-native document has no content to upload.');
		const { mimeType: m, ...rest } = meta;
		const parents = planUpdate(a, f, rest, params, true);
		addRevision(a, f, data, typeof m === 'string' && holdsBytes(m) ? m : mimeType, by);
		applyUpdate(a, f, rest, parents, by);
	};

	const removeFile = (a: Account, f: DFile) => {
		for (const d of [f, ...descendants(a, f.id)]) {
			a.files.delete(d.id);
			a.gone.set(d.id, d.app);
			a.changes.push({ seq: a.changes.length + 1, fileId: d.id, time: clock });
		}
	};

	// ── Resources (full; the `fields` mask trims them) ──

	const fileResource = (a: Account, f: DFile) => {
		const head = f.revisions.at(-1);
		const trashed = ancestorsTrashed(a, f);
		return {
			kind: 'drive#file',
			id: f.id,
			name: f.name,
			mimeType: f.mimeType,
			parents: [...f.parents],
			...(Object.keys(f.appProperties).length ? { appProperties: { ...f.appProperties } } : {}),
			trashed,
			explicitlyTrashed: f.trashed,
			createdTime: iso(f.created),
			modifiedTime: iso(f.modified),
			version: String(f.version),
			...(head
				? { headRevisionId: head.id, md5Checksum: head.md5, sha256Checksum: head.sha256, size: String(head.bytes.byteLength) }
				: {}),
			// The same account editing in Drive's own UI is still `me`: an outside edit shows as a revision the engine did
			// not write, never as another user.
			lastModifyingUser: { kind: 'drive#user', permissionId: a.permissionId, me: true },
		};
	};
	const revisionResource = (r: Rev) => ({
		kind: 'drive#revision',
		id: r.id,
		mimeType: r.mimeType,
		modifiedTime: iso(r.time),
		keepForever: false,
		md5Checksum: r.md5,
		size: String(r.bytes.byteLength),
	});

	// ── Requests ──

	const visibleFile = (a: Account, id: string): DFile => {
		const f = a.files.get(resolveParent(a, id));
		if (!f?.app) throw new HttpError(404, 'notFound', `File not found: ${id}.`);
		return f;
	};

	const readBody = async (req: Request) => new Uint8Array(await req.arrayBuffer());
	const readJson = async (req: Request): Promise<Record<string, unknown>> => {
		const b = await readBody(req);
		if (!b.byteLength) return {};
		try {
			const v = JSON.parse(new TextDecoder().decode(b));
			if (v && typeof v === 'object' && !Array.isArray(v)) return v;
		} catch {}
		throw new HttpError(400, 'parseError', 'Parse Error');
	};

	const kindOf = (method: string, path: string, params: URLSearchParams): CallKind => {
		if (path.startsWith('/upload/')) return params.has('upload_id') ? 'uploadChunk' : 'write';
		if (path === '/drive/v3/about') return 'about';
		if (path === '/drive/v3/changes/startPageToken') return 'startPageToken';
		if (path === '/drive/v3/changes') return 'changes';
		if (path === '/drive/v3/files/generateIds') return 'generateIds';
		if (method !== 'GET') return 'write';
		if (path === '/drive/v3/files' || /\/revisions$/.test(path)) return 'list';
		return params.get('alt') === 'media' ? 'download' : 'metadata';
	};

	const authorize = (req: Request): Account => {
		const h = req.headers.get('authorization') ?? '';
		const m = /^Bearer (.+)$/.exec(h);
		if (!m) throw new HttpError(401, 'required', 'Login Required.', 'global', { 'WWW-Authenticate': 'Bearer realm="https://accounts.google.com/"' });
		const t = tokens.get(m[1]);
		if (!t || t.expires <= clock) {
			throw new HttpError(401, 'authError', 'Invalid Credentials', 'global', { 'WWW-Authenticate': 'Bearer realm="https://accounts.google.com/", error="invalid_token"' });
		}
		return account(t.account);
	};

	const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
		new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=UTF-8', ...headers } });
	const errorResponse = (e: HttpError) =>
		json(e.status, { error: { code: e.status, message: e.message, errors: [{ domain: e.domain, reason: e.reason, message: e.message }] } }, e.headers);
	const masked = (status: number, full: unknown, params: URLSearchParams, defaults: string) =>
		json(status, applyMask(full, parseFields(params.get('fields') ?? defaults)));

	const FILE_DEFAULT = 'kind,id,name,mimeType';
	const media = (r: Rev) => new Response(new Uint8Array(r.bytes), { status: 200, headers: { 'Content-Type': r.mimeType } });

	const dispatch = async (req: Request, a: Account, by: string): Promise<Response> => {
		const url = new URL(req.url);
		const path = url.pathname;
		const params = url.searchParams;
		const method = req.method;
		let m: RegExpExecArray | null;

		if (path === '/drive/v3/about' && method === 'GET') {
			if (!params.get('fields')) throw new HttpError(400, 'required', "The 'fields' parameter is required for this method.");
			const used = usage(a);
			return masked(200, {
				kind: 'drive#about',
				user: { kind: 'drive#user', displayName: a.displayName, ...(a.photoLink ? { photoLink: a.photoLink } : {}), emailAddress: `${a.name}@example.test`, permissionId: a.permissionId, me: true },
				storageQuota: { limit: String(a.quota), usage: String(used), usageInDrive: String(used) },
			}, params, '');
		}
		if (path === '/drive/v3/changes/startPageToken' && method === 'GET') {
			return json(200, { kind: 'drive#startPageToken', startPageToken: String(a.changes.length + 1) });
		}
		if (path === '/drive/v3/changes' && method === 'GET') return listChanges(a, params);
		if (path === '/drive/v3/files/generateIds' && method === 'GET') {
			const count = Number(params.get('count') ?? 10);
			if (!Number.isInteger(count) || count < 1 || count > 1000) throw new HttpError(400, 'invalid', `Invalid value for count: ${params.get('count')}`);
			const out = Array.from({ length: count }, () => nextId('1G'));
			for (const id of out) a.generated.add(id);
			return json(200, { kind: 'drive#generatedIds', space: 'drive', ids: out });
		}
		if (path === '/drive/v3/files' && method === 'GET') return listFiles(a, params);
		if (path === '/drive/v3/files' && method === 'POST') {
			const f = createFile(a, await readJson(req), null, by, true);
			return masked(200, fileResource(a, f), params, FILE_DEFAULT);
		}
		if ((m = /^\/drive\/v3\/files\/([^/]+)$/.exec(path))) {
			if (resolveParent(a, decodeURIComponent(m[1])) === a.root && method === 'GET' && params.get('alt') !== 'media') {
				return masked(200, { kind: 'drive#file', id: a.root, name: 'My Drive', mimeType: FOLDER, trashed: false, explicitlyTrashed: false }, params, FILE_DEFAULT);
			}
			const f = visibleFile(a, decodeURIComponent(m[1]));
			if (method === 'GET') return params.get('alt') === 'media' ? media(headOf(f)) : masked(200, fileResource(a, f), params, FILE_DEFAULT);
			if (method === 'PATCH') {
				updateMeta(a, f, await readJson(req), params, by);
				return masked(200, fileResource(a, f), params, FILE_DEFAULT);
			}
			if (method === 'DELETE') {
				removeFile(a, f);
				return new Response(null, { status: 204 });
			}
		}
		if ((m = /^\/drive\/v3\/files\/([^/]+)\/revisions$/.exec(path)) && method === 'GET') {
			const f = visibleFile(a, decodeURIComponent(m[1]));
			return masked(200, { kind: 'drive#revisionList', revisions: f.revisions.map(revisionResource) }, params, 'kind,revisions(kind,id,mimeType,modifiedTime)');
		}
		if ((m = /^\/drive\/v3\/files\/([^/]+)\/revisions\/([^/]+)$/.exec(path)) && method === 'GET') {
			const f = visibleFile(a, decodeURIComponent(m[1]));
			const r = f.revisions.find((x) => x.id === decodeURIComponent(m?.[2] ?? ''));
			if (!r) throw new HttpError(404, 'notFound', `Revision not found: ${m[2]}.`);
			return params.get('alt') === 'media' ? media(r) : masked(200, revisionResource(r), params, 'kind,id,mimeType,modifiedTime');
		}
		if ((m = /^\/upload\/drive\/v3\/files(?:\/([^/]+))?$/.exec(path))) return upload(req, a, by, m[1] ? decodeURIComponent(m[1]) : null, params);
		throw new HttpError(404, 'notFound', `fake Drive: no endpoint for ${method} ${path}`);
	};

	const headOf = (f: DFile): Rev => {
		const r = f.revisions.at(-1);
		if (!r) throw new HttpError(403, 'fileNotDownloadable', 'Only files with binary content can be downloaded.');
		return r;
	};

	const upload = async (req: Request, a: Account, by: string, fileId: string | null, params: URLSearchParams): Promise<Response> => {
		const method = req.method;
		const uploadId = params.get('upload_id');
		if (uploadId) {
			if (method !== 'PUT') throw new HttpError(400, 'badRequest', 'A resumable session takes PUT.');
			return resumeUpload(req, a, by, uploadId, params);
		}
		if (fileId === null ? method !== 'POST' : method !== 'PATCH') throw new HttpError(404, 'notFound', `fake Drive: no endpoint for ${method} upload`);
		const type = params.get('uploadType');
		const existing = fileId === null ? null : visibleFile(a, fileId);
		const finish = (meta: Record<string, unknown>, data: Uint8Array, mimeType: string) => {
			if (existing) {
				updateContent(a, existing, meta, data, mimeType, params, by);
				return masked(200, fileResource(a, existing), params, FILE_DEFAULT);
			}
			return masked(200, fileResource(a, createFile(a, meta, { data, mimeType }, by, true)), params, FILE_DEFAULT);
		};
		if (type === 'media') return finish({}, await readBody(req), req.headers.get('content-type') ?? 'application/octet-stream');
		if (type === 'multipart') {
			const { meta, data, mimeType } = parseMultipart(req.headers.get('content-type') ?? '', await readBody(req));
			return finish(meta, data, mimeType);
		}
		if (type === 'resumable') {
			const meta = await readJson(req);
			if (existing && !holdsBytes(existing.mimeType)) throw new HttpError(400, 'invalid', 'A folder or a Google-native document has no content to upload.');
			if (!existing && Array.isArray(meta.parents)) {
				if (meta.parents.length > 1) throw ONE_PARENT();
				for (const p of meta.parents as string[]) checkParent(a, resolveParent(a, p), true);
			}
			const id = nextId('up');
			const len = req.headers.get('x-upload-content-length');
			uploads.set(id, {
				account: a,
				fileId,
				meta,
				mimeType: req.headers.get('x-upload-content-type') ?? (typeof meta.mimeType === 'string' ? meta.mimeType : 'application/octet-stream'),
				total: len === null ? null : Number(len),
				chunks: [],
				received: 0,
			});
			const at = `${API}/upload/drive/v3/files${fileId ? `/${encodeURIComponent(fileId)}` : ''}?uploadType=resumable&upload_id=${id}`;
			return new Response(null, { status: 200, headers: { Location: at, 'X-GUploader-UploadID': id } });
		}
		throw new HttpError(400, 'invalid', `Invalid value for uploadType: ${type}`);
	};

	const resumeUpload = async (req: Request, a: Account, by: string, uploadId: string, params: URLSearchParams): Promise<Response> => {
		const finished = completed.get(uploadId);
		if (finished && finished.account === a) {
			// A finished session answers a status query or a repeated last chunk with the file, as Drive does, so a
			// client whose last reply was lost can learn the upload landed instead of starting a second file.
			await readBody(req);
			return masked(200, fileResource(a, visibleFile(a, finished.fileId)), params, FILE_DEFAULT);
		}
		const u = uploads.get(uploadId);
		if (!u || u.account !== a) throw new HttpError(404, 'notFound', 'No such upload session.');
		const body = await readBody(req);
		const range = req.headers.get('content-range');
		const incomplete = () =>
			new Response(null, { status: 308, headers: u.received ? { Range: `bytes=0-${u.received - 1}` } : {} });
		let total = u.total;
		if (range) {
			const q = /^bytes \*\/(\d+|\*)$/.exec(range);
			if (q) return incomplete();
			const c = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(range);
			if (!c) throw new HttpError(400, 'badContentRange', `Bad Content-Range: ${range}`);
			const [start, end] = [Number(c[1]), Number(c[2])];
			if (c[3] !== '*') total = Number(c[3]);
			if (start !== u.received || end - start + 1 !== body.byteLength) return incomplete();
		} else total = u.received + body.byteLength;
		if (u.total !== null && u.received + body.byteLength > u.total) {
			throw new HttpError(400, 'badContentRange', `The upload sends more than the ${u.total} bytes it declared.`);
		}
		u.chunks.push(body);
		u.received += body.byteLength;
		if (total === null || u.received < total) return incomplete();
		const data = new Uint8Array(u.received);
		let o = 0;
		for (const c of u.chunks) {
			data.set(c, o);
			o += c.byteLength;
		}
		let f: DFile;
		try {
			if (u.fileId) {
				f = visibleFile(a, u.fileId);
				updateContent(a, f, u.meta, data, u.mimeType, params, by);
			} else f = createFile(a, u.meta, { data, mimeType: u.mimeType }, by, true);
		} catch (e) {
			// The last chunk is not kept when the upload is refused, so the session can take it again.
			u.chunks.pop();
			u.received -= body.byteLength;
			throw e;
		}
		uploads.delete(uploadId);
		completed.set(uploadId, { account: a, fileId: f.id });
		return masked(200, fileResource(a, f), params, FILE_DEFAULT);
	};

	const pageOf = <T>(items: T[], params: URLSearchParams, max: number, def: number) => {
		const size = Math.max(1, Math.min(Number(params.get('pageSize') ?? def) || def, max));
		const start = Number(params.get('pageToken') ?? 0);
		if (!Number.isInteger(start) || start < 0 || start > items.length) throw new HttpError(400, 'invalid', 'Invalid Value: pageToken');
		const page = items.slice(start, start + size);
		return { page, next: start + size < items.length ? String(start + size) : undefined };
	};

	const listFiles = (a: Account, params: URLSearchParams) => {
		const test = parseQuery(params.get('q') ?? '', a);
		const visible = [...a.files.values()].filter((f) => f.app);
		const found = visible.filter((f) => test(f, ancestorsTrashed(a, f)));
		found.sort(orderBy(params.get('orderBy')));
		const { page, next } = pageOf(found, params, 1000, 100);
		return masked(
			200,
			{ kind: 'drive#fileList', incompleteSearch: false, ...(next ? { nextPageToken: next } : {}), files: page.map((f) => fileResource(a, f)) },
			params,
			'kind,incompleteSearch,nextPageToken,files(kind,id,name,mimeType)',
		);
	};

	const listChanges = (a: Account, params: URLSearchParams) => {
		const token = Number(params.get('pageToken'));
		if (!Number.isInteger(token) || token < 1 || token > a.changes.length + 1) throw new HttpError(400, 'invalid', 'Invalid Value: pageToken');
		const size = Math.max(1, Math.min(Number(params.get('pageSize') ?? 100) || 100, 1000));
		const includeRemoved = params.get('includeRemoved') !== 'false';
		// One entry per file, at its latest change in this page's window, as Drive coalesces them.
		const out: Record<string, unknown>[] = [];
		const listed = new Set<string>();
		let seq = token;
		for (; seq <= a.changes.length && out.length < size; seq++) {
			const c = a.changes[seq - 1];
			const later = a.changes.slice(seq).some((x) => x.fileId === c.fileId);
			if (later || listed.has(c.fileId)) continue;
			const f = a.files.get(c.fileId);
			if (f) {
				if (!f.app) continue;
				out.push({ kind: 'drive#change', changeType: 'file', time: iso(c.time), removed: false, fileId: f.id, file: fileResource(a, f) });
			} else {
				if (!a.gone.get(c.fileId) || !includeRemoved) continue;
				out.push({ kind: 'drive#change', changeType: 'file', time: iso(c.time), removed: true, fileId: c.fileId });
			}
			listed.add(c.fileId);
		}
		const done = seq > a.changes.length;
		return masked(
			200,
			{ kind: 'drive#changeList', ...(done ? { newStartPageToken: String(a.changes.length + 1) } : { nextPageToken: String(seq) }), changes: out },
			params,
			'kind,nextPageToken,newStartPageToken,changes(kind,changeType,time,removed,fileId,file(kind,id,name,mimeType))',
		);
	};

	const pickFault = (device: string, req: Request, path: string): Fault | null => {
		for (const f of faults) {
			if (f.hits >= f.times) continue;
			const s = f.spec;
			if (s.device && s.device !== device) continue;
			if (s.method && s.method.toUpperCase() !== req.method) continue;
			if (s.path && !(typeof s.path === 'string' ? path.includes(s.path) : s.path.test(path))) continue;
			f.hits += 1;
			return f;
		}
		return null;
	};

	/** One request through the whole server: faults, auth, dispatch, the call log. A `null` is a transport failure. */
	const serve = async (device: string, req: Request): Promise<Response | null> => {
		const url = new URL(req.url);
		if (url.origin !== API) throw new Error(`fake Drive: ${req.url} is not a Drive URL`);
		const path = url.pathname + url.search;
		const kind = kindOf(req.method, url.pathname, url.searchParams);
		const log = (status: number, acct: Account | null, fault?: string) =>
			calls.push({
				seq: ++callSeq,
				device,
				account: acct?.name ?? null,
				method: req.method,
				path,
				kind,
				// A request that never arrived costs nothing; every one that arrived is charged, a refused one included.
				units: fault === 'network-before' ? 0 : unitCost[kind],
				status,
				...(fault ? { fault } : {}),
			});
		const fault = pickFault(device, req, path);
		if (fault?.spec.network === 'before') {
			log(0, null, 'network-before');
			return null;
		}
		if (fault && !fault.spec.network) {
			const status = fault.spec.status ?? 503;
			const reason = fault.spec.reason ?? (status === 429 || status === 403 ? 'rateLimitExceeded' : 'backendError');
			const headers: Record<string, string> = fault.spec.retryAfter === undefined ? {} : { 'Retry-After': String(fault.spec.retryAfter) };
			log(status, null, reason);
			return errorResponse(new HttpError(status, reason, `fake Drive: scripted ${reason}`, status === 429 || status === 403 ? 'usageLimits' : 'global', headers));
		}
		let acct: Account | null = null;
		let res: Response;
		try {
			acct = authorize(req);
			res = await dispatch(req, acct, acct.name);
		} catch (e) {
			if (!(e instanceof HttpError)) throw e;
			res = errorResponse(e);
		}
		if (fault?.spec.network === 'after') {
			log(res.status, acct, 'network-after');
			return null;
		}
		log(res.status, acct);
		return res;
	};

	const withCors = (res: Response, origin: string | null) => {
		const headers = new Headers(res.headers);
		headers.set('Access-Control-Allow-Origin', origin ?? '*');
		headers.set('Access-Control-Expose-Headers', 'Location, Range, Retry-After, X-GUploader-UploadID');
		if (origin) headers.set('Vary', 'Origin');
		return { status: res.status, headers };
	};

	const devices = new Map<string, FakeDriveDevice>();
	const API_URL = /^https:\/\/www\.googleapis\.com\//;

	const drive: FakeDrive = {
		device(name) {
			const d = devices.get(name);
			if (d) return d;
			const dev: FakeDriveDevice = {
				name,
				offline: false,
				async fetch(input, init) {
					const req = input instanceof Request && !init ? input : new Request(input, init);
					if (dev.offline) throw new TypeError('Failed to fetch');
					const res = await serve(name, req);
					if (!res) throw new TypeError('Failed to fetch');
					return res;
				},
				async route(target) {
					const handler = async (route: RouteLike) => {
						const r = route.request();
						if (dev.offline) return route.abort('internetdisconnected');
						const raw = r.postDataBuffer();
						const method = r.method();
						const headers = r.headers();
						// Playwright's WebKit hands a route no body for a Blob or File (measured 2026-11-30: postDataBuffer()
						// is null and no Content-Length comes). An upload with no body is refused out loud, never stored as
						// zero bytes; a status query (`bytes */N`) is the one upload that is empty on purpose.
						const statusQuery = /^bytes \*\//.test(headers['content-range'] ?? '');
						if (!raw && method !== 'GET' && new URL(r.url()).pathname.startsWith('/upload/') && !statusQuery) {
							const why = `fake Drive: ${method} ${r.url()} reached the route with no body. Playwright's WebKit drops Blob and File request bodies; send an ArrayBuffer or Uint8Array, or run this path on chromium or gecko.`;
							transportErrors.push(why);
							const refused = errorResponse(new HttpError(400, 'fakeDriveTransport', why));
							const { headers: out } = withCors(refused, headers.origin ?? null);
							return route.fulfill({ status: 400, headers: Object.fromEntries(out), body: Buffer.from(await refused.arrayBuffer()) });
						}
						const req = new Request(r.url(), { method, headers, body: raw && method !== 'GET' && method !== 'HEAD' ? new Uint8Array(raw) : undefined });
						const res = await serve(name, req);
						if (!res) return route.abort('connectionreset');
						const { status, headers: out } = withCors(res, headers.origin ?? null);
						const h = Object.fromEntries(out);
						if (engine === 'webkit' && status >= 300 && status < 400) {
							// Playwright's WebKit refuses to fulfill any 3xx (measured 2026-11-30), and a refused fulfill leaves
							// the page's fetch hanging, so a resumable upload's 308 is turned into a failed request here, before
							// the attempt. The server has already taken the chunk; the reason is kept for the test.
							transportErrors.push(`fake Drive: could not deliver ${status} for ${method} ${r.url()} (Playwright's WebKit cannot fulfill a 3xx)`);
							return route.abort('failed');
						}
						await route.fulfill({ status, headers: h, body: Buffer.from(await res.arrayBuffer()) });
					};
					const engine = (target.browser?.() ?? target.context?.().browser())?.browserType().name();
					await target.route(API_URL, handler);
					return () => target.unroute(API_URL, handler);
				},
			};
			devices.set(name, dev);
			return dev;
		},
		token(name = 'me', ttlMs = 3_600_000) {
			account(name);
			const t = `fake-token-${nextId('t')}`;
			tokens.set(t, { account: name, expires: clock + ttlMs });
			return t;
		},
		revoke(t) {
			tokens.delete(t);
		},
		now: () => clock,
		advance(ms) {
			if (!(ms >= 0)) throw new Error('fake Drive: the clock only moves forward');
			clock += ms;
		},
		fault(spec) {
			const f: Fault = { spec, times: spec.times ?? 1, hits: 0 };
			faults.push(f);
			return f;
		},
		calls,
		transportErrors,
		units: (where) => calls.filter((c) => !where || where(c)).reduce((s, c) => s + c.units, 0),
		web(name = 'me') {
			const a = account(name);
			const get = (id: string) => {
				const f = a.files.get(id);
				if (!f) throw new Error(`fake Drive: no file ${id}`);
				return f;
			};
			const by = `${name}-web`;
			return {
				create: (o) =>
					createFile(a, { name: o.name, parents: o.parents, mimeType: o.mimeType, appProperties: o.appProperties }, o.mimeType === FOLDER ? null : { data: bytesOf(o.data ?? ''), mimeType: o.mimeType ?? 'application/octet-stream' }, by, false).id,
				update: (id, data) => {
					const f = get(id);
					if (!holdsBytes(f.mimeType)) throw new Error(`fake Drive: ${id} holds no bytes`);
					addRevision(a, f, bytesOf(data), f.mimeType, by);
					touch(f, by);
					recordChange(a, f);
				},
				rename: (id, n) => updateMeta(a, get(id), { name: n }, new URLSearchParams(), by, false),
				trash: (id) => updateMeta(a, get(id), { trashed: true }, new URLSearchParams(), by, false),
				untrash: (id) => updateMeta(a, get(id), { trashed: false }, new URLSearchParams(), by, false),
				remove: (id) => removeFile(a, get(id)),
				grant: (id) => {
					const f = get(id);
					f.app = true;
					recordChange(a, f);
				},
			};
		},
		files(name = 'me') {
			const a = account(name);
			const pathOf = (f: DFile): string => {
				const p = f.parents[0];
				const pf = p === undefined ? undefined : a.files.get(p);
				return pf ? `${pathOf(pf)}/${f.name}` : f.name;
			};
			return [...a.files.values()]
				.map((f) => ({
					id: f.id,
					name: f.name,
					path: pathOf(f),
					mimeType: f.mimeType,
					parents: [...f.parents],
					trashed: ancestorsTrashed(a, f),
					visible: f.app,
					appProperties: { ...f.appProperties },
					headRevisionId: f.revisions.at(-1)?.id ?? null,
					revisions: f.revisions.length,
					bytes: f.revisions.at(-1)?.bytes.slice() ?? null,
				}))
				.sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : x.id < y.id ? -1 : 1));
		},
		permissionId: (name = 'me') => account(name).permissionId,
		setProfile(name, profile) {
			const a = account(name);
			if (profile.displayName !== undefined) a.displayName = profile.displayName;
			if (profile.photoLink !== undefined) a.photoLink = profile.photoLink;
		},
		setQuota(name, bytes) {
			account(name).quota = bytes;
		},
	};
	return drive;
}

// ── `fields` masks ─────────────────────────────────────────────────────────────────────────────────────────

/** A parsed `fields` selector: each key keeps the whole value (`true`) or a nested selection. */
type Mask = Map<string, Mask | true>;

/** Parses Drive's `fields` syntax: `a,b/c,files(id,name),*`. */
export function parseFields(s: string): Mask {
	let i = 0;
	const list = (): Mask => {
		const m: Mask = new Map();
		for (;;) {
			let name = '';
			while (i < s.length && !',()'.includes(s[i])) name += s[i++];
			name = name.trim();
			let sub: Mask | true = true;
			if (s[i] === '(') {
				i++;
				sub = list();
				if (s[i++] !== ')') throw new HttpError(400, 'invalidParameter', `Invalid field selection ${s}`);
			}
			if (name) {
				const parts = name.split('/');
				let cur = m;
				for (const [k, part] of parts.entries()) {
					if (k === parts.length - 1) {
						const prev = cur.get(part);
						cur.set(part, prev instanceof Map && sub instanceof Map ? new Map([...prev, ...sub]) : prev === true ? true : sub);
					} else {
						const next = cur.get(part);
						if (next === true) break;
						const nm: Mask = next ?? new Map();
						cur.set(part, nm);
						cur = nm;
					}
				}
			}
			if (s[i] === ',') {
				i++;
				continue;
			}
			return m;
		}
	};
	const m = list();
	if (i !== s.length) throw new HttpError(400, 'invalidParameter', `Invalid field selection ${s}`);
	return m;
}

export function applyMask(value: unknown, mask: Mask): unknown {
	if (mask.size === 0 || mask.has('*')) return value;
	if (Array.isArray(value)) return value.map((v) => applyMask(v, mask));
	if (!value || typeof value !== 'object') return value;
	const out: Record<string, unknown> = {};
	for (const [k, sub] of mask) {
		const v = (value as Record<string, unknown>)[k];
		if (v === undefined) continue;
		out[k] = sub === true ? v : applyMask(v, sub);
	}
	return out;
}

// ── `q` ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The search clauses the sync engine needs, joined by `and`. Any other clause is a 400 naming it, so a test that
 * needs more extends this instead of getting a silent wrong answer.
 */
function parseQuery(q: string, a: Account): (f: DFile, trashed: boolean) => boolean {
	const clauses: string[] = [];
	let cur = '';
	let quote = false;
	let depth = 0;
	for (let i = 0; i < q.length; i++) {
		const ch = q[i];
		if (ch === '\\' && quote) {
			cur += ch + (q[++i] ?? '');
			continue;
		}
		if (ch === "'") quote = !quote;
		if (!quote && ch === '{') depth++;
		if (!quote && ch === '}') depth--;
		if (!quote && depth === 0 && q.slice(i, i + 5).toLowerCase() === ' and ') {
			clauses.push(cur.trim());
			cur = '';
			i += 4;
			continue;
		}
		cur += ch;
	}
	if (cur.trim()) clauses.push(cur.trim());
	const str = `'((?:[^'\\\\]|\\\\.)*)'`;
	const unq = (s: string) => s.replace(/\\(.)/g, '$1');
	const tests = clauses.map((c): ((f: DFile, t: boolean) => boolean) => {
		let m: RegExpExecArray | null;
		if ((m = new RegExp(`^(name|mimeType)\\s*(=|!=)\\s*${str}$`).exec(c))) {
			const [, field, op, v] = m;
			const want = unq(v);
			return (f) => (f[field as 'name' | 'mimeType'] === want) === (op === '=');
		}
		if ((m = new RegExp(`^${str}\\s+in\\s+parents$`).exec(c))) {
			const id = unq(m[1]) === ROOT_ALIAS ? a.root : unq(m[1]);
			return (f) => f.parents.includes(id);
		}
		if ((m = /^trashed\s*=\s*(true|false)$/.exec(c))) {
			const want = m[1] === 'true';
			return (_f, t) => t === want;
		}
		if ((m = new RegExp(`^appProperties\\s+has\\s*\\{\\s*key\\s*=\\s*${str}\\s+and\\s+value\\s*=\\s*${str}\\s*\\}$`).exec(c))) {
			const [k, v] = [unq(m[1]), unq(m[2])];
			return (f) => f.appProperties[k] === v;
		}
		throw new HttpError(400, 'invalid', `fake Drive: unsupported query clause: ${c}`);
	});
	return (f, t) => tests.every((x) => x(f, t));
}

function orderBy(spec: string | null): (x: DFile, y: DFile) => number {
	const keys = (spec ?? '')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean)
		.map((s) => {
			const [k, dir] = s.split(/\s+/);
			if (!['createdTime', 'modifiedTime', 'name', 'folder'].includes(k)) throw new HttpError(400, 'invalid', `fake Drive: unsupported orderBy key: ${k}`);
			return { k, desc: dir === 'desc' };
		});
	return (x, y) => {
		for (const { k, desc } of [...keys, { k: 'id', desc: false }]) {
			const val = (f: DFile) =>
				k === 'createdTime' ? f.created : k === 'modifiedTime' ? f.modified : k === 'folder' ? (f.mimeType === FOLDER ? 0 : 1) : k === 'name' ? f.name : f.id;
			const [a, b] = [val(x), val(y)];
			if (a !== b) return (a < b ? -1 : 1) * (desc ? -1 : 1);
		}
		return 0;
	};
}

// ── multipart/related ──────────────────────────────────────────────────────────────────────────────────────

function parseMultipart(contentType: string, body: Uint8Array): { meta: Record<string, unknown>; data: Uint8Array; mimeType: string } {
	const b = /boundary="?([^";]+)"?/.exec(contentType)?.[1];
	if (!/^multipart\/related/i.test(contentType) || !b) throw new HttpError(400, 'badRequest', 'A multipart upload needs Content-Type multipart/related with a boundary.');
	const delim = enc.encode(`--${b}`);
	const find = (from: number) => {
		outer: for (let i = from; i <= body.byteLength - delim.byteLength; i++) {
			for (let j = 0; j < delim.byteLength; j++) if (body[i + j] !== delim[j]) continue outer;
			return i;
		}
		return -1;
	};
	const parts: { headers: string; data: Uint8Array }[] = [];
	let at = find(0);
	while (at >= 0) {
		let start = at + delim.byteLength;
		if (body[start] === 0x2d && body[start + 1] === 0x2d) break;
		if (body[start] === 0x0d) start++;
		if (body[start] === 0x0a) start++;
		const next = find(start);
		if (next < 0) break;
		let end = next;
		if (body[end - 1] === 0x0a) end--;
		if (body[end - 1] === 0x0d) end--;
		const chunk = body.subarray(start, end);
		let split = -1;
		let skip = 0;
		for (let i = 0; i < chunk.byteLength - 1; i++) {
			if (chunk[i] === 0x0d && chunk[i + 1] === 0x0a && chunk[i + 2] === 0x0d && chunk[i + 3] === 0x0a) {
				split = i;
				skip = 4;
				break;
			}
			if (chunk[i] === 0x0a && chunk[i + 1] === 0x0a) {
				split = i;
				skip = 2;
				break;
			}
		}
		if (split < 0) throw new HttpError(400, 'badRequest', 'A multipart part has no blank line after its headers.');
		parts.push({ headers: new TextDecoder().decode(chunk.subarray(0, split)), data: chunk.slice(split + skip) });
		at = next;
	}
	if (parts.length !== 2) throw new HttpError(400, 'badRequest', `A multipart upload has two parts, metadata then media; this one has ${parts.length}.`);
	let meta: Record<string, unknown>;
	try {
		meta = JSON.parse(new TextDecoder().decode(parts[0].data));
	} catch {
		throw new HttpError(400, 'parseError', 'Parse Error');
	}
	const mimeType = /content-type:\s*([^\r\n;]+)/i.exec(parts[1].headers)?.[1].trim() ?? 'application/octet-stream';
	return { meta, data: parts[1].data, mimeType };
}
