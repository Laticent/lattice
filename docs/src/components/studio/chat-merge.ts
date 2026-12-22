// A deck's chat as one file in Drive, `.lattice/chats/<id>.yjs` (storage slice 8): checking and merging a copy another
// device sent. Apart from chat-doc.ts so these load only with the chat engine and the sync hooks, never on the Studio's
// first paint (docs/route-budget.d).
import type * as YNS from 'yjs';
import { goneOf, messagesOf, type Yjs } from './chat-doc';

/** Whether a document from Drive is a chat this store can show: every message a map with a known speaker and words,
 *  every `gone` entry a string. Anyone with the Drive folder can write the file, and the panel trusts the view's shape
 *  (`viewOf` calls `toJSON` on each element), so a document that fails is refused whole. Other root types are ignored:
 *  nothing reads them. */
export function chatDocOk(Ym: Yjs, doc: YNS.Doc): boolean {
	for (const ym of messagesOf(doc).toArray() as unknown[]) {
		if (!(ym instanceof Ym.Map)) return false;
		const role = ym.get('role');
		if ((role !== 'user' && role !== 'assistant') || typeof ym.get('content') !== 'string') return false;
		const id = ym.get('id');
		if (id !== undefined && typeof id !== 'string') return false;
	}
	for (const v of goneOf(doc).values() as IterableIterator<unknown>) if (typeof v !== 'string') return false;
	return true;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Whether `state` holds anything `remote` lacks: applying it to `remote` changes the document. Only then does a merged
 *  chat go back up to Drive, so two devices that hold the same thread stop sending it. */
export function holdsMore(Ym: Yjs, state: Uint8Array, remote: Uint8Array): boolean {
	const d = new Ym.Doc();
	try {
		Ym.applyUpdateV2(d, remote);
		const before = Ym.encodeStateAsUpdateV2(d);
		Ym.applyUpdateV2(d, state);
		return !sameBytes(before, Ym.encodeStateAsUpdateV2(d));
	} finally {
		d.destroy();
	}
}

/** A chat from Drive merged into the stored one: the merged state, or null when Drive's copy does not decode or the
 *  result is not a chat (`chatDocOk`). Decoded on its own first, so a damaged copy never touches the stored state. */
export function mergeChatState(Ym: Yjs, stored: Uint8Array | null, remote: Uint8Array): Uint8Array | null {
	const probe = new Ym.Doc();
	const doc = new Ym.Doc();
	try {
		Ym.applyUpdateV2(probe, remote);
		if (!chatDocOk(Ym, probe)) return null;
		if (stored) Ym.applyUpdateV2(doc, stored);
		Ym.applyUpdateV2(doc, remote);
		return chatDocOk(Ym, doc) ? Ym.encodeStateAsUpdateV2(doc) : null;
	} catch {
		return null;
	} finally {
		probe.destroy();
		doc.destroy();
	}
}
