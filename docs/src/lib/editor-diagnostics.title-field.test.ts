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
});
