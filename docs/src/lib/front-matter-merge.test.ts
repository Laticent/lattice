import { describe, expect, it } from 'vitest';
import { frontMatterKeys, mergeFrontMatterBlocks } from './front-matter-merge';

describe('mergeFrontMatterBlocks', () => {
	it('applies the pasted keys in place, adds new ones, and keeps the deck-only ones byte for byte', () => {
		const deck = '---\n# my deck\npalette: indaco\ntitle: "Q3"\nstyle: |\n  section { color: red; }\n---\n\n';
		const pasted = '---\npalette: cuoio\npagination: true\nstyle: |\n  h1 { x: 1; }\n  h2 { y: 2; }\n---\n';
		expect(mergeFrontMatterBlocks(deck, pasted)).toEqual({
			block: '---\n# my deck\npalette: cuoio\ntitle: "Q3"\nstyle: |\n  h1 { x: 1; }\n  h2 { y: 2; }\npagination: true\n---\n\n',
			changed: ['palette', 'pagination', 'style'],
		});
	});

	it('keeps the comment over the next key when it replaces one (the checker on #3234)', () => {
		const out = mergeFrontMatterBlocks('---\npalette: indaco\n# brand note\ncolor: red\n---\n\n', '---\npalette: cuoio\n---\n');
		expect(out.block).toBe('---\npalette: cuoio\n# brand note\ncolor: red\n---\n\n');
	});

	it('reads keys as the engine does (a quoted `"palette":` is not one), and reports only what changed, once', () => {
		const out = mergeFrontMatterBlocks('---\npalette: indaco\npagination: true\n---\n\n', '---\n"palette": cuoio\npagination: true\npalette: cuoio\n---\n');
		expect(out.changed).toEqual(['palette']);
	});

	it('changes nothing and reports nothing when the values are the same', () => {
		const deck = '---\npalette: indaco\n---\n\n';
		expect(mergeFrontMatterBlocks(deck, '---\npalette: indaco\n---')).toEqual({ block: deck, changed: [] });
	});

	it('ends with its own fence line, whatever the paste ended with (`---# One` is not a fence)', () => {
		expect(mergeFrontMatterBlocks('', '---\npalette: cuoio\n---')).toEqual({ block: '---\npalette: cuoio\n---\n\n', changed: ['palette'] });
		expect(mergeFrontMatterBlocks('---\npalette: indaco\n---\n', '')).toEqual({ block: '---\npalette: indaco\n---\n', changed: [] });
	});
});

// The checker's repros on 8ce6f60e (#3234). Each one was measured wrong before this fix.
describe('mergeFrontMatterBlocks: the shapes real decks write', () => {
	it('carries a list written at column 0 whole, and replaces one with a scalar without leaving its items behind', () => {
		expect(mergeFrontMatterBlocks('---\npalette: x\n---\n\n', '---\nclass:\n- lead\n- dark\n---').block).toBe('---\npalette: x\nclass:\n- lead\n- dark\n---\n\n');
		expect(mergeFrontMatterBlocks('---\nclass:\n- a\n---\n\n', '---\nclass:\n- b\n---')).toEqual({ block: '---\nclass:\n- b\n---\n\n', changed: ['class'] });
		expect(mergeFrontMatterBlocks('---\nclass:\n- a\npalette: x\n---\n\n', '---\nclass: lead\n---').block).toBe('---\nclass: lead\npalette: x\n---\n\n');
	});

	it('keeps a nested map whole across a blank line inside it, both ways', () => {
		const lenses = 'lenses:\n  a:\n    x: 1\n\n  b:\n    y: 2';
		expect(mergeFrontMatterBlocks('---\npalette: x\n---\n\n', `---\n${lenses}\n---`).block).toBe(`---\npalette: x\n${lenses}\n---\n\n`);
		expect(mergeFrontMatterBlocks('---\nstyle: |\n  a{}\n\n  b{}\npalette: x\n---\n\n', '---\nstyle: |\n  c{}\n---').block).toBe('---\nstyle: |\n  c{}\npalette: x\n---\n\n');
	});

	it('compares values, not text: a comment or extra spacing is not a change, and the deck keeps its line', () => {
		const deck = '---\npalette: cuoio # mine\n---\n\n';
		expect(mergeFrontMatterBlocks(deck, '---\npalette: cuoio\n---')).toEqual({ block: deck, changed: [] });
		expect(mergeFrontMatterBlocks('---\npalette:  cuoio\n---\n\n', "---\npalette: 'cuoio'\n---").changed).toEqual([]);
	});

	it('applies a repeated pasted key once, by its last value, and is idempotent', () => {
		const first = mergeFrontMatterBlocks('---\npalette: indaco\n---\n\n', '---\npalette: a\npalette: b\n---');
		expect(first).toEqual({ block: '---\npalette: b\n---\n\n', changed: ['palette'] });
		expect(mergeFrontMatterBlocks(first.block, '---\npalette: a\npalette: b\n---').changed).toEqual([]);
	});
});

// The checker on 34f18d3c (#3234). Each was measured wrong on that commit.
describe('mergeFrontMatterBlocks: a block value is compared exactly, and nothing of the deck is lost', () => {
	it('applies a real change inside a block value: `#` there is CSS, and indentation is structure', () => {
		expect(mergeFrontMatterBlocks('---\npalette: cuoio\nstyle: |\n  h1 { color: #111; }\n---\n\n', '---\nstyle: |\n  h1 { color: #f00; }\n---').changed).toEqual(['style']);
		expect(mergeFrontMatterBlocks('---\nheader: |\n  # Acme\n---\n\n', '---\nheader: |\n  # Beta\n---').changed).toEqual(['header']);
		expect(mergeFrontMatterBlocks('---\npptx:\n  a:\n    b: 1\n---\n\n', '---\npptx:\n  a:\n  b: 1\n---').changed).toEqual(['pptx']);
	});

	it("keeps the deck's comment after its last key when that key is replaced", () => {
		expect(mergeFrontMatterBlocks('---\npalette: indaco\n# keep me\n---\n\n', '---\npalette: cuoio\n---').block).toBe('---\npalette: cuoio\n# keep me\n---\n\n');
	});

	it('keeps a key line Lattice does not know as an entry of its own', () => {
		expect(mergeFrontMatterBlocks('---\npalette: indaco\nx.y: 1\n$schema: ./s.json\n---\n\n', '---\npalette: cuoio\n---').block).toBe('---\npalette: cuoio\nx.y: 1\n$schema: ./s.json\n---\n\n');
	});
});

// Round 3 on #3234: the private splitter's last cases, now read by keyGroups (lib/core/front-matter-groups.js).
describe('mergeFrontMatterBlocks: read by the shared keyGroups reader', () => {
	it('keeps a key written with no space after the colon, and applies one', () => {
		expect(mergeFrontMatterBlocks('---\ntitle: a\npalette:cuoio\n---\n\n', '---\ntitle: b\n---').block).toBe('---\ntitle: b\npalette:cuoio\n---\n\n');
		expect(mergeFrontMatterBlocks('---\npalette: indaco\n---\n\n', '---\npalette:cuoio\n---')).toEqual({ block: '---\npalette:cuoio\n---\n\n', changed: ['palette'] });
	});

	// Indented, the form YAML and Marp accept; a continuation at column 0 is a shape Marp rejects (#3234).
	it('replaces a quoted value continued on the next line whole', () => {
		const deck = '---\ntitle: "Q3 review\n  Agenda, part two: costs"\npalette: indaco\n---\n\n';
		expect(mergeFrontMatterBlocks(deck, '---\ntitle: X\n---').block).toBe('---\ntitle: X\npalette: indaco\n---\n\n');
	});

	it('keeps a key that holds a colon of its own', () => {
		const deck = '---\ntitle: >\n  folded\nhttps://example.com: x\npalette: indaco\n---\n\n';
		expect(mergeFrontMatterBlocks(deck, '---\ntitle: y\n---').block).toBe('---\ntitle: y\nhttps://example.com: x\npalette: indaco\n---\n\n');
	});
});

// The checker on 31c16ce9: the key line is matched exactly, not by its name's prefix.
describe('mergeFrontMatterBlocks: the key line is the key line', () => {
	it("keeps a stray line that only starts with a key's name", () => {
		expect(mergeFrontMatterBlocks('---\nthemes are nice\npalette: x\n---\n\n', '---\npalette: y\n---').block).toBe('---\nthemes are nice\npalette: y\n---\n\n');
	});

	it('an apostrophe in a deck value swallows nothing, and a paste applies once', () => {
		const deck = "---\ntitle: 'Tis the season\npalette: x\nmode: light\n---\n\n";
		const first = mergeFrontMatterBlocks(deck, '---\nmode: dark\n---');
		expect(first.block).toBe("---\ntitle: 'Tis the season\npalette: x\nmode: dark\n---\n\n");
		expect(mergeFrontMatterBlocks(first.block, '---\nmode: dark\n---').changed).toEqual([]);
	});
});

describe('frontMatterKeys', () => {
	it('lists each key once, quoted or bare', () => {
		expect(frontMatterKeys('---\n# c\n"palette": a\npalette: b\nstyle: |\n  x: 1\n---\n')).toEqual(['palette', 'style']);
		expect(frontMatterKeys('---\n\n# Slide A\n---\n')).toEqual([]);
	});
});
