// The agent contract on a component page's HTML, as check-discovery.mjs reads it (#3522, E2-S06).
// A search-backed agent reads the page's static HTML and nothing else: robots.txt keeps the
// Markdown copies out of search, and no script runs. So the budgets and slot facts the generator
// writes into <name>.docs.md (`agentContractFacts` in tools/build-component-docs.js) must also be
// in the page's text as served. The page is parsed, not pattern-matched, and each fact is looked
// for only where ComponentDocsView puts it: the budgets in `[data-agent-contract=budgets]`, each
// slot's form in its own `[data-slot-row]`, the variant lines in `[data-agent-contract=slots]`.
// So a phrase as short as "a list" cannot pass on the strength of the nav or a description.

import { fromHtml } from 'hast-util-from-html';
import { select } from 'hast-util-select';

const HIDDEN = new Set(['script', 'style', 'template', 'noscript']);

/** A node's visible text, whitespace collapsed: what an HTML-to-text indexer keeps. */
export function nodeText(node) {
	const out = [];
	(function walk(n) {
		if (!n) return;
		if (n.type === 'text') out.push(n.value);
		else if (n.type === 'element' && HIDDEN.has(n.tagName)) return;
		for (const c of n.children ?? []) walk(c);
	})(node);
	return out.join('').replace(/\s+/g, ' ');
}

/** The page's visible text. */
export const pageText = (html) => nodeText(fromHtml(html));

/**
 * A contract line in the inline subset as the page renders it: the same one-pass split as
 * `inlineMd` (docs/src/lib/component-inline.tsx), so a span's inner markup stays literal there
 * and here alike.
 */
export function plain(md) {
	return String(md ?? '')
		.split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
		.map((tok) => (/^`.+`$/s.test(tok) ? tok.slice(1, -1) : /^\*\*.+\*\*$/s.test(tok) ? tok.slice(2, -2) : tok))
		.join('')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * What the component page's HTML is missing of its agent contract: [] when every budget line,
 * every slot's `Write` form and every variant line is in its own section's visible text. `facts`
 * is `agentContractFacts(manifest)`; `null` means the manifest has no contract to show.
 */
export function componentContractProblems(html, facts) {
	if (!facts) return [];
	const tree = fromHtml(html);
	const text = (sel) => nodeText(select(sel, tree));
	const budgets = text('[data-agent-contract="budgets"]');
	const slots = text('[data-agent-contract="slots"]');
	const want = [
		...facts.budgets.map((l) => ['budget', budgets, l]),
		...Object.entries(facts.slotWrite).map(([slot, w]) => [`slot ${slot}`, text(`[data-slot-row="${slot}"]`), w]),
		...facts.slotShapes.map((l) => ['variant slot', slots, l]),
		...facts.variantKinds.map((l) => ['variant', slots, l]),
	];
	return want.filter(([, where, md]) => !where.includes(plain(md))).map(([what, , md]) => `${what} not in the HTML: "${plain(md).slice(0, 60)}…"`);
}
