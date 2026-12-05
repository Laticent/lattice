/**
 * @laticent/segno-languages/front-matter — WHERE A DECK'S FRONT MATTER ENDS, and nothing else.
 *
 * The block is read by ./grammar.ts's `fence` rule, generated into ./fence.generated.ts: `---`, a line end, anything up
 * to and including the first `\n---`, then an optional line end, on S0 text. The rule is a stop, so the parse ends
 * where the block does and never reads the body. A caller that holds raw text (`\r\n` or a lone `\r`) gets the block the
 * engine finds after S0: `frontMatterFence` folds line ends first and maps each offset back.
 *
 * lib/core/front-matter-fence.mjs is a copy of this file and its parser, as one import-free ES module (CommonJS readers
 * require it, and a required ES module that imports another fails under Playwright's loader). tools/build-segno-grammar.js
 * writes it; test/unit/core/segno-languages-copies.test.js holds it to this source. Zero dependencies, no DOM, no Node.
 * engineering/decisions/2026-10-22-segno-deck-pipeline.md §P5 census.
 */
import * as fenceGrammar from './fence.generated.js';

/** Where the block, its closing `---` and its YAML sit in a text. Offsets index that text. */
export interface FrontMatterFence {
	/** Just past the block: past the closing `---` and its line end when it has one. */
	end: number;
	/** Just past the closing `---`. */
	closeEnd: number;
	/** Where the YAML body starts: just past the opening line. */
	yamlFrom: number;
	/** Where the YAML body ends: at the line end before the closing `---`. */
	yamlTo: number;
}

/**
 * Where the front matter ends, as a regex for the callers that hold one (the boundary parser's `FRONT_MATTER`, the deck
 * model's `frontMatter` option): the engine's fence with a lone `\r` also read as a line end, the literal the boundary
 * parser has always run. On S0 text it reads what the grammar reads. On raw bytes it has one quirk the reader itself
 * does not share: a backtrack can split a `\r\n` in two, so `---\r\n---\r\n` matches as an empty block where the
 * engine, after S0, sees none. `frontMatterFence` and `frontMatterMatch` fold to S0 first, so they never split one.
 */
export const FRONT_MATTER_FENCE = /^---(?:\r\n|\r|\n)[\s\S]*?(?:\r\n|\r|\n)---(?:\r\n|\r|\n)?/;

/** The fence on S0 text (`\n` line ends only), through the grammar; null when the text opens with no block. */
function s0Fence(text: string): FrontMatterFence | null {
	const r = fenceGrammar.parse(text, 'fence');
	if (!r.ok) return null;
	// The tree is always the same two nodes: `fence` (the whole block) at 0, and inside it `yaml` at 4, which runs from
	// after the opening line to just past the closing `---`.
	const { buf } = r.tree;
	const closeEnd = buf[6];
	return { end: buf[2], closeEnd, yamlFrom: 4, yamlTo: Math.max(4, closeEnd - 4) };
}

/**
 * Where the block, its closing `---` and its YAML sit in `text`, or null: the fence alone, no keys read. The block is
 * the one the engine finds after S0: the grammar runs on `text` with every `\r\n` and lone `\r` folded to `\n`, and each
 * offset maps back to `text`. A text with no `\r` (every S0 text) is read as it is.
 */
export function frontMatterFence(text: string): FrontMatterFence | null {
	if (!text.startsWith('---')) return null;
	if (!text.includes('\r')) return s0Fence(text);
	// Fold, keeping where each folded character sits in `text` (`at[k]`, and `at[folded.length]` is its length).
	let folded = '';
	const at: number[] = [];
	for (let i = 0; i < text.length; i++) {
		at.push(i);
		if (text[i] === '\r') {
			folded += '\n';
			if (text[i + 1] === '\n') i++;
		} else folded += text[i];
	}
	at.push(text.length);
	const f = s0Fence(folded);
	return f && { end: at[f.end], closeEnd: at[f.closeEnd], yamlFrom: at[f.yamlFrom], yamlTo: at[f.yamlTo] };
}

/**
 * `source.match(fence)` in the shape the readers that used their own fence held: `[block, yaml]`, or null. `block` is
 * the whole front matter, closing line end included; `yaml` the body between the fences. For a reader that only needs
 * the two strings, so it reads the engine's block and not a fence of its own.
 */
export function frontMatterMatch(source: unknown): [string, string] | null {
	const text = String(source ?? '');
	const f = frontMatterFence(text);
	return f ? [text.slice(0, f.end), text.slice(f.yamlFrom, f.yamlTo)] : null;
}
