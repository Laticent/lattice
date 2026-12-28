import * as Y from 'yjs';
import { applyLineDiff, DECK_TEXT, deckDoc, docText, headOf, localSave } from '/home/user/feybon/docs/src/lib/vault/deck-doc';

const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
const [, , how, kb, savesS, perPageS] = process.argv; const saves = +savesS, perPage = +perPageS;
const lines = Array.from({ length: Math.round((+kb * 1024) / 60) }, (_, i) => `- line ${i} ${'word '.repeat(9)}`); let text = `# Deck\n\n${lines.join('\n')}\n`;
let G = deckDoc(1); localSave(G, '', text);
const forkAt = (doc: Y.Doc, head: Uint8Array) => Y.createDocFromSnapshot(doc, Y.decodeSnapshot(head), deckDoc(1073741823));
let page = 0, P: Y.Doc | null = null; const slot = 12345; const ms: number[] = []; let last = 0;
for (let i = 1; i <= saves; i++) {
	if (i % perPage === 1 || !P) { page = 2 ** 31 + Math.floor(rnd() * 2 ** 21) * 1024 + (i % 1024); if (how === 'F, copy kept') { P = deckDoc(1073741823); Y.applyUpdate(P, Y.encodeStateAsUpdate(G)); P.clientID = page; } }
	const at = 3 + Math.floor(rnd() * (lines.length - 5)); const L = text.split('\n'); const k = rnd();
	if (k < 0.7) L[at] = `${L[at] ?? ''} w${i % 97}`; else if (k < 0.85) L.splice(at, 0, `- new ${i}`); else L.splice(at, 1);
	const next = L.join('\n'); const t = performance.now(); let delta: Uint8Array | null = null;
	if (how === 'main') { G.clientID = slot; delta = localSave(G, text, next).delta; }
	else if (how === 'F, copy each time') { const f = forkAt(G, headOf(G)); f.clientID = page; const sv = Y.encodeStateVector(f); f.transact(() => applyLineDiff(f.getText(DECK_TEXT), text, next)); delta = Y.encodeStateAsUpdate(f, sv); Y.applyUpdate(G, delta); headOf(f); }
	else { const p = P as Y.Doc; const sv = Y.encodeStateVector(p); p.transact(() => applyLineDiff(p.getText(DECK_TEXT), text, next)); delta = Y.encodeStateAsUpdate(p, sv); Y.applyUpdate(G, delta); headOf(p); }
	ms.push(performance.now() - t); last = delta?.length ?? 0; text = next; }
if (docText(G) !== text) throw new Error('wrong text');
const bytes = Y.encodeStateAsUpdate(G); const head = headOf(G).length; const sv = Y.encodeStateVector(G).length; G = null as never; P = null; (globalThis as any).gc(); (globalThis as any).gc();
const h0 = process.memoryUsage().heapUsed; const loads: number[] = []; let D: Y.Doc | null = null; for (let i = 0; i < 7; i++) { D = null; const t = performance.now(); D = deckDoc(3); Y.applyUpdate(D, bytes); docText(D); loads.push(performance.now() - t); } (globalThis as any).gc(); (globalThis as any).gc(); const mem = process.memoryUsage().heapUsed - h0; const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor(a.length * p)];
const tail = ms.slice(-Math.min(300, saves)); console.log(`${kb} KB, ${saves} saves, ${perPage} per page | ${how} | file ${(bytes.length / 1024).toFixed(0)} KB | load ${q(loads, 0.5).toFixed(1)} ms | memory ${(mem / 1048576).toFixed(1)} MB | save ${q(tail, 0.5).toFixed(1)} / p95 ${q(tail, 0.95).toFixed(1)} ms | last update ${last} B | head ${head} B sv ${sv} B`, D ? '' : '');
