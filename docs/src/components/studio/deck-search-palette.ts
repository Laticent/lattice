// ⌘K's side of deck search, between the Studio and the lazy client (`lib/deck-search-client.ts`). Kept apart from
// StudioShell so its one promise, that a search never rejects, has a test.
import type { DeckHit } from './CommandPaletteBody';

type Client = {
	studioDeckSearch(): { search(q: string): Promise<{ id: string; terms: string[] }[]> };
	matchLine(text: string, terms: readonly string[]): string | null;
};

/**
 * The decks whose content matches `q`, each with the line that matched. Waits for `synced` (this ⌘K open's sync),
 * loads the client, asks it, and draws each line from `textOf`. ANY failure answers no hits: a tab open across a deploy
 * can find the client's chunk gone (a 404), and the palette asks once per keystroke, so a rejection here was an
 * unhandled one per letter typed while ⌘K fell back to titles anyway (the checker on #4154).
 */
export function deckHitsFor(q: string, synced: Promise<unknown>, load: () => Promise<Client>, textOf: (id: string) => string | null): Promise<DeckHit[]> {
	return synced
		.then(load)
		.then(async (m) => {
			const hits = await m.studioDeckSearch().search(q);
			return hits.map((h) => {
				const text = textOf(h.id);
				return { id: h.id, line: text === null ? null : m.matchLine(text, h.terms) };
			});
		})
		.catch(() => []);
}
