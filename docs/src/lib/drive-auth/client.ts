/**
 * The page's side of the token context: one lazily started worker (`token.worker.ts`), kept in this
 * module's closure and never exposed, and a promise per call. The page hands the token over once
 * (`adopt`) and then only asks for work; it never gets the token back.
 */
import type { DriveProfile, DriveReply, Op, Request, Response, TokenErrorCode, TokenStatus } from './protocol';
import { TokenError } from './protocol';

type Pending = { resolve: (v: unknown) => void; reject: (e: TokenError) => void };
type Port = { postMessage(m: Request): void; terminate(): void; onmessage: ((e: MessageEvent<Response>) => void) | null; onerror: ((e: unknown) => void) | null };

let port: Port | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

/** Swapped in by tests; the browser gets the real worker. */
let makePort = (): Port => new Worker(new URL('./token.worker.ts', import.meta.url), { type: 'module', name: 'lattice-drive-token' }) as unknown as Port;

function failAll(code: TokenErrorCode, message: string) {
	for (const p of pending.values()) p.reject(new TokenError(code, message));
	pending.clear();
}

function open(): Port {
	if (port) return port;
	const p = makePort();
	p.onmessage = (e) => {
		const r = e.data;
		const waiter = pending.get(r.id);
		if (!waiter) return;
		pending.delete(r.id);
		if (r.ok) waiter.resolve(r.value);
		else waiter.reject(new TokenError(r.code, r.message));
	};
	// A dead worker took its token with it: every waiting call fails, and the next call starts a fresh,
	// empty worker, which reads as "renew on the next storage click".
	p.onerror = () => {
		if (port === p) port = null;
		p.terminate();
		// Most often a deploy removed this tab's worker chunk: the person must reload, which the code says.
		failAll('context', 'The sign-in context could not start');
	};
	port = p;
	return p;
}

function call<T>(op: Op, extra: Record<string, unknown> = {}): Promise<T> {
	const id = ++seq;
	return new Promise<T>((resolve, reject) => {
		pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
		open().postMessage({ id, op, ...extra } as Request);
	});
}

const NONE: TokenStatus = { valid: false, expiresAt: null, account: null, matches: false };

export const tokenContext = {
	/** Hands Google's token to the worker. The caller drops its own reference right after. */
	adopt: (token: string, expiresIn: number, scope: string, expect: string | null) => call<TokenStatus>('adopt', { token, expiresIn, scope, expect }),
	status: () => (port ? call<TokenStatus>('status') : Promise.resolve<TokenStatus>(NONE)),
	profile: (photo: boolean) => call<DriveProfile>('profile', { photo }),
	/** Mismatch answered "use this account": the worker takes the token's own account as the expected one. */
	confirm: (permissionId: string) => call<TokenStatus>('confirm', { permissionId }),
	/** Revokes a reply the page no longer wants, without adopting it. */
	discard: (token: string) => call<boolean>('discard', { token }),
	signOut: () => (port ? call<boolean>('signout') : Promise.resolve(true)),
	drop: () => (port ? call<TokenStatus>('drop') : Promise.resolve<TokenStatus>(NONE)),
	/**
	 * One Drive call for sync (slice 6), made by the worker with the token the page never sees. The body is sent as bytes
	 * or a string, never a Blob (Playwright's WebKit drops a Blob body: vault README, Fake Drive).
	 */
	drive: async (path: string, init: RequestInit = {}): Promise<globalThis.Response> => {
		const headers = [...new Headers(init.headers).entries()];
		const b = init.body;
		const body = b == null ? null : typeof b === 'string' ? b : b instanceof ArrayBuffer ? b : ArrayBuffer.isView(b) ? (b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer) : String(b);
		const r = await call<DriveReply>('drive', { path, method: init.method ?? 'GET', headers, body });
		// 204 and 304 carry no body by rule; a Response refuses one.
		return new Response(r.status === 204 || r.status === 304 ? null : r.body, { status: r.status, headers: r.headers });
	},
};

/** Tests only: run the context over another transport (a MessageChannel to an in-process core). */
export function __setTokenPort(factory: (() => Port) | null) {
	port?.terminate();
	port = null;
	failAll('expired', 'reset');
	if (factory) makePort = factory;
}
