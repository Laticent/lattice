// The New deck keyboard probe's pure parts (docs/scripts/ios-safari/new-deck-keyboard.mjs, #4742): its verdict, its report
// reader, and the one page it changes on the way through. The probe itself runs on a macOS runner, in the iPhone Simulator.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const load = () => import(path.join(__dirname, '..', '..', '..', 'docs', 'scripts', 'ios-safari', 'new-deck-keyboard.mjs'));

/** Every run as a good Mac reports it, with `change` laid over the one named. */
async function rows(key, turn, change) {
	const { RUNS } = await load();
	return RUNS.map((r) => ({ key: r.key, turn: r.turn, ready: true, turned: true, clear: true, tapped: true, focused: r.control, keyboard: r.wants, typed: r.wants, newDeck: r.turn === 'upright', ...(r.key === key && r.turn === turn ? change : {}) }));
}

test('the verdict passes when the controls and the Studio runs all hold', async () => {
	const { keyboardVerdict } = await load();
	assert.deepEqual(keyboardVerdict(await rows()), { ok: true });
});

test('each wrong run gets its own verdict, and says why', async () => {
	const { verdictLine, verdicts } = await load();
	for (const [key, turn, change, says] of [
		['held', 'upright', { keyboard: false, typed: false }, /^VERDICT FAIL \| upright \| New deck tapped while a deck is opening .*the keyboard did not come up$/],
		['unreadable', 'upright', { typed: false }, /^VERDICT FAIL .*could not be read .*its text did not reach the page$/],
		['held', 'upright', { tapped: false, keyboard: false }, /^VERDICT NOT TESTED .*the page never saw it$/],
		['held', 'sideways', { keyboard: true }, /^VERDICT FAIL \| sideways .*the keyboard came up$/],
		['held', 'sideways', { turned: false }, /^VERDICT NOT TESTED .*did not turn$/],
		['held', 'upright', { ready: false, turned: false, tapped: false }, /^VERDICT NOT TESTED .*never got ready for the tap$/],
		['unreadable', 'upright', { clear: false }, /^VERDICT NOT TESTED .*a keyboard was up before the tap$/],
		['held', 'upright', { tries: 2, typed: false }, /^VERDICT FAIL .*\| try 2 \| /],
		['held', 'sideways', { newDeck: true }, /^VERDICT FAIL .*offers New deck/],
	]) {
		const wrong = verdicts(await rows(key, turn, change)).filter((v) => v.verdict !== 'PASS');
		assert.equal(wrong.length, 1);
		assert.match(verdictLine(wrong[0]), says);
	}
});

test('a wrong control, in either direction, leaves every run held that way NOT TESTED and no other', async () => {
	const { keyboardVerdict, verdicts } = await load();
	for (const [key, change] of [['in-tap', { keyboard: false }], ['after-tap', { keyboard: true }], ['after-tap', { focused: false }]]) {
		const got = await rows(key, 'upright', change);
		assert.deepEqual(verdicts(got).map((v) => [v.run.turn, v.verdict]), [...Array(4).fill(['upright', 'NOT TESTED']), ['sideways', 'PASS'], ['sideways', 'PASS']]);
		assert.equal(keyboardVerdict(got).ok, false);
	}
});

test('a run that is missing is NOT TESTED, and the whole is no pass', async () => {
	const { keyboardVerdict } = await load();
	assert.equal(keyboardVerdict([]).ok, false);
	assert.match(keyboardVerdict((await rows()).filter((r) => r.key !== 'unreadable')).error, /NOT TESTED .*it did not run$/);
});

test('only a ready page that never saw a tap gets another one', async () => {
	const { heard, mayTapAgain } = await load();
	const lost = { ready: true, turned: true, taps: 0 };
	assert.equal(mayTapAgain(lost), true);
	for (const change of [{ ready: false }, { turned: false }, { taps: 1 }]) assert.equal(mayTapAgain({ ...lost, ...change }), false);
	// A page that reloads after the tap starts its count again; the runner's stands.
	const at = {};
	for (const taps of [0, 1, 0]) heard(at, { taps });
	assert.equal(mayTapAgain({ ...lost, taps: at.taps }), false);
});

test('each tap counts once, whether it sends a pointerup, a click or both', async () => {
	const { tapCounter } = await load();
	const at = (type, clientX, clientY) => ({ type, clientX, clientY });
	for (const [events, taps] of [
		[[at('pointerup', 50, 50), at('click', 51, 50)], 1],
		// The switcher sent only a pointerup and New deck only a click: two taps.
		[[at('pointerup', 50, 50), at('click', 80, 200)], 2],
		[[at('pointerup', 50, 50), at('click', 50, 50), at('click', 50, 50)], 2],
		[[at('pointerup', 50, 50), at('pointerup', 80, 200)], 2],
	]) {
		const count = tapCounter();
		assert.equal(events.map(count).at(-1), taps);
	}
});

test('the sideways page is judged as it was at the tap, not after the phone is upright again', async () => {
	const { heard } = await load();
	const at = {};
	for (const state of [{ taps: 0, switcher: true }, { taps: 1, switcher: false }, { taps: 1, switcher: true }]) heard(at, state);
	assert.equal(at.tapped.switcher, false);
	assert.equal(at.state.switcher, true);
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
