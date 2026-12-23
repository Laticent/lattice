import { afterEach, describe, expect, it } from 'vitest';
import { caretWithin, FOCUS_RETURN, focusClaimed, focusLauncher, keepClaimedFocus, raisesTouchKeyboard, resetLastInput, returnFocus, returnTarget, tappedLauncher } from '@/components/ui/focus-return';

const real = window.matchMedia;
const pointer = (fine: boolean) => {
	window.matchMedia = ((q: string) => ({ matches: fine && q.includes('pointer: fine'), media: q })) as unknown as typeof window.matchMedia;
};
const el = (html: string) => {
	const host = document.createElement('div');
	host.innerHTML = html;
	return host.firstElementChild as HTMLElement;
};

describe('raisesTouchKeyboard', () => {
	afterEach(() => {
		window.matchMedia = real;
		resetLastInput();
	});
	it('is false when the last input was a key (a hardware keyboard on a touch device), true again after a tap', () => {
		pointer(false);
		const field = el('<textarea></textarea>');
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		expect(raisesTouchKeyboard(field)).toBe(false);
		document.dispatchEvent(new Event('pointerdown'));
		expect(raisesTouchKeyboard(field)).toBe(true);
	});
	it("prosemirror-view's focus check still uses a 20 ms timer (the e2e editorFocusSettled orders after it)", async () => {
		const { readFileSync } = await import('node:fs');
		const { createRequire } = await import('node:module');
		const { dirname, join } = await import('node:path');
		const dist = dirname(createRequire(import.meta.url).resolve('prosemirror-view'));
		for (const file of [join(dist, 'index.js'), join(dist, 'index.cjs')]) {
			const src = readFileSync(file, 'utf8');
			expect(src, file).toMatch(/handlers\.focus = [\s\S]{0,700}?\}, 20\);/);
		}
	});
	it("prosemirror-view's focus-reset check still looks back 200 ms (the e2e editorFocusSettled waits it out)", async () => {
		const { readFileSync } = await import('node:fs');
		const { createRequire } = await import('node:module');
		const { dirname, join } = await import('node:path');
		const dist = dirname(createRequire(import.meta.url).resolve('prosemirror-view'));
		for (const file of [join(dist, 'index.js'), join(dist, 'index.cjs')]) {
			const src = readFileSync(file, 'utf8');
			expect(src, file).toMatch(/view\.input\.lastFocus > Date\.now\(\) - 200 &&/);
		}
	});
	it('is true for editable text on a coarse pointer', () => {
		pointer(false);
		for (const html of ['<textarea></textarea>', '<input>', '<input type="search">', '<div contenteditable="true"></div>', '<div contenteditable=""><p>x</p></div>'])
			expect(raisesTouchKeyboard(el(html)), html).toBe(true);
		expect(raisesTouchKeyboard(el('<div contenteditable="true"><p>x</p></div>').firstElementChild as HTMLElement), 'inside an editor').toBe(true);
	});
	it('a button in a non-editable bar inside an editor is not text (Compose\'s slide bar)', () => {
		pointer(false);
		const bar = el('<div contenteditable="true"><div contenteditable="false"><button>Add</button></div></div>');
		expect(raisesTouchKeyboard(bar.querySelector('button') as HTMLElement)).toBe(false);
	});
	it('remembers the control a tap landed on, and focuses it only while it is on the page and not text', () => {
		const host = document.createElement('div');
		host.innerHTML = '<button>launch</button><textarea></textarea>';
		document.body.append(host);
		const [button, field] = [host.querySelector('button') as HTMLElement, host.querySelector('textarea') as HTMLElement];
		button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
		expect(tappedLauncher()).toBe(button);
		expect(focusLauncher(button)).toBe(true);
		expect(document.activeElement).toBe(button);
		expect(focusLauncher(field), 'a text field is never the fallback').toBe(false);
		host.remove();
		expect(focusLauncher(button), 'a launcher that left the page is not focused').toBe(false);
	});
	it('a key since the tap clears the launcher: a sheet opened by keyboard has none', () => {
		const button = document.createElement('button');
		document.body.append(button);
		button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
		expect(tappedLauncher()).toBe(button);
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }));
		expect(tappedLauncher()).toBeNull();
		button.remove();
	});
	it('is false for controls, read-only fields, and on a fine pointer', () => {
		pointer(false);
		for (const html of ['<button>x</button>', '<input type="checkbox">', '<input readonly>', '<textarea readonly></textarea>', '<a href="#">x</a>'])
			expect(raisesTouchKeyboard(el(html)), html).toBe(false);
		pointer(true);
		expect(raisesTouchKeyboard(el('<textarea></textarea>'))).toBe(false);
	});
});

// jsdom has Selection and setBaseAndExtent but no `isContentEditable`, so the editor stubs it, as a browser would report it.
describe('caretWithin and returnFocus', () => {
	const editors: HTMLElement[] = [];
	const editor = (html: string) => {
		const ed = document.createElement('div');
		ed.setAttribute('contenteditable', 'true');
		ed.tabIndex = 0;
		Object.defineProperty(ed, 'isContentEditable', { value: true });
		ed.innerHTML = html;
		document.body.append(ed);
		editors.push(ed);
		return ed;
	};
	/** A sheet takes focus and, with it, the page's selection, as the gallery's search field does. */
	const sheetTakesFocus = () => {
		const field = document.createElement('input');
		document.body.append(field);
		field.focus();
		getSelection()!.removeAllRanges();
		return field;
	};
	afterEach(() => {
		for (const ed of editors.splice(0)) ed.remove();
		for (const f of document.querySelectorAll('body > input')) f.remove();
	});

	it('puts the caret back where it was, keeping a backward selection backward', () => {
		const ed = editor('<p>first</p><p>second slide</p>');
		const text = ed.querySelectorAll('p')[1].firstChild!;
		getSelection()!.setBaseAndExtent(text, 6, text, 2);
		const caret = caretWithin(ed);
		sheetTakesFocus();
		returnFocus(ed, caret);
		const sel = getSelection()!;
		expect(document.activeElement).toBe(ed);
		expect([sel.anchorNode, sel.anchorOffset, sel.focusNode, sel.focusOffset]).toEqual([text, 6, text, 2]);
	});

	it('only refocuses when the editor changed while the sheet was open', async () => {
		const ed = editor('<p>first</p><p>second</p>');
		const text = ed.querySelectorAll('p')[1].firstChild!;
		getSelection()!.setBaseAndExtent(text, 3, text, 3);
		const caret = caretWithin(ed);
		sheetTakesFocus();
		ed.append(document.createElement('p')); // an insert while the gallery is open
		returnFocus(ed, caret);
		expect(document.activeElement).toBe(ed);
		expect(getSelection()!.anchorNode).not.toBe(text);
	});

	it('still puts the caret back when only a contenteditable=false widget redrew (a slide cap, the format pill)', () => {
		const ed = editor('<p>first</p><div contenteditable="false"><button>cap</button></div><p>second</p>');
		const text = ed.querySelectorAll('p')[1].firstChild!;
		getSelection()!.setBaseAndExtent(text, 2, text, 2);
		const caret = caretWithin(ed);
		sheetTakesFocus();
		const widget = ed.querySelector('[contenteditable="false"]')!;
		widget.replaceChildren(document.createElement('svg')); // the cap's icon redraws on blur
		returnFocus(ed, caret);
		expect([getSelection()!.anchorNode, getSelection()!.anchorOffset]).toEqual([text, 2]);
	});

	it('does not throw when an element offset outruns its children (#3636 review), and still refocuses', () => {
		const ed = editor('<p>ab<br><br></p>');
		const p = ed.querySelector('p')!;
		getSelection()!.setBaseAndExtent(p, 3, p, 3);
		const caret = caretWithin(ed);
		sheetTakesFocus();
		p.lastChild!.remove(); // textContent unchanged, child count down: offset 3 is out of range
		expect(() => returnFocus(ed, caret)).not.toThrow();
		expect(document.activeElement).toBe(ed);
	});

	it('lets an editor that claims FOCUS_RETURN restore its own selection, and touches nothing else', () => {
		const ed = editor('<p>first</p><p>second</p>');
		const own = ed.querySelectorAll('p')[0].firstChild!;
		const saved = ed.querySelectorAll('p')[1].firstChild!;
		getSelection()!.setBaseAndExtent(saved, 3, saved, 3);
		const caret = caretWithin(ed);
		sheetTakesFocus();
		let claimed = 0;
		ed.addEventListener(FOCUS_RETURN, (e) => {
			claimed++;
			e.preventDefault();
			ed.focus();
			getSelection()!.setBaseAndExtent(own, 1, own, 1); // the editor's own idea of the caret (an insert moved it)
		});
		returnFocus(ed, caret);
		expect(claimed).toBe(1);
		expect([getSelection()!.anchorNode, getSelection()!.anchorOffset]).toEqual([own, 1]);
	});

	it('takes no caret from an input, or when the selection is outside the editor', () => {
		const field = document.createElement('input');
		document.body.append(field);
		expect(caretWithin(field)).toBeNull();
		const ed = editor('<p>inside</p>');
		const outside = document.createElement('p');
		outside.textContent = 'outside';
		document.body.append(outside);
		getSelection()!.setBaseAndExtent(outside.firstChild!, 1, outside.firstChild!, 1);
		expect(caretWithin(ed)).toBeNull();
		outside.remove();
		field.remove();
	});

	it('ends the watch on stop: a change after the close does not count, and stop() is safe to call twice', () => {
		const ed = editor('<p>text</p>');
		const text = ed.querySelector('p')!.firstChild!;
		getSelection()!.setBaseAndExtent(text, 2, text, 2);
		const caret = caretWithin(ed)!;
		expect(caret.stop()).toBe(false);
		ed.append(document.createElement('p'));
		expect(caret.stop()).toBe(false);
	});
});

describe('keepClaimedFocus', () => {
	const setup = () => {
		const box = el('<div><button>item</button></div>');
		const field = el('<textarea></textarea>');
		document.body.append(box, field);
		return { box, item: box.querySelector('button') as HTMLButtonElement, field, done: () => { box.remove(); field.remove(); } };
	};
	/** The close event as Radix dispatches it: cancelable, on the popup, heard there (so `currentTarget` is the popup). */
	const close = (box: HTMLElement, before?: (e: Event) => void) => {
		const e = new Event('focusScope.autoFocusOnUnmount', { cancelable: true });
		box.addEventListener(e.type, (ev) => { before?.(ev); keepClaimedFocus(ev); }, { once: true });
		box.dispatchEvent(e);
		return e;
	};
	afterEach(() => resetLastInput());
	const press = (at: Element) => at.dispatchEvent(new Event('pointerdown', { bubbles: true }));
	it('keeps focus the person moved out of the closing popup (a click in the editor during the exit animation)', () => {
		const { box, field, done } = setup();
		press(field);
		field.focus();
		expect(focusClaimed(box)).toBe(true);
		expect(close(box).defaultPrevented).toBe(true);
		done();
	});
	it('hands back as before when focus is still in the popup (Escape, a chosen item) or on the page', () => {
		const { box, item, done } = setup();
		item.focus();
		expect(close(box).defaultPrevented).toBe(false);
		item.blur();
		expect(document.activeElement).toBe(document.body);
		expect(close(box).defaultPrevented).toBe(false);
		done();
	});
	it('hands back when focus moved with no press outside: an item that opens a dialog (keyboard or a click on the item)', () => {
		const { box, item, field, done } = setup();
		field.focus(); // moved by code: no press at all
		expect(focusClaimed(box)).toBe(false);
		expect(close(box).defaultPrevented).toBe(false);
		press(item); // the click on the item itself, inside the popup
		field.focus();
		expect(close(box).defaultPrevented).toBe(false);
		done();
	});
	it('a press outside on something other than what holds focus is not a claim', () => {
		const { box, field, done } = setup();
		const other = el('<p>elsewhere</p>');
		document.body.append(other);
		press(other);
		field.focus();
		expect(focusClaimed(box)).toBe(false);
		// A press on a wide wrapper around the field (the page's own layout) is no claim either.
		const wrap = el('<div></div>');
		document.body.append(wrap);
		wrap.append(field);
		press(wrap);
		field.focus();
		expect(focusClaimed(box)).toBe(false);
		wrap.remove();
		other.remove();
		done();
	});
	it("leaves a caller's own choice alone", () => {
		const { box, field, done } = setup();
		press(field);
		field.focus();
		let seen = false;
		const e = close(box, (ev) => { seen = true; ev.preventDefault(); });
		expect(seen && e.defaultPrevented).toBe(true);
		done();
	});
});

describe('returnTarget', () => {
	it("gives a menu item's place to the menu's button, through a submenu, and leaves anything else as it is", () => {
		const host = el(`<div>
			<button id="t">Deck</button>
			<div role="menu" aria-labelledby="t"><div role="menuitem" id="sub-t">More</div><div role="menuitem" id="i">Deleted</div></div>
			<div role="menu" aria-labelledby="sub-t"><div role="menuitem" id="deep">Deep</div></div>
			<div role="menu"><div role="menuitem" id="nolabel">x</div></div>
			<input id="f">
		</div>`);
		document.body.append(host);
		const by = (id: string) => document.getElementById(id) as HTMLElement;
		expect(returnTarget(by('i'))).toBe(by('t'));
		expect(returnTarget(by('deep'))).toBe(by('t'));
		expect(returnTarget(by('f'))).toBe(by('f'));
		expect(returnTarget(by('nolabel'))).toBe(by('nolabel'));
		expect(returnTarget(null)).toBe(null);
		host.remove();
	});
});
