// @vitest-environment node
import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { applyLineDiff, DECK_TEXT, deckDoc, docText, headOf, localSave } from '@/lib/vault/deck-doc';

const START = '# A\n\n## S1\n\nx\n\n## S2\n\ny\n';
const IDS = [2 ** 32 - 1, 2 ** 32, 2 ** 32 + 1, 2 ** 40 + 7, 2 ** 52 + 3, Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER];
it.each(IDS)('client id %d goes through every encoding', (id) => {
	const G = deckDoc(1); localSave(G, '', START); const head = headOf(G); const base = Y.encodeStateAsUpdate(G);
	const make = () => { const f = Y.createDocFromSnapshot(G, Y.decodeSnapshot(head), deckDoc(5)); f.clientID = id; f.transact(() => applyLineDiff(f.getText(DECK_TEXT), START, START.replace('x', 'x\none é 日本 😀'))); f.transact(() => applyLineDiff(f.getText(DECK_TEXT), docText(f), docText(f).replace('y\n', ''))); return f; };
	const f = make(), g = make(); const u = Y.encodeStateAsUpdate(f, Y.encodeStateVector(G));
	expect(Buffer.from(Y.encodeStateAsUpdate(g, Y.encodeStateVector(G)))).toEqual(Buffer.from(u));
	expect([...Y.decodeStateVector(Y.encodeStateVector(f)).keys()]).toContain(id); expect([...Y.decodeSnapshot(headOf(f)).sv.keys()]).toContain(id);
	for (const merged of [Y.mergeUpdates([base, u]), Y.mergeUpdates([u, base])]) { const d = deckDoc(9); Y.applyUpdate(d, merged); expect(docText(d)).toBe(docText(f)); expect([...Y.decodeStateVector(Y.encodeStateVector(d)).keys()]).toContain(id); }
	const v2 = deckDoc(9); Y.applyUpdateV2(v2, Y.convertUpdateFormatV1ToV2(Y.encodeStateAsUpdate(f))); expect(docText(v2)).toBe(docText(f));
	const twice = deckDoc(9); for (const x of [base, u, u]) Y.applyUpdate(twice, x); expect(docText(twice)).toBe(docText(f)); expect(Y.encodeStateAsUpdate(f, Y.encodeStateVector(twice)).length).toBeLessThan(200);
	const other = make(); other.clientID = 2 ** 32 + 99; const at = Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(f.getText(DECK_TEXT), 14)); expect(Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(at), f)?.index).toBe(14);
});
