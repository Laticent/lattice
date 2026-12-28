// @vitest-environment node
// The rail's labels are remembered by slide text. The map once kept every text it had seen, so typing in a photo slide
// kept a 3 MB slide a key, and each kept slide its whole deck (issue #4687). Counted after a forced collection, never timed.
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import { test } from 'vitest';
import { slideClasses } from './deck-lint';
import { slideMemo } from './slide-memo';

v8.setFlagsFromString('--expose_gc');
const gc = vm.runInNewContext('gc') as () => void;
const live = () => {
	gc();
	gc();
	return process.memoryUsage().heapUsed;
};
const MB = 1024 * 1024;
const CUT = '\n\n---\n\n';
/** A heap string of its own. (`Buffer#toString` would put a large one outside the heap this test counts.) */
const flat = (s: string) => ` ${s}`.slice(1);
/** Version `k` of a deck: a slide being typed in that carries a 2 MB photo, then slides nobody touches again. One more of
 *  those joins in each of the first six versions, so each is first read from a different version of the deck. */
const slides = (k: number) => {
	const still = Array.from({ length: Math.min(k, 6) }, (_, i) => `# Untouched slide ${i} with a title long enough to be a slice\n\n<!-- @meta{layout=quote} -->`);
	return flat([`<!-- @meta{layout=image} -->\n# Typed ${k}\n\n![](data:image/jpeg;base64,${'A'.repeat(2 * MB)})`, ...still].join(CUT)).split(CUT);
};
const title = (s: string) => ({ text: s.slice(s.indexOf('# ') + 2).split('\n')[0] });
/** How many whole decks stay reachable after 30 versions, none of them held by the caller. */
function copiesAfter30(ask: (texts: string[]) => void) {
	for (let k = 0; k < 2; k++) ask(['# a', '# b']);
	const base = live();
	for (let k = 0; k < 30; k++) ask(slides(k));
	return (live() - base) / (2 * MB);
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
