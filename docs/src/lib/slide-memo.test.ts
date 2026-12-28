// @vitest-environment node
// The rail's labels are remembered by slide text. The map once kept every text it had seen, so typing in a photo slide
// kept a 3 MB slide a key, and each kept slide its whole deck (issue #4687). Counted after a forced collection, never timed.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { slideClasses } from './deck-lint';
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
		const pass = memo.pass();
		for (const s of texts) answers.push(pass.get(s));
		pass.done();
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

test('an untouched slide is read once, and a slide that left is forgotten', () => {
	const read: string[] = [];
	const memo = slideMemo((s) => {
		read.push(s);
		return s === 'hidden';
	});
	const pass = (...texts: string[]) => {
		const p = memo.pass();
		const out = texts.map((t) => p.get(t));
		p.done();
		return out;
	};
	assert.deepEqual(pass('a', 'hidden', 'a'), [false, true, false]);
	assert.deepEqual(pass('a', 'hidden', 'b'), [false, true, false]);
	assert.deepEqual(read, ['a', 'hidden', 'b']);
	pass('b');
	pass('a');
	assert.deepEqual(read, ['a', 'hidden', 'b', 'a']);
});
