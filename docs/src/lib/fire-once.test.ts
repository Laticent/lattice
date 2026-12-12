import { afterEach, describe, expect, it, vi } from 'vitest';
import { guardFireOnce, onceAll, onceDiagnostics } from './fire-once.js';

// The fire-once rule (fire-once.js): a fix button runs once, and shows it is spent after the first press.
// jsdom dispatches the events a press makes in order (mousedown, mouseup, click), which is what the guard reads.

const press = (el: Element, { click = true } = {}) => {
	el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
	el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
	if (click) el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
};
const flush = () => vi.runAllTimers();

/** A button wired as CodeMirror wires its lint actions: the action on mousedown AND click, dropping a repeat inside 100 ms. */
function cmButton(run: () => void): HTMLButtonElement {
	const b = document.createElement('button');
	b.className = 'cm-diagnosticAction';
	let fired = 0;
	const click = (e: Event) => {
		e.preventDefault();
		if (fired > Date.now() - 100) return;
		run();
		fired = Date.now();
	};
	b.onmousedown = click;
	b.onclick = click;
	document.body.append(b);
	return b;
}

describe('guardFireOnce', () => {
	afterEach(() => {
		vi.useRealTimers();
		document.body.innerHTML = '';
	});
	guardFireOnce(document);

	it('lets one press of a CodeMirror lint button through, then disables it and stops the next press', () => {
		vi.useFakeTimers();
		const run = vi.fn();
		const b = cmButton(run);
		press(b);
		flush();
		expect(run).toHaveBeenCalledTimes(1);
		expect(b.disabled).toBe(true);
		expect(b.getAttribute('aria-disabled')).toBe('true');
		// CodeMirror's own guard lets a press 101 ms later through; ours does not.
		vi.advanceTimersByTime(500);
		b.disabled = false;
		press(b);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it('a button that acts on click (ours, a keyboard Enter) runs once, and its click still reaches its handler', () => {
		vi.useFakeTimers();
		const b = document.createElement('button');
		b.className = 'cm-diagnosticAction';
		const run = vi.fn();
		b.onclick = run;
		document.body.append(b);
		b.click();
		b.click();
		flush();
		expect(run).toHaveBeenCalledTimes(1);
		expect(b.disabled).toBe(true);
	});

	it('a press whose click never comes still spends the button', () => {
		vi.useFakeTimers();
		const run = vi.fn();
		const b = cmButton(run);
		press(b, { click: false });
		flush();
		expect(run).toHaveBeenCalledTimes(1);
		expect(b.disabled).toBe(true);
	});

	it('covers an opted-in [data-fire-once] element, leaves other buttons alone, and starts a new element fresh', () => {
		vi.useFakeTimers();
		const opted = document.createElement('button');
		opted.dataset.fireOnce = '';
		const plain = document.createElement('button');
		const a = vi.fn();
		const p = vi.fn();
		opted.onclick = a;
		plain.onclick = p;
		document.body.append(opted, plain);
		opted.click();
		opted.click();
		plain.click();
		plain.click();
		flush();
		expect([a.mock.calls.length, p.mock.calls.length, plain.disabled]).toEqual([1, 2, false]);
		const next = cmButton(vi.fn());
		expect(next.disabled).toBe(false);
	});

	it('ignores a right-click: no click follows it, so it must not spend a button that applies on click', () => {
		vi.useFakeTimers();
		const b = document.createElement('button');
		b.className = 'cm-diagnosticAction';
		const run = vi.fn();
		b.onclick = run;
		document.body.append(b);
		b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 }));
		b.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 2 }));
		flush();
		expect(b.disabled).toBe(false);
		press(b);
		flush();
		expect(run).toHaveBeenCalledTimes(1);
	});

	it('installs once per document', () => {
		const spy = vi.spyOn(document, 'addEventListener');
		guardFireOnce(document);
		expect(spy).not.toHaveBeenCalled();
		spy.mockRestore();
	});
});

describe('onceAll', () => {
	it('gives a list of actions one shot between them, and returns the first apply\'s result', () => {
		const one = vi.fn(() => 'done');
		const two = vi.fn();
		const [a, b] = onceAll([{ name: 'a', apply: one }, { name: 'b', apply: two }]);
		expect(a.apply()).toBe('done');
		expect(a.apply()).toBeUndefined();
		b.apply();
		expect([one.mock.calls.length, two.mock.calls.length, a.name]).toEqual([1, 0, 'a']);
	});
});

describe('onceDiagnostics', () => {
	it('gives every card in a linter\'s result its own one shot, and leaves a card with no actions alone', () => {
		const a = vi.fn();
		const b = vi.fn();
		const out = onceDiagnostics([{ actions: [{ name: 'Quick fix', apply: a }] }, { actions: [{ name: 'Quick fix', apply: b }] }, { message: 'no fix' }]);
		out[0].actions?.[0].apply();
		out[0].actions?.[0].apply();
		out[1].actions?.[0].apply();
		expect([a.mock.calls.length, b.mock.calls.length, 'actions' in out[2]]).toEqual([1, 1, false]);
	});
});
