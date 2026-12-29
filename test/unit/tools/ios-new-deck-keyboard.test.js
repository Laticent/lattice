// The New deck keyboard probe's pure parts (docs/scripts/ios-safari/new-deck-keyboard.mjs, #4742): its verdict, its report
// reader, and the one page it changes on the way through. The probe itself runs on a macOS runner, in the iPhone Simulator.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const load = () => import(path.join(__dirname, '..', '..', '..', 'docs', 'scripts', 'ios-safari', 'new-deck-keyboard.mjs'));

/** Every run as a good Mac reports it, with `change` laid over the one named. */
async function rows(key, turn, change) {
	const { RUNS } = await load();
	return RUNS.map((r) => ({ key: r.key, turn: r.turn, tapped: true, turned: true, keyboard: r.wants, typed: r.wants, newDeck: r.turn === 'upright', ...(r.key === key && r.turn === turn ? change : {}) }));
}

test('the verdict passes when the controls and the Studio runs all hold', async () => {
	const { keyboardVerdict } = await load();
	assert.deepEqual(keyboardVerdict(await rows()), { ok: true });
});

test('each wrong run fails, and says which one and why', async () => {
	const { keyboardVerdict } = await load();
	for (const [key, turn, change, says] of [
		['held', 'upright', { keyboard: false, typed: false }, /^upright, New deck tapped while a deck is opening .*the keyboard did not come up$/],
		['unreadable', 'upright', { typed: false }, /could not be read .*its text did not reach the page$/],
		['held', 'upright', { tapped: false, keyboard: false }, /the tap was not made$/],
		['held', 'sideways', { keyboard: true }, /^sideways, .*the keyboard came up$/],
		['held', 'sideways', { turned: false }, /did not turn$/],
		['held', 'sideways', { newDeck: true }, /offers New deck/],
	]) {
		const v = keyboardVerdict(await rows(key, turn, change));
		assert.equal(v.ok, false);
		assert.match(v.error, says);
	}
});

test('a wrong control says the run cannot judge the Studio, in either direction', async () => {
	const { keyboardVerdict } = await load();
	for (const [key, keyboard] of [['in-tap', false], ['after-tap', true]]) {
		const v = keyboardVerdict(await rows(key, 'upright', { keyboard }));
		assert.equal(v.ok, false);
		assert.match(v.error, /^this run cannot judge New deck, because a control is wrong: upright/);
	}
});

test('a run that is missing fails', async () => {
	const { keyboardVerdict } = await load();
	assert.equal(keyboardVerdict([]).ok, false);
	assert.match(keyboardVerdict((await rows()).filter((r) => r.key !== 'unreadable')).error, /it did not run$/);
});

test('the UI test report is read line by line', async () => {
	const { readReport } = await load();
	assert.deepEqual(readReport('noise\nND turned=true\nND missing=New deck\nND keyboard=false\n'), { turned: 'true', missing: 'New deck', keyboard: 'false' });
});

test('the probe script goes first in the Studio page, and a page without a head is refused', async () => {
	const { withPageScript } = await load();
	assert.equal(withPageScript('<!doctype html><head lang="en"><script src="a.js"></script></head>'), '<!doctype html><head lang="en"><script src="/__nd.js"></script><script src="a.js"></script></head>');
	assert.throws(() => withPageScript('<p>gone</p>'), /no <head>/);
});
