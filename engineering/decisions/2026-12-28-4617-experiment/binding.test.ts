// @vitest-environment jsdom
// Does the page's own doc take the Studio's live-session editor binding (y-codemirror.next) as it is? One doc per page, its own client id,
// what waits is that doc's updates. Another page's text arrives while this one types; Undo; the page is killed; its record is handed in twice.
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { expect, it } from 'vitest';
import { yCollab } from 'y-codemirror.next';
import * as Y from 'yjs';
import { DECK_TEXT, deckDoc, docText, localSave } from '@/lib/vault/deck-doc';

const START = '# A\n\n## S1\n\nx\n\n## S2\n\ny\n';
const VAULT = 'vault';
/** A page: the vault's doc copied under the page's own id, what it made itself kept as it is made. */
function page(vault: Uint8Array, client: number) { const doc = deckDoc(1073741823); Y.applyUpdate(doc, vault, VAULT); doc.clientID = client; const waits: Uint8Array[] = []; doc.on('update', (u: Uint8Array, origin: unknown) => { if (origin !== VAULT) waits.push(u); }); return { doc, text: doc.getText(DECK_TEXT), waits }; }
const type = (v: EditorView, at: string, s: string) => { let p = v.state.doc.toString().indexOf(at) + at.length; for (const c of s) v.dispatch({ changes: { from: p, insert: c }, selection: { anchor: ++p }, userEvent: 'input.type' }); };

it('letter by letter, another page in between, Undo, killed, handed in twice', () => {
	const root = deckDoc(1); localSave(root, '', START); const vault = Y.encodeStateAsUpdate(root);
	const a = page(vault, 2 ** 40 + 1); const b = page(vault, 2 ** 45 + 7);
	// before the binding: the page saved text the way a frozen save does, on the same doc
	const s = localSave(a.doc, START, START.replace('x\n', 'x\nfrozen\n')); expect(s.delta).toBeTruthy();
	const um = new Y.UndoManager(a.text); const view = new EditorView({ state: EditorState.create({ doc: docText(a.doc), extensions: [yCollab(a.text, null, { undoManager: um })] }), parent: document.body });
	type(view, '## S1\n', 'one'); localSave(b.doc, START, START.replace('y\n', 'y\nfrom b\n'));
	for (const u of b.waits) Y.applyUpdate(a.doc, u, VAULT); // arrives in the middle of a word
	const at = view.state.doc.toString().indexOf('one') + 3; view.dispatch({ changes: { from: at, insert: ' two\n' }, userEvent: 'input.type' });
	expect(view.state.doc.toString()).toBe(docText(a.doc)); expect(docText(a.doc)).toContain('one two\n'); expect(docText(a.doc)).toContain('from b');
	um.stopCapturing(); type(view, '## S2\n', 'oops'); um.undo();
	expect(docText(a.doc)).not.toContain('oops'); expect(docText(a.doc)).toContain('from b'); expect(docText(a.doc)).toContain('one two'); expect(view.state.doc.toString()).toBe(docText(a.doc));
	expect(a.doc.clientID).toBe(2 ** 40 + 1);
	const record = Y.mergeUpdates(a.waits); // killed here
	const g = deckDoc(3); for (const u of [vault, record, record, ...b.waits, record]) Y.applyUpdate(g, u);
	expect(docText(g)).toBe(docText(a.doc)); for (const l of ['frozen', 'one two', 'from b', '# A']) expect(docText(g).split('\n').filter((t) => t.includes(l))).toHaveLength(1);
	expect(record.length).toBeLessThan(400); view.destroy();
});
it('random: two bound pages and one that saves whole texts, each update handed in more than once', () => {
	for (let seed = 1; seed <= 300; seed++) { let x = seed; const r = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; };
		const root = deckDoc(1); localSave(root, '', START); const vault = Y.encodeStateAsUpdate(root); const ps = [0, 1, 2].map((i) => ({ ...page(vault, 2 ** 40 + seed * 10 + i), n: 0, got: [0, 0, 0] }));
		const vs = ps.slice(0, 2).map((p) => new EditorView({ state: EditorState.create({ doc: docText(p.doc), extensions: [yCollab(p.text, null, { undoManager: new Y.UndoManager(p.text) })] }) })); let last = START;
		for (let k = 0; k < 60; k++) { const i = Math.floor(r() * 3); if (r() < 0.6) { if (i < 2) { const len = vs[i].state.doc.length; const at = Math.floor(r() * len); if (r() < 0.8) vs[i].dispatch({ changes: { from: at, insert: 'abc '[Math.floor(r() * 4)] } }); else vs[i].dispatch({ changes: { from: at, to: Math.min(len, at + 2) } }); } else { last = docText(ps[2].doc); localSave(ps[2].doc, last, last.replace(/\n/, `\nl${k}\n`)); } }
			else { const j = (i + 1 + Math.floor(r() * 2)) % 3; for (const u of ps[j].waits) Y.applyUpdate(ps[i].doc, u, VAULT); } }
		for (let t = 0; t < 2; t++) for (const p of ps) for (const q of ps) for (const u of [...q.waits]) Y.applyUpdate(p.doc, u, VAULT);
		expect(new Set(ps.map((p) => docText(p.doc))).size).toBe(1); vs.forEach((v, i) => { expect(v.state.doc.toString()).toBe(docText(ps[i].doc)); v.destroy(); }); ps.forEach((p, i) => { expect(p.doc.clientID).toBe(2 ** 40 + seed * 10 + i); }); }
});
