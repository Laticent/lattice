// A deck whose file left the desktop Lattice folder (vault slice 10a): it leaves the list, but its history stays, as a
// deck in the vault Trash keeps its bytes. These pin the store's half: checkpoints, chat and comments survive the
// away, the deck takes its old list entry back when its file returns, and only a week away (or the person's own
// delete) ends the history.
import { afterEach, describe, expect, it } from 'vitest';
import { addComment, listComments } from './slide-comments';
import { AWAY_KEEP_MS, awayDeck, createDeck, deleteDeck, loadChatDraft, loadCheckpoints, loadDeckList, purgeAwayDecks, saveChatDraft, saveCheckpoint, takeAwayDeck } from './studio-store';

afterEach(() => localStorage.clear());

const ids = () => loadDeckList().map((d) => d.id);

function deckWithHistory(title: string) {
	const d = createDeck(title);
	saveCheckpoint(d.id, `# ${title}\n\nv1`, 'first', 1000);
	saveChatDraft(d.id, 'a draft to the model');
	addComment(d.id, 1, 'tighten this');
	return d;
}

const history = (id: string) => ({ checkpoints: loadCheckpoints(id).length, draft: loadChatDraft(id), comments: listComments(id).length });

describe('a deck whose file left the folder', () => {
	it('leaves the list but keeps its checkpoints, chat and comments; back within a week, it takes its old entry', () => {
		const d = deckWithHistory('Away');
		const before = history(d.id);
		expect(before).toEqual({ checkpoints: 1, draft: 'a draft to the model', comments: 1 });
		const t = 1_000_000;
		expect(awayDeck(d.id, t)).toBe(true);
		expect(ids()).not.toContain(d.id);
		expect(history(d.id)).toEqual(before);
		// Ten minutes later the file is back: the shelf asks for its old entry, and the history is still there.
		expect(purgeAwayDecks(t + 10 * 60_000)).toEqual([]);
		expect(takeAwayDeck(d.id)).toMatchObject({ id: d.id, title: 'Away' });
		expect(history(d.id)).toEqual(before);
		expect(takeAwayDeck(d.id)).toBeNull();
	});

	it('a week away ends the history', () => {
		const d = deckWithHistory('Gone');
		awayDeck(d.id, 0);
		expect(purgeAwayDecks(AWAY_KEEP_MS - 1)).toEqual([]);
		expect(purgeAwayDecks(AWAY_KEEP_MS)).toEqual([d.id]);
		expect(history(d.id)).toEqual({ checkpoints: 0, draft: '', comments: 0 });
		expect(takeAwayDeck(d.id)).toBeNull();
	});

	it("the person's own delete ends the history at once", () => {
		const d = deckWithHistory('Deleted');
		deleteDeck(d.id);
		expect(history(d.id)).toEqual({ checkpoints: 0, draft: '', comments: 0 });
	});
});
