import fs from 'node:fs';
import path from 'node:path';
import { deckModelStats } from '@laticent/segno-languages/markdown';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { makeLatticeDocAdapter } from '../../../../lib/core/lente-host.mjs';
import { scanMetaSource } from '../../../../lib/core/meta-scan.mjs';
import sectionSplit from '../../../../lib/core/section-source-split.js';
import { frontMatterBlockOf, slideBoundaries, splitSlideChunks } from '../../../../lib/core/slide-boundaries.mjs';
import { slideSourceHidden } from '../../../../lib/diagnostics/slice-equivalence-core.mjs';
import { addSlideAfter, deleteSlide, duplicateSlide, moveSlide } from '../../components/studio/deck-apply';
import { sectionsFromSlides } from '../../components/studio/present-sections';
import { splitSlides } from '../deck-lint';
import { createFocusHub } from '../fuoco/hub';
import { flatPart, partAt, partOfFlat, partText, unitText } from '../fuoco/outline';
import { buildDeckIndex, type DeckIndex, deckOutliner, indexStats, updateDeckIndex } from './deck-outline';

// The adapter's two test switches (lib/core/lente-host.mjs `makeLatticeDocAdapter`): the failing arm, and the rebuild path.
const SKIP_CLOSING_CHECK = makeLatticeDocAdapter({ skipClosingCheck: true });
const REBUILD = makeLatticeDocAdapter({ rebuild: true });
const SKIP_CARRY_WALK = makeLatticeDocAdapter({ skipCarryWalk: true });
const PARSE_SLIDES = makeLatticeDocAdapter({ parseSlides: true });
const TRUST_EVERY_KEY = makeLatticeDocAdapter({ trustEveryKey: true });

const { splitSourceToSections } = sectionSplit as { splitSourceToSections: (s: string) => string[] };
const ROOT = path.resolve(__dirname, '../../../..');

function corpus(): Array<[string, string]> {
	const out: Array<[string, string]> = [];
	for (const dir of ['examples', 'test/integration/baseline-decks']) {
		for (const f of fs.readdirSync(path.join(ROOT, dir))) if (f.endsWith('.md')) out.push([`${dir}/${f}`, fs.readFileSync(path.join(ROOT, dir, f), 'utf8')]);
	}
	return out;
}

// The shape two snapshots must agree on; ids are compared separately.
const shape = (ix: DeckIndex) => ({ bodyStart: ix.bodyStart, mode: ix.mode, seps: ix.seps, chunks: ix.doc.units.map((c) => [c.from, c.start, c.end, [...c.parts], c.opens]) });

describe('DeckIndex — agrees with the derivations it replaces', () => {
	const decks = corpus();

	it('reads a real corpus (the oracle is not vacuous)', () => {
		expect(decks.length).toBeGreaterThan(50);
	});

	it('chunk i is splitSlides(source)[i], on every committed deck', () => {
		for (const [name, src] of decks) {
			const ix = buildDeckIndex(src);
			const got = ix.units.map((_, i) => unitText(ix, i));
			expect(got, name).toEqual(splitSlides(src.slice(ix.bodyStart)));
		}
	});

	it("sections are the ENGINE's slides: the texts splitSourceToSections recovers, on every committed deck", () => {
		let headingSplitDecks = 0;
		for (const [name, src] of decks) {
			const ix = buildDeckIndex(src);
			const mine: string[] = [];
			ix.units.forEach((c, i) => {
				for (let k = 0; k < c.parts.length; k++) mine.push(partText(ix, i, k));
			});
			const engine = splitSourceToSections(src).filter(Boolean);
			expect(mine, name).toEqual(engine);
			if (ix.units.some((c) => c.parts.length > 1)) headingSplitDecks++;
		}
		// The property means something only if some committed deck actually splits on headings.
		expect(headingSplitDecks).toBeGreaterThan(0);
	});

	// The outline equals the rail (Lente §14 row 5). The slide rail marks a slide hidden with `slideSourceHidden`; the
	// Present rail groups the shown slides by divider, light or dark (present-sections.ts, lib/core/section-boundary.mjs). On every committed deck the outline's
	// slides, parts and hide marks are the slide rail's, and its reader sections are the Present rail's, with ONE named
	// difference: a hidden divider opens a section, untitled for readers (Lente §16 question 2), where the Present rail
	// folds its slides into the section before. examples/hidden-slides.md is the corpus's one such deck, pinned below.
	it('the outline equals the rail, on every committed deck', () => {
		let checked = 0;
		for (const [name, src] of decks) {
			const ix = buildDeckIndex(src);
			const outline = ix.doc.outline();
			const slides = outline.groups.flatMap((g) => g.units);
			expect(slides.map((u) => [u.id, u.parts, u.hidden]), name).toEqual(ix.units.map((u, i) => [u.id, u.parts.length, slideSourceHidden(unitText(ix, i))]));
			const shown = ix.units.map((_, i) => i).filter((i) => !slides[i].hidden);
			const rail = sectionsFromSlides(shown.map((i) => unitText(ix, i))).map((s) => [s.count, s.name || null]);
			const reader = ix.doc.outline({ reader: true }).groups.map((g) => [g.units.length, g.title]);
			if (name === 'examples/hidden-slides.md') {
				expect(rail).toEqual([
					[1, null],
					[5, 'How hiding works'],
				]);
				expect(reader).toEqual([
					[1, null],
					[3, 'How hiding works'],
					[2, null],
				]);
				continue;
			}
			expect(reader, name).toEqual(rail);
			checked++;
		}
		expect(checked).toBeGreaterThan(400);
	});

	// Opening a deck reads every slide's settings off the deck model; a keystroke re-reads the edited slide with its own
	// parse. The two readers agree on every committed deck: the same section openers and the same hide marks.
	it("the model's settings equal each slide's own parse, on every committed deck", () => {
		let openers = 0;
		for (const [name, src] of decks) {
			// The model's side is read in full before the parse side is built: both share the settings memo, and the parse
			// side overwrites it with what it parsed.
			const a = buildDeckIndex(src);
			const hiddenA = a.doc.outline().groups.flatMap((g) => g.units.map((u) => u.hidden));
			const b = buildDeckIndex(src, PARSE_SLIDES);
			expect(a.doc.units.map((u) => u.opens), name).toEqual(b.doc.units.map((u) => u.opens));
			expect(hiddenA, name).toEqual(b.doc.outline().groups.flatMap((g) => g.units.map((u) => u.hidden)));
			openers += a.doc.units.filter((u) => u.opens).length;
		}
		expect(openers).toBeGreaterThan(50);
	});

	it('an outline-style deck is three slides, not one (#1570)', () => {
		const ix = buildDeckIndex('# Title\n\n## One\n\nbody\n\n## Two\n');
		expect(ix.units.length).toBe(1);
		expect(ix.partBase[1]).toBe(3);
		expect(partText(ix, 0, 2)).toBe('## Two');
		expect(partAt(ix, ix.source.indexOf('body'))).toEqual({ unit: 0, part: 1 });
		expect(partOfFlat(ix, 2)).toEqual({ unit: 0, part: 2 });
		expect(flatPart(ix, 0, 1)).toBe(1);
	});

	it('a body that opens with a separator is parsed once, as the engine parses it', () => {
		// Before Fuoco, splitSlides stripped front matter a second time and read `---\n\n# A\n\n---`
		// as front matter: two slides became one for every slide operation (the checker's catch).
		const src = '---\nmarp: true\n---\n\n---\n\n# A\n\n---\n\n# B\n';
		const ix = buildDeckIndex(src);
		expect(ix.units.map((_, i) => unitText(ix, i))).toEqual(['# A', '# B']);
		expect(splitSlides(src.slice(ix.bodyStart))).toEqual(['# A', '# B']);
		expect(splitSourceToSections(src).filter(Boolean)).toEqual(['# A', '# B']);
	});

	it('a re-split under new parser rules keeps the revision of the same text', async () => {
		const { setBoundaryPluginsOff } = await import('../../../../lib/core/boundary-parser.mjs');
		const src = '# A\n\n$$\n\n---\n\n$$\n';
		const ix = buildDeckIndex(src);
		try {
			setBoundaryPluginsOff(['math']);
			const next = updateDeckIndex(ix, src);
			expect(next).not.toBe(ix);
			expect(next.rev).toBe(ix.rev);
			expect(next.units.length).not.toBe(ix.units.length);
		} finally {
			setBoundaryPluginsOff([]);
		}
	});

	it('split: rule keeps one section per chunk', () => {
		const ix = buildDeckIndex('---\nsplit: rule\n---\n\n# Title\n\n## One\n');
		expect(ix.mode).toBe('rule');
		expect(ix.partBase[ix.units.length]).toBe(1);
	});

	it('an eyebrow and directives travel with their heading', () => {
		const src = '# A\n\n<!-- @meta{layout=kpi} -->\n\n`EYEBROW`\n\n## B\n';
		const ix = buildDeckIndex(src);
		expect(partText(ix, 0, 1).startsWith('<!-- @meta{layout=kpi} -->')).toBe(true);
	});
});

// ── Incremental updates equal a full build ──────────────────────────────────────

const LINES = ['# Head', '## Sub', 'text line', '', '---', '***', '```', '~~~', '$$', '<div>', '</div>', 'Setext', '===', '- item', '> quote', '<!-- @meta{layout=kpi} -->', '`EYEBROW`', '| a | b |', '|---|---|', '    code', '- - -', '<!-- @meta{layout=divider} -->', '<!-- @meta{class=divider, carry} -->', '<!-- @meta{class=content, carry} -->', '<!-- @meta{layout=divider, variant=light} -->', '<!-- @meta{hide} -->'];
const deckArb = fc.tuple(fc.boolean(), fc.boolean(), fc.array(fc.constantFrom(...LINES), { minLength: 0, maxLength: 40 })).map(([fm, rule, lines]) => `${fm ? `---\ntheme: indaco\n${rule ? 'split: rule\n' : ''}---\n\n` : ''}${lines.join('\n')}\n`);
const editArb = fc.record({ at: fc.nat(), del: fc.nat({ max: 12 }), ins: fc.oneof(fc.constantFrom('\n---\n', '```\n', '# X\n', '\n', 'x', '\n\n', '=', '-', '<div>\n', '## Y\n', '<!-- @meta{class=divider, carry} -->\n', ', carry'), fc.string({ maxLength: 6 })) });
type Edit = { at: number; del: number; ins: string };
function apply(src: string, e: Edit): string {
	const at = e.at % (src.length + 1);
	return src.slice(0, at) + e.ins + src.slice(Math.min(src.length, at + e.del));
}

// Each failing arm's shrunk counterexample, run first so the arm goes red on run one whatever fast-check draws
// (#32, #34). Unseeded at 400 runs, the carry arm missed its counterexample in 2 of 200 seeds and went red on CI.
const PINNED: Record<'closing' | 'trust' | 'carry', [string, Edit[]]> = {
	closing: ['---\n', [{ at: 0, del: 0, ins: ' ' }]],
	trust: ['<!-- @meta{layout=divider} -->\n', [{ at: 4, del: 0, ins: '!' }]],
	// Slide one gains a carried class, so slide two's sections change: the walk past the edit must re-read slide two.
	// Not fast-check's shrink: that one failed only while the settings memo held slides from earlier runs.
	carry: ['# A\n\n---\n\n# B\n\n## C\n', [{ at: 0, del: 0, ins: '<!-- @meta{class=divider, carry} -->\n' }]],
};
const ARM_SEED = 4077;

// The property every arm shares: an index updated edit by edit equals a full build of the same text.
const agreesWithFullBuild = (adapter?: ReturnType<typeof makeLatticeDocAdapter>) =>
	fc.property(deckArb, fc.array(editArb, { minLength: 1, maxLength: 12 }), (deck, edits) => {
		let ix = buildDeckIndex(deck, adapter);
		let src = deck;
		for (const e of edits) {
			src = apply(src, e);
			ix = updateDeckIndex(ix, src);
			expect(shape(ix)).toEqual(shape(buildDeckIndex(src)));
		}
	});
// A failing arm: the pinned counterexample first, then a seeded draw, so a miss cannot depend on the run.
const armOptions = (pinned: [string, Edit[]]) => ({ examples: [pinned], seed: ARM_SEED, numRuns: Number(process.env.FUOCO_RUNS || 400) });

describe('DeckIndex — incremental update', () => {
	it('equals a full build of the same text, over random decks and edit sequences', () => {
		fc.assert(agreesWithFullBuild(), { examples: Object.values(PINNED), numRuns: Number(process.env.FUOCO_RUNS || 400) });
	});

	it('two counterexamples a separator shortcut by line number got wrong stay right', () => {
		// Comparing the kept separators by LINE instead of by character range accepted both; recorded so it cannot return.
		const cases: [string, { at: number; del: number; ins: string }[]][] = [
			['===\n---\n- item\n---\n`EYEBROW`\ntext line\n# Head\n', [{ at: 1342883304, del: 6, ins: '-' }, { at: 0, del: 0, ins: '' }]],
			['# Head\n- - -\n', [{ at: 0, del: 7, ins: '-' }, { at: 0, del: 0, ins: '\n---\n' }]],
		];
		for (const [deck, edits] of cases) {
			let ix = buildDeckIndex(deck);
			let src = deck;
			for (const e of edits) {
				src = apply(src, e);
				ix = updateDeckIndex(ix, src);
				expect(shape(ix)).toEqual(shape(buildDeckIndex(src)));
			}
		}
	});

	it('FAILING ARM: without the closing-separator check the same property goes red', () => {
		expect(() => fc.assert(agreesWithFullBuild(SKIP_CLOSING_CHECK), armOptions(PINNED.closing))).toThrow();
	});

	it('FAILING ARM: trusting every one-slide key to keep its settings makes sections go wrong', () => {
		expect(() => fc.assert(agreesWithFullBuild(TRUST_EVERY_KEY), armOptions(PINNED.trust))).toThrow();
	});

	let typingRun = 0;
	it('typing prose in a slide with records parses nothing for its sections; typing in a record does', () => {
		// The settings memo is module-wide and keyed by slide text: a title no earlier run typed keeps the count honest on a repeat.
		const src = `<!-- @meta{class=divider, carry} -->\n\n# Results ${++typingRun}\n\nRevenue grew in every region.\n\n---\n\n# Next\n`;
		let ix = buildDeckIndex(src);
		const before = indexStats.settingsParses;
		let at = ix.source.indexOf('every') + 2;
		for (const ch of 'quickly ') {
			const next = `${ix.source.slice(0, at)}${ch}${ix.source.slice(at)}`;
			ix = updateDeckIndex(ix, next, { span: { from: at, toA: at, toB: at + 1 } });
			at++;
		}
		expect(indexStats.settingsParses).toBe(before);
		at = ix.source.indexOf('carry');
		const next = `${ix.source.slice(0, at)}x${ix.source.slice(at)}`;
		ix = updateDeckIndex(ix, next, { span: { from: at, toA: at, toB: at + 1 } });
		expect(indexStats.settingsParses).toBe(before + 1);
		expect(shape(ix)).toEqual(shape(buildDeckIndex(ix.source)));
	});

	it('FAILING ARM: without re-reading the slides a carried class reaches, sections go wrong', () => {
		expect(() => fc.assert(agreesWithFullBuild(SKIP_CARRY_WALK), armOptions(PINNED.carry))).toThrow();
	});

	it('a keystroke updates the deck model the index holds: no parse from nothing', () => {
		const src = fs.readFileSync(path.join(ROOT, 'test/integration/baseline-decks/gallery.md'), 'utf8');
		let ix = buildDeckIndex(src);
		let text = src;
		const before = { ...deckModelStats };
		// Ten keystrokes in the gallery's middle slide, each with the editor's span.
		for (let i = 0; i < 10; i++) {
			const at = text.indexOf('\n', Math.floor(text.length / 2));
			const next = `${text.slice(0, at)}x${text.slice(at)}`;
			ix = updateDeckIndex(ix, next, { span: { from: at, toA: at, toB: at + 1 } });
			text = next;
		}
		expect(deckModelStats.full - before.full).toBe(0);
		expect(deckModelStats.incremental - before.incremental).toBe(10);
		expect(shape(ix)).toEqual(shape(buildDeckIndex(text)));
	});

	it('a Studio keystroke: importing the outline installs the deriver, and its readers parse nothing from nothing', () => {
		// The boundary readers of one keystroke, in the Studio's order: the outline's index, the comment scan
		// (`chunkBoundaryLines` of the editor's body, through `scanMetaSource`) and the preview's `editorSample`, which
		// StudioShell rebuilds from trimmed chunks. Before, the scan and the preview each missed the boundary memo and
		// parsed the deck from nothing: 2 full parses per keystroke. NOTHING HERE INSTALLS THE DERIVER: importing
		// deck-outline.ts does (`setBoundaryDeriver(deriveFromNearest)` at its top), as it does in the editors, so this
		// fails if that line goes. In the browser the lint core is a separate bundle with its own copy of the reader
		// (tools/build-playground.js); here, in one Node module graph, the scan shares the outline's copy.
		const src = fs.readFileSync(path.join(ROOT, 'test/integration/baseline-decks/gallery.md'), 'utf8');
		const sampleOf = (t: string) => {
			const fm = frontMatterBlockOf(t);
			return fm + (splitSlideChunks(t.slice(fm.length)) as { chunks: string[] }).chunks.map((c) => c.trim()).join('\n\n---\n\n');
		};
		let ix = buildDeckIndex(src);
		let text = src;
		scanMetaSource(text);
		slideBoundaries(sampleOf(text));
		const before = { ...deckModelStats };
		for (let i = 0; i < 10; i++) {
			const at = text.indexOf('\n', Math.floor(text.length / 2));
			const next = `${text.slice(0, at)}x${text.slice(at)}`;
			ix = updateDeckIndex(ix, next, { span: { from: at, toA: at, toB: at + 1 } });
			scanMetaSource(next);
			slideBoundaries(sampleOf(next));
			text = next;
		}
		expect(deckModelStats.full - before.full).toBe(0);
		// One incremental update per reader: the outline's model, the scan's body and the preview's sample are three
		// strings (the Studio's front-matter reader keeps the blank lines after `---` out of the outline's body, the
		// engine's split keeps them in the scan's), each one slide away from what the same reader asked a keystroke ago.
		expect(deckModelStats.incremental - before.incremental).toBe(30);
	});

	it('a keystroke inside one slide of a large deck rebuilds the units of one region, not the deck', () => {
		const src = fs.readFileSync(path.join(ROOT, 'test/integration/baseline-decks/gallery.md'), 'utf8');
		const ix = buildDeckIndex(src);
		const at = src.indexOf('\n', Math.floor(src.length / 2));
		const before = { ...indexStats };
		const next = updateDeckIndex(ix, `${src.slice(0, at)}x${src.slice(at)}`);
		expect(indexStats.incremental - before.incremental).toBe(1);
		expect(indexStats.full - before.full).toBe(0);
		expect(indexStats.regionChars - before.regionChars).toBeLessThan(src.length / 20);
		// Every chunk keeps its id across a keystroke.
		expect(next.units.map((c) => c.id)).toEqual(ix.units.map((c) => c.id));
	});

	it('a span that does not describe the edit is ignored, not trusted', () => {
		const ix = buildDeckIndex('# A\n\n---\n\n# B\n');
		const next = updateDeckIndex(ix, '# A\n\n---\n\n# BB\n', { span: { from: 0, toA: 1, toB: 1 } });
		expect(shape(next)).toEqual(shape(buildDeckIndex('# A\n\n---\n\n# BB\n')));
	});

	it('identical text returns the same snapshot', () => {
		const ix = buildDeckIndex('# A\n\n---\n\n# B\n');
		expect(updateDeckIndex(ix, '# A\n\n---\n\n# B\n')).toBe(ix);
	});
});

describe('DeckIndex — stable ids', () => {
	const deck = '# A\n\n---\n\n# B\n\n---\n\n# C\n';
	it('typing a separator inside a slide keeps the first half and mints the second', () => {
		const ix = buildDeckIndex(deck);
		const at = deck.indexOf('# B') + 3;
		const ins = '\n\n---\n\n# B2';
		const next = updateDeckIndex(ix, `${deck.slice(0, at)}${ins}${deck.slice(at)}`, { span: { from: at, toA: at, toB: at + ins.length } });
		expect(next.units.length).toBe(4);
		expect(next.units[0].id).toBe(ix.units[0].id);
		expect(next.units[1].id).toBe(ix.units[1].id);
		expect(next.units[3].id).toBe(ix.units[2].id);
		expect(new Set(next.units.map((c) => c.id)).size).toBe(4);
	});
	it('a duplicated slide gets a new id; the original keeps its own', () => {
		const ix = buildDeckIndex(deck);
		const at = deck.indexOf('---\n\n# C');
		const ins = '---\n\n# B\n\n';
		const next = updateDeckIndex(ix, `${deck.slice(0, at)}${ins}${deck.slice(at)}`, { span: { from: at, toA: at, toB: at + ins.length } });
		expect(next.units.map((c) => unitText(next, next.units.indexOf(c)))).toEqual(['# A', '# B', '# B', '# C']);
		expect(next.units[1].id).toBe(ix.units[1].id);
		expect(next.units[2].id).not.toBe(ix.units[1].id);
		expect(next.units[3].id).toBe(ix.units[2].id);
	});
	it('deleting a separator merges into the slide above, which keeps its id', () => {
		const ix = buildDeckIndex(deck);
		const next = updateDeckIndex(ix, deck.replace('\n\n---\n\n# B', '\n\n# B'));
		expect(next.units.length).toBe(2);
		expect(next.units[0].id).toBe(ix.units[0].id);
		expect(next.units[1].id).toBe(ix.units[2].id);
	});
});

// A SLIDE'S ID FOLLOWS THE SLIDE through a structural edit (engineering/decisions/2026-10-27-slide-structure-strip.md §10).
// By offset alone, deleting B handed B's id to C and adding after B handed C's id to the new slide; the focus hub
// re-places a viewer by id, so a Live viewer on C landed on the wrong slide. `moved` from the slide ops is the answer key.
describe('DeckIndex — ids follow the slide through structural edits', () => {
	const deck = '# A\n\na\n\n---\n\n# B\n\nb\n\n---\n\n# C\n\n## C1\n\nx\n\n## C2\n\ny\n\n---\n\n# D\n\nd\n\n---\n\n# E\n\ne\n';
	const keeps = (src: string, r: { source: string; moved?: number[] }, path: 'incremental' | 'full') => {
		const ix = buildDeckIndex(src, path === 'full' ? REBUILD : undefined);
		const next = updateDeckIndex(ix, r.source);
		(r.moved ?? []).forEach((to, from) => {
			if (to >= 0) expect(next.units[to].id, `${path}: slide ${from} → ${to}`).toBe(ix.units[from].id);
		});
		const ids = next.units.map((u) => u.id);
		expect(new Set(ids).size).toBe(ids.length);
	};

	it('delete, add, move and duplicate each keep every surviving slide its own id', () => {
		for (const path of ['incremental', 'full'] as const) {
			keeps(deck, deleteSlide(deck, 1), path);
			keeps(deck, addSlideAfter(deck, 1), path);
			keeps(deck, moveSlide(deck, 1, 3), path);
			keeps(deck, duplicateSlide(deck, 1), path);
		}
	});

	it('a typing that removes the focused slide lands where Lente says, through the outline (§10.3)', () => {
		// Cut B and C with the reader on C: Lente lands on the slide now at the first removed one's place (D); the
		// hub's own fallback, the old position, would have picked E.
		const hub = createFocusHub({ outliner: deckOutliner, scheduler: { frame: (cb) => cb(), idle: (cb) => cb() } });
		hub.update(deck);
		const ids = (hub.outline() as DeckIndex).units.map((u) => u.id);
		hub.go('rail', { unitIndex: 2 });
		const cut = deck.replace(/# B[\s\S]*?(?=# D)/, '');
		hub.update(cut, { by: 'shell' });
		const ix = hub.outline() as DeckIndex;
		expect(ix.change?.slides.removed).toEqual([ids[1], ids[2]]);
		expect(ix.land).toBe(ix.change?.land);
		expect(hub.get().unit).toBe(ids[3]);
		expect(hub.get().unitIndex).toBe(1);
	});

	it('the slide a viewer is on is still found by its id after a peer adds a slide before it', () => {
		const ix = buildDeckIndex(deck);
		const charlie = ix.units[2].id;
		const next = updateDeckIndex(ix, addSlideAfter(deck, 1).source);
		expect(unitText(next, next.units.findIndex((u) => u.id === charlie))).toMatch(/^# C/);
	});

	it('a reader whose caret sits at the top of a slide stays on it when a slide is added just before it', () => {
		// A view puts the caret at the top of the slide it shows (its first character, or the blank line above it). An
		// insertion there leaves `mapOffset`'s caret on the near side, in the NEW slide; the hub moves it to the top of the
		// slide the reader was on, which its id still names.
		const sched = { frame: (f: () => void) => f(), idle: (f: () => void) => f() };
		for (const at of ['start', 'from'] as const) {
			const hub = createFocusHub({ outliner: deckOutliner, scheduler: sched });
			hub.update(deck);
			const c = (hub.outline() as DeckIndex).units[2];
			hub.report('markdown', { head: at === 'start' ? c.start : c.from });
			hub.update(addSlideAfter(deck, 1).source);
			const f = hub.get();
			expect(unitText(hub.outline() as DeckIndex, f.unitIndex), `caret at ${at}`).toMatch(/^# C/);
		}
	});

	it('a reader at the top of a slide that a peer merges into the one above stays with its text', () => {
		// The slide's id is gone, so the hub must not move the caret to the "top" of whatever now sits at its index.
		const sched = { frame: (f: () => void) => f(), idle: (f: () => void) => f() };
		for (const at of ['start', 'from'] as const) {
			const hub = createFocusHub({ outliner: deckOutliner, scheduler: sched });
			hub.update(deck);
			const c = (hub.outline() as DeckIndex).units[2];
			hub.report('markdown', { head: at === 'start' ? c.start : c.from });
			const cut = deck.indexOf('\n---\n\n# C');
			hub.update(deck.slice(0, cut) + deck.slice(cut + '\n---\n'.length));
			expect(unitText(hub.outline() as DeckIndex, hub.get().unitIndex), `caret at ${at}`).toMatch(/^# B[\s\S]*# C/);
		}
	});

	it('typing in a slide that has an identical copy keeps both their ids, on both paths', () => {
		// `$$` forces the full rebuild on every keystroke (a forward-scanning rule), the path where text alone would match
		// the untouched copy to the edited original's old text.
		const math = '# A\n\na\n\n---\n\n# B\n\n$$\nx\n$$\n\n---\n\n# C\n\nc\n';
		for (const src of [math, deck]) {
			const dup = duplicateSlide(src, 1).source;
			const ix = buildDeckIndex(dup);
			const at = ix.units[1].start + '# B'.length;
			const typed = `${dup.slice(0, at)}!${dup.slice(at)}`;
			const next = updateDeckIndex(ix, typed);
			expect(next.units[1].id, 'the edited original').toBe(ix.units[1].id);
			expect(next.units[2].id, 'the untouched copy').toBe(ix.units[2].id);
		}
	});

	it('holds on random decks and random ops', () => {
		fc.assert(
			fc.property(fc.integer({ min: 2, max: 7 }), fc.nat(), fc.nat(), fc.constantFrom('move', 'delete', 'add', 'dup'), fc.boolean(), (n, a, b, op, full) => {
				const src = Array.from({ length: n }, (_, k) => `# S${k}\n\ntext ${k}`).join('\n\n---\n\n');
				const i = a % n;
				const j = b % n;
				const r = op === 'move' ? moveSlide(src, i, j) : op === 'delete' ? deleteSlide(src, i) : op === 'add' ? addSlideAfter(src, i) : duplicateSlide(src, i);
				keeps(src, r, full ? 'full' : 'incremental');
			}),
			{ numRuns: 300 },
		);
	});
});

describe('DeckIndex — forward-scanning plugin rules', () => {
	it('a `$$` closer added slides below an opener rebuilds rather than answering from the region', () => {
		const deck = '$$\n$$\n# Head\n\n---\n\n$$\n';
		const ix = buildDeckIndex(deck);
		const next = `\n---\n\n${deck.slice(2)}`;
		expect(shape(updateDeckIndex(ix, next))).toEqual(shape(buildDeckIndex(next)));
	});
});

describe('a BOM-led deck: the outline splits as the engine does (3042-p3)', () => {
	it('front matter under a BOM is settings, not a slide', () => {
		const src = '\uFEFF---\ntheme: x\n---\n\n# A\n';
		const index = buildDeckIndex(src);
		expect(index.units.map((u) => src.slice(u.start, u.end).trim())).toEqual(['# A']);
		expect(sectionSplit.splitSourceToSections(src).length).toBe(index.units.length);
	});
	it('a break under a BOM with no front matter is a break', () => {
		// No closing `---`, so no front matter: the engine drops the BOM and reads a break, then one slide.
		const src = '\uFEFF---\n\n# A\n';
		const index = buildDeckIndex(src);
		expect(index.units.map((u) => src.slice(u.start, u.end).trim())).toEqual(['# A']);
		expect(sectionSplit.splitSourceToSections(src).length).toBe(index.units.length);
	});
});
