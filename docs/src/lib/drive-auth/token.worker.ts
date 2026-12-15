/**
 * The token context (design §9.2): a dedicated worker that holds the Drive access token in memory and
 * makes every Drive call. Page script cannot read a worker's memory, and no message returns the token
 * (`protocol.ts`). The page keeps the only `Worker` handle in a module closure (`client.ts`).
 *
 * Messages in: `Request`. Messages out: `Response`, one per request, in the order the calls finish.
 */
import { DRIVE_REPLY_HEADERS, type DriveReply, type Request, type Response, TokenError } from './protocol';
import { TokenCore } from './token-core';

// Typed by hand, as the vault's worker is: a webworker lib reference would retype every global in the docs program.
const scope = self as unknown as { onmessage: ((e: MessageEvent<Request>) => void) | null; postMessage(m: Response, transfer?: Transferable[]): void };

const core = new TokenCore((input, init) => fetch(input, init));

async function run(m: Request): Promise<{ value: unknown; transfer: Transferable[] }> {
	switch (m.op) {
		case 'adopt':
			return { value: core.adopt(m.token, m.expiresIn, m.scope, m.expect ?? null), transfer: [] };
		case 'confirm':
			return { value: core.confirm(m.permissionId), transfer: [] };
		case 'discard':
			return { value: await core.discard(m.token), transfer: [] };
		case 'status':
			return { value: core.status(), transfer: [] };
		case 'profile': {
			const p = await core.profile({ photo: m.photo !== false });
			return { value: p, transfer: p.photo ? [p.photo.bytes] : [] };
		}
		case 'signout':
			return { value: await core.signOut(), transfer: [] };
		case 'drive': {
			// TokenCore.drive keeps the rules: only the Drive operations sync uses, only for the expected account, and the
			// token only ever on Google's API host. The reply crosses back without its token-bearing request.
			const res = await core.drive(m.path, { method: m.method, headers: m.headers, body: m.body ?? undefined });
			const headers: [string, string][] = [];
			for (const h of DRIVE_REPLY_HEADERS) {
				const v = res.headers.get(h);
				if (v !== null) headers.push([h, v]);
			}
			const body = await res.arrayBuffer();
			const value: DriveReply = { status: res.status, headers, body };
			return { value, transfer: [body] };
		}
		case 'drop':
			core.drop();
			return { value: core.status(), transfer: [] };
		default:
			throw new TokenError('bad-request', 'unknown op');
	}
}

scope.onmessage = (e: MessageEvent<Request>) => {
	const m = e.data;
	const id = typeof m?.id === 'number' ? m.id : -1;
	run(m).then(
		({ value, transfer }) => scope.postMessage({ id, ok: true, value }, transfer),
		(err) => {
			const t = err instanceof TokenError ? err : new TokenError('http', (err as Error)?.message ?? String(err));
			scope.postMessage({ id, ok: false, code: t.code, message: t.message });
		},
	);
};
