// Which slide an open menu acts on after co-editors changed the deck, when slides read the same (#4735). The menu keeps its
// slide's id. The two rules are compared on the same random changes: by id, and by number, as before #4625.
import { describe, expect, it } from 'vitest';
import { buildDeckIndex, type DeckIndex, updateDeckIndex } from '@/lib/deck-outline';
import { seeded } from '@/test/seeded';

type Slide = { key: number; text: string };
const deckOf = (slides: Slide[]) => slides.map((s) => s.text).join('\n\n---\n\n');

/** The index the Studio has once it draws the last of `texts`. */
const drawn = (index: DeckIndex, texts: string[]) => updateDeckIndex(index, texts[texts.length - 1]);

/** One random change by a co-editor. */
function change(deck: Slide[], pick: (n: number) => number, fresh: () => Slide): Slide[] {
	const at = pick(deck.length);
	const next = [...deck];
	const kind = pick(8);
	if (kind < 4) next[at] = { ...next[at], text: next[at].text.replace('says', `says ${pick(999)}`) };
	else if (kind === 4) next.splice(at, 0, fresh());
	else if (kind === 5) next.splice(at, 1);
	else if (kind === 6) next.splice(at + 1, 0, { ...fresh(), text: next[at].text });
	else next.splice(pick(next.length), 0, ...next.splice(at, 1));
	return next;
}

/** 6,000 decks where my slide has a twin and two changes come before one draw. Counts by where each rule lands. */
function count(seed: number) {
	const pick = seeded(seed);
	const counts = { wrong: 0, wrongByNumber: 0, onlyById: 0 };
	for (let run = 0; run < 6000; run++) {
		let key = 0;
		const fresh = (): Slide => ({ key: ++key, text: `# Slide ${key}\n\nWhat slide ${key} says, in ${pick(90)} words.` });
		let deck = Array.from({ length: 6 }, fresh);
		const mine = pick(6);
		deck[mine === 5 ? 4 : mine + 1].text = deck[mine].text;
		const my = deck[mine].key;
		let words = deck[mine].text;
		const index = buildDeckIndex(deckOf(deck));
		const texts: string[] = [];
		for (let n = 0; n < 2; n++) {
			deck = change(deck, pick, fresh);
			words = deck.find((s) => s.key === my)?.text ?? words;
			texts.push(deckOf(deck));
		}
		// A slide with my slide's words is as good as mine: when one of two such slides is deleted, nothing says which.
		const wrong = (at: number) => at >= 0 && at < deck.length && deck[at].key !== my && deck[at].text !== words;
		const after = drawn(index, texts);
		const byId = wrong(after.units.findIndex((u) => u.id === index.units[mine].id));
		if (byId) counts.wrong++;
		if (wrong(mine)) counts.wrongByNumber++;
		if (byId && !wrong(mine)) counts.onlyById++;
	}
	return counts;
}

describe('the slide a menu is open on, when another reads the same and two changes come before a draw', () => {
	// Fails today: #4735. The fix turns `it.fails` into `it`.
	it.fails.each([1, 2, 3])('is never wrong where its number would be right (seed %i)', (seed) => {
		const { wrong, wrongByNumber, onlyById } = count(seed);
		expect(wrongByNumber).toBeGreaterThan(500); // the changes do move slides
		expect(wrong).toBeLessThan(wrongByNumber / 10);
		expect(onlyById).toBe(0);
	});
});
