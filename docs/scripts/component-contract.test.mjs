import { describe, expect, it } from 'vitest';
import { componentContractProblems, pageText, plain } from './component-contract.mjs';

const facts = {
	budgets: ['**Density** aim ~16 words per item; past ~24 it reads as a wall of text.'],
	slotWrite: { heading: 'a `## ` heading', items: 'a list' },
	slotShapes: ['`pullquote`: `heading` is optional.'],
	variantKinds: [],
};
const page = [
	'<nav>a list</nav><main>',
	'<section data-agent-contract="budgets"><p><strong>Density</strong> aim ~16 words per item; past ~24 it reads as a wall of text.</p></section>',
	'<section data-agent-contract="slots"><table>',
	'<tr data-slot-row="heading"><td>heading</td><td>a <code>## </code> heading</td></tr>',
	'<tr data-slot-row="items"><td>items</td><td>a list</td></tr></table>',
	'<ul><li><code>pullquote</code>: <code>heading</code> is optional.</li></ul></section></main>',
].join('');

describe('componentContractProblems', () => {
	it('passes a page whose sections carry every budget, slot form and variant note', () => {
		expect(componentContractProblems(page, facts)).toEqual([]);
	});
	it('fails when the budget line is missing', () => {
		expect(componentContractProblems(page.replace(/<p>.*?<\/p>/, ''), facts)).toEqual([
			'budget not in the HTML: "Density aim ~16 words per item; past ~24 it reads as a wall …"',
		]);
	});
	it('fails when the budget is only in a script or a comment', () => {
		const hidden = page.replace(/<p>(.*?)<\/p>/, '<script>"$1"</script><!-- $1 -->');
		expect(componentContractProblems(hidden, facts)).toHaveLength(1);
	});
	it('fails when a slot row names a selector, even with the phrase elsewhere on the page', () => {
		expect(componentContractProblems(page.replace('<td>a list</td>', '<td><code>ul</code></td>'), facts)).toEqual(['slot items not in the HTML: "a list…"']);
	});
	it('fails when the contract sits outside its section', () => {
		const loose = page.replace('data-agent-contract="budgets"', '');
		expect(componentContractProblems(loose, facts)).toHaveLength(1);
	});
	it('has nothing to check for a component with no contract', () => {
		expect(componentContractProblems('<p></p>', null)).toEqual([]);
	});
	it('reads text, not markup', () => {
		expect(pageText('<p>a<code>b</code> c</p><style>x{}</style>')).toBe('ab c');
	});
	it('reads Markdown the way inlineMd renders it: one pass, inner markup literal', () => {
		expect(plain('**x `y`**')).toBe('x `y`');
		expect(plain('`a` and **b**')).toBe('a and b');
	});
});
