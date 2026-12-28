// @vitest-environment node
// Perf 9's order: a tab with unsaved text is frozen as it hides, never runs again and is killed; others keep saving; the deck is opened later.
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { applyLineDiff, DECK_TEXT, deckDoc, docText, headOf, localSave } from '@/lib/vault/deck-doc';

const START = '# A\n\n## S1\n\nx\n\n## S2\n\ny\n';
const add = (t: string, l: string, at: string) => t.replace(at, `${at}${l}\n`);
const deck = () => { const d = deckDoc(1); localSave(d, '', START); d.clientID = 99; return d; };
type Rec = { head: Uint8Array; steps: { client: number; text: string }[] };
function handIn(doc: Y.Doc, rec: Rec): void {
	const fork = Y.createDocFromSnapshot(doc, Y.decodeSnapshot(rec.head), deckDoc(1073741823)); const sv = Y.encodeStateVector(fork);
	for (const s of rec.steps) { fork.clientID = s.client; fork.transact(() => applyLineDiff(fork.getText(DECK_TEXT), docText(fork), s.text)); }
	Y.applyUpdate(doc, Y.encodeStateAsUpdate(fork, sv));
}
describe.each([1, 2])('with %d other tab(s) that keep saving', (others) => {
	/** `own`: each page writes an entry of its own as it hides; otherwise all share one, as today. */
	const play = (own: boolean, landed: boolean) => {
		const G = deck(); const ls = new Map<string, Rec>(); const asleep: Rec = { head: headOf(G), steps: [{ client: 2 ** 33, text: add(START, 'asleep', '# A\n') }] };
		ls.set(own ? 'p0' : 'shared', asleep); if (landed) handIn(G, asleep); // killed after its update landed, before it could drop the entry
		const all: string[] = ['asleep'];
		for (let k = 0; k < 4; k++) for (let o = 1; o <= others; o++) { const l = `t${o}k${k}`; all.push(l); const rec = { head: headOf(G), steps: [{ client: 2 ** 33 + o, text: add(docText(G), l, k % 2 ? '## S1\n' : '## S2\n') }] }; ls.set(own ? `p${o}` : 'shared', rec); handIn(G, rec); }
		for (const rec of ls.values()) handIn(G, rec);
		return all.map((l) => docText(G).split('\n').filter((x) => x === l).length);
	};
	it('today, one shared entry: the word is lost', () => expect(play(false, false)[0]).toBe(0));
	it('F, killed before its save landed: every line once', () => expect(play(true, false).every((c) => c === 1)).toBe(true));
	it('F, killed after its save landed: every line once', () => expect(play(true, true).every((c) => c === 1)).toBe(true));
});
