/**
 * lib/core/slide-boundaries.mjs
 *
 * THE ONE derivation of a deck's slide boundaries — "which lines are top-level
 * `hr`, and so where does a slide begin?" — answered by the engine's own parser
 * rather than by anything that imitates it.
 *
 * WHY THIS EXISTS. The engine splits slides on every top-level markdown-it `hr`
 * token (`lib/engine/slides.js splitOnHr`). Every caller-side splitter in the
 * tree derived that set independently, from a regex over `---`, and each one
 * derived it DIFFERENTLY. Measured against the real parser (`***`, `___`,
 * `- - -`, `--- ` with a trailing space, `----`, and a `---` indented one to
 * three spaces are all `hr` to the engine, while `Interlude` over `---` is a
 * setext HEADING and no boundary at all):
 *
 *   deck                        engine   /^---$/m   /\r?\n-{3,}\r?\n/
 *   `# One` `***` `# Two`         2         1              1
 *   `# One` `--- ` `# Two`        2         1              1
 *   `# One` `  ---` `# Two`       2         1              1
 *
 * The consequences were not cosmetic. The preview painted a different slide
 * than the rail selected (#1265); the editor and the preview disagreed by one
 * (§7b of the preview-render-cost note); and the chat edit path DESTROYED a
 * slide the author never mentioned and reported success over it — `slideCount`
 * read 1 where the engine renders 2, so `replace slide 1` overwrote the whole
 * deck. Six separator forms reproduced that, not the two originally reported.
 *
 * WHY IT CALLS THE PARSER, WHICH IS THE SECOND ANSWER TO THIS QUESTION. The
 * first cut of this module was a hand-written line scanner that reproduced
 * markdown-it's `hr` rule without parsing, on the theory that the caller needs
 * an answer on every keystroke and a parse is too expensive. The adversarial
 * trio took it apart, and the record is worth keeping because the failure was
 * structural rather than sloppy:
 *
 *   - It shipped SIX confirmed wrong answers while reporting `certain: true` —
 *     an empty list item that cannot interrupt a paragraph, an ordered list not
 *     starting at 1, a table whose delimiter row miscounts its columns, an
 *     empty `[]:` reference label, a tab straight after a list marker, and a
 *     leading-separator chunk-model desync. One of them destroyed a slide under
 *     `{ok: true}` — the exact defect this module was written to end.
 *   - Its differential test could not have found them. The fuzz's atom list was
 *     the author's intuition about deck shapes, not CommonMark's rule surface;
 *     adding three strings turned "720,000 decks, zero disagreements" into a
 *     defect every ~220 decks.
 *   - The measurement that justified the design was of the wrong thing — a bare
 *     `/^-{3,}$/` loop rather than the scanner — and was 6x optimistic.
 *
 * Re-measured honestly, `md.block.parse` costs **+0.016ms on the median
 * committed deck and +0.54ms on the largest deck in the tree**, against a
 * typing budget of roughly 8ms. That is the whole price, and it buys exactness
 * BY CONSTRUCTION: this cannot disagree with the engine about a boundary,
 * because it is asking the engine's own parser. There is no rule to keep in
 * sync, no `certain` flag to get wrong, and no class of shapes left for a
 * future fuzz to discover. See
 * engineering/decisions/2026-08-05-slide-boundary-reconciliation.md.
 *
 * BLOCK PARSE, NOT FULL PARSE. `md.block.parse` yields the identical top-level
 * `hr` set (asserted in the test) at about half the cost, because slide
 * boundaries are a block-level property and inline parsing cannot move one.
 *
 * NOW THE DECK MODEL, NOT markdown-it (Segno deck pipeline P2). The parse behind
 * this module is `@laticent/segno-languages/markdown`'s block pass, through
 * lib/core/deck-model.mjs, which configures it as the engine configures
 * markdown-it. The guarantee above is kept by a different construction: the
 * block pass is markdown-it's own block rules, ported rule for rule, and
 * test/unit/core/deck-model.test.js holds it to markdown-it TOKEN FOR TOKEN on
 * every committed deck and on a fuzz drawn from CommonMark's rule surface, not
 * from the deck shapes an author thought of, which is the failure the first
 * scanner's record above names. It costs about a third of `md.block.parse`
 * (engineering/decisions/2026-10-22-segno-deck-pipeline.md §P2 landed).
 */

import { boundaryRulesGeneration, normalizeSource } from './boundary-parser.mjs';
import { bodyModel } from './deck-model.mjs';
import { frontMatterFence } from './front-matter-fence.mjs';

/**
 * The engine's door normalization, re-exported from the parser module so there
 * is one spelling of it rather than a copy that agrees today.
 *
 * U+2028 / U+2029 are DELIBERATELY NOT line terminators, because they are not
 * line terminators to markdown-it either. JavaScript's `^`/`$` under the `m`
 * flag disagree — they break on U+2028 — which is how `source.split(/^---$/m)`
 * came to see a slide boundary in `the plan<U+2028>---<U+2028>v2 draft` where
 * the engine renders one continuous line. Nothing normalizes those two
 * characters at the ingest doors (`docs/src/lib/normalize-source-text.ts` folds
 * CRLF and BOM only), so a pasted or imported deck carries them through;
 * deriving from the parser rather than from a multiline regex is what makes
 * them harmless.
 *
 * @param {string} text
 * @returns {string}
 */
export function normalizeSourceText(text) {
	return normalizeSource(typeof text === 'string' ? text : '');
}

/**
 * Leading YAML front matter, or '' — the region no slide splitter may look inside. The block is the
 * front-matter fence's (lib/core/front-matter-fence.mjs), so the splitter ends it where the engine
 * does: a closing `---   ` ends at `---` and its blanks start the body, as they always did for
 * the engine (they read as a blank line either way).
 *
 * @param {string} src
 * @returns {string}
 */
export function frontMatterBlockOf(src) {
	const text = String(src ?? '');
	const f = frontMatterFence(text);
	return f ? text.slice(0, f.end) : '';
}

/**
 * A SMALL LRU MEMO on the parse, because the editor asks this question several
 * times per keystroke.
 *
 * `lint.ts` alone reaches a boundary derivation from `splitSlides`, from
 * `slideRanges` (via both `slideIndexAt` and `slideStartOffset`) and from the
 * rail's memo, and `StudioShell` runs another. Without this, one keystroke pays
 * for several parses of the same string; with it, one.
 *
 * WHY IT IS NO LONGER SINGLE-ENTRY — and READ THE SECOND PARAGRAPH, because the
 * first justification written here was WRONG and an independent check refuted it.
 *
 * One keystroke asks about several NEARLY-identical strings, distinct for reasons
 * that are each deliberate: the editor asks about `source`, while the preview asks
 * about `editorSample`, which `StudioShell` REBUILDS from trimmed chunks
 * (`StudioShell.tsx` — `previewFm + viewSlides.join(SLIDE_SEP)`), so the two differ
 * by whitespace and can never share an entry.
 *
 * THE CLAIM THIS COMMENT USED TO MAKE: that a single entry therefore thrashed on
 * TYPING. False, and false for a reason worth keeping — it assumed the editor and
 * the preview ask about the SAME string, which the paragraph directly above says
 * they never do.
 *
 * MEASURED ON THE CODE THAT SHIPS, by wrapping `boundaryParser.block.parse` and
 * replaying the real caller order on the perf spec's 40-slide gallery deck, varying
 * ONLY `MEMO_MAX` so nothing else is credited to it:
 *
 *     MEMO_MAX = 1   typing 2 parses   navigation 2
 *     MEMO_MAX = 6   typing 2 parses   navigation 0
 *
 * So on TYPING this buys nothing, and on NAVIGATION — where the deck string does not
 * change at all — it removes both parses. Navigation is the interaction a memo can
 * help by construction and typing is the one it cannot: the same asymmetry the
 * whole-deck render memo has in `docs/src/playground/single-slide-render.ts`, and the same
 * one #1273 turned on.
 *
 * TWO EARLIER NUMBERS HERE WERE WRONG, and both erred the same way — by crediting
 * this cache with savings that belong to its neighbors. "Three parses either way"
 * was measured on the intermediate tree, before the divider derivation stopped
 * parsing a code-blanked copy; "5 → 0 on navigation" is the single-entry cost on the
 * BASE tree, where neither the derivation memo nor the raw-chunk fix exists. Quoting
 * it here stacks three changes' wins onto one — the exact error Amendment 7 says it
 * corrected, committed inside the correction. Numbers above are `MEMO_MAX`-only.
 *
 * BOUNDED, which was the single entry's real virtue and is kept: an LRU of
 * MEMO_MAX, evicting oldest-first, so an unbounded map keyed on every
 * intermediate document state is still not what this is. Same boundedness
 * property as the whole-deck render memo in `docs/src/playground/single-slide-render.ts`.
 *
 * KEYED ON THE STRING, NOT A HASH, and that is a correctness choice rather than
 * an oversight. Hashing would shrink an entry from ~40KB to a few hundred bytes,
 * but a collision here does not degrade a cache — it returns another deck's
 * slide boundaries, which is a wrong slide and a wrong page number. The whole
 * point of deriving boundaries from the engine's own parser (#1433) is that the
 * answer cannot be wrong; a probabilistic key would hand that back. MEMO_MAX
 * bounds the memory instead: up to MEMO_MAX whole deck sources are retained
 * (~40KB each on a 40-slide deck, ~117KB on the 117-slide gallery), against one
 * before. That ceiling is the price of the navigation win above. Each entry also
 * holds the deck MODEL of its source (Segno P3: the directive islands read the same
 * parse), measured at about 77 KB on the gallery and 670 KB on a 600 KB deck, so six
 * entries of the largest deck a person writes hold about 4 MB.
 *
 * WHY SIX. The typing working set is TWO distinct strings: the editor's body and
 * the preview's `editorSample` body, which `StudioShell` rebuilds from trimmed
 * chunks so it is never byte-equal. It was THREE — the divider derivation used to
 * parse a code-blanked copy of the body as well — until that derivation was fixed
 * to chunk the raw body and blank per chunk, which removed the third parse
 * entirely. (An earlier version of this note still said three, and its own
 * parenthesis named the caller this branch had already deleted. Recorded because
 * a sizing rationale that outlives its measurement is exactly the "reasoned rather
 * than measured" failure this file keeps catching.)
 *
 * The largest configuration I could ENUMERATE — not measure — across every
 * `<DeckPreview>` call site is five: Present with a reader lens open beside a live
 * editor preview. Six is that plus one. Overflow degrades gracefully (extra parses,
 * never a wrong answer), so the constant is a comfort margin over an enumeration,
 * not a threshold. Both the floor and the eviction ORDER are pinned in
 * `test/unit/core/slide-boundaries.test.js` — a bare size constant with no test is
 * how this drifts back to thrashing silently.
 */
const MEMO_MAX = 6;
/**
 * Insertion-ordered LRU: each entry keeps the deck MODEL beside the answer derived from it, so a reader that
 * needs more than the boundaries (the directive islands, lib/core/directive-island.mjs) reads the same parse.
 * @type {Map<string, {out: {lines: number[], leadingEmpty: boolean}, model: object}>}
 */
const memo = new Map();
let memoGeneration = 0;
/** Memo MISSES — i.e. real block parses (the deck model's). Read by the counting test below. */
let parses = 0;

/**
 * Where slide boundaries fall in `body` — `{ lines }`, 0-based indices into
 * `normalizeSourceText(body).split('\n')`, which is the SAME line numbering
 * markdown-it's `token.map[0]` uses.
 *
 * `body` is the deck BODY: front matter already stripped. That is not a
 * convenience, it is a correctness requirement — front matter's own closing
 * `---` is a thematic break to any parser that sees it, and its opening `---`
 * turns the first key into a setext heading. Every caller strips it first
 * (`frontMatterBlockOf` above); the engine strips it before parsing too.
 *
 * NO `certain` FLAG, and its absence is the point. The scanner this replaced
 * carried one because a hand-written rule set can meet a shape it cannot
 * settle; a parse cannot. An unclosed fence, a half-typed HTML block, a deck
 * caught mid-keystroke — each parses here exactly as the engine parses it, so
 * the boundaries are right rather than merely admitted-to-be-doubtful. The two
 * callers that used to fail closed on that flag (`positionIsTrustworthy` and
 * `applyEditChecked`) no longer need to.
 *
 * @param {string} body
 * @returns {{lines: number[], leadingEmpty: boolean}}
 */
export function slideBoundaries(body) {
	return memoEntry(body).out;
}

/**
 * The deck model of `body` (lib/core/deck-model.mjs `bodyModel`), from the SAME memo `slideBoundaries` reads, so a
 * caller that wants the boundaries and the directive ranges of one body pays for one parse. Its line numbers index
 * `normalizeSourceText(body).split('\n')`, as `slideBoundaries`' do.
 *
 * @param {string} body
 */
export function slideBoundaryModel(body) {
	return memoEntry(body).model;
}

function syncGeneration() {
	// The host switched a plugin's block rules (`setBoundaryPluginsOff`): what was parsed under the
	// old rules is not this parser's answer any more.
	if (memoGeneration !== boundaryRulesGeneration()) {
		memo.clear();
		memoGeneration = boundaryRulesGeneration();
	}
}

function memoEntry(body) {
	syncGeneration();
	const text = normalizeSourceText(String(body ?? ''));
	const hit = memo.get(text);
	if (hit) {
		memo.delete(text); // re-insert so recency is the eviction order
		memo.set(text, hit);
		return hit;
	}
	parses += 1;
	const model = derivedModel(text);
	const entry = { out: boundariesOf(model), model };
	memo.set(text, entry);
	if (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value);
	return entry;
}

/**
 * A memo miss can read `text` FROM THE NEAREST MODEL THE MEMO HOLDS instead of from nothing, when a host installs a
 * deriver (`deriveFromNearest`, lib/core/deck-model.mjs; engineering/decisions/2026-10-22-segno-deck-pipeline.md §The Studio's
 * readers derive, not parse). A keystroke makes every reader miss, and each new string is one slide away from what the
 * same reader asked a keystroke earlier, so an incremental update from that model is exact and cheap.
 *
 * INJECTED, NOT IMPORTED, for the bytes: the deriver is `updateDeckModel` plus `diffSpan`, about 1.1 KB gzipped, and
 * the Studio's lint core is a bundle with a ceiling (docs/route-budget.json `lintCoreGz`). The editors install it
 * (docs/src/lib/deck-outline/deck-outline.ts), and so do the bench and the tests; the lint core's own copy of this
 * module does not, by the owner's decision (engineering/decisions/2026-10-22-segno-deck-pipeline.md §The editors
 * install the deriver).
 * @type {((entries: Map<string, {model: object}>, text: string) => object | null) | null}
 */
let deriver = null;

/** Install the memo's deriver (or `null` to parse every miss from nothing). See `derivedModel`. */
export function setBoundaryDeriver(fn) {
	deriver = typeof fn === 'function' ? fn : null;
}

function derivedModel(text) {
	return (deriver && memo.size ? deriver(memo, text) : null) || bodyModel(text);
}

/**
 * The parse behind `slideBoundaries`, WITHOUT the memo — for a caller that parses many
 * small regions of one deck rather than whole decks.
 *
 * The incremental slide index (`docs/src/lib/deck-outline/deck-outline.ts`) re-parses only the
 * region an edit touched. Sending those region strings through the memo above would evict
 * the whole-deck entries every preview call site relies on, the same thrash a per-slide
 * caller once caused through `chunkBoundaryLines` (measured in
 * `engineering/decisions/2026-10-15-fuoco-focus-sync.md` §4). One parse function, two doors.
 *
 * `text` must already be normalized (`normalizeSourceText`): the line numbers returned
 * index `text.split('\n')`.
 *
 * @param {string} text
 * @returns {{lines: number[], leadingEmpty: boolean}}
 */
export function parseSlideBoundaries(text) {
	return boundariesOf(bodyModel(text));
}

function boundariesOf(model) {
	// `splitOnHr` drops its first group when that group holds NO TOKENS — which is not the
	// same as "no source text", and the difference is load-bearing. A link reference
	// definition is real source that produces zero tokens, so `[a]: /url` over a separator
	// renders ONE section from two chunks of text. The model reads it off the token tape
	// (`leadingEmpty`), which is exact; a `chunk.trim() === ''` test on the text is not, and
	// got this case wrong.
	return { lines: Array.from(model.boundaries), leadingEmpty: model.leadingEmpty };
}

/**
 * How many times the parse has actually RUN (memo misses), and a reset.
 *
 * Exported so the cost this memo exists to remove is COUNTABLE rather than only
 * timeable. A whole-deck parse per keystroke is an amount of WORK; counting it is
 * deterministic and machine-independent where a wall-clock assertion on the same
 * fact would be the flaky gate `test/benchmark/preview-budget.json` argues against.
 * Nothing in the shipped app reads these — they exist for
 * `test/unit/core/slide-boundaries.test.js`.
 */
export function boundaryParseCount() {
	return parses;
}
/** Reset the counter AND drop the memo, so a test can measure a cold keystroke. */
export function resetBoundaryMemo() {
	memo.clear();
	parses = 0;
	lastChunks.entry = null;
	lastChunks.chunks = null;
	chunkCuts = 0;
}

/**
 * `body` cut into per-slide chunks — `{ chunks }`.
 *
 * The chunk model is `splitOnHr`'s: the separator line belongs to neither
 * neighbor, and an empty MIDDLE or trailing chunk is a real (empty) rendered
 * slide, so it is kept.
 *
 * A LEADING EMPTY CHUNK IS DROPPED, exactly as `splitOnHr` drops its leading
 * empty group — so chunk `i` is section `i` and every downstream index means
 * what the render means by it. `dropLeadingEmpty` is exported beside this for
 * the ONE other place that has to know the rule: a caller walking LINES rather
 * than chunks. The first cut had the drop here and not there, the two index
 * spaces in the same file went off by one, and an `applyEditChecked` replace on
 * a deck whose body opens with a separator INSERTED instead of replacing —
 * duplicating slide one and rendering three sections where the deck had two, a
 * regression against `main` found by the red team. One rule, exported once, is
 * what stops that recurring.
 *
 * @param {string} body
 * @returns {{chunks: string[]}}
 */
export function splitSlideChunks(body) {
	const entry = memoEntry(body);
	// The last answer, kept beside the memo entry it was cut from: the Studio cuts the same deck into chunks dozens of
	// times per edit (the linter's rules, the editor, the outline: 35 calls for one edit, measured in Firefox), and each
	// cut splits and re-joins the whole text. On a deck holding phone photos (16 MB of data URI) that was about 150 ms a
	// call on Firefox, 5 s per lint pass (docs/e2e/export-photo-size.spec.ts). ONE entry, so it never holds a second
	// copy of more than one deck; a fresh array each call, so no caller can change what the next one gets.
	if (lastChunks.entry !== entry) {
		const text = normalizeSourceText(String(body ?? ''));
		const lines = text.split('\n');
		const chunks = [];
		let start = 0;
		for (const at of entry.out.lines) {
			chunks.push(lines.slice(start, at).join('\n'));
			start = at + 1;
		}
		chunks.push(lines.slice(start).join('\n'));
		lastChunks.entry = entry;
		lastChunks.chunks = dropLeadingEmpty(chunks, entry.out.leadingEmpty);
		chunkCuts += 1;
	}
	return { chunks: lastChunks.chunks.slice() };
}

/** `splitSlideChunks`' one remembered answer: the memo entry it was cut from, and the chunks. */
const lastChunks = { entry: null, chunks: null };
/** Real cuts (`splitSlideChunks` misses), for the counting test; nothing in the app reads it. */
let chunkCuts = 0;
/** How many times `splitSlideChunks` actually cut a text. */
export function chunkCutCount() {
	return chunkCuts;
}

/**
 * `splitOnHr`'s leading-group rule, as a function, because two different index
 * spaces need to apply it and a copy is how they drift apart.
 *
 * The engine (`lib/engine/slides.js`) drops its first group when that group
 * holds no tokens — a body that opens with a separator renders N sections from
 * N+1 chunks, and a caller that keeps the chunk numbers every later slide one
 * too high. `leadingEmpty` comes from `slideBoundaries`, which reads it off the
 * token stream; pass it rather than re-deriving it from the text, because
 * "produces no tokens" and "is blank" are different questions and a link
 * reference definition answers them differently.
 *
 * @param {string[]} chunks
 * @param {boolean} leadingEmpty
 * @returns {string[]}
 */
export function dropLeadingEmpty(chunks, leadingEmpty) {
	return chunks.length > 1 && leadingEmpty ? chunks.slice(1) : chunks;
}

/**
 * THE DECK'S FRONT MATTER, the one definition every splitter shares (spine slice 3,
 * engineering/decisions/2026-11-28-slide-spine-on-segno.md §9): the engine's own fence
 * (`frontMatterFence`, lib/core/front-matter-fence.mjs), after S0 drops a leading BOM, as the engine
 * does before it looks. `end` is where the body starts in the caller's text (past the closing `---`
 * and its line end, when it has one); `yaml` is the text between the fences. Null when the deck has
 * none. Fourteen modules kept their own pattern for this and disagreed at the edges (a BOM, `---   `).
 *
 * @param {string} source
 * @returns {{ end: number, yaml: string } | null}
 */
export function deckFrontMatter(source) {
	const text = String(source ?? '');
	const bom = text.charCodeAt(0) === 0xfeff ? 1 : 0;
	const f = frontMatterFence(bom ? text.slice(1) : text);
	return f ? { end: bom + f.end, yaml: text.slice(bom + f.yamlFrom, bom + f.yamlTo) } : null;
}

/** How many leading chunks of `splitTopLevel` are front matter: 2 (`''` and the YAML) or 0. */
export function fmChunks(source) {
	return deckFrontMatter(source) ? 2 : 0;
}

/** `source` with its front matter removed: the body, from `deckFrontMatter(source).end`. */
export function deckBody(source) {
	const text = String(source ?? '');
	const fm = deckFrontMatter(text);
	return fm ? text.slice(fm.end) : text;
}

/**
 * THE WRITTEN SLIDES of a full deck source, in the chunk model the authoring cores index into: an empty
 * chunk and the YAML when the deck has front matter, then one chunk per written slide (the engine's
 * boundaries, `splitSlideChunks`). `fmChunks(source)` counts past the first two, so a finding's slide
 * number is `idx - fmChunks + 1`. The front-matter chunks are rebuilt, not scanned for: the boundary
 * scanner never looks inside front matter, whose closing `---` is a thematic break to any parser.
 *
 * @param {string} source
 * @returns {string[]}
 */
export function splitTopLevel(source) {
	const src = String(source ?? '');
	const fm = deckFrontMatter(src);
	if (!fm) return splitSlideChunks(src).chunks;
	return ['', fm.yaml, ...splitSlideChunks(src.slice(fm.end)).chunks];
}

/**
 * The 0-based line numbers that cut a FULL deck source — front matter and all —
 * into the chunk list `splitTopLevel` (`lib/authoring/slide-split.js`) produces.
 *
 * A third index space over the same derivation, and it exists because three
 * different consumers had each built their own and no two agreed:
 * `splitTopLevel` cut TEXT, `separatorLines` walked LINES, and
 * `class-directive-scan.mjs` walked lines again with its own `/^---$/` — so the
 * class resolved for chunk `i` and the text of chunk `i` could come from
 * different slides. Every consumer pairs those arrays POSITIONALLY, so a
 * one-off there checks each slide against its NEIGHBOR's contract.
 *
 * Front matter's OWN two `---` lines are included. Nothing renders between
 * them, so they are not slide boundaries — but they are what produces the
 * leading `['', yaml]` chunks every authoring core's `idx - fmChunks + 1` slide
 * numbering is written against. Below them, `slideBoundaries` answers, having
 * never seen the front matter: a YAML block's closing `---` is a thematic break
 * to any parser that reads it and its opening `---` makes the first key a setext
 * heading.
 *
 * @param {string} source
 * @returns {number[]}
 */
export function chunkBoundaryLines(source) {
	const text = normalizeSourceText(String(source ?? ''));
	const fm = frontMatterBlockOf(text);
	const out = [];
	let skip = 0;
	if (fm) {
		// The body starts on the line after the closer, or ON the closer's line when the block ends at
		// `---` with text after it (`---   `): the island ends the block where the engine does.
		skip = fm.split('\n').length - 1;
		out.push(0, fm.replace(/\n$/, '').split('\n').length - 1);
	}
	const { lines: seps, leadingEmpty } = slideBoundaries(text.slice(fm.length));
	// The SAME leading-empty rule `splitSlideChunks` applies, read off the token
	// stream rather than re-derived from the text — `dropLeadingEmpty`'s comment
	// says why the two questions differ. Dropping the first separator LINE is the
	// line-space spelling of dropping the first CHUNK: it merges the empty leading
	// group into the slide that follows it, exactly as the render does.
	for (let i = leadingEmpty ? 1 : 0; i < seps.length; i++) out.push(seps[i] + skip);
	return out;
}

/**
 * The boundaries of `text` as CHARACTER ranges — `{ ranges }`, each
 * `{ index, length }` covering the separator line and the terminator that ends
 * it, so slicing between two ranges yields a slide with no orphan newline.
 *
 * For the editor, which locates a caret in a slide and a slide in the document
 * and so needs offsets rather than line numbers. `offset` shifts every range,
 * for a caller scanning a body it stripped front matter from but addressing the
 * full document.
 *
 * The offsets index the RAW string the caller passed, not the normalized one —
 * which is the whole difficulty. The derivation counts NORMALIZED lines (it
 * folds `\r\n` and a lone `\r`, and drops a BOM), so a line number from it only
 * addresses the caller's text if the line geometry is measured the same way. An
 * earlier cut measured it with `src.split('\n')`: that agrees on CRLF by luck —
 * the `\r` rides along on the end of its line, so the COUNT matches — and fails
 * outright on a lone `\r`, where the whole document is one "line" and every
 * boundary index is out of range. It did not return a wrong offset, it THREW.
 *
 * @param {string} text
 * @param {number} [offset]
 * @returns {{ranges: {index: number, length: number}[]}}
 */
export function separatorRanges(text, offset = 0) {
	const src = String(text ?? '');
	const { lines: seps } = slideBoundaries(src);
	const ranges = [];
	if (seps.length) {
		// Line starts in the RAW string, split on exactly the terminators markdown-it folds,
		// so line N here is line N there.
		const bom = src.charCodeAt(0) === 0xfeff ? 1 : 0;
		const starts = [bom];
		const TERMINATOR = /\r\n|\r|\n/g;
		TERMINATOR.lastIndex = bom;
		for (let m = TERMINATOR.exec(src); m; m = TERMINATOR.exec(src)) starts.push(m.index + m[0].length);
		// No `from === undefined` guard. It used to sit here as belt-and-braces, and it was a
		// check that could not fire — the exact thing this file's other comments criticize.
		// `starts` is built from the same terminator set the derivation counts lines with, so
		// it has an entry for every line the parser can name.
		for (const ln of seps) ranges.push({ index: starts[ln] + offset, length: (starts[ln + 1] ?? src.length) - starts[ln] });
	}
	return { ranges };
}
