// @vitest-environment node
// The seven orders that broke the earlier design or `main`, one by one. Each is played the OLD way, where it must go wrong,
// and by F, where it must not. The merge code is the product's (deck-doc); the storage around it is a few plain values.
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { memoryBlobs, memoryIndex, memoryLocks, openVault } from '@/lib/vault';
import { applyLineDiff, DECK_TEXT, deckDoc, docText, headOf, localSave } from '@/lib/vault/deck-doc';
import { DeckVault } from './deck-vault';

const START = '# A\n\n## S1\n\nx\n\n## S2\n\ny\n';
const add = (t: string, l: string, at = '# A\n') => t.replace(at, `${at}${l}\n`);
const del = (t: string, l: string) => t.replace(`${l}\n`, '');
const n = (t: string, l: string) => t.split('\n').filter((x) => x === l).length;
const deck = () => { const d = deckDoc(1); localSave(d, '', START); d.clientID = 99; return d; };

type Step = { client: number; text: string };
type Rec = { head: Uint8Array; steps: Step[] };
/** F's hand-in: the steps worked out on a copy at `head`, each as its page's own client. False when the deck does not hold `head`. */
function handIn(doc: Y.Doc, rec: Rec): boolean {
	const snap = Y.decodeSnapshot(rec.head);
	const have = Y.decodeStateVector(Y.encodeStateVector(doc));
	for (const [c, k] of snap.sv) if ((have.get(c) ?? 0) < k) return false;
	const fork = Y.createDocFromSnapshot(doc, snap, deckDoc(1073741823));
	const sv = Y.encodeStateVector(fork);
	for (const s of rec.steps) { fork.clientID = s.client; fork.transact(() => applyLineDiff(fork.getText(DECK_TEXT), docText(fork), s.text)); }
	Y.applyUpdate(doc, Y.encodeStateAsUpdate(fork, sv));
	return true;
}
/** The old design's note: the update a hand-in made, kept so a second one applies the same bytes. */
const note = (doc: Y.Doc, client: number, from: string, to: string) => { const c = deckDoc(client); Y.applyUpdate(c, Y.encodeStateAsUpdate(doc)); return localSave(c, from, to).delta!; };

describe('1. a tab dies after writing its note, and the next page saves before anyone applies it', () => {
	const one = add(START, 'one'), two = add(START, 'two', '## S2\n');
	it('old: the next page reuses the client id, and a line is lost', () => {
		const G = deck(); const kept = note(G, 7, START, one); Y.applyUpdate(G, note(G, 7, START, two)); Y.applyUpdate(G, kept);
		expect([n(docText(G), 'one'), n(docText(G), 'two')]).not.toEqual([1, 1]);
	});
	it('F: both lines are there once', () => {
		const G = deck(); const head = headOf(G); handIn(G, { head, steps: [{ client: 21, text: two }] }); handIn(G, { head, steps: [{ client: 20, text: one }] });
		expect([n(docText(G), 'one'), n(docText(G), 'two')]).toEqual([1, 1]);
	});
});
describe('2. a waiting save is replaced by a newer one while another tab hands in the older', () => {
	const one = add(START, 'one'), both = add(one, 'two');
	it('old: the line doubles', () => { const G = deck(); localSave(G, START, one); localSave(G, START, both); expect(n(docText(G), 'one')).toBe(2); });
	it('F: a stored step never changes, so each line is there once', () => {
		const G = deck(); const head = headOf(G); const first = { client: 20, text: one }; handIn(G, { head, steps: [first] }); handIn(G, { head, steps: [first, { client: 20, text: both }] });
		expect([n(docText(G), 'one'), n(docText(G), 'two')]).toEqual([1, 1]);
	});
});
describe('3. a tab opens on a save that builds on another save nobody has handed in', () => {
	const one = add(START, 'one'), two = add(one, 'two', '## S1\n'), three = add(two, 'three', '## S2\n');
	it('old: only the last step is named, and the first line is lost', () => { const G = deck(); localSave(G, one, two); localSave(G, two, three); expect(n(docText(G), 'one')).toBe(0); });
	it('F: the record carries every step, so all three are there once', () => {
		const G = deck(); const head = headOf(G); const a = [{ client: 20, text: one }, { client: 20, text: two }];
		handIn(G, { head, steps: [...a, { client: 21, text: three }] }); handIn(G, { head, steps: a });
		expect(['one', 'two', 'three'].map((l) => n(docText(G), l))).toEqual([1, 1, 1]);
	});
});
describe('4. a note is cleaned up while another tab still holds its text, and the line is deleted meanwhile', () => {
	const one = add(START, 'one'), more = add(one, 'more', '## S2\n');
	it('old: the deleted line comes back', () => { const G = deck(); localSave(G, START, one); localSave(G, one, START); localSave(G, START, one); localSave(G, one, more); expect(n(docText(G), 'one')).toBe(1); });
	it('F: handing in the same record again changes nothing, and the line stays deleted', () => {
		const G = deck(); const head = headOf(G); const a = { client: 20, text: one }; handIn(G, { head, steps: [a] });
		handIn(G, { head: headOf(G), steps: [{ client: 22, text: del(docText(G), 'one') }] }); handIn(G, { head, steps: [a, { client: 21, text: more }] });
		expect([n(docText(G), 'one'), n(docText(G), 'more')]).toEqual([0, 1]);
	});
});
describe('5. a record is seen after its deck was deleted', () => {
	it('old: a save of it brings the deck back', async () => {
		const vault = await openVault({ blobs: memoryBlobs(), index: memoryIndex(), locks: memoryLocks() } as never); const dv = new DeckVault({ vault, slot: 1 });
		await dv.save('d', '', START); await dv.remove('d'); await dv.save('d', START, add(START, 'one')); expect(await dv.readDeck('d')).toContain('one');
	});
	it('F: the record names a state the empty deck does not hold, so it is refused', () => { const head = headOf(deck()); const gone = deckDoc(3); expect(handIn(gone, { head, steps: [{ client: 20, text: add(START, 'one') }] })).toBe(false); expect(docText(gone)).toBe(''); });
});
describe('6. one tab: a save cut off after its update file, then typing at once on the next page', () => {
	const cut = add(START, 'cut'), early = add(cut, 'early');
	it('main: the line doubles', () => { const G = deck(); localSave(G, START, cut); localSave(G, START, early); expect(n(docText(G), 'cut')).toBe(2); });
	it('F: each line once', () => { const G = deck(); const head = headOf(G); const a = { client: 20, text: cut }; handIn(G, { head, steps: [a] }); handIn(G, { head, steps: [a, { client: 21, text: early }] }); expect([n(docText(G), 'cut'), n(docText(G), 'early')]).toEqual([1, 1]); });
});
describe('7. one tab: a save fails on full storage, then another deck is opened and the page reloads', () => {
	// `main` drops the text at the switch: shown with the real store in two-tabs-start.test.ts ("no room"), not here.
	it('F: the record stays until its deck takes it, so the next page hands it in', () => { const G = deck(); const rec = { head: headOf(G), steps: [{ client: 20, text: add(START, 'no room') }] }; expect(n(docText(G), 'no room')).toBe(0); handIn(G, rec); expect(n(docText(G), 'no room')).toBe(1); });
});
