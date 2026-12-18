/**
 * A function-plot formula is math, or it is refused (lib/plugins/function-plot/function-plot.hydrate.js
 * `assertMathOnly`): the hydrate every surface runs holds the formulas to a math-only grammar before the library sees the config. Every formula shape the docs, examples and
 * galleries write must still draw; anything else shows `functionplot error` on the slide and never reaches the library.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { hydrate } = require('../../../lib/plugins/function-plot/function-plot.hydrate.js');

/** Hydrate one placeholder with `cfg`; returns 'drawn' when the library was called, else the error text shown. */
function draw(cfg) {
	let drawn = false;
	let settled = null;
	const el = {
		textContent: '',
		classList: { add() {} },
		style: { setProperty() {}, removeProperty() {} },
		getBoundingClientRect: () => ({ width: 480, height: 320 }),
		getAttribute: () => '',
		querySelector: () => null,
		ownerDocument: null,
	};
	hydrate(el, {
		decodeConfig: () => JSON.stringify(cfg),
		lib: () => {
			drawn = true;
		},
		settle: (_el, state) => {
			settled = state;
		},
		voice: null,
	});
	if (drawn) return 'drawn';
	assert.equal(settled, 'error');
	return el.textContent;
}

test('every formula shape the docs and galleries write still draws', () => {
	for (const fn of ['x^2', 'x', '1 / (1 + exp(-x))', 'exp(-x^2 / 2) / sqrt(2 * PI)', 'log(1 + exp(x))', 'max(0, x)', 'tanh(x)', 'x / (1 + abs(x))', 'sqrt(x)', '1.5e3 * x - .5', 'x >= 0', 'nthRoot(x, 3)', 'log1p(x)', 'expm1(x)', 'x * SQRT1_2', 'log10(x) + atan2(x, 1)']) {
		assert.equal(draw({ data: [{ fn }] }), 'drawn', fn);
	}
	assert.equal(draw({ data: [{ fn: 'a * x', scope: { a: 2 } }] }), 'drawn');
	assert.equal(draw({ data: [{ fn: 'k1 * x + k_2', scope: { k1: 2, k_2: 1 } }] }), 'drawn');
	assert.equal(draw({ data: [{ fnType: 'parametric', x: 'cos(t)', y: 'sin(t)', graphType: 'polyline' }] }), 'drawn');
	assert.equal(draw({ data: [{ fnType: 'polar', r: '2 * sin(4 * theta)', graphType: 'polyline' }] }), 'drawn');
	assert.equal(draw({ data: [{ fn: 'x^2', derivative: { fn: '2 * x', updateOnMouseMove: true } }] }), 'drawn');
});

test('a formula outside the math grammar never reaches the library', () => {
	const refused = {
		'a name outside the math list': { data: [{ fn: 'foo(x)' }] },
		'another name outside the math list': { data: [{ fn: 'toString(x)' }] },
		'the same, in a derivative': { data: [{ fn: 'x', derivative: { fn: 'valueOf' } }] },
		'the same, in a parametric y': { data: [{ fnType: 'parametric', x: 't', y: 'hasOwnProperty(t)' }] },
		'an assignment': { data: [{ fn: 'a = 1' }] },
		'two statements': { data: [{ fn: 'x; x' }] },
		'a member': { data: [{ fn: 'x.y' }] },
		'a bracket': { data: [{ fn: 'x[0]' }] },
		'a quote': { data: [{ fn: "'x'" }] },
		'a scope name outside the variable rules': { data: [{ fn: 'x', scope: { toString: 1 } }] },
		'a scope name that is not a name': { data: [{ fn: 'x', scope: { 'a b': 1 } }] },
		'a scope value that is text': { data: [{ fn: 'a * x', scope: { a: 'two' } }] },
		'a scope value that is an object': { data: [{ fn: 'a * x', scope: { a: { b: 1 } } }] },
	};
	for (const [why, cfg] of Object.entries(refused)) {
		assert.match(draw(cfg), /^functionplot error: /, why);
	}
});
