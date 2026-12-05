/**
 * @laticent/segno-languages/front-matter: the grammar. Where a deck's front matter ends, as one Segno rule.
 *
 *   fence  on S0 text (no `\r`): `---`, a line end, anything up to and including the first `\n---` after it, then an
 *          optional line end, as the engine's `^---\n[\s\S]*?\n---\n?` reads it. `fence` is a STOP: the parse ends
 *          where the block does and never reads the deck's body.
 *
 * tools/build-segno-grammar.js compiles `frontMatterFenceSpec` with Segno's code generator into ./fence.generated.ts,
 * which ./fence.ts drives, and writes lib/core a copy of both, as one import-free ES module:
 * lib/core/front-matter-fence.mjs. The YAML lines inside the block are Lattice's register grammar, not this package's:
 * lib/core/front-matter-grammar.js. Change the grammar here, then run `npm run segno-lib:build`; build:check fails while
 * a generated file or the copy is stale.
 *
 * Pass the Segno API in (`makeFrontMatterFenceGrammar(S)`): the build bundles Segno's TypeScript source. The package
 * depends on nothing, so the API is typed here only as far as this file calls it. Pure data, no fs, no DOM.
 */

/** A grammar expression, opaque here: Segno's combinators build it and its code generator reads it. */
type Expr = unknown;
type Combinator = (...args: unknown[]) => Expr;
/** The part of Segno's grammar API this grammar calls. */
export interface SegnoFenceApi {
	node: Combinator;
	opt: Combinator;
	seq: Combinator;
	until: Combinator;
}
/** The grammar as Segno's code generator takes it. */
export interface FenceGrammarSpec {
	start: string;
	stops: string[];
	rules: Record<string, Expr>;
}

export function makeFrontMatterFenceGrammar(S: SegnoFenceApi): { frontMatterFenceSpec: FenceGrammarSpec } {
	const { node, opt, seq, until } = S;
	// The engine's block, ended where it ends.
	const fence = node('fence', seq('---\n', node('yaml', until('\n---')), opt('\n')));
	return { frontMatterFenceSpec: { start: 'fence', stops: ['fence'], rules: { fence } } };
}
