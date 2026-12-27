import v8 from 'node:v8';
import vm from 'node:vm';

v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc') as () => void;

/** MB of JavaScript memory still held after a full collection. Compare two readings; one alone means nothing. */
export function heapHeld(): number {
	gc();
	return process.memoryUsage().heapUsed / 1e6;
}

/** A string of its own, as an editor hands over: not a join of pieces, which would share their memory. Keep it under 1 MB:
 *  Node holds a larger one outside the heap `heapHeld` counts. */
export const flat = (s: string): string => Buffer.from(s).toString();
