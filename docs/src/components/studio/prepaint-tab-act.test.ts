// The pre-paint's `tabAct` (studio.astro) is a hand copy of studio-store's boot order: the deck the address names
// (`?deck=<id>`) when this device has it, else this tab's own record, else the deck last used. If the two disagree, the
// shell draws one deck and the app opens another (a wrong-deck flash). This runs the inline function from the page's own
// source against storage fixtures and holds it to `loadBootDeck` (2026-12-20-studio-deck-in-the-url.md).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DECKS } from './decks';

const ASTRO = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'pages', 'studio.astro'), 'utf8');
const SRC = /var tabAct = (function \(\) \{[\s\S]*?\n\t{4}\});/.exec(ASTRO)?.[1];

type Act = { deckId: string; slideIndex: number } | null;
/** studio.astro's `tabAct`, built from its source with the built-in captions it closes over. */
function tabAct(): Act {
	const captions = Object.fromEntries(DECKS.map((d) => [d.id, '']));
	return new Function('DECK_CAPTIONS', `return (${SRC})();`)(captions) as Act;
}

async function bootId(): Promise<string> {
	vi.resetModules();
	const st = await import('./studio-store');
	return st.loadBootDeck().id;
}

const index = (ids: string[]) => localStorage.setItem('lattice-studio-deck-index', JSON.stringify(ids.map((id) => ({ id, title: id, builtin: false }))));
const at = (id: string, slideIndex = 0) => JSON.stringify({ deckId: id, slideIndex });

describe('the pre-paint picks the deck the store boots', () => {
	beforeEach(() => {
		localStorage.clear();
		sessionStorage.clear();
		history.replaceState(null, '', location.pathname);
	});

	it('finds tabAct in studio.astro', () => {
		expect(SRC, 'studio.astro no longer declares `var tabAct = function () {…};`').toBeTruthy();
	});

	const cases: [string, () => void, string][] = [
		[
			'the address names a deck this device has, and no sessionStorage (a restored tab)',
			() => {
				index(['d-a', 'd-b']);
				localStorage.setItem('lattice-studio-active', at('d-b', 4));
				history.replaceState(null, '', '?deck=d-a');
			},
			'd-a',
		],
		[
			'the address and sessionStorage disagree (a bookmark in a tab that had another deck)',
			() => {
				index(['d-a', 'd-b']);
				sessionStorage.setItem('lattice-studio-tab-deck', at('d-b', 1));
				history.replaceState(null, '', '?deck=d-a&lesson=intro');
			},
			'd-a',
		],
		[
			'the address names a deck this device does not have: this tab’s own deck',
			() => {
				index(['d-a', 'd-b']);
				sessionStorage.setItem('lattice-studio-tab-deck', at('d-b'));
				localStorage.setItem('lattice-studio-active', at('d-a'));
				history.replaceState(null, '', '?deck=d-gone');
			},
			'd-b',
		],
		[
			'a malformed id in the address: this tab’s own deck',
			() => {
				index(['d-a', 'd-b', '__proto__']);
				sessionStorage.setItem('lattice-studio-tab-deck', at('d-b'));
				history.replaceState(null, '', '?deck=__proto__');
			},
			'd-b',
		],
		[
			'no index: the address may name a built-in',
			() => {
				localStorage.setItem('lattice-studio-active', at(DECKS[0].id));
				history.replaceState(null, '', `?deck=${DECKS[1].id}`);
			},
			DECKS[1].id,
		],
		[
			'a corrupt index: the built-ins, as the store reads it',
			() => {
				localStorage.setItem('lattice-studio-deck-index', '{not json');
				history.replaceState(null, '', `?deck=${DECKS[1].id}`);
			},
			DECKS[1].id,
		],
	];
	for (const [name, seed, want] of cases) {
		it(name, async () => {
			seed();
			const painted = tabAct()?.deckId;
			expect(painted, 'the pre-paint').toBe(want);
			expect(await bootId(), 'the store').toBe(want);
		});
	}

	it('borrows the slide from a record that names the address’s deck', () => {
		index(['d-a', 'd-b']);
		localStorage.setItem('lattice-studio-active', at('d-a', 5));
		history.replaceState(null, '', '?deck=d-a');
		expect(tabAct()).toEqual({ deckId: 'd-a', slideIndex: 5 });
	});
});
