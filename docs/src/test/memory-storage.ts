// A whole `Storage` over a Map, for node-environment tests: studio-store walks keys, so `key` and `length` work too.

/** Install an in-memory `localStorage` (or `sessionStorage`) on `globalThis` and return the Map behind it, so a test can
 *  read and seed keys. */
export function installMemoryStorage(name: 'localStorage' | 'sessionStorage' = 'localStorage'): Map<string, string> {
	const mem = new Map<string, string>();
	(globalThis as Record<string, unknown>)[name] = {
		getItem: (k) => mem.get(k) ?? null,
		setItem: (k, v) => void mem.set(k, String(v)),
		removeItem: (k) => void mem.delete(k),
		clear: () => mem.clear(),
		key: (i) => [...mem.keys()][i] ?? null,
		get length() {
			return mem.size;
		},
	} as Storage;
	return mem;
}
