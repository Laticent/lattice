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

test('each tap counts once, whichever of its events reach the page', async () => {
	const { tapCounter } = await load();
	const at = (type, clientX, clientY, isTrusted = true) => ({ type, clientX, clientY, isTrusted });
	const switcher = (type) => at(type, 50, 50);
	const newDeck = (type) => at(type, 80, 200);
	for (const [name, events, taps] of [
		['one whole tap', [switcher('pointerdown'), switcher('pointerup'), at('click', 51, 50)], 1],
		['a click alone', [switcher('click')], 1],
		['a pointerdown alone', [switcher('pointerdown')], 1],
		['two whole taps on one place', [switcher('pointerdown'), switcher('pointerup'), switcher('click'), switcher('pointerdown'), switcher('pointerup'), switcher('click')], 2],
		// Run 52522087272 counted one tap for two. Its log cannot say which events were missing, so both ways are here.
		['the switcher sent a pointerup, New deck a click', [switcher('pointerup'), newDeck('click')], 2],
		['the switcher sent a pointerdown, New deck all three', [switcher('pointerdown'), newDeck('pointerdown'), newDeck('pointerup'), newDeck('click')], 2],
		['two clicks alone', [switcher('click'), switcher('click')], 2],
		['a click a script made', [switcher('pointerdown'), switcher('pointerup'), at('click', 0, 0, false)], 1],
	]) {
		const count = tapCounter();
		assert.equal(events.map(count).at(-1), taps, name);
	}
});

test('a finger that went down and never came up is a touch, not a tap to judge', async () => {
	const { heard, mayTapAgain, sawTaps } = await load();
	const at = {};
	heard(at, { taps: 1, ended: false });
	assert.equal(sawTaps(at, 1), false);
	assert.equal(mayTapAgain({ ready: true, turned: true, taps: at.taps }), false);
	heard(at, { taps: 1, ended: true });
	assert.equal(sawTaps(at, 1), true);
	assert.equal(sawTaps(at, 2), false);
});

test('the sideways page is judged as it was at the tap, not after the phone is upright again', async () => {
	const { heard } = await load();
	const at = {};
	for (const state of [{ taps: 0, switcher: true }, { taps: 1, ended: true, switcher: false }, { taps: 1, ended: true, switcher: true }]) heard(at, state);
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

test('a warm-up tap that never lands restarts the Simulator once, then gives up', async () => {
	const { warmUp } = await load();
	const run = async (taps) => {
		const said = [];
		const got = await warmUp(async (name) => (said.push(name), { row: { taps: taps.shift() } }), async () => said.push('restart'));
		return [got, said];
	};
	assert.deepEqual(await run([1]), [true, ['warm-up-1']]);
	assert.deepEqual(await run([0, 1]), [true, ['warm-up-1', 'warm-up-2']], 'a cold Simulator misses its first tap: no restart for that');
	assert.deepEqual(await run([0, 0, 1]), [true, ['warm-up-1', 'warm-up-2', 'restart', 'warm-up-restarted-1']]);
	assert.deepEqual(await run([0, 0, 0, 0]), [false, ['warm-up-1', 'warm-up-2', 'restart', 'warm-up-restarted-1', 'warm-up-restarted-2']]);
});
