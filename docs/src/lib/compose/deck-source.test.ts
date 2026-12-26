// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { describe, expect, it } from 'vitest';
import { classNameOf, classPayloadOf, composeSlideChunk, hasLossyConstruct, splitSlideDirectives } from './deck-source';

// `hasLossyConstruct` decides which slides Compose locks read-only (edited in Markdown
// mode). It must fire on constructs the CommonMark round-trip would flatten/escape, and
// NOT on prose or the constructs that round-trip byte-exact (inline HTML, `<!-- -->`).

describe('hasLossyConstruct — detects what Compose cannot round-trip', () => {
	it('does NOT fire on a plain GFM table (Compose models tables as real nodes and round-trips them)', () => {
		expect(hasLossyConstruct('## Data\n\n| A | B |\n| --- | --- |\n| 1 | 2 |')).toBe(false);
	});
	it('does NOT fire on a table with FFM state markers (they are literal cell text that round-trips)', () => {
		expect(hasLossyConstruct('| Regime | Access |\n| --- | :---: |\n| GDPR | [x] |\n| CCPA | [-] |')).toBe(false);
	});
	it('does NOT fire on a table whose cell holds inline math: the atom writes it back (raw-block.ts)', () => {
		expect(hasLossyConstruct('| Shape | Area |\n| --- | --- |\n| Circle | $\\pi r^2$ |')).toBe(false);
	});
	it('STILL fires on a table whose cell holds inline HTML (Axis F / checker Bug 3)', () => {
		// The block-HTML rule is line-anchored, so a mid-line tag in a cell slipped past it; the
		// engine renders that HTML and a pipe in an attribute would split the cell, so it must lock.
		expect(hasLossyConstruct('| a | b |\n| --- | --- |\n| <div>x</div> | 2 |')).toBe(true);
		expect(hasLossyConstruct('| a | b |\n| --- | --- |\n| <span>t</span> | y |')).toBe(true);
	});
	it('fires on a BORDERLESS table row with inline HTML — either order (trio gap)', () => {
		// GFM allows omitting the leading/trailing pipe; the old lock anchored on a leading `|`.
		expect(hasLossyConstruct('h1 | h2\n---|---\na | b<span title="x|y">c</span>')).toBe(true); // pipe then tag
		expect(hasLossyConstruct('h1 | h2\n---|---\n<b>a</b> | c')).toBe(true); // tag then pipe
	});
	it('fires on an ENTITY-encoded tag in a cell — decodes to live HTML on edit (trio HIGH)', () => {
		expect(hasLossyConstruct('| a | b |\n| --- | --- |\n| &lt;img src=x onerror=alert(1)&gt; | 2 |')).toBe(true);
		expect(hasLossyConstruct('| a | b |\n| --- | --- |\n| &#60;script&#62; | 2 |')).toBe(true);
		expect(hasLossyConstruct('| a | b |\n| --- | --- |\n| &#x3c;div&#x3e; | 2 |')).toBe(true);
	});
	it('does NOT over-lock harmless entities or a lone `&lt;` (render-equivalent)', () => {
		expect(hasLossyConstruct('| a | b |\n| --- | --- |\n| Jack &amp; Jill | © 2026 |')).toBe(false);
		expect(hasLossyConstruct('| a | b |\n| --- | --- |\n| x &lt; y | ok |')).toBe(false); // `&lt;` + space, not a tag
	});
	it('fires on strikethrough', () => {
		expect(hasLossyConstruct('Price was ~~$5M~~ now $3M.')).toBe(true);
	});
	it('does not fire on a top-level block of HTML (an atom since raw-block.ts), but fires on one inside a list item', () => {
		expect(hasLossyConstruct('<figure>\n  <img src="x">\n</figure>')).toBe(false);
		expect(hasLossyConstruct('- item\n  <figure>\n    <img src="x">\n  </figure>')).toBe(true);
	});
	it('does not fire on a task list: the six markers round-trip', () => {
		// The serializer keeps a list item's leading marker unescaped (deck-markdown paragraph),
		// as it does in a table cell, so a checklist edits in place.
		expect(hasLossyConstruct('- [ ] todo\n- [x] done')).toBe(false);
	});
	it('fires only on `[X]`, the GFM checked box that is not one of the six', () => {
		for (const m of ['x', '-', '!', '?', ' ', '/']) {
			expect(hasLossyConstruct(`- Card\n  - [${m}] item`)).toBe(false);
		}
		expect(hasLossyConstruct('1. [!] failed')).toBe(false);
		expect(hasLossyConstruct('- Card\n  - [X] item')).toBe(true);
		expect(hasLossyConstruct('- [~] not a marker')).toBe(false);
	});
	it('fires on a footnote reference', () => {
		expect(hasLossyConstruct('A claim.[^1]\n\n[^1]: the source')).toBe(true);
	});
	it('fires on a link reference definition, which Compose would write away, in every shape markdown-it reads one', () => {
		expect(hasLossyConstruct('See [the site][r].\n\n[r]: https://example.com')).toBe(true);
		expect(hasLossyConstruct('## Where\n\n- notes\n\n[q3]: https://example.com/q3')).toBe(true); // 2875-p7, case 1
		expect(hasLossyConstruct('   [q3]: https://example.com/q3')).toBe(true);
		expect(hasLossyConstruct('Links: [r] [r]\n\n   [r]: https://example.com "Title"')).toBe(true);
		expect(hasLossyConstruct('> [r]: https://x\n\nSee [a][r].')).toBe(true); // in a quote
		expect(hasLossyConstruct('- item\n\n    [r]: https://x\n\nSee [a][r].')).toBe(true); // under a list item
		expect(hasLossyConstruct('[r]:\n  https://x\n\nSee [a][r].')).toBe(true); // the address on the next line
		expect(hasLossyConstruct('[a\nb]: https://x\n\nSee [a b].')).toBe(true); // a label across two lines
		expect(hasLossyConstruct('[a\\]b]: https://x\n\nSee [a\\]b].')).toBe(true); // an escaped bracket in the label
	});
	it('does not fire on what only looks like a reference definition', () => {
		expect(hasLossyConstruct('See [the report][q3].')).toBe(false); // a reference link alone
		expect(hasLossyConstruct('A bracket [r] and a colon: here.')).toBe(false);
		expect(hasLossyConstruct('A [bracket]: in prose')).toBe(false);
		expect(hasLossyConstruct('    [r]: indented code, not a definition')).toBe(false);
		expect(hasLossyConstruct('Text\n[r]: https://x')).toBe(false); // a definition cannot interrupt a paragraph
		expect(hasLossyConstruct('[Note]: remember this')).toBe(false); // text after the address is not a title
		expect(hasLossyConstruct('```\n[r]: https://x\n```')).toBe(false); // in a fence
	});

	it('does NOT fire on plain prose, headings, lists, blockquotes', () => {
		expect(hasLossyConstruct('# Title\n\n`Eyebrow`\n\n- one\n- two\n\n> insight')).toBe(false);
	});
	it('does NOT fire on inline HTML or HTML comments (they round-trip byte-exact)', () => {
		expect(hasLossyConstruct('A line with <br> inside it.')).toBe(false);
		expect(hasLossyConstruct('## Slide\n\n<!-- @note{speaker aside} -->\n\nBody.')).toBe(false);
	});
	it('does NOT fire on a big-number / KPI slide (dollar figures are not tables)', () => {
		expect(hasLossyConstruct('## Revenue\n\n1. $2.4B\n   - Total revenue\n2. 42%\n   - Margin')).toBe(false);
	});

	it('does not fire on inline or top-level display math (atoms since raw-block.ts), but fires on display math inside a list item', () => {
		expect(hasLossyConstruct('The area is $A = \\pi r^2$ per shape.')).toBe(false);
		expect(hasLossyConstruct('## Model\n\n$$E = mc^2$$')).toBe(false);
		expect(hasLossyConstruct('- Model\n  $$E = mc^2$$')).toBe(true);
	});
	it('does NOT fire on currency prose (the engine keeps $400M / $18M literal, so Compose can too)', () => {
		expect(hasLossyConstruct('Revenue was $400M, up 28% YoY, ahead by $18M.')).toBe(false);
	});
	it('does NOT fire on a $…$ shape / a pipe row inside code (the engine renders code literally)', () => {
		expect(hasLossyConstruct('Run this:\n\n```bash\necho "$A$B"\n```')).toBe(false); // shell var, not math
		expect(hasLossyConstruct('The `$x$` token is a placeholder.')).toBe(false); // inline code, not math
		expect(hasLossyConstruct('A grid sample:\n\n```\n| A | B |\n```')).toBe(false); // pipes in a fence, not a table
	});
});

// A pane marker marks WHERE a pane starts, so Compose keeps it in place in every spelling the shared reader
// (lib/core/meta-door.mjs `parsePaneMarker`) takes, and hoists only real directives.
describe('splitSlideDirectives — pane markers stay where they are', () => {
	it('hoists a record as it hoists a directive, reads its class, and keeps a record pane marker in place (step 3)', () => {
		const { directives, prose } = splitSlideDirectives('<!-- @meta{layout=columns, footer="Q3"} -->\n\n## T\n\n<!-- @meta{pane=bar} -->\n\n- a');
		expect(directives).toEqual(['<!-- @meta{layout=columns, footer="Q3"} -->']);
		expect(prose).toContain('<!-- @meta{pane=bar} -->\n\n- a');
		expect(classPayloadOf('<!-- @meta{layout=cards, variant=compact} -->')).toBe('cards compact');
		expect(classNameOf('<!-- @meta{layout=kpi} -->')).toBe('kpi');
		expect(classPayloadOf('<!-- @meta{footer=x} -->')).toBeNull();
		// A comment with text after it never runs on to a later comment and hoists the slide between them.
		const runaway = splitSlideDirectives('<!-- @meta{class=dark} --> trailing\n\n# T\n\nmore prose\n\n<!-- a note -->\n');
		expect(runaway.prose).toContain('more prose');
	});

	it('keeps a `_pane:` marker in the prose and hoists the `_class`', () => {
		const { directives, prose } = splitSlideDirectives('<!-- @meta{layout=columns} -->\n\n## T\n\n<!-- @meta{pane=bar no-title} -->\n\n- a\n\n<!-- @meta{pane=list} -->\n\n- b');
		expect(directives).toEqual(['<!-- @meta{layout=columns} -->']);
		expect(prose).toContain('<!-- @meta{pane=bar no-title} -->\n\n- a\n\n<!-- @meta{pane=list} -->');
	});
	it('keeps a record marker, bare, `@meta` or mixed, in place', () => {
		for (const m of ['<!-- @meta{pane="bar"} -->', '<!-- @meta{pane="bar"} -->', '<!-- @meta{footer=x, pane="bar"} -->']) {
			const { directives, prose } = splitSlideDirectives(`## T\n\n${m}\n\n- a`);
			expect(directives, m).toEqual([]);
			expect(prose, m).toBe(`## T\n\n${m}\n\n- a`);
		}
	});
});

describe('splitSlideDirectives hoists only what the engine applies (the checker on #3136)', () => {
	it('leaves a record in indented code in the prose', () => {
		const { directives, prose } = splitSlideDirectives('# T\n\nExample:\n\n    <!-- @meta{layout=kpi} -->\n\ntext');
		expect(directives).toEqual([]);
		expect(prose).toContain('    <!-- @meta{layout=kpi} -->');
	});
	it('leaves a record folded into an HTML block in place', () => {
		const { directives } = splitSlideDirectives('<div>\n<!-- @meta{layout=kpi} -->\n</div>');
		expect(directives).toEqual([]);
	});
	it('leaves a `_class` example in indented code in the prose', () => {
		expect(splitSlideDirectives('# T\n\n    <!-- @meta{layout=kpi} -->\n').directives).toEqual([]);
	});
	it('still hoists a top-level record and directive', () => {
		expect(splitSlideDirectives('<!-- @meta{layout=kpi} -->\n<!-- @meta{footer=Q3} -->\n\n# T').directives).toEqual([
			'<!-- @meta{layout=kpi} -->',
			'<!-- @meta{footer=Q3} -->',
		]);
	});
	it('lifts a record past a carried class, because a local class wins in either order', () => {
		// The engine renders `light` with the local record above or below the carried one, so both lift, in order.
		const { directives, prose } = splitSlideDirectives('<!-- @meta{class=dark, carry} -->\n\n# T\n\n<!-- @meta{class=light} -->');
		expect(directives).toEqual(['<!-- @meta{class=dark, carry} -->', '<!-- @meta{class=light} -->']);
		expect(prose).toBe('# T');
	});
	it('lifts a record past an old bare `class:` comment, which stays in the prose and sets nothing (record note §15)', () => {
		const { directives, prose } = splitSlideDirectives('<!-- class: dark -->\n\n# T\n\n<!-- @meta{class=light} -->');
		expect(directives).toEqual(['<!-- @meta{class=light} -->']);
		expect(prose).toContain('class: dark');
	});
});

describe('splitSlideDirectives: a bare directive blocks only the field it sets', () => {
	it('still hoists a layout below a carried `paginate` record, and the carried record with it', () => {
		expect(splitSlideDirectives('<!-- @meta{paginate=false, carry} -->\n<!-- @meta{layout=title} -->\n\n# T').directives).toEqual([
			'<!-- @meta{paginate=false, carry} -->',
			'<!-- @meta{layout=title} -->',
		]);
	});
});

// The round trip Compose makes on every edit (split the slide's directives off its prose, then put them back) must not
// change what the ENGINE applies to the slide. A seeded walk over slides built from the shapes the checkers on #3136 broke
// it with: renders each slide with lib/engine before and after, and compares the slide's class and its style declarations. The seed is
// fixed and printed (HARD RULE #32).
describe('the Compose round trip never changes what the engine applies', async () => {
	const { createRequire } = await import('node:module');
	const require = createRequire(import.meta.url);
	const { createEngine } = require('../../../../lib/engine');
	const engine = createEngine();
	// The engine is the cost of these tests, so each counts its renders and holds the bound below: work counted, never
	// timed (engineering/decisions/2026-11-06-flaky-tests.md, F4). Rendering twice per slide, or rendering a slide the
	// round trip left alone, breaks the bound on any machine, loaded or not.
	let renders = 0;
	const render = (md: string) => {
		renders++;
		return engine.render(md);
	};
	const sectionOf = (md: string) => {
		// One render per slide: this rendered twice, once for the tag and once for the panes and lists, which doubled the
		// cost of a test that timed out at 20 s under load (the 🧪 flake desk, 2026-12-06).
		const html = String(render(md).html);
		const tag = html.match(/<section[^>]*>/)?.[0] ?? '';
		const attr = (name: string) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? '';
		// Declaration ORDER in the style attribute is not what applies; the set of declarations is.
		const style = attr('style').replaceAll('&quot;', '"').split(';').filter(Boolean).sort().join(';');
		// Each pane the slide draws, with its classes: a setting moved into or out of a pane changes these.
		const panes = (html.match(/<fey-pane[^>]*>/g) ?? []).join('');
		// How many lists and items: a setting lifted from between two lists merges them (the grader on #3136).
		// And whether the items are loose (each a paragraph) or tight.
		const lists = `${(html.match(/<[ou]l[\s>]/g) ?? []).length}/${(html.match(/<li[\s>]/g) ?? []).length}/${(html.match(/<li>\s*<p>/g) ?? []).length}`;
		return { class: attr('data-class'), style: `${style}|${panes}|${lists}` };
	};
	const SHAPES = [
		'<!-- @meta{class=dark} -->',
		'<!-- @meta{class=light} -->',
		'<!-- @meta{class=dark, carry} -->',
		'<!-- @meta{class=light, footer=f} -->',
		'<!-- @meta{footer=g} -->',
		'<!-- @meta{layout=kpi} -->',
		'<!-- @meta{layout=divider} -->',
		'- a\n\n  <!-- @meta{class=dark} -->',
		'> <!-- @meta{class=dark} -->',
		'    <!-- @meta{layout=kpi} -->',
		'    <!-- @meta{layout=divider} -->',
		'```md\n<!-- @meta{class=x} -->\n```',
		'<div>\n<!-- @meta{layout=kpi} -->\n</div>',
		'<div>\n<!-- @meta{layout=kpi} -->\n</div>',
		'text',
		'more text',
		'<!-- remember\nfocus: c -->',
		'<!-- @meta{focus=2} -->',
		'<!-- @meta{focus=3} -->',
		'<!-- @meta{paginate=false, carry} -->',
		'<!-- @meta{paginate=false} -->',
		'<!-- @meta{theme=indaco, carry} -->\n<!-- @meta{paginate=true, carry} -->',
		'<!-- @meta{layout=split-compare} -->',
		'<!-- @meta{pane=right} -->',
		'<!-- @meta{pane=left} -->',
		'<!-- @meta{class=dark, footer=hi} -->',
		'- a\n<!-- @meta{pane=right} -->',
		'1. a',
		'1. a\n<!-- @meta{footer=z} -->',
		'- a\n  more\n<!-- @meta{footer=z} -->',
		'- a\nmore\n<!-- @meta{footer=z} -->',
		'- a\n\n  more',
		'- b',
		'- a\nlazy',
		'<!-- @meta{class=multi,\n  footer=m} -->',
		'### H',
		'> q',
		'- a\n<!-- note -->\n<!-- @meta{class=dark} -->',
		'```\n<!-- x\n```',
		'- c\n<!-- @meta{class=dark, carry} -->',
	];
	const SEED = Number(process.env.COMPOSE_ROUNDTRIP_SEED ?? 3136);
	// Each test draws from its own stream: with one shared stream, the second test's slides depended on the first having
	// run, and run first (HARD RULE #32, isolate).
	const seeded = (seed: number) => {
		let s = seed >>> 0;
		return () => {
			s = (s + 0x6d2b79f5) >>> 0;
			let t = s;
			t = Math.imul(t ^ (t >>> 15), t | 1);
			t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		};
	};
	// A round trip that gives back the same text gives the engine the same input, so it cannot change what the engine
	// applies; only a slide the round trip rewrote is rendered and compared. Measured on seed 3136: 147 of 400 slides come
	// back unchanged in the first test, 31 of 296 in the second.
	const changes = (slide: string, back: string) => {
		if (back === slide) return null;
		const before = sectionOf(slide);
		const after = sectionOf(back);
		return before.class !== after.class || before.style !== after.style ? JSON.stringify({ slide, back, before, after }) : null;
	};
	it(`holds for 400 random slides (seed ${SEED})`, () => {
		const rand = seeded(SEED);
		const broken: string[] = [];
		renders = 0;
		let rewritten = 0;
		for (let n = 0; n < 400; n++) {
			const parts = Array.from({ length: 2 + Math.floor(rand() * 5) }, () => SHAPES[Math.floor(rand() * SHAPES.length)]);
			// At most one heading, and only first: the engine starts a new slide at a top-level heading, and Compose
			// splits a deck into slides before this round trip, so a chunk never holds two.
			// Joined by a blank line or a bare newline, so shapes also meet head to tail (a setting right under a lazy line).
			const slide = (rand() < 0.5 ? ['## T', ...parts] : parts).reduce((a, b) => a + (rand() < 0.3 ? '\n' : '\n\n') + b);
			const { directives, prose } = splitSlideDirectives(slide);
			const back = composeSlideChunk(directives, prose);
			if (back !== slide) rewritten++;
			const changed = changes(slide, back);
			if (changed) broken.push(changed);
		}
		expect(broken.slice(0, 3), `seed ${SEED}: ${broken.length} of 400 slides changed`).toEqual([]);
		expect(renders, `two renders (before and after) per slide the round trip rewrote: ${rewritten}`).toBeLessThanOrEqual(2 * rewritten);
	});
	// The path an edit takes: the editor parses the slide (`deckToDoc`) and writes it back through its serializer
	// (`docToDeck` re-serializes every slide, as an edit does). A slide Compose opens read-only (`locked`) is never
	// written back, so it is skipped. A slide never starts with an indented line here: the deck splitter trims each
	// slide first, which turns such an example on in main too (followups.d/2772-p5-indented-example-at-slide-top.md).
	it(`holds through the editor's parser and serializer for 400 random slides (seed ${SEED})`, async () => {
		const { deckToDoc, docToDeck } = await import('./deck-doc');
		const rand = seeded(SEED);
		const broken: string[] = [];
		let edited = 0;
		renders = 0;
		let rewritten = 0;
		for (let n = 0; n < 400; n++) {
			const parts = Array.from({ length: 2 + Math.floor(rand() * 5) }, () => SHAPES[Math.floor(rand() * SHAPES.length)]);
			const slide = ['text', ...parts].join('\n\n');
			const doc = deckToDoc(slide);
			if (doc.firstChild?.attrs.locked) continue;
			edited++;
			const back = docToDeck(doc);
			if (back !== slide) rewritten++;
			const changed = changes(slide, back);
			if (changed) broken.push(changed);
		}
		expect(edited, 'most random slides are editable in Compose').toBeGreaterThan(200);
		expect(broken.slice(0, 3), `seed ${SEED}: ${broken.length} of ${edited} edited slides changed`).toEqual([]);
		expect(renders, `two renders (before and after) per slide the round trip rewrote: ${rewritten}`).toBeLessThanOrEqual(2 * rewritten);
	});
});

describe('splitSlideDirectives: the reviewer cases on #3136', () => {
	it('leaves a record nested in a list in place: it applies nothing there, and lifting it would turn it on', () => {
		// A record inside a list item sets nothing (record note D1), so it neither moves nor pins the record below it.
		const slide = '- a\n  <!-- @meta{class=dark} -->\n\n<!-- @meta{class=light} -->\n\n# T';
		expect(splitSlideDirectives(slide).directives).toEqual(['<!-- @meta{class=light} -->']);
		expect(splitSlideDirectives(slide).prose).toContain('  <!-- @meta{class=dark} -->');
	});
	it('a nested record after a blank line stays too, and pins nothing', () => {
		const { directives, prose } = splitSlideDirectives('- a\n\n  <!-- @meta{class=dark} -->\n\n<!-- @meta{class=light} -->\n\n# T');
		expect(directives).toEqual(['<!-- @meta{class=light} -->']);
		expect(prose).toContain('  <!-- @meta{class=dark} -->');
	});
	it('opens a slide in Markdown when a setting must stay right under a list item', () => {
		// The second footer pins the first in place (last wins), and the first sits right under the item.
		const { directives, prose } = splitSlideDirectives('<!-- @meta{footer=a} -->\n\n<!-- @meta{pane=left} -->\n\n- x\n<!-- @meta{footer=b} -->');
		expect(directives).toEqual(['<!-- @meta{footer=a} -->']);
		expect(hasLossyConstruct(prose)).toBe(true);
	});
	it('lifts a class from under a list item past a carried class, and the slide stays editable', () => {
		const { directives, prose } = splitSlideDirectives('<!-- @meta{class=dark, carry} -->\n\n- x\n<!-- @meta{class=light} -->');
		expect(directives).toEqual(['<!-- @meta{class=dark, carry} -->', '<!-- @meta{class=light} -->']);
		expect(hasLossyConstruct(prose)).toBe(false);
	});
	it('keeps an indented example at the top of the prose indented', () => {
		const a = splitSlideDirectives('    <!-- @meta{layout=kpi} -->\n\n# T');
		expect(a.directives).toEqual([]);
		expect(a.prose.startsWith('    <!--')).toBe(true);
		const b = splitSlideDirectives('<!-- @meta{footer=Q3} -->\n\n    <!-- @meta{layout=divider} -->\n\nExample above.');
		expect(composeSlideChunk(b.directives, b.prose)).toContain('\n\n    <!-- @meta{layout=divider} -->');
	});
	it('a record kept in place keeps the other fields it sets in place too', () => {
		// A footer kept after a pane marker pins the record that also sets a footer, so the record stays, ahead of `footer=g`.
		const slide = '<!-- @meta{pane=left} -->\n\n<!-- @meta{footer=e} -->\n\n# T';
		expect(splitSlideDirectives(slide).directives).toEqual([]);
		const two = '<!-- @meta{footer=e} -->\n\n<!-- @meta{pane=left} -->\n\n<!-- @meta{footer=k} -->\n\n<!-- @meta{class=light, footer=f} -->\n\n<!-- @meta{footer=g} -->';
		const { directives, prose } = splitSlideDirectives(two);
		expect(directives).toEqual(['<!-- @meta{footer=e} -->']);
		expect(prose.indexOf('footer=g')).toBeGreaterThan(-1);
		expect(prose.indexOf('footer=f')).toBeLessThan(prose.indexOf('footer=g'));
	});
});

describe('splitSlideDirectives and the lock: the second review of #3136', () => {
	it('two settings stacked on adjacent lines stay editable', () => {
		const { prose } = splitSlideDirectives('<!-- @meta{theme=indaco, carry} -->\n<!-- @meta{paginate=true, carry} -->\n\n## Title');
		expect(hasLossyConstruct(prose)).toBe(false);
	});
	it('a setting right under a heading or a paragraph stays editable', () => {
		expect(hasLossyConstruct('## T\n<!-- @meta{paginate=false, carry} -->')).toBe(false);
		expect(hasLossyConstruct('text\n<!-- @meta{pane=right} -->')).toBe(false);
	});
	it('a pane marker right under a list item locks the slide (the list would take it in)', () => {
		const { prose } = splitSlideDirectives('<!-- @meta{layout=split-compare} -->\n\n## T\n\n- a\n<!-- @meta{pane=right} -->\n\nb');
		expect(hasLossyConstruct(prose)).toBe(true);
	});
	it('a record holds settings only, so it moves past a note like any directive, and the note stays', () => {
		// Until 2026-11-20 a record could carry a speaker note, and lifting it reordered the slide's notes. A note is its
		// own comment now (engineering/decisions/2026-11-20-four-notes.md), so nothing in a record is order-bound.
		const { directives, prose } = splitSlideDirectives('## T\n\n<!-- @note{first} -->\n\ntext\n\n<!-- @meta{class=dark} -->');
		expect(directives).toEqual(['<!-- @meta{class=dark} -->']);
		expect(prose).toContain('<!-- @note{first} -->');
	});
	it('nothing after a pane marker moves out of its pane', () => {
		const slide = '<!-- @meta{layout=split-compare} -->\n\n## T\n\n<!-- @meta{pane=right} -->\n\n<!-- @meta{class=dark} -->\n\nbody\n\n<!-- @meta{pane=left} -->\n\nx';
		expect(splitSlideDirectives(slide).directives).toEqual(['<!-- @meta{layout=split-compare} -->']);
	});
	it('a setting between two list items stays, so the lists do not merge', () => {
		expect(splitSlideDirectives('## T\n\n1. a\n<!-- @meta{footer=z} -->\n\n1. b').directives).toEqual([]);
	});
	it('a setting under a list item that runs onto more lines stays too (the grader on #3136)', () => {
		for (const slide of [
			'## T\n\n- a\n  more\n<!-- @meta{footer=z} -->\n- b',
			'## T\n\n- a\nmore\n<!-- @meta{footer=z} -->\n- b',
			'## T\n\n- a\n\n  more\n\n<!-- @meta{footer=z} -->\n\n- b',
		])
			expect(splitSlideDirectives(slide).directives, slide).toEqual([]);
	});
	it('the second checker on #3136: lazy text, multi-line settings, and what ends a list', () => {
		const stays = [
			'## T\n\n- a\nlazy\n\n<!-- @meta{class=dark} -->\n\n- b', // a lazy line, then a blank line
			'## T\n\n- a\n  more\ntext\n\n<!-- @meta{class=dark} -->\n\n- b',
			'## T\n\n- a\n\n<!-- @meta{class=dark,\n  footer=y} -->\n\n- b', // a multi-line setting between two lists
			'## T\n\n- a\n\n<!-- @meta{footer=z} -->\n\n<!-- @meta{class=dark,\n  footer=y} -->\n\n- b',
			'## T\n\n- b\n- b\n\n  <!-- @meta{footer=ind} -->', // lifting it would draw the loose list tight
		];
		for (const slide of stays) expect(splitSlideDirectives(slide).directives, slide).toEqual([]);
		// A heading, a quote or a fence ends a list, so a setting under one is free to move and the slide stays editable.
		for (const slide of ['## T\n\n- a\n### H\n<!-- @meta{class=dark} -->\n- b', '## T\n\n- a\n> q\n<!-- @meta{class=dark} -->\n- b', '## T\n\n```\n- x\n```\n<!-- @meta{class=dark} -->\n- b']) {
			const { directives, prose } = splitSlideDirectives(slide);
			expect(directives, slide).toEqual(['<!-- @meta{class=dark} -->']);
			expect(hasLossyConstruct(prose), slide).toBe(false);
		}
	});
	it('the third review of #3136: a note in between, fences, and a bare directive under an item', () => {
		// A note between the item and the setting is taken into the item with it: the slide opens in Markdown.
		expect(hasLossyConstruct(splitSlideDirectives('## T\n\n- a\n<!-- speaker note -->\n<!-- @meta{class=dark} -->\n- b').prose)).toBe(true);
		// An unclosed `<!--` inside a fence is code: it does not hide the list above the setting.
		expect(splitSlideDirectives('## T\n\n```\n<!-- x\n```\n\n- a\n\n<!-- @meta{class=dark} -->\n\n- b').directives).toEqual([]);
		// A blank line inside an item's fence, or a closer indented past its opener, does not end the item (the fourth review).
		expect(splitSlideDirectives('## T\n\n- a\n  ```\n  x\n\n  y\n  ```\n\n<!-- @meta{class=dark} -->\n\n- b').directives).toEqual([]);
		expect(splitSlideDirectives('## T\n\n- a\n  ```\n  x\n    ```\n\n<!-- @meta{class=dark} -->\n\n- b').directives).toEqual([]);
		// A fence inside an item is the item's text: a setting after it, between two lists, stays.
		expect(splitSlideDirectives('## T\n\n- a\n  ```\n  x\n  ```\n\n<!-- @meta{class=dark} -->\n\n- b').directives).toEqual([]);
		// A carried record under an item lifts like any record, so the slide stays editable.
		expect(hasLossyConstruct(splitSlideDirectives('## T\n\n- c\n<!-- @meta{paginate=false, carry} -->\n\ntext').prose)).toBe(false);
	});
	it('a carried class kept in place does not pin a later local class (the local one wins in either order)', () => {
		// The carried one stays between two lists; the local one below the second list still moves.
		expect(splitSlideDirectives('## T\n\n- a\n\n<!-- @meta{class=dark, carry} -->\n\n- b\n\n<!-- @meta{class=light} -->').directives).toEqual(['<!-- @meta{class=light} -->']);
	});
	it('a setting under a paragraph that follows a list still moves', () => {
		expect(splitSlideDirectives('## T\n\n- a\n\npara\n<!-- @meta{footer=z} -->\n\n- b').directives).toEqual(['<!-- @meta{footer=z} -->']);
	});
});

describe('splitSlideDirectives on prose with no comment opener (the startup fast path, #3644)', () => {
	it('trims exactly as the full scan does: leading blank lines and trailing space, never a leading indent', () => {
		expect(splitSlideDirectives('\n\n## T\n\n- a\n\n')).toEqual({ directives: [], prose: '## T\n\n- a' });
		expect(splitSlideDirectives('  \n    code();\n\ntext  \n')).toEqual({ directives: [], prose: '    code();\n\ntext' });
	});
	it('agrees with the full scan once a comment the engine ignores is added', () => {
		const body = '\n## T\n\n    indented();\n\n- a\n';
		const fast = splitSlideDirectives(body);
		const scanned = splitSlideDirectives(`${body}\n    <!-- @meta{layout=kpi} -->\n`);
		expect(scanned.directives).toEqual([]);
		expect(scanned.prose.startsWith(fast.prose)).toBe(true);
	});
});
