import { readFileSync } from 'node:fs';
import * as Y from 'yjs'; 

const b = new Uint8Array(readFileSync(process.argv[2])); const w = new Y.Doc({ gc: false }); w.getText('source').insert(0, 'x'); Y.encodeSnapshot(Y.snapshot(w));
const gc = (globalThis as any).gc; gc(); gc(); const h = process.memoryUsage().heapUsed; const t = performance.now(); const d = new Y.Doc({ gc: false }); Y.applyUpdate(d, b); const n = d.getText('source').toString().length; const ms = performance.now() - t; gc(); gc(); console.log(process.argv[2].split('/').pop(), (b.length / 1024).toFixed(0), 'KB; cold load', ms.toFixed(0), 'ms; memory', ((process.memoryUsage().heapUsed - h) / 1048576).toFixed(2), 'MB', n, d.store.clients.size, 'clients');
