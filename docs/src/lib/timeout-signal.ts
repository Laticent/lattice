/**
 * An abort signal that fires after `ms`, on browsers old enough to lack `AbortSignal.timeout` too (it is
 * Chrome 124+ and Safari 16+; the bundle targets Chrome 109). `undefined` where there is no
 * AbortController at all: the fetch is then unbounded, as it was before.
 */
export function timeoutSignal(ms: number): AbortSignal | undefined {
	try {
		if (typeof AbortSignal?.timeout === 'function') return AbortSignal.timeout(ms);
		const c = new AbortController();
		setTimeout(() => c.abort(), ms);
		return c.signal;
	} catch {
		return undefined;
	}
}
