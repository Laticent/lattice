// THE OPENING SHEET: the part of a page's stylesheet its own HTML can use, before any app code runs.
//
// WHICH RULES STAY is decided from the page, never by hand, and errs towards keeping. A rule stays when every class and id
// it names is a word somewhere in the page's HTML, inline scripts included, so a class a head script adds counts too. A
// condition the page cannot answer at build time (an attribute, a state, a width, `:not()`) never drops a rule. Then a
// custom property, `@property` or `@keyframes` stays only when something kept, or the page itself, names it.
//
// ORDER IS THE SHEET'S OWN: rules are only removed, never moved, and every `@layer` keeps its place, empty or not. So this
// sheet followed directly by the whole one resolves every element as the whole one alone does.
//
// Pure (strings in, strings out); split-opening-css.mjs applies it to the built Studio and proves it in a browser.

import * as csstree from 'css-tree';

const GROUPS = new Set(['media', 'supports', 'layer', 'container', 'starting-style', 'scope']);
const NAMES = /--[\w-]+/g;
const nameOf = (at) => csstree.generate(at.prelude).trim();

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'" };
const decode = (text) => text.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, name) => ENTITIES[name]);

/** Every word of `text`, split loosely (`md:flex`) and strictly, so a name a script holds is found however it is quoted. */
const wordsOf = (text) => [...text.split(/[\s"'`<>=]+/), ...text.split(/[^\w-]+/)];

/** Every word of the page that could be a class, an id or a name. A class attribute is read whole (`[&>svg]:size-4`). */
function pageWords(html) {
	const classes = [...html.matchAll(/\sclass="([^"]*)"/g)].flatMap(([, value]) => decode(value).split(/\s+/));
	return new Set([...classes, ...decode(html).split(/[\s"'`]+/), ...wordsOf(html)]);
}

/** Can `selector` match, given the words the page has? */
function canMatch(selector, words) {
	let can = true;
	csstree.walk(selector, function (node) {
		if (node.type === 'PseudoClassSelector') return this.skip; // a state, or a list only some of which must match
		if ((node.type === 'ClassSelector' || node.type === 'IdSelector') && !words.has(csstree.ident.decode(node.name))) can = false;
	});
	return can;
}

/** The opening sheet for `css` on the page `html`. */
export function openingCss(css, html) {
	const words = pageWords(html);
	const ast = csstree.parse(css, { parseValue: false, parseCustomProperty: false, parseAtrulePrelude: false });

	csstree.walk(ast, function (node) {
		if (node.type === 'Atrule' && node.name === 'font-face' && this.atrule && this.atrule !== node) throw new Error(`an @font-face sits inside @${this.atrule.name}: the page's script removes only top-level ones`);
	});

	const keepRules = (list) =>
		list.forEach((node, item) => {
			if (node.type === 'Rule' && node.prelude.type === 'SelectorList') {
				const selectors = node.prelude.children;
				selectors.forEach((s, i) => {
					if (!canMatch(s, words)) selectors.remove(i);
				});
				if (selectors.isEmpty) list.remove(item);
			} else if (node.type === 'Atrule' && node.block && GROUPS.has(node.name)) {
				const print = node.name === 'media' && nameOf(node) === 'print';
				if (!print) keepRules(node.block.children);
				if (print || (node.block.children.isEmpty && node.name !== 'layer')) list.remove(item);
			}
		});
	keepRules(ast.children);

	// The names in use: the page's, then those the kept declarations and conditions read, then those THOSE values read.
	const used = new Set(html.match(NAMES));
	const defined = new Map();
	csstree.walk(ast, function (node) {
		if (node.type === 'Atrule' && (node.name === 'property' || node.name === 'keyframes')) return this.skip;
		if (node.type === 'Atrule' && node.prelude) for (const n of nameOf(node).match(NAMES) ?? []) used.add(n);
		if (node.type !== 'Declaration') return;
		const reads = csstree.generate(node.value).match(NAMES) ?? [];
		if (!node.property.startsWith('--')) for (const n of reads) used.add(n);
		else defined.set(node.property, [...(defined.get(node.property) ?? []), ...reads]);
	});
	const text = () => csstree.generate(ast);
	// An animation is named in a value or, by a script, in the page.
	const keyframes = new Map();
	csstree.walk(ast, (node) => {
		if (node.type === 'Atrule' && node.name === 'keyframes') keyframes.set(node, csstree.generate(node.block).match(NAMES) ?? []);
	});
	const animated = new Set(words);
	csstree.walk(ast, (node) => {
		if (node.type === 'Declaration' && /^(--|animation)|-animation/.test(node.property)) for (const w of wordsOf(csstree.generate(node.value))) animated.add(w);
	});
	for (const [node, reads] of keyframes) if (animated.has(nameOf(node))) for (const n of reads) used.add(n);
	for (const name of used) for (const n of defined.get(name) ?? []) used.add(n); // a Set visits what is added while it runs

	csstree.walk(ast, {
		leave(node, item, list) {
			if (!list) return;
			const unused =
				(node.type === 'Declaration' && node.property.startsWith('--') && !used.has(node.property)) ||
				(node.type === 'Atrule' && node.name === 'property' && !used.has(nameOf(node))) ||
				(node.type === 'Atrule' && node.name === 'keyframes' && !animated.has(nameOf(node))) ||
				(node.type === 'Rule' && node.block.children.isEmpty) ||
				(node.type === 'Atrule' && GROUPS.has(node.name) && node.name !== 'layer' && node.block?.children.isEmpty);
			if (unused) list.remove(item);
		},
	});
	return text();
}

/** The id split-opening-css.mjs gives the page's whole stylesheet, and the promise the app waits on (StudioIsland.tsx). */
export const SHEET_ID = 'studio-sheet';

// Runs above both links, so no answer can come before it listens. `load` and `error` do not bubble, but a capturing listener on
// the document sees them. A sheet that fails leaves the app to start without it, as a failed blocking sheet does.
// The whole sheet's `@font-face` rules go before it is switched on: the opening sheet has every one of them, and Firefox takes
// a repeated face for a new font, fetches it again and redraws the text already on screen.
const LISTEN = `window.__studioSheet=new Promise(function(f){function h(e){var l=e.target,s=l.sheet,i;if(l.id==='${SHEET_ID}'){if(e.type==='load')for(i=s.cssRules.length;i--;)if(s.cssRules[i].type===5)s.deleteRule(i);l.media='all';f()}}document.addEventListener('load',h,true);document.addEventListener('error',h,true)})`;

/**
 * The page with its stylesheet `href` split: `opening` blocks the first paint, and the whole sheet follows it in the same
 * place without blocking (`media="print"` until it is in). With scripts off the whole sheet blocks, as before.
 */
export function splitSheet(html, href, opening) {
	const link = [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/gi)].filter((m) => m[0].includes(`href="${href}"`));
	if (link.length !== 1) throw new Error(`the page has ${link.length} links to ${href}, not one`);
	const [{ index, 0: tag }] = link;
	const split = `<script>${LISTEN}</script><link rel="stylesheet" href="${opening}"><link id="${SHEET_ID}" rel="stylesheet" href="${href}" media="print"><noscript>${tag}</noscript>`;
	return html.slice(0, index) + split + html.slice(index + tag.length);
}
