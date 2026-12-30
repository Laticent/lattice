// The REAL docs/public/sw.js, run in a sandbox with the caches and fetch a test hands it. Returns the worker's event
// handlers by type (install, activate, fetch), so a test drives the shipped code, not a copy of it.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SW_SRC = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'sw.js'), 'utf8');

/** `onLine`: what `navigator.onLine` says, true unless given. `globals`: anything else the worker should see by name (a stub `Response`, say). */
export function runSw(caches: unknown, fetch: unknown, opts: { origin?: string; onLine?: boolean; globals?: Record<string, unknown> } = {}): Record<string, (e: unknown) => void> {
	const handlers: Record<string, (e: unknown) => void> = {};
	const self = {
		location: { origin: opts.origin ?? 'https://feybon.test' },
		navigator: { onLine: opts.onLine ?? true },
		addEventListener: (type: string, fn: (e: unknown) => void) => {
			handlers[type] = fn;
		},
		skipWaiting: () => {},
		clients: { claim: () => {} },
	};
	const extra = Object.entries(opts.globals ?? {});
	// eslint-disable-next-line no-new-func
	new Function('self', 'caches', 'fetch', ...extra.map(([k]) => k), SW_SRC)(self, caches, fetch, ...extra.map(([, v]) => v));
	return handlers;
}
