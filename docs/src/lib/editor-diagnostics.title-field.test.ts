import { describe, expect, it } from 'vitest';
import { titleFieldNode } from './editor-diagnostics.js';

// `title-missing`'s card (lib/authoring/slide-titles.js): a text field prefilled with the guess and a Done button in place
// of a fix button; nothing is written until Done (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.4).
describe('titleFieldNode', () => {
	const finding = { message: 'This slide has no title.', guess: 'Ada Slide' };
	it('prefills the guess, and Done hands back the trimmed title; an empty field does nothing', () => {
		const got: string[] = [];
		const node = titleFieldNode(finding, document, (t: string) => got.push(t));
		document.body.append(node);
		const input = node.querySelector('input') as HTMLInputElement;
		const form = node.querySelector('form') as HTMLFormElement;
		expect(input.value).toBe('Ada Slide');
		expect(node.textContent).toContain('A guess');
		input.value = '  Customer voice ';
		form.dispatchEvent(new Event('submit', { cancelable: true }));
		expect(got).toEqual(['Customer voice']);
		input.value = '   ';
		form.dispatchEvent(new Event('submit', { cancelable: true }));
		expect(got).toEqual(['Customer voice']);
		node.remove();
	});
	it('names a pane field for a pane finding, with no guess note when there is no guess', () => {
		const node = titleFieldNode({ message: 'No title.', guess: null, pane: 1 }, document, () => {});
		expect((node.querySelector('input') as HTMLInputElement).placeholder).toBe('What this pane holds');
		expect(node.textContent).not.toContain('A guess');
	});
	// design/editorial.md §Studio buttons that commit: a field you typed in keeps on leave; Escape puts the old text back.
	describe('keeps what you typed when the card closes', () => {
		const setup = () => {
			const done: string[] = [];
			const kept: string[] = [];
			const node = titleFieldNode(finding, document, (t: string) => done.push(t), (t: string) => kept.push(t));
			document.body.append(node);
			const input = node.querySelector('input') as HTMLInputElement;
			const type = (v: string) => {
				input.value = v;
				input.dispatchEvent(new Event('input'));
			};
			return { node, input, type, done, kept, form: node.querySelector('form') as HTMLFormElement };
		};
		// The removal watch is a MutationObserver: its callback is a microtask queued by `remove()`, so one awaited
		// microtask after the removal is the moment it has run.
		const tick = () => Promise.resolve();
		it('a focus moving out of the card keeps the typed title, once', async () => {
			const { node, type, kept, done } = setup();
			type('  Customer voice ');
			node.dispatchEvent(new FocusEvent('focusout', { relatedTarget: null }));
			node.remove();
			await tick();
			expect(kept).toEqual(['Customer voice']);
			expect(done).toEqual([]);
		});
		it('the card leaving the page with no blur keeps the typed title', async () => {
			const { node, type, kept } = setup();
			type('Customer voice');
			node.remove();
			await tick();
			expect(kept).toEqual(['Customer voice']);
		});
		it('an untouched guess is never written on close', async () => {
			const { node, kept, done } = setup();
			node.dispatchEvent(new FocusEvent('focusout', { relatedTarget: null }));
			node.remove();
			await tick();
			expect(kept).toEqual([]);
			expect(done).toEqual([]);
		});
		it('Escape puts the guess back, and the close then writes nothing', async () => {
			const { node, input, type, kept } = setup();
			type('Wrong words');
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
			expect(input.value).toBe('Ada Slide');
			node.remove();
			await tick();
			expect(kept).toEqual([]);
		});
		it('Done writes once; the close after it writes nothing more', async () => {
			const { node, form, type, kept, done } = setup();
			type('Customer voice');
			form.dispatchEvent(new Event('submit', { cancelable: true }));
			node.dispatchEvent(new FocusEvent('focusout', { relatedTarget: null }));
			node.remove();
			await tick();
			expect(done).toEqual(['Customer voice']);
			expect(kept).toEqual([]);
		});
	});
});
