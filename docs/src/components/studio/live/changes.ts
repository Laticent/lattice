// The last changes to the shared text, each on its own, for someone whose connection was down. All we have, at once, would reach
// them as one lump: a slide taken out here and a word typed there look like one change around whatever is between, and nobody can
// tell what was done at the same time as what (break-keeper.ts).

import * as Y from 'yjs';

/** What is kept, at most. The oldest go first: someone who missed more gets one lump, as a newcomer does. The bytes stay far under
 *  what one message may hold, for the whole text follows in the same message. */
export const MAX_CHANGES = 400;
export const MAX_BYTES = 256 * 1024;

export class Changes {
	private last: Uint8Array[] = [];
	private bytes = 0;
	/** One change, made here or heard. */
	add(change: Uint8Array): void {
		this.last.push(change);
		this.bytes += change.length;
		while (this.last.length > MAX_CHANGES || this.bytes > MAX_BYTES) this.bytes -= this.last.shift()?.length ?? 0;
	}
	/** For someone who may have missed some: each change, then all that `doc` has. */
	all(doc: Y.Doc): Uint8Array {
		return packed([...this.last, Y.encodeStateAsUpdate(doc)]);
	}
}

/** Whether `doc` knows some of what `update` says was written: then it is someone's whole text, not one new change. */
export const isWhole = (update: Uint8Array, doc: Y.Doc) => [...Y.parseUpdateMeta(update).from].some(([client, clock]) => clock < Y.getState(doc.store, client));

/** Updates in one message, each with its length in front. */
export function packed(updates: readonly Uint8Array[]): Uint8Array {
	const out = new Uint8Array(updates.reduce((n, u) => n + 4 + u.length, 0));
	const view = new DataView(out.buffer);
	let at = 0;
	for (const u of updates) {
		view.setUint32(at, u.length);
		out.set(u, at + 4);
		at += 4 + u.length;
	}
	return out;
}

/** The updates in `message` that `doc` can take, in order. Someone who lacks what the changes build on gets only the last, which is
 *  all there is. Throws when the message is cut short. */
export function unpacked(message: Uint8Array, doc: Y.Doc): Uint8Array[] {
	const view = new DataView(message.buffer, message.byteOffset, message.length);
	const all: Uint8Array[] = [];
	for (let at = 0; at < message.length; ) {
		const end = at + 4 + view.getUint32(at);
		if (end > message.length) throw new RangeError('an update is cut short');
		all.push(message.subarray(at + 4, end));
		at = end;
	}
	const known = new Map<number, number>();
	for (const u of all.slice(0, -1)) {
		const { from, to } = Y.parseUpdateMeta(u);
		for (const [client, clock] of from) if (clock > (known.get(client) ?? Y.getState(doc.store, client))) return all.slice(-1);
		for (const [client, clock] of to) known.set(client, Math.max(clock, known.get(client) ?? Y.getState(doc.store, client)));
	}
	return all;
}
