import * as Y from 'yjs';
import { applyLineDiff, DECK_TEXT, deckDoc, docText, headOf, localSave } from '/home/user/feybon/docs/src/lib/vault/deck-doc';

const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
(globalThis as any).cost = async (how: string, b: string, n: number) => {
	const bytes = Uint8Array.from(atob(b), (c) => c.charCodeAt(0)); const G = deckDoc(3); Y.applyUpdate(G, bytes); const P = deckDoc(4); Y.applyUpdate(P, bytes); P.clientID = 2 ** 31 + 77; G.clientID = 12345; let text = docText(G); const base = text;
	const ms: number[] = [], rec: number[] = [];
	for (let i = 0; i < n; i++) { const L = text.split('\n'); const at = 5 + ((i * 137) % (L.length - 9)); L[at] += ` w${i}`; const next = L.join('\n'); await new Promise((r) => setTimeout(r, 20)); let t = performance.now();
		// Both write the startup copy, as today.
		localStorage.setItem('slot', JSON.stringify({ id: 'a', text: next })); 
		if (how === 'main') { localSave(G, text, next); ms.push(performance.now() - t); }
		else { localStorage.setItem('rec', JSON.stringify({ head: b64(headOf(P)), text: next, from: [at, L[at].length] })); rec.push(performance.now() - t); await new Promise((r) => setTimeout(r, 0)); t = performance.now(); const sv = Y.encodeStateVector(P); P.transact(() => applyLineDiff(P.getText(DECK_TEXT), text, next)); Y.applyUpdate(G, Y.encodeStateAsUpdate(P, sv)); ms.push(performance.now() - t); }
		text = next; }
	const q = (a: number[], p: number) => (a.length ? +[...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1) : null);
	void base; return { how, chars: text.length, save: [q(ms, 0.5), q(ms, 0.95)], writeRecord: [q(rec, 0.5), q(rec, 0.95)] };
};
