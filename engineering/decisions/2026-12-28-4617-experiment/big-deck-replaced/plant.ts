// Writes the files of deck-vault-side-by-side.test.ts into this origin's real vault, with the product's own code, and makes the
// deck the open one. ?kind=windows|short|many|none

import { DeckVault, deckMetaDir, deckPath } from '@/components/studio/deck-vault';
import { openBrowserVault } from '@/lib/vault/browser';
import { applyUpdate, clientIdFor, deckDoc, docText, headOf, localSave, mergeUpdates } from '@/lib/vault/deck-doc';

const BIG = '# My talk\n\nThe words I wrote.\n\n![photo](data:image/png;base64,' + 'iVBORw0KGgo'.padEnd(700000, 'A') + ')\n\n---\n\n## Second slide\n\nMore words.\n';
const T = '# Alpha\n\n- one\n- two\n';
const ID = 'planted';
const DEVICE = '70ae1a8c-2383-4023-9226-b1ebab3b95d9';
const ORDER = '2@1 0@4 2@4 2@6 0@2 0@6 2@9 1@9 2@1 0@2 0@4'.split(' ').map((s) => s.split('@').map(Number));
const say = (t: string) => { (document.getElementById('s') as HTMLElement).textContent = t; };
async function plant(kind: string, account: string | null) {
	let clock = 1e12;
	if (account) { localStorage.setItem('feybon:drive', 'on'); localStorage.setItem('sim-account', account); }
	if (kind === 'none') return {};
	const vault = await openBrowserVault({ randomId: () => DEVICE } as never);
	const open = (slot: number) => new DeckVault({ vault, slot, hidden: () => false, now: () => clock, timers: { setTimeout: () => 0, clearTimeout: () => {} } } as never);
	const text = async () => (await vault.read(deckPath(ID))).text();
	const start = kind === 'big' ? BIG : kind === 'many' ? '# Synced deck\n\n- first line\n' : T;
	await open(0).moveIn(ID, start);
	if (kind === 'big') { /* the first text is the deck */ } else if (kind === 'many') {
		// 33 update files, as a device that typed on and off for 33 minutes leaves them.
		const t = open(0);
		for (let i = 0; i < 33; i++) {
			const base = await text();
			await t.save(ID, base, `${base}- n${i}\n`);
			clock += 61_000;
			await t.promoteDue();
		}
	} else {
		const tabs = [open(0), open(1), open(2)];
		for (const [i, [tab, line]] of ORDER.entries()) {
			for (let k = 0; k < 4; k++) { clock += 155; for (const t of tabs) await t.promoteDue(); }
			const base = await text();
			const lines = base.split('\n');
			lines.splice(Math.min(line, lines.length - 1), 0, `l${i}`);
			await tabs[tab].save(ID, base, lines.join('\n'));
		}
		if (kind === 'short') {
			const files = await vault.list(deckMetaDir(ID), { recursive: true });
			const base = files.find((e) => /\/base-/.test(e.path));
			const doc = deckDoc(clientIdFor('the window that cut it'));
			applyUpdate(doc, new Uint8Array(await (await vault.read(base?.path as string)).arrayBuffer()));
			const { delta } = localSave(doc, T, `${T}after\n`);
			await vault.write(`${deckMetaDir(ID)}/pending/${DEVICE}-3.yjsu`, mergeUpdates([delta as Uint8Array]));
			const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(docText(doc))))].map((x) => x.toString(16).padStart(2, '0')).join('');
			await vault.write(`${deckMetaDir(ID)}/head.json`, JSON.stringify({ sha256: sha, head: btoa(String.fromCharCode(...headOf(doc))) }));
			await vault.write(deckPath(ID), docText(doc));
		}
	}
	localStorage.setItem('feybon-deck-storage', 'vault');
	localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: ID, title: kind === 'many' ? 'Synced deck' : 'Planted deck', builtin: false, vault: true }]));
	localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: ID, slide: 0 }));
	// Three windows are still open: this page keeps their places for as long as it is.
	if (kind === 'windows') await Promise.all([0, 1, 2].map((i) => new Promise<void>((on) => { void navigator.locks.request(`feybon-deck-slot-${i}`, () => { on(); return new Promise(() => {}); }); })));
	const files = (await vault.list(deckMetaDir(ID), { recursive: true })).map((e) => e.path);
	const out = { files: files.length, updates: files.filter((p) => /\.yjsu$/.test(p)).length, text: (await text()).length };
	await vault.close?.();
	return out;
}
const ask = new URLSearchParams(location.search);
plant(ask.get('kind') ?? 'windows', ask.get('account')).then((v) => { say(`planted ${JSON.stringify(v)}`); }, (e) => { say(`failed ${e?.stack ?? e}`); });
