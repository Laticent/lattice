// @vitest-environment node
// The two orders the iPhone Simulator showed (#4641), the old way and by F.
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { applyLineDiff, DECK_TEXT, deckDoc, docText, headOf, localSave } from '@/lib/vault/deck-doc';

const START = '# A\n\n## S1\n\nx\n\n## S2\n\ny\n';
const add = (t: string, l: string, at = '# A\n') => t.replace(at, `${at}${l}\n`);
const n = (t: string, l: string) => t.split('\n').filter((x) => x === l).length;
const deck = () => { const d = deckDoc(1); localSave(d, '', START); d.clientID = 99; return d; };
type Rec = { head: Uint8Array; steps: { client: number; text: string }[] };
function handIn(doc: Y.Doc, rec: Rec): void {
	const fork = Y.createDocFromSnapshot(doc, Y.decodeSnapshot(rec.head), deckDoc(1073741823)); const sv = Y.encodeStateVector(fork);
	for (const s of rec.steps) { fork.clientID = s.client; fork.transact(() => applyLineDiff(fork.getText(DECK_TEXT), docText(fork), s.text)); }
	Y.applyUpdate(doc, Y.encodeStateAsUpdate(fork, sv));
}
const two = add(START, 'two'), three = add(two, 'three', '## S2\n');
describe('a tab sleeps before its save lands, a new tab starts from its text and saves, then the first wakes', () => {
	it('today: the line doubles', () => { const G = deck(); localSave(G, START, two); localSave(G, two, three); localSave(G, START, two); expect(n(docText(G), 'two')).toBe(2); });
	it('F: both saves are the same bytes, so each line is there once', () => { const G = deck(); const head = headOf(G); const a = { client: 2 ** 33, text: two }; handIn(G, { head, steps: [a, { client: 2 ** 33 + 9, text: three }] }); handIn(G, { head, steps: [a] }); expect([n(docText(G), 'two'), n(docText(G), 'three')]).toEqual([1, 1]); });
});
describe('a sleeping tab is closed after another tab wrote the start copy', () => {
	it('today: one shared entry, and the word is gone', () => { let entry = two; entry = START; const G = deck(); localSave(G, START, entry); expect(n(docText(G), 'two')).toBe(0); });
	it('F: an entry per page, so the next page hands it in', () => { const G = deck(); const head = headOf(G); const entries = new Map<string, Rec>([['asleep', { head, steps: [{ client: 2 ** 33, text: two }] }]]); entries.set('other', { head, steps: [] }); for (const e of entries.values()) handIn(G, e); expect(n(docText(G), 'two')).toBe(1); });
});
