import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { Changes, isWhole, MAX_BYTES, MAX_CHANGES, packed, unpacked } from './changes';

/** A document whose own changes are kept, and `n` letters typed in it one by one. */
function typed(n: number) {
	const doc = new Y.Doc();
	const own = new Changes();
	doc.on('update', (u: Uint8Array) => own.add(u));
	for (let i = 0; i < n; i++) doc.getText('t').insert(i, String(i % 10));
	return { doc, own };
}
const text = (d: Y.Doc) => d.getText('t').toString();

it('gives someone back from a dropped connection each change on its own, then all there is', () => {
	const { doc, own } = typed(5);
	const all = unpacked(own.all(doc), new Y.Doc());
	expect(all).toHaveLength(6);
	const peer = new Y.Doc();
	const seen = all.map((u) => {
		Y.applyUpdate(peer, u);
		return text(peer);
	});
	expect(seen).toEqual(['0', '01', '012', '0123', '01234', '01234']);
});
it('gives someone who missed more than is kept the whole text at once', () => {
	const { doc, own } = typed(MAX_CHANGES + 1);
	const all = unpacked(own.all(doc), new Y.Doc());
	expect(all).toHaveLength(1);
	const peer = new Y.Doc();
	Y.applyUpdate(peer, all[0]);
	expect(text(peer)).toBe(text(doc));
});
it('keeps a message small: a very large change is not sent twice', () => {
	const { doc, own } = typed(3);
	doc.getText('t').insert(3, 'x'.repeat(MAX_BYTES + 1));
	expect(own.all(doc).length).toBeLessThan(MAX_BYTES + 1000);
	doc.getText('t').insert(0, 'later');
	expect(unpacked(own.all(doc), new Y.Doc())).toHaveLength(1);
});
it('tells a whole text from one new change', () => {
	const { doc } = typed(3);
	const peer = new Y.Doc();
	Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
	const before = Y.encodeStateVector(doc);
	doc.getText('t').insert(0, 'x');
	expect(isWhole(Y.encodeStateAsUpdate(doc), peer)).toBe(true);
	expect(isWhole(Y.encodeStateAsUpdate(doc, before), peer)).toBe(false);
});
it('gives a newcomer only the whole text: they lack what the changes build on', () => {
	const { doc } = typed(3);
	const own = new Changes();
	doc.on('update', (u: Uint8Array) => own.add(u));
	doc.getText('t').insert(3, 'later');
	expect(unpacked(own.all(doc), new Y.Doc())).toHaveLength(1);
	const known = new Y.Doc();
	Y.applyUpdate(known, Y.encodeStateAsUpdate(typed(0).doc));
	expect(unpacked(packed([]), known)).toEqual([]);
});
it('refuses a message that was cut short', () => {
	const { doc, own } = typed(2);
	expect(() => unpacked(own.all(doc).slice(0, -3), new Y.Doc())).toThrow(RangeError);
});
