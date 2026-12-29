// @vitest-environment node
// The rail's labels are remembered by slide text. The map once kept every text it had seen, so typing in a photo slide
// kept a 3 MB slide a key, and each kept slide its whole deck (issue #4687). Counted after a forced collection, never timed.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { sketches } from '../components/map-rail/wireframe';
import { slideClasses, slideTitleForms } from './deck-lint';
import { flat, heapHeld } from './heap-held.test-helper';
import { slideMemo } from './slide-memo';

/** One photo's text: just under the megabyte where Node starts to hold a string outside the heap this counts. */
const PHOTO = 'A'.repeat(900_000);
const CUT = '\n\n---\n\n';
/** Version `k` of a deck: a slide being typed in that carries a photo, then slides nobody touches again. One more of
 *  those joins in each of the first six versions, so each is first read from a different version of the deck. */
const slides = (k: number) => {
	const still = Array.from({ length: Math.min(k, 6) }, (_, i) => `# Untouched slide ${i} with a title long enough to be a slice\n\n<!-- @meta{layout=quote} -->`);
	return flat([`<!-- @meta{layout=image} -->\n# Typed ${k}\n\n![](data:image/jpeg;base64,${PHOTO})`, ...still].join(CUT)).split(CUT);
};
const title = (s: string) => ({ text: s.slice(s.indexOf('# ') + 2).split('\n')[0] });
/** How many whole decks stay reachable after 30 versions, none of them held by the caller. */
function copiesAfter30(ask: (texts: string[]) => void) {
	for (let k = 0; k < 2; k++) ask(['# a', '# b']);
	const base = heapHeld();
	for (let k = 0; k < 30; k++) ask(slides(k));
	return (heapHeld() - base) / (PHOTO.length / 1e6);
}

test('30 versions of a photo slide leave one deck reachable, not 30', () => {
	const memo = slideMemo(title);
	const answers: { text: string }[] = [];
	const copies = copiesAfter30((texts) => {
		const get = memo(texts);
		for (const s of texts) answers.push(get(s));
	});
	assert.ok(copies < 2, `${copies.toFixed(1)} whole decks still reachable after 30 versions`);
	assert.equal(answers.at(-1)?.text, 'Untouched slide 5 with a title long enough to be a slice');
});

test('nor does the class scan the slide rail and the map share', () => {
	let last: string[] = [];
	const copies = copiesAfter30((texts) => {
		last = slideClasses(texts);
	});
	assert.ok(copies < 2, `${copies.toFixed(1)} whole decks still reachable after 30 versions`);
	assert.deepEqual(last, ['image', ...Array(6).fill('quote')]);
});

// The sketch and the title are read from the slide being typed in, here a small one beside the photo: its title is new with
// each letter, and each kept title was a slice that held the whole deck.
const typedTitle = (k: number) => flat(`# A title long enough to be a slice, letter ${k}\n\nText.${CUT}<!-- @meta{layout=image} -->\n![](data:image/jpeg;base64,${PHOTO})`).split(CUT);
test.each([
	['the sketches the slide map draws', (texts: string[]) => sketches(texts)(texts[0]).title],
	['the titles', (texts: string[]) => slideTitleForms(texts[0]).text],
])('30 letters typed in a title leave one deck reachable: %s', (_, ask) => {
	// Past the six decks the slide-boundary parse keeps by design (lib/core/slide-boundaries.mjs MEMO_MAX).
	for (let k = 100; k < 110; k++) ask(typedTitle(k));
	const base = heapHeld();
	let last = '';
	for (let k = 0; k < 30; k++) last = ask(typedTitle(k));
	const copies = (heapHeld() - base) / (PHOTO.length / 1e6);
	assert.ok(copies < 2, `${copies.toFixed(1)} whole decks still reachable after 30 letters`);
	assert.equal(last, 'A title long enough to be a slice, letter 29');
});

test('an untouched slide is read once, and a slide that left is forgotten', () => {
	const read: string[] = [];
	const memo = slideMemo((s) => {
		read.push(s);
		return s === 'hidden';
	});
	const pass = (...texts: string[]) => texts.map(memo(texts));
	assert.deepEqual(pass('a', 'hidden', 'a'), [false, true, false]);
	assert.deepEqual(pass('a', 'hidden', 'b'), [false, true, false]);
	assert.deepEqual(read, ['a', 'hidden', 'b']);
	pass('b');
	pass('a');
	assert.deepEqual(read, ['a', 'hidden', 'b', 'a']);
});

test('a slide out of view is not read, and is not forgotten while its deck keeps it', () => {
	const read: string[] = [];
	const memo = slideMemo((s) => {
		read.push(s);
		return s;
	});
	const deck = ['a', 'b', 'c'];
	const show = (...texts: string[]) => texts.map(memo(deck));
	show('b');
	assert.deepEqual(read, ['b']);
	show('a', 'b', 'c');
	show('b');
	show('a', 'b', 'c');
	assert.deepEqual(read, ['b', 'a', 'c']);
});
