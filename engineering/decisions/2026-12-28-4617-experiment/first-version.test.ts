// @vitest-environment node
import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { applyLineDiff, clientIdFor, DECK_TEXT, deckDoc, docText, headOf, localSave } from '@/lib/vault/deck-doc';

const START = '# A\n\n## S1\n\nx\n\n## S2\n\ny\n';
const add = (l: string, at: string) => START.replace(at, `${at}${l}\n`);
/** A tab's first visit: the deck's first version, then what was typed, as one update. */
const tab = (root: number, client: number, text: string) => { const d = deckDoc(root); localSave(d, '', START); const head = headOf(d); const f = Y.createDocFromSnapshot(d, Y.decodeSnapshot(head), deckDoc(5)); f.clientID = client; f.transact(() => applyLineDiff(f.getText(DECK_TEXT), START, text)); return Y.encodeStateAsUpdate(f); };
const both = (a: number, b: number) => { const G = deckDoc(3); Y.applyUpdate(G, tab(a, 2 ** 33 + 1, add('one', '# A\n'))); Y.applyUpdate(G, tab(b, 2 ** 33 + 2, add('two', '## S2\n'))); return docText(G); };
it('each tab makes its own first version: the deck doubles', () => { expect(both(11, 12).split('## S1').length - 1).toBe(2); });
it('the first version is made the same way in each tab: every line once', () => { const r = clientIdFor('first:deck'); const t = both(r, r).split('\n'); for (const l of ['# A', '## S1', '## S2', 'x', 'y', 'one', 'two']) expect(t.filter((x) => x === l)).toHaveLength(1); });
