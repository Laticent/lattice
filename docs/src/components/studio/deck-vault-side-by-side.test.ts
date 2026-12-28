// @vitest-environment node
// Windows side by side that type in turn within seconds (#4696): their files can each need another, and a window that saves for
// the first time then read the deck without any of them, and wrote it back short.
import { expect, it } from 'vitest';
import { applyUpdate, clientIdFor, deckDoc, docText, headOf, localSave, mergeUpdates } from '@/lib/vault/deck-doc';
import { openMemoryVault } from '@/lib/vault/memory';
import { DeckVault, deckMetaDir, deckPath } from './deck-vault';

const T = '# Alpha\n\n- one\n- two\n';
const ID = 'bench';
/** Found by random orders on the old loader: window, then the line number the new line goes at. The device's id decides the Yjs
 *  client ids, and with them which file waits for which, so it is part of the order. */
const DEVICE = '70ae1a8c-2383-4023-9226-b1ebab3b95d9';
const ORDER = '2@1 0@4 2@4 2@6 0@2 0@6 2@9 1@9 2@1 0@2 0@4'.split(' ').map((s) => s.split('@').map(Number));
const typed = ORDER.map((_, i) => `l${i}`);
const count = (text: string) => typed.map((l) => text.split('\n').filter((x) => x === l).length);
const once = typed.map(() => 1);

/** Plays the order, one line every 620 ms on a hand-moved clock. */
async function windows() {
	let clock = 1e12;
	const vault = await openMemoryVault({ randomId: () => DEVICE });
	const open = (slot: number) => new DeckVault({ vault, slot, hidden: () => false, now: () => clock, timers: { setTimeout: () => 0, clearTimeout: () => {} } } as never);
	await open(0).moveIn(ID, T);
	const tabs = [open(0), open(1), open(2)];
	const text = async () => (await vault.read(deckPath(ID))).text();
	const advance = async (ms: number) => {
		clock += ms;
		for (const t of tabs) await t.promoteDue();
	};
	for (const [i, [tab, line]] of ORDER.entries()) {
		for (let k = 0; k < 4; k++) await advance(155);
		const base = await text();
		const lines = base.split('\n');
		lines.splice(Math.min(line, lines.length - 1), 0, `l${i}`);
		await tabs[tab].save(ID, base, lines.join('\n'));
	}
	return { vault, tabs, open, text, advance };
}

it('a window that saves for the first time, while the files are fresh, keeps every line', async () => {
	const { open, text } = await windows();
	const shown = await text();
	expect(count(shown), 'before').toEqual(once);
	const { merged } = await open(3).save(ID, shown, `${shown}after\n`);
	expect(merged).toBe(`${shown}after\n`);
	expect(await text()).toBe(merged);
});

it('a deck an earlier version already cut short gets its lines back once at the next save, beside what was typed since', async () => {
	const { vault, open, advance } = await windows();
	// What the old loader left: the first text, its own new line, and a stamp that knows only those.
	const files = await vault.list(deckMetaDir(ID), { recursive: true });
	const base = files.find((e) => /\/base-/.test(e.path));
	const doc = deckDoc(clientIdFor('the window that cut it'));
	applyUpdate(doc, new Uint8Array(await (await vault.read(base?.path as string)).arrayBuffer()));
	const { delta } = localSave(doc, T, `${T}after\n`);
	await vault.write(`${deckMetaDir(ID)}/pending/${DEVICE}-3.yjsu`, mergeUpdates([delta as Uint8Array]));
	const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(docText(doc))))].map((x) => x.toString(16).padStart(2, '0')).join('');
	await vault.write(`${deckMetaDir(ID)}/head.json`, JSON.stringify({ sha256: sha, head: btoa(String.fromCharCode(...headOf(doc))) }));
	await vault.write(deckPath(ID), docText(doc));
	await advance(5000);

	const page = open(4);
	const cut = `${T}after\n`;
	const { merged } = await page.save(ID, cut, `${cut}since\n`);
	expect(count(merged)).toEqual(once);
	expect(merged.split('\n').filter((l) => l === 'after' || l === 'since')).toEqual(['after', 'since']);
	expect((await page.save(ID, merged, `${merged}more\n`)).merged, 'and not again').toBe(`${merged}more\n`);
});
