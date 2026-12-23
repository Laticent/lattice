/**
 * Conformance: what the CLI SUBSTITUTES vs what the ENGINE RENDERS.
 *
 * This repo has several things that decide "is this a Mermaid fence", and they do not agree:
 *
 *   · `fencesOfPlugin('mermaid', …)` (lib/core/plugin-fences.mjs) — the CLI's substitution (the bake's `ctx.fences()`)
 *     and the narrator, since 2026-11-06 the ENGINE's own parse rather than a line walker of Mermaid's
 *     (engineering/decisions/2026-11-06-plugin-patterns.md §9). It hands over closed fences only, because it REPLACES
 *     source with a picture.
 *   · `createFenceReader` (lib/core/slide-speech.js) — narration's fence state. Trims, so any
 *     indent. Over-blanking under-narrates, which is the safe direction there.
 *   · `scanFences` (lib/core/fence-languages.js) — which highlight.js grammars to fetch.
 *     Deliberately generous: a false positive costs one unused 2KB file.
 *   · `checkedBlocks` (docs/src/components/studio/plugin-checks.ts) and `hasMermaid`
 *     (slide-thumb.tsx) — Studio diagnostics, generous for the same reason.
 *
 * Five answers to one question is not a design, it is an accident — and the accident has been
 * expensive. Twice now a fence rendered in the preview an author was working in and printed as
 * something else in the PDF they sent. Each recognizer's docblock claims a relationship to the
 * others, and those claims were prose until this file: one of them ("the same three rules")
 * was simply false, and nothing caught it.
 *
 * SO THE GROUND TRUTH HERE IS THE ENGINE, not a reading of CommonMark. Every row runs through
 * `lib/engine`'s real render and asks whether it emitted `language-mermaid`. Two properties
 * are asserted against that:
 *
 *   1. **The engine's own behavior is pinned.** If a markdown-it upgrade changes what counts
 *      as a fence, this file fails and names the row — rather than the CLI silently drifting
 *      away from the preview for a year.
 *   2. **THE EXPORT NEVER OVER-MATCHES.** Every disagreement must be a MISS: the engine draws
 *      a diagram and the CLI prints the source. That direction is a visible, recoverable
 *      annoyance. The other direction replaces something the author wrote as literal text with
 *      a picture, and there is no budget for it — the assertion is zero, not "few".
 *
 * A new recognizer, or a change to an old one, adds its column here. That is the point: this
 * is the file that stops a sixth answer being invented in silence.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { render } = require('../../../lib/engine/index.js');
const { fencesOfPlugin } = require('../../../lib/core/plugin-fences.mjs');
// What the export substitutes: the Mermaid fences the engine parses, closed ones only.
const exportFences = (src) => fencesOfPlugin('mermaid', src);
const { createFenceReader, slideToSpeech } = require('../../../lib/core/slide-speech');
const { scanFences } = require('../../../lib/core/fence-languages');

const FRONT = '---\nmarp: true\npalette: lattice\n---\n\n<!-- _class: diagram -->\n\n## A heading.\n\n';
// Front matter WITHOUT the `_class` directive or a heading — the substitution invariant below
// supplies its own slides and must not have extra ones prepended.
const FRONT_PLAIN = '---\nmarp: true\npalette: lattice\n---\n\n';
const DEF = 'flowchart LR\n  A[Input] --> B[Process]\n';

/**
 * Would the PREVIEW draw this? The engine emits `language-<first info token>`, and the runtime
 * picks fences up with `code[class*="language-mermaid"]` — a SUBSTRING match, so
 * `language-mermaidish` matches it too. That looseness is the runtime's, it is pre-existing,
 * and it is the reason this helper mirrors the real selector rather than testing for the exact
 * class: the question a reviewer needs answered is "does the author see a diagram in the
 * preview", not "what class did markdown-it write".
 */
function previewDraws(body) {
	return /<code[^>]*class="[^"]*language-mermaid/.test(render(FRONT + body).html);
}
/** Does narration's reader consider the fence's first body line to be inside a fence? */
function readerFences(body) {
	const fence = createFenceReader();
	const kinds = body.split('\n').map((l) => fence.read(l));
	return kinds.includes('inside');
}
/** Does the grammar scanner see a `mermaid` fence? */
function scannerSees(body) {
	return scanFences(body).some((f) => f.lang === 'mermaid');
}

const indent = (text, pad) => text.replace(/^(?=.)/gm, pad);

// `walker` is what the export (`exportFences`) MUST report. Where it differs from `engine`, `why`
// says which way the disagreement runs and states that the direction is safe.
const CORPUS = [
	{ name: 'column 0, backticks', body: `\`\`\`mermaid\n${DEF}\`\`\`\n`, engine: true, walker: true },
	{ name: 'column 0, tildes', body: `~~~mermaid\n${DEF}~~~\n`, engine: true, walker: true },
	{ name: 'one space of indent', body: ` \`\`\`mermaid\n${indent(DEF, ' ')} \`\`\`\n`, engine: true, walker: true },
	{ name: 'three spaces of indent', body: `   \`\`\`mermaid\n${indent(DEF, '   ')}   \`\`\`\n`, engine: true, walker: true },
	{ name: 'four spaces — an indented code block, not a fence', body: `    \`\`\`mermaid\n${indent(DEF, '    ')}    \`\`\`\n`, engine: false, walker: false },
	{ name: 'inside a list item', body: `- item\n\n  \`\`\`mermaid\n${indent(DEF, '  ')}  \`\`\`\n`, engine: true, walker: true },
	{ name: 'closer indented, opener not', body: `\`\`\`mermaid\n${DEF}  \`\`\`\n`, engine: true, walker: true },
	{ name: 'opener indented, closer not', body: `  \`\`\`mermaid\n${indent(DEF, '  ')}\`\`\`\n`, engine: true, walker: true },
	{ name: 'closing run longer than the opener', body: `~~~mermaid\n${DEF}~~~~\n`, engine: true, walker: true },
	{ name: 'closing run shorter than the opener', body: `~~~~mermaid\n${DEF}~~~\n`, engine: true, walker: false, why: 'MISS — the engine runs the fence to end-of-document and still tags it; the walker declines to substitute an unclosed fence rather than swallow the rest of the deck. The author sees their source.' },
	{ name: 'trailing space on the info string', body: `\`\`\`mermaid  \n${DEF}\`\`\`\n`, engine: true, walker: true },
	{ name: 'a second word in the info string', body: `\`\`\`mermaid js\n${DEF}\`\`\`\n`, engine: true, walker: true },
	{ name: 'an attribute suffix on the info string', body: `\`\`\`mermaid{.x}\n${DEF}\`\`\`\n`, engine: true, walker: true },
	{ name: 'a hyphenated tag that is not ours', body: `\`\`\`mermaid-x\n${DEF}\`\`\`\n`, engine: true, walker: false, why: "MISS — the class is `language-mermaid-x`, which the runtime's substring selector picks up but which is plainly a DIFFERENT language. The CLI declines rather than substitute a picture over a block the author tagged as something else. The runtime's looseness here is pre-existing and not ours to widen into an export." },
	{ name: 'a tag that merely starts with mermaid', body: `\`\`\`mermaidish\n${DEF}\`\`\`\n`, engine: true, walker: false, why: 'MISS — same shape: `language-mermaidish` contains `language-mermaid`, so the runtime draws it. Substituting would be an over-match on a tag that is not ours.' },
	{ name: 'untagged fence', body: `\`\`\`\n${DEF}\`\`\`\n`, engine: false, walker: false },
	{ name: 'a sample shown inside a ````markdown block', body: `\`\`\`\`markdown\n~~~mermaid\n${DEF}~~~\n\`\`\`\`\n`, engine: false, walker: false },
	{ name: 'commented out in an HTML comment', body: `<!--\ndraft:\n~~~mermaid\n${DEF}~~~\n-->\n`, engine: false, walker: false },
	{ name: 'a directive comment above a real fence', body: `<!-- _footer: "x" -->\n\n\`\`\`mermaid\n${DEF}\`\`\`\n`, engine: true, walker: true },
	{ name: 'unclosed at end of document', body: `\`\`\`mermaid\n${DEF}`, engine: true, walker: false, why: 'MISS — markdown-it runs an unclosed fence to the end of the document. Substituting there would swallow every slide after it, which is a worse failure than showing the source.' },
	{ name: 'blockquoted', body: `> \`\`\`mermaid\n> ${DEF.replace(/\n(?=.)/g, '\n> ')}> \`\`\`\n`, engine: true, walker: true },
	{ name: 'tab-indented — an indented code block', body: `\t\`\`\`mermaid\n\t${DEF}\t\`\`\`\n`, engine: false, walker: false },
	{ name: 'tab-indented closer', body: `\`\`\`mermaid\n${DEF}\t\`\`\`\n`, engine: true, walker: false, why: 'MISS — a tab is four columns, so the engine does not close here either; it runs the fence on. The walker declines rather than close early and cut the definition in half.' },
	{ name: "mermaid's own front matter in the body", body: `\`\`\`mermaid\n---\nconfig:\n  palette: base\n---\n${DEF}\`\`\`\n`, engine: true, walker: true },
	{ name: 'a `<!--` written about in inline code', body: `A note begins with the \`<!--\` marker.\n\n\`\`\`mermaid\n${DEF}\`\`\`\n`, engine: true, walker: true },
	{ name: 'a fence character inside the definition', body: `\`\`\`mermaid\nflowchart LR\n  A["~~~"] --> B\n\`\`\`\n`, engine: true, walker: true },
];

describe('fence recognizers — conformance against the engine', () => {
	test('the ENGINE behaves as this corpus records', () => {
		for (const row of CORPUS) {
			assert.equal(
				previewDraws(row.body),
				row.engine,
				`"${row.name}": the engine no longer does what this corpus says. Either markdown-it ` +
					'changed, or this row was always wrong — do not "fix" the row without re-deriving it.',
			);
		}
	});

	test('the WALKER matches the corpus, and every disagreement carries its reason', () => {
		for (const row of CORPUS) {
			assert.equal(exportFences(row.body).length > 0, row.walker, `"${row.name}": export`);
			if (row.engine !== row.walker) {
				assert.ok(row.why, `"${row.name}" disagrees with the engine and says nothing about why`);
			}
		}
	});

	// THE INVARIANT. Everything else here is bookkeeping; this is the property.
	test('the walker NEVER substitutes where the engine does not render a diagram', () => {
		const overMatches = CORPUS.filter((r) => r.walker && !r.engine).map((r) => r.name);
		assert.deepEqual(
			overMatches,
			[],
			'the walker would replace, in an exported PDF, something the author wrote as literal ' +
				'text with a picture. There is no budget for this direction — a MISS shows the source ' +
				'and is recoverable; an over-match is not.',
		);
	});

	// THE SUBSTITUTION INVARIANT, and this is the arm that would have caught the last two
	// rounds unaided.
	//
	// Everything above asks "is this a fence". That question missed both defects that made it
	// furthest: a span that started N characters early (which deleted the author's prose) and a
	// slide-boundary guard that covered `---` and not `***` (which deleted a whole slide). Both
	// were correct about WHICH fences and wrong about WHAT THE SPLICE DOES — so ask that
	// directly, the way the Mermaid bake (`mermaid.bake.js`) does: splice a placeholder over every span the
	// walker reports, re-render, and require that nothing but the fence changed.
	//
	// Two properties, both against the real engine:
	//   · the deck still has the same number of SLIDES;
	//   · every sentinel the author wrote outside a fence is still on one of them.
	//
	// A reviewer found each of these by hand, once. This asks the engine, every run.
	test('substituting every fence the walker finds changes nothing but the fences', () => {
		const SENTINELS = ['Prose that must survive', '42 million', 'literal sample'];
		const tail = [
			'', '## Prose that must survive.', '', 'The Q4 forecast is 42 million.', '',
			'```text', 'literal sample', '```', '',
		];
		const decks = [];
		// A fence under a bullet, closed correctly and mis-indented, against every spelling of a
		// thematic break the engine splits on.
		for (const sep of ['---', '***', '___', '- - -', '* * *', '  ***', '   ---']) {
			for (const closer of ['  ```', '    ```']) {
				decks.push({
					name: `list fence, closer ${JSON.stringify(closer)}, separator ${JSON.stringify(sep)}`,
					src: ['## One.', '', '- The flow:', '', '  ```mermaid', '  flowchart LR', '    A --> B', closer, '', sep, ...tail].join('\n'),
				});
			}
		}
		// And the shapes that broke the span arithmetic: prose immediately before a fence, at
		// every indent, plus a fence at the head of the document.
		for (const pad of ['', ' ', '  ', '   ']) {
			decks.push({
				name: `prose then a fence indented ${pad.length}`,
				src: ['The Q4 forecast is 42 million.', `${pad}\`\`\`mermaid`, `${pad}flowchart LR`, `${pad}\`\`\``, '', '---', '', '## Prose that must survive.', '', '```text', 'literal sample', '```', ''].join('\n'),
			});
		}
		decks.push({
			name: 'fence at the head of the document',
			src: ['```mermaid', 'flowchart LR', '```', '', '---', '', '## Prose that must survive.', '', 'The Q4 forecast is 42 million.', '', '```text', 'literal sample', '```', ''].join('\n'),
		});

		const sections = (body) => (render(FRONT_PLAIN + body).html.match(/<section/g) || []).length;
		for (const { name, src } of decks) {
			// Splice back-to-front so earlier offsets stay valid — what the Mermaid bake (`mermaid.bake.js`) does.
			let out = src;
			for (const m of exportFences(src).slice().reverse()) {
				out = out.slice(0, m.start) + '<div class="mermaid-svg"></div>' + out.slice(m.end);
			}
			assert.equal(sections(out), sections(src), `${name}: substituting changed the SLIDE COUNT`);
			const rendered = render(FRONT_PLAIN + out).html;
			for (const sentinel of SENTINELS) {
				if (!src.includes(sentinel)) continue;
				assert.ok(rendered.includes(sentinel), `${name}: "${sentinel}" was lost by the substitution`);
			}
		}
	});

	// The two other `lib/` recognizers, and the ways they deliberately differ. Prose said this
	// and prose was wrong: `slide-speech.js` claimed "the same three rules" as the walker.
	test('the generous recognizers are generous in the direction they claim', () => {
		const indented = `  \`\`\`mermaid\n${indent(DEF, '  ')}  \`\`\`\n`;
		// Narration's reader trims, so it fences an indented block the walker will not substitute.
		// Safe there: over-blanking under-narrates, it never speaks source it should not.
		assert.equal(readerFences(indented), true);
		assert.equal(exportFences(indented).length, 1); // …and at 2 spaces the export agrees
		const deep = `- a\n\n      \`\`\`mermaid\n${indent(DEF, '      ')}      \`\`\`\n`;
		assert.equal(readerFences(deep), true, 'the reader should still fence a deeply indented block');
		assert.equal(exportFences(deep).length, 0, 'four columns past the item is an indented code block to the engine, so not a fence');
		// The grammar scanner allows arbitrary indent too: a false positive costs one 2KB fetch.
		assert.equal(scannerSees(deep), true);
	});

	/**
	 * A BLOCKQUOTED FENCE, ON ALL THREE SURFACES — the miss that was NOT symmetric.
	 *
	 * The corpus above records the walker's blockquote miss as safe, on the standing argument
	 * that a miss shows the author their source. That argument holds for the export and it was
	 * wrong about narration, which nobody had measured: `createFenceReader` trims whitespace
	 * and not quote markers, so `> ```mermaid` read as ordinary prose and the whole definition
	 * under it was SPOKEN — "mermaid. flowchart LR. A[\"Alpha\"] --> B[\"Beta\"]" into the .vtt,
	 * while the slide showed the picture the engine drew.
	 *
	 * So the two halves of this shape are decided differently, and deliberately:
	 *   · the SUBSTITUTION still declines it — see the module docblock. Splicing an SVG into a
	 *     blockquote needs every line of it re-prefixed or the quote ends early, and getting
	 *     the container model wrong is an OVER-match, which this file budgets at zero.
	 *   · the READER takes it, because blanking cannot over-match. Its own docblock already
	 *     says over-blanking is the safe direction here.
	 */
	test('a blockquoted fence is silent, and an ordinary blockquote still speaks', () => {
		const quoted = (text) => text.replace(/^(?=.)/gm, '> ');
		const deck = `## T\n\n${quoted(`\`\`\`mermaid\n${DEF}\`\`\`\n`)}\nAfter the quote.\n`;
		// The engine DRAWS this one, which is what makes the divergence real rather than moot.
		assert.match(render(FRONT_PLAIN + deck).html, /class="[^"]*language-mermaid/);
		const spoken = slideToSpeech(deck);
		assert.ok(!/flowchart/.test(spoken), `a blockquoted diagram's source must not be narrated: ${spoken}`);
		assert.match(spoken, /After the quote/, 'and the prose after the quote must survive');
		// Over-blanking is the failure mode to watch for: a real pull quote still speaks.
		assert.match(slideToSpeech('## T\n\n> A real pull quote.\n'), /A real pull quote/);
		// And the strip must not reach INSIDE an ordinary fence, where Mermaid source is
		// arbitrary text: a `> \`\`\`` line in a definition is not a closer.
		const trap = `## T\n\n\`\`\`mermaid\nflowchart LR\n> \`\`\`\n  A --> B\n\`\`\`\n\nAfter.\n`;
		const trapSpoken = slideToSpeech(trap);
		assert.ok(!/flowchart|A --> B/.test(trapSpoken), `the fence body stays silent: ${trapSpoken}`);
		assert.match(trapSpoken, /After/);
		// The export DRAWS the blockquoted fence, as the engine does (the bake reads the engine's parse since
		// 2026-11-06): the corpus row, restated here so it is asserted rather than described.
		assert.equal(exportFences(deck).length, 1);
	});
});
