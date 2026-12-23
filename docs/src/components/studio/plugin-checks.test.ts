// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { describe, expect, it } from 'vitest';
import { checkedBlocks, uncheckedTitles } from './plugin-checks';

// The extraction half is pure, so it is tested headless; the check half needs each plugin's library, drawn in the
// preview's frame (plugin-checks-run.test.ts).
describe('checkedBlocks: finding the fences a plugin checks', () => {
	const T = '`'.repeat(3);

	it('addresses diagrams by the same 1-based REAL slide number everything else uses', () => {
		const deck = `---\npalette: cuoio\n---\n\n# Title\n\n---\n\n## Flow\n\n${T}mermaid\nflowchart TD\n  A --> B\n${T}\n`;
		const found = checkedBlocks(deck);
		expect(found).toHaveLength(1);
		expect(found[0].plugin).toBe('mermaid'); // the plugin whose fence it is, from the registry
		expect(found[0].slide).toBe(2); // front matter excluded — not slide 3
		expect(found[0].code).toBe('flowchart TD\n  A --> B');
	});

	it('finds several diagrams across several slides', () => {
		const deck = `# One\n\n${T}mermaid\ngraph TD\n  A\n${T}\n\n---\n\n# Two\n\n${T}mermaid\nsequenceDiagram\n  A->>B: hi\n${T}\n`;
		expect(checkedBlocks(deck).map((d) => d.slide)).toEqual([1, 2]);
	});

	it('closes a diagram only on a bare run of the same marker, at least as long, indented at most three spaces', () => {
		const body = 'graph TD\n  A';
		const code = (closer: string, open = '````') => checkedBlocks(`# One\n\n${open}mermaid\n${body}\n${closer}\nafter\n${open}\n`)[0]?.code;
		expect(code('`````')).toBe(body); // longer closes
		expect(code('   ````')).toBe(body); // three spaces of indent close
		expect(code('```')).toBe(`${body}\n\`\`\`\nafter`); // shorter does not
		expect(code('~~~~')).toBe(`${body}\n~~~~\nafter`); // the other marker does not
		expect(code('    ````')).toBe(`${body}\n    \`\`\`\`\nafter`); // four spaces of indent do not
		expect(code('```` x')).toBe(`${body}\n\`\`\`\` x\nafter`); // a word after it does not
	});

	it('ignores a NON-mermaid fence', () => {
		expect(checkedBlocks(`# One\n\n${T}chart\nbar\n10\n${T}\n`)).toHaveLength(0);
	});

	it('reads a tilde-fenced diagram too', () => {
		const found = checkedBlocks('# One\n\n~~~mermaid\ngraph TD\n  A\n~~~\n');
		expect(found).toHaveLength(1);
		expect(found[0].code).toBe('graph TD\n  A');
	});

	it("does not treat a diagram's own --- front matter as a slide boundary", () => {
		// The fence-aware splitter is what keeps this diagram on slide 1 rather than
		// desyncing every slide number after it.
		const deck = `# One\n\n${T}mermaid\n---\ntitle: Flow\n---\nflowchart TD\n  A --> B\n${T}\n\n---\n\n# Two\n`;
		const found = checkedBlocks(deck);
		expect(found).toHaveLength(1);
		expect(found[0].slide).toBe(1);
		expect(found[0].code).toContain('title: Flow');
	});

	it('skips an empty fence and a deck with no diagrams', () => {
		expect(checkedBlocks(`# One\n\n${T}mermaid\n${T}\n`)).toHaveLength(0);
		expect(checkedBlocks('# Just prose')).toHaveLength(0);
	});
});

describe('uncheckedTitles: the plugins whose fences went unchecked', () => {
	const T = '`'.repeat(3);
	const blocks = checkedBlocks(`# One\n\n${T}mermaid\ngraph TD\n  A\n${T}\n`);
	it("names a plugin with fences and no answer, by its manifest's title", () => {
		expect(uncheckedTitles(blocks, [])).toEqual(['Mermaid diagrams']);
	});
	it('names none when the plugin answered (clean or not), or when the deck has no fence of its', () => {
		expect(uncheckedTitles(blocks, [{ plugin: 'mermaid', title: 'Mermaid diagrams', diagnostics: [] }])).toEqual([]);
		expect(uncheckedTitles([], [])).toEqual([]);
	});
});
