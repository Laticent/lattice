import { nextTask } from '@laticent/squadra';

/** How long one slice may run before the page gets a turn. Well under a frame, so input and paint never wait on it. */
export const SLICE_MS = 8;

/**
 * `list.map(fn)`, a few items per task: for work that covers a whole deck and must not freeze the page. The first slice
 * runs in the caller's own task. Stops early, with what it has, once `cancelled` says so.
 */
export async function mapInSlices<T, R>(list: readonly T[], fn: (item: T, i: number) => R, cancelled: () => boolean = () => false): Promise<R[]> {
	const out: R[] = [];
	let since = performance.now();
	for (let i = 0; i < list.length && !cancelled(); i++) {
		out.push(fn(list[i], i));
		if (i + 1 < list.length && performance.now() - since >= SLICE_MS) {
			await nextTask();
			since = performance.now();
		}
	}
	return out;
}
