// For tests that share a plain Yjs text.
import type { Span } from '@/components/studio/live/text-carry';

/** A delta as single insertions and deletions, each placed in the text the ones before it left. */
export function stepsOf(delta: readonly { retain?: number; insert?: unknown; delete?: number }[]): Span[] {
	const steps: Span[] = [];
	let at = 0;
	for (const op of delta) {
		if (op.retain) at += op.retain;
		else if (typeof op.insert === 'string') {
			steps.push({ from: at, to: at, insert: op.insert });
			at += op.insert.length;
		} else if (op.delete) steps.push({ from: at, to: at + op.delete, insert: '' });
	}
	return steps;
}
