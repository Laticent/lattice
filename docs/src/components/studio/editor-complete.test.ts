import { createRequire } from 'node:module';
// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.

import { readFileSync } from 'node:fs';
import { CompletionContext, type CompletionResult, type CompletionSource } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { playgroundCompletionSources } from '@/playground/complete.js';
// The engine's lint vocabulary (CommonJS) — the value lists the editor completes against.
import { buildVocab } from '../../../../lib/authoring/lint.js';
import lintCore from '../../../../lib/authoring/lint-core.js';
import { altFromAssetName, FRONT_MATTER_KEYS, frontMatterKeyAt, frontMatterKeysSet, inCollageSlide, inlineCodeCompletion, makeAssetCompletion, makeStudioCompletion, positionCompletionInfo, registerValueLists, studioCompletionSources, termFieldCompletion, VOCAB_VALUE_FIELDS, withLazyInlineCore } from './editor-complete';

const COMPS = [
	{ name: 'kpi', bucket: 'inventory', description: 'Key metrics' },
	{ name: 'quote', bucket: 'statement', description: 'A pull quote' },
];
const src = makeStudioCompletion(COMPS);

function complete(doc: string, pos = doc.length) {
	const state = EditorState.create({ doc });
	return src(new CompletionContext(state, pos, true));
}
const labels = (r: ReturnType<typeof complete>) => (r ? r.options.map((o) => o.label) : []);

describe('makeStudioCompletion', () => {
	it('completes component names in a record\'s class value', () => {
		const r = complete('<!-- @meta{class=');
		expect(labels(r)).toEqual(['kpi', 'quote']);
	});

	it('completes a partially-typed component name', () => {
		const r = complete('<!-- @meta{class=kp');
		expect(labels(r)).toContain('kpi');
		// `from` points at the start of the partial word so it replaces, not appends.
		expect(r?.from).toBe('<!-- @meta{class='.length);
	});

	it('leaves fenced-block languages to the shared source (context-sources.js)', () => {
		expect(complete('```')).toBeNull();
	});

	it('completes front-matter keys inside the --- block', () => {
		const r = complete('---\nsi', 6);
		expect(labels(r)).toContain('size');
		expect(labels(r)).toContain('pagination');
		expect(labels(r)).not.toContain('paginate');
	});

	it('completes the finish-override + drawing keys in the --- block', () => {
		expect(labels(complete('---\nfinish-o', 11))).toContain('finish-override');
		expect(labels(complete('---\ndraw', 8))).toContain('drawing');
	});

	it('completes finish: VALUES — built-ins bare, saved finishes PREFIXED', () => {
		// The caller passes the exact value vocabulary: built-ins bare, saved prefixed.
		const withFinishes = makeStudioCompletion(COMPS, ['atrium', 'halo', 'finish-my-brand']);
		const done = (doc: string, pos = doc.length) => {
			const r = withFinishes(new CompletionContext(EditorState.create({ doc }), pos, true));
			return r ? r.options.map((o) => o.label) : [];
		};
		expect(done('---\nfinish: at')).toContain('atrium'); // built-in stays bare
		expect(done('---\nfinish: finish-my')).toContain('finish-my-brand'); // saved offered prefixed
		// only on a finish: line, and not out in prose
		expect(done('Just prose finish: at', 21)).toEqual([]);
	});

	it('completes a finish CLASS after the component, never in the component slot', () => {
		// 3rd arg is the `_class:` class vocabulary (all already `finish-` prefixed).
		const withFinishes = makeStudioCompletion(COMPS, [], ['finish-atrium', 'finish-shu']);
		const done = (doc: string, pos = doc.length) => {
			const r = withFinishes(new CompletionContext(EditorState.create({ doc }), pos, true));
			return r ? r.options.map((o) => o.label) : [];
		};
		// The first word is a component — a finish is not one.
		expect(done('<!-- @meta{class=')).toEqual(['kpi', 'quote']);
		// A finish is offered once the component is named…
		expect(done('<!-- @meta{class=quote finish-')).toContain('finish-shu');
		// …and only one: picking a finish takes the rest off the menu.
		expect(done('<!-- @meta{class=quote finish-shu ')).not.toContain('finish-atrium');
		// `from` replaces just the current token, not the whole line.
		const r = withFinishes(new CompletionContext(EditorState.create({ doc: '<!-- @meta{class=quote finish-sh' }), 28, true));
		expect(r?.from).toBe('<!-- @meta{class=quote '.length);
	});

	it('completes universal modifiers after the component, and falls back when the first word matches no component', () => {
		const withMods = makeStudioCompletion(COMPS, [], [], { modifiers: ['dark', 'light', 'numbered'] });
		const done = (doc: string, pos = doc.length) => {
			const r = withMods(new CompletionContext(EditorState.create({ doc }), pos, true));
			return r ? r.options.map((o) => o.label) : [];
		};
		// First word: components only.
		expect(done('<!-- @meta{class=')).toEqual(['kpi', 'quote']);
		// A first word that names no component falls back to modifiers (`_class: dark`).
		expect(done('<!-- @meta{class=da')).toContain('dark');
		expect(done('<!-- @meta{class=da')).not.toContain('kpi');
		// A later word offers modifiers, never another component.
		expect(done('<!-- @meta{class=quote li')).toContain('light');
		expect(done('<!-- @meta{class=quote ')).not.toContain('kpi');
	});

	describe('the first word, as CodeMirror re-asks while you type', () => {
		// CodeMirror keeps a result while `validFor` matches the typed text and only
		// calls the source again once it stops matching. A plain word pattern froze
		// the component list, so `dark` never reached the fallback.
		const CAT = ['radar', 'agenda', 'kpi', 'content'].map((name) => ({ name, bucket: 'x', description: '' }));
		const s = makeStudioCompletion(CAT, [], [], { modifiers: ['dark', 'light'] });
		const at = (doc: string) => s(new CompletionContext(EditorState.create({ doc }), doc.length, true));
		const validFor = (r: ReturnType<typeof at>, text: string) => {
			const v = r?.validFor;
			return typeof v === 'function' ? v(text, 0, text.length, EditorState.create({ doc: '' })) : !!v?.test(text);
		};

		it('keeps the component list only while the text still names a component', () => {
			const r = at('<!-- @meta{class=d');
			expect(r?.options.map((o) => o.label)).toContain('radar');
			expect(validFor(r, 'dar')).toBe(true); // `radar` — still a component
			expect(validFor(r, 'dark')).toBe(false); // names none: CodeMirror must re-ask
		});

		it('then offers the modifiers, and keeps them while the text names no component', () => {
			const r = at('<!-- @meta{class=dark');
			expect(r?.options.map((o) => o.label)).toContain('dark');
			expect(validFor(r, 'darkx')).toBe(true);
			expect(validFor(r, 'k')).toBe(false); // back to naming a component
		});
	});

	describe('where the slide ends', () => {
		const CAT = [{ name: 'content', bucket: 'statement', description: '', surfaces: ['slide', 'heading'] }];
		const VOCAB = { modifierGroups: [{ name: 'table', label: 'Table', tokens: ['table-fill'], surface: 'table' }], exclusiveAxes: {} };
		const s = makeStudioCompletion(CAT, [], [], { vocab: VOCAB });
		const labels = (doc: string) => (s(new CompletionContext(EditorState.create({ doc }), doc.split('\n')[0].length, true))?.options ?? []).map((o) => o.label);
		const table = '| a | b |\n|---|---|\n| 1 | 2 |';

		it('a second heading starts the next slide under the default heading split', () => {
			expect(labels(`<!-- @meta{class=content \n\n## A\n\ntext\n\n## B\n\n${table}\n`)).not.toContain('table-fill');
			expect(labels(`<!-- @meta{class=content \n\n## A\n\n${table}\n`)).toContain('table-fill');
		});

		it('under `split: rule` only a `---` ends it', () => {
			const doc = `---\nsplit: rule\n---\n\n<!-- @meta{class=content \n\n## A\n\n## B\n\n${table}\n`;
			const line = '<!-- @meta{class=content ';
			const pos = doc.indexOf(line) + line.length;
			const r = s(new CompletionContext(EditorState.create({ doc }), pos, true));
			expect(r?.options.map((o) => o.label)).toContain('table-fill');
		});

		it('a heading ABOVE the directive is this slide\'s own, so the next one below ends it', () => {
			const doc = `## A\n\n<!-- @meta{class=content \n\ntext\n\n## B\n\n${table}\n`;
			const line = '<!-- @meta{class=content ';
			const r = s(new CompletionContext(EditorState.create({ doc }), doc.indexOf(line) + line.length, true));
			expect((r?.options ?? []).map((o) => o.label)).not.toContain('table-fill');
		});

		it('a setext `===` heading starts the next slide too', () => {
			expect(labels(`<!-- @meta{class=content \n\n## A\n\nB\n===\n\n${table}\n`)).not.toContain('table-fill');
		});

		it('reads `split:` case-insensitively, as the engine does', () => {
			const doc = `---\nsplit: Rule\n---\n\n<!-- @meta{class=content \n\n## A\n\n## B\n\n${table}\n`;
			const line = '<!-- @meta{class=content ';
			const r = s(new CompletionContext(EditorState.create({ doc }), doc.indexOf(line) + line.length, true));
			expect((r?.options ?? []).map((o) => o.label)).toContain('table-fill');
		});

		it('a `---` inside a fenced block is code, not a slide break', () => {
			expect(labels(`<!-- @meta{class=content \n\n\`\`\`yaml\n---\n\`\`\`\n\n${table}\n`)).toContain('table-fill');
		});
	});

	describe('surfaces, slide content and usage', () => {
		const CAT = [
			{ name: 'content', bucket: 'statement', description: 'Default', surfaces: ['slide', 'heading'] },
			{ name: 'big-number', bucket: 'statement', description: 'One number', surfaces: ['slide'], modifierUsage: { dark: 9 } },
			{ name: 'cards-grid', bucket: 'inventory', description: 'Cards', surfaces: ['slide', 'heading', 'card-row'] },
		];
		const VOCAB = {
			modifierGroups: [
				{ name: 'mood', label: 'Canvas', tokens: ['dark', 'light'], exclusive: true },
				{ name: 'chrome', label: 'Chrome', tokens: ['silent', 'no-footer'] },
				{ name: 'heading-rule', label: 'Heading rule', tokens: ['no-heading-rule'], surface: 'heading' },
				{ name: 'table', label: 'Table', tokens: ['table-fill'], surface: 'table' },
				{ name: 'cards', label: 'Card spacing', tokens: ['align-spread'], surface: 'card-row' },
			],
			exclusiveAxes: {},
			modifierUsage: { silent: 200, 'no-footer': 1 },
		};
		const s = makeStudioCompletion(CAT, [], [], { vocab: VOCAB });
		const done = (doc: string, line = doc.split('\n')[0]) => {
			const r = s(new CompletionContext(EditorState.create({ doc }), line.length, true));
			return r ? r.options : [];
		};
		const labels = (doc: string) => done(doc).map((o) => o.label);

		it('offers a slide-level modifier everywhere and a component-level one only where its surface exists', () => {
			expect(labels('<!-- @meta{class=big-number ')).toContain('silent');
			expect(labels('<!-- @meta{class=big-number ')).not.toContain('no-heading-rule');
			expect(labels('<!-- @meta{class=content ')).toContain('no-heading-rule');
			expect(labels('<!-- @meta{class=content ')).not.toContain('align-spread');
			expect(labels('<!-- @meta{class=cards-grid ')).toContain('align-spread');
		});

		it('turns on a content surface when the slide actually contains it', () => {
			expect(labels('<!-- @meta{class=content ')).not.toContain('table-fill');
			const withTable = '<!-- @meta{class=content \n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
			expect(labels(withTable)).toContain('table-fill');
			// …and ranks it ahead of the slide-level groups, because it acts on what is there.
			const opts = done(withTable) as { label: string; section?: { rank: number } }[];
			const rankOf = (l: string) => opts.find((o) => o.label === l)?.section?.rank ?? 99;
			expect(rankOf('table-fill')).toBeLessThan(rankOf('dark'));
			// A slide break ends the slide: a table on the NEXT slide does not count.
			expect(labels('<!-- @meta{class=content \n\n---\n\n| a | b |\n|---|---|\n')).not.toContain('table-fill');
		});

		it('floats the modifiers authors use most to the top of their section', () => {
			const opts = done('<!-- @meta{class=content ') as { label: string; boost?: number }[];
			const boost = (l: string) => opts.find((o) => o.label === l)?.boost ?? 0;
			expect(boost('silent')).toBeGreaterThan(boost('no-footer'));
			// Use after THIS component weighs more than use overall.
			const bn = done('<!-- @meta{class=big-number ') as { label: string; boost?: number }[];
			expect(bn.find((o) => o.label === 'dark')?.boost ?? 0).toBeGreaterThan(0);
		});

		it('adds the surfaces a variant on the line brings, and keeps a measured-inert surface hidden', () => {
			const cat = [
				{ name: 'kpi', bucket: 'evidence', description: 'KPIs', variants: ['ops'], surfaces: ['slide', 'heading'], variantSurfaces: { ops: ['card-surface'] }, inertSurfaces: ['table'] },
			];
			const vocab = { ...VOCAB, modifierGroups: [...VOCAB.modifierGroups, { name: 'card-lift', label: 'Card lift', tokens: ['card-lift-on'], surface: 'card-surface' }] };
			const k = makeStudioCompletion(cat, [], [], { vocab });
			const at = (doc: string, line = doc.split('\n')[0]) => (k(new CompletionContext(EditorState.create({ doc }), line.length, true))?.options ?? []).map((o) => o.label);
			expect(at('<!-- @meta{class=kpi ')).not.toContain('card-lift-on');
			expect(at('<!-- @meta{class=kpi ops ')).toContain('card-lift-on');
			// A table on the slide does not bring back modifiers measured to do nothing here.
			expect(at('<!-- @meta{class=kpi \n\n| a | b |\n|---|---|\n')).not.toContain('table-fill');
		});

		it('offers every group on a component with no surface data (a local component)', () => {
			const local = makeStudioCompletion([{ name: 'mine', bucket: 'local', description: '' }], [], [], { vocab: VOCAB });
			const r = local(new CompletionContext(EditorState.create({ doc: '<!-- @meta{class=mine ' }), '<!-- @meta{class=mine '.length, true));
			expect(r?.options.map((o) => o.label)).toContain('align-spread');
		});
	});

	describe('positional record class completion from the manifest', () => {
		const CAT = [
			{ name: 'content', bucket: 'statement', description: 'Default', excludedModifiers: [] },
			{
				name: 'map', bucket: 'chart', description: 'A map',
				variants: ['world', 'us', 'highlight'],
				variantAxes: [{ label: 'Basemap', exclusive: true, members: ['world', 'us'] }],
				familyModifiers: ['canvas'],
				excludedModifiers: ['table-fill', 'insight-key', 'insight-why'],
			},
		];
		const VOCAB = {
			modifierGroups: [
				{ name: 'mood', label: 'Canvas', tokens: ['dark', 'light'], exclusive: true },
				{ name: 'insight', label: 'Insight label', tokens: ['insight-key', 'insight-why'], exclusive: true },
				{ name: 'table', label: 'Table', tokens: ['no-table-stripes', 'table-fill'] },
				{ name: 'decoration', label: 'Decoration', tokens: ['tint-corner'], follows: { 'tint-corner': ['at-tl', 'at-br'] } },
				{ name: 'aliases', label: 'Aliases', tokens: ['mirror'], offer: false },
			],
			exclusiveAxes: {},
		};
		const s = makeStudioCompletion(CAT, [], [], { vocab: VOCAB });
		const done = (doc: string) => {
			const r = s(new CompletionContext(EditorState.create({ doc }), doc.length, true));
			return r ? r.options.map((o) => o.label) : [];
		};

		it('offers the component\'s own variants first, then family, then universal groups', () => {
			const got = done('<!-- @meta{class=map ');
			expect(got.slice(0, 4)).toEqual(['world', 'us', 'highlight', 'canvas']);
			expect(got).toContain('dark');
		});

		it('drops what the manifest excludes and the never-offered aliases', () => {
			const got = done('<!-- @meta{class=map ');
			expect(got).not.toContain('table-fill');
			expect(got).not.toContain('insight-key');
			expect(got).toContain('no-table-stripes');
			expect(got).not.toContain('mirror');
		});

		it('offers one member per exclusive axis — component axes and registry axes alike', () => {
			expect(done('<!-- @meta{class=map us ')).not.toContain('world');
			expect(done('<!-- @meta{class=map dark ')).not.toContain('light');
			expect(done('<!-- @meta{class=map us ')).toContain('highlight');
		});

		it('offers a dependent only after its lead, and leads with it', () => {
			expect(done('<!-- @meta{class=map ')).not.toContain('at-tl');
			expect(done('<!-- @meta{class=map tint-corner ').slice(0, 2)).toEqual(['at-tl', 'at-br']);
		});

		it('opens no menu on a bare space — the default look is writing nothing', () => {
			const at = (doc: string, explicit: boolean) => s(new CompletionContext(EditorState.create({ doc }), doc.length, explicit));
			expect(at('<!-- @meta{class=map ', false)).toBeNull();
			expect(at('<!-- @meta{class=', false)).toBeNull();
			// The first letter opens it; Ctrl-Space (explicit) browses from nothing.
			expect(at('<!-- @meta{class=map h', false)?.options.map((o) => o.label)).toContain('highlight');
			expect(at('<!-- @meta{class=map ', true)?.options.length).toBeGreaterThan(0);
		});

		it('offers one placement per decoration lead', () => {
			expect(done('<!-- @meta{class=map tint-corner at-tl ')).not.toContain('at-br');
		});

		it('never re-offers a token already on the line', () => {
			expect(done('<!-- @meta{class=map highlight ')).not.toContain('highlight');
		});

		it('groups the menu into sections, variants ranked first', () => {
			const r = s(new CompletionContext(EditorState.create({ doc: '<!-- @meta{class=map ' }), '<!-- @meta{class=map '.length, true));
			const first = r?.options[0] as { section?: { name: string; rank: number } };
			expect(first.section?.name).toBe('map variants');
		});
	});

	it('completes modifiers on the deck-wide `class:` front-matter value', () => {
		const withMods = makeStudioCompletion(COMPS, [], [], { modifiers: ['dark', 'light', 'no-progress'] });
		const done = (doc: string, pos = doc.length) => {
			const r = withMods(new CompletionContext(EditorState.create({ doc }), pos, true));
			return r ? r.options.map((o) => o.label) : [];
		};
		expect(done('---\nclass: no')).toContain('no-progress');
		expect(done('---\nclass: compact no')).toContain('no-progress');
		// Not the color words: a deck's color is `color-mode:`; deck-wide `class: dark` is a pre-1.0 lint error.
		expect(done('---\nclass: da')).not.toContain('dark');
		expect(done('---\nclass: compact li')).not.toContain('light');
		// Not out in prose (must be inside the front-matter block).
		expect(done('Body class: no', 14)).toEqual([]);
	});

	it('completes palette: VALUES from the palette vocabulary', () => {
		const withThemes = makeStudioCompletion(COMPS, [], [], { palettes: ['indaco', 'cuoio', 'cuoio-dark', 'my-brand'] });
		const done = (doc: string, pos = doc.length) => {
			const r = withThemes(new CompletionContext(EditorState.create({ doc }), pos, true));
			return r ? r.options.map((o) => o.label) : [];
		};
		expect(done('---\npalette: ')).toContain('cuoio');
		expect(done('---\npalette: cuoio-d')).toContain('cuoio-dark');
		expect(done('---\npalette: my')).toContain('my-brand');
		// Only on a palette: line inside the block, never in prose.
		expect(done('Just prose palette: in', 20)).toEqual([]);
	});

	it('completes lang: VALUES from the supported document languages', () => {
		// No extra vocabulary needed — the language list is static (studio-language).
		expect(labels(complete('---\nlang: '))).toContain('en-US');
		expect(labels(complete('---\nlang: en-G'))).toContain('en-GB');
		// `from` replaces the partial code, not the whole line.
		const r = complete('---\nlang: en-G', 14);
		expect(r?.from).toBe('---\nlang: '.length);
		// Only on a lang: line inside the block, never out in prose.
		expect(labels(complete('Body lang: en', 13))).toEqual([]);
	});

	it('completes ai-lang: VALUES too — the AI-output override shares the language list', () => {
		expect(labels(complete('---\nai-lang: '))).toContain('en-US');
		expect(labels(complete('---\nai-lang: en-G'))).toContain('en-GB');
		// And ai-lang is offered as a front-matter KEY.
		expect(labels(complete('---\nai-l', 8))).toContain('ai-lang');
	});

	it('completes all three RENDER-TARGET keys, not just present:', () => {
		// These three name the artifact a render emits, so they get no settings-panel control
		// (2026-08-18-settings-panel-coverage-and-ux.md §2.3). That is a decision about PANELS:
		// the editor is a plain text surface, and an author typing the key by hand still needs
		// the hint. Offering `present` while hiding `fluid` and `player` — which this list did
		// until 2026-09-13 — left `fluid:` reachable only by already knowing it exists.
		expect(labels(complete('---\nflu', 7))).toContain('fluid');
		expect(labels(complete('---\nplay', 8))).toContain('player');
		expect(labels(complete('---\npres', 8))).toContain('present');
	});

	it('does not fire in plain prose', () => {
		expect(complete('Just some body text here')).toBeNull();
	});

	it('does not fire on the front-matter fence line itself', () => {
		// On the closing `---`, the key completer must stand down.
		expect(complete('---\nsize: 16:9\n---', 18)).toBeNull();
	});
});

describe('front-matter registers — keys and values', () => {
	const vocab = buildVocab();
	const withRegisters = makeStudioCompletion(COMPS, [], [], { registers: registerValueLists(vocab) });
	const done = (doc: string, pos = doc.length) => {
		const r = withRegisters(new CompletionContext(EditorState.create({ doc }), pos, true));
		return r ? r.options.map((o) => o.label) : [];
	};

	it('offers the keys that had no route but knowing they exist', () => {
		const keys = done('---\n', 4);
		for (const k of ['fit', 'align', 'player-motion', 'ai-lang', 'color', 'backgroundColor', 'backgroundSize']) {
			expect(keys, `${k} missing from key completion`).toContain(k);
		}
	});

	it('completes fit: and align: values from the engine vocabulary', () => {
		expect(done('---\nfit: ')).toEqual(['report', 'heal', 'trim', 'pack']);
		expect(done('---\nalign: ')).toEqual(['top', 'middle', 'bottom', 'spread', 'fill', 'left', 'center', 'right', 'full']);
		// One word per axis: after an up-and-down word, only side-to-side words are offered.
		expect(done('---\nalign: bottom ')).toEqual(['left', 'center', 'right', 'full']);
		expect(done('---\nclaim: ')).toContain('bleed');
		expect(done('---\ntrim-spectrum: ')).toContain('mono');
	});

	it('the spectrum keys complete one word per axis, and only the new words', () => {
		const first = done('---\nspectrum: ');
		for (const w of ['rainbow', 'solid', 'left', 'thick', 'hairline']) expect(first).toContain(w);
		expect(first).not.toContain('on');
		const next = done('---\nspectrum: solid ');
		expect(next).not.toContain('duo'); // the style axis is filled
		expect(next).toContain('left');
		expect(next).toContain('thick');
		expect(done('---\ncard-spectrum: ')).toContain('rainbow');
		expect(done('---\ncard-spectrum: ')).not.toContain('auto');
		expect(done('---\ncard-spectrum: ')).not.toContain('match');
		expect(done('---\ntrim-spectrum: ')).toEqual(expect.arrayContaining(['quiet', 'rainbow', 'solid', 'duo', 'mono']));
		// The retired keys are not offered as keys.
		const keys = done('---\nspec');
		expect(keys).not.toContain('spectrum-edge');
		expect(keys).not.toContain('spectrum-trim');
	});

	it('image-card: completes its first word, then keeps going on the same line, one word per axis', () => {
		const first = done('---\nimage-card: ');
		for (const w of ['top-right', 'soft', 'light', 'sm', 'compact', 'band']) expect(first).toContain(w);
		const next = done('---\nimage-card: top-right ');
		expect(next).not.toContain('top-right');
		expect(next).not.toContain('bottom-left'); // the placement axis is filled
		expect(next).toContain('soft');
		const later = done('---\nimage-card: top-right soft sm co');
		expect(later).toEqual(['light', 'dark', 'regular', 'compact', 'float', 'band']);
		expect(done('---\nimage-card: top-right soft dark sm compact band ')).toEqual([]);
	});

	it('tag: keeps completing after its first word too', () => {
		const next = done('---\ncard-tag: neutral ');
		expect(next).not.toContain('none');
		expect(next).toContain('large');
	});

	it('completes the static vocabularies — player-motion offers only what its reader reads', () => {
		expect(done('---\nplayer-motion: ')).toEqual(['off']);
		expect(done('---\nmotion-speed: ')).toEqual(['auto', 'slow', 'normal', 'fast']);
	});

	it('a key named after an Object prototype member completes nothing', () => {
		expect(done('---\nconstructor: ')).toEqual([]);
		expect(done('---\ntoString: ')).toEqual([]);
	});

	it('does not complete a register value on an indented line (a nested map entry)', () => {
		// `terms:` takes arbitrary word keys; `  cards: …` there is data, not the register.
		expect(done('---\nterms:\n  cards: ')).toEqual([]);
		// …and never outside the front matter.
		expect(done('---\ntitle: x\n---\n\ncards: ')).toEqual([]);
	});

	// Drift gate: a new `*Names` list in the lint vocab is a new register with a fixed
	// vocabulary. It must be wired for value completion or named here as handled by its
	// own branch, so a register can't ship with values the editor never offers.
	it('every register value list in the lint vocab is wired for completion', () => {
		// finish, pace and palette complete from their own sources (built-in + saved finishes, the pace catalog, built-in + saved palettes).
		// finishAxisNames are the strength and mask words on the same `finish:` line, completed after the name.
		const HANDLED_ELSEWHERE = new Set(['finishNames', 'finishAxisNames', 'paceNames', 'paletteNames']);
		const wired = new Set(Object.values(VOCAB_VALUE_FIELDS));
		const unwired = Object.keys(vocab).filter((f) => f.endsWith('Names') && !wired.has(f) && !HANDLED_ELSEWHERE.has(f));
		expect(unwired, 'add these to VOCAB_VALUE_FIELDS (or HANDLED_ELSEWHERE with a reason)').toEqual([]);
	});

	// The gate above reads the FULL vocab, but the Studio receives what studio.astro
	// serializes. That page used to hand-pick a few `*Names` lists, so this suite passed
	// while the real editor had no `fit:` values at all. Pin the pass-everything spread.
	it('the Studio page passes every register value list to the editor', () => {
		const page = readFileSync(new URL('../../pages/studio.astro', import.meta.url), 'utf8');
		expect(page).toMatch(/packedNames: packVocabNames\(v\)/);
		// …and the island UNPACKS it: without this every *Names list vanishes in the Studio.
		const island = readFileSync(new URL('./StudioIsland.tsx', import.meta.url), 'utf8');
		expect(island).toMatch(/withUnpackedNames\(props\.lintVocab\)/);
	});

	// Drift gate: every key the deck Inspector writes must also be completable in the
	// editor, so the two surfaces can't offer different front-matter vocabularies.
	it('every front-matter key the Studio Inspector writes is in autocomplete', () => {
		const shell = readFileSync(new URL('./StudioShell.tsx', import.meta.url), 'utf8');
		// A write whose value is a literal `null` only DELETES a key, so it offers nothing to
		// autocomplete. The Fit field's `fit` write must stay visible to this pattern.
		const written = new Set([...shell.matchAll(/writeFrontMatterLine\(\w+, '([\w-]+)', (?!null\))/g)].map((m) => m[1]));
		expect(written.size).toBeGreaterThan(20);
		expect(written.has('fit'), 'the Fit field\'s write must stay visible to this check').toBe(true);
		const offered = new Set(FRONT_MATTER_KEYS.map((k) => k.key));
		expect([...written].filter((k) => !offered.has(k))).toEqual([]);
	});
});

describe('inlineCodeCompletion — only what comes next, in a spark or a pill', () => {
	// The real kernels, through lint-core — the same answers the Studio gets.
	const req = createRequire(import.meta.url);
	const core = req('../../../../lib/authoring/lint-core.js');
	const next = (span: string) => core.inlineCodeCompletions(span);
	const labels = (before: string) => inlineCodeCompletion(before, next)?.options.map((o) => o.label);

	it('a check offers the six answers, by id or by spoken word, then its label', () => {
		// The checks plugin's full form (engineering/decisions/2026-10-18-checks.md §18).
		expect(labels('`@check{')).toEqual(['pass', 'warn', 'fail', 'unknown', 'todo', 'skip']);
		const yes = inlineCodeCompletion('`@check{y', next);
		expect(yes?.options.map((o) => o.label)).toEqual(['pass']);
		expect(yes?.typed).toBe('y');
		expect(yes?.options[0].info).toMatch(/^yes · /);
		expect(labels('`@check{pass, ')).toEqual(['label=']);
		expect(labels('`@ch')).toEqual(['@check{']);
		// A whole answer, still being typed, opens no menu: the kernel's next step is `label=`, and offering it here
		// let Enter replace `pass` with `label=` (the checker found it). The comma opens the label step.
		for (const done of ['pass', 'yes', 'na']) expect(inlineCodeCompletion(`\`@check{${done}`, next)).toBeNull();
		expect(labels('`@check{pas')).toEqual(['pass']);
	});
	it('offers starter sparks right after the opening backtick and `~`', () => {
		const r = inlineCodeCompletion('Revenue `~', next);
		expect(r?.typed).toBe('~');
		expect(r?.options.map((o) => o.label)).toContain('~{12 14 13 17 21}');
	});
	it('offers one axis at a time: a type, then a size, then a color', () => {
		expect(labels('`~{1 2 3, ')).toEqual(['line', 'area', 'bar', 'step', 'winloss']);
		expect(labels('`~{1 2 3, bar, ')).toEqual(['sm', 'md', 'lg']);
		expect(labels('`~{1 2 3, bar, lg, ')?.[0]).toBe('c1');
	});
	it('offers only what the kernel accepts: one value gets a ring or bullet, never a line', () => {
		expect(labels('`~{72%, ')).toEqual(['ring', 'bullet']);
	});
	it('widens to every valid word when the typing matches nothing in the next step', () => {
		const r = inlineCodeCompletion('`~{1 2 3, c3', next);
		expect(r?.typed).toBe('c3');
		expect(r?.options.some((o) => o.label === 'c3')).toBe(true);
		expect(r?.options.some((o) => o.label === 'line')).toBe(true); // still valid, in its own section
		// …and a bar never offers markers, which it does not take
		expect(inlineCodeCompletion('`~{1 2 3, bar, e', next)?.options.some((o) => o.label === 'end')).toBe(false);
	});
	it('pills: shape, then color, then size', () => {
		expect(labels('A `{LIVE, ')?.[0]).toBe('pill');
		expect(labels('A `{LIVE, tag, ')?.[0]).toBe('c1');
		expect(labels('A `{LIVE, tag, c3, ')).toEqual(['sm', 'md', 'lg']);
		expect(labels('A `{LIVE, tag, c3, lg, ')).toBeUndefined(); // nothing left to set
	});
	it('stays closed outside a span, before the first comma, and before the lint core loads', () => {
		expect(inlineCodeCompletion('`~{1 2 3}` and ~{1, ', next)).toBeNull();
		expect(inlineCodeCompletion('`~{1 2 3', next)).toBeNull();
		expect(inlineCodeCompletion('`~{1 2 3, ', null)).toBeNull();
		expect(inlineCodeCompletion('`getUser(a, ', next)).toBeNull();
		expect(inlineCodeCompletion('`~{1 2 3}, ', next)).toBeNull(); // a closed record takes no more words
	});
});

describe('inlineCodeCompletion — the named form, `@kind{…}` (2026-10-14-plugin-inline-door.md)', () => {
	const req = createRequire(import.meta.url);
	const core = req('../../../../lib/authoring/lint-core.js');
	const next = (span: string) => core.inlineCodeCompletions(span);
	const labels = (before: string) => inlineCodeCompletion(before, next)?.options.map((o) => o.label);

	it('`@` lists every kind with its open brace, and typing narrows it', () => {
		// Table order: the first-party pill, then the plugin kinds in plugin order (sparks became one 2026-10-16).
		expect(labels('Status `@')).toEqual(['@pill{', '@avatar{', '@icon{', '@image{', '@check{', '@spark{', '@video{']);
		expect(labels('Status `@ic')).toEqual(['@icon{']);
		expect(inlineCodeCompletion('Status `@zz', next)).toBeNull();
		// Outside a code span `@` is prose (a mention, an email): no menu.
		expect(inlineCodeCompletion('Ping @', next)).toBeNull();
	});

	it('a named record offers what its alias offers', () => {
		expect(labels('`@spark{1 2 3, ')).toEqual(labels('`~{1 2 3, '));
		expect(labels('`@pill{LIVE, ')).toEqual(labels('`{LIVE, '));
		expect(labels('`@icon{data')).toEqual(labels('`^{data'));
		expect(labels('`@pill{S3, icon=buck')).toEqual(labels('`{S3, icon=buck'));
		expect(labels('`@spark{')?.every((l) => l.startsWith('@spark{'))).toBe(true);
	});
});

describe('withLazyInlineCore — a span typed before the lint core lands still opens its menu', () => {
	// The editor imports the lint core lazily. Before this, a span typed before it arrived got null, and CodeMirror
	// asks a source again only on the next keystroke, so `` `@ava `` then a pause opened no menu
	// (docs/e2e/plugin-inline-ui.spec.ts, red on the nightly).
	const req = createRequire(import.meta.url);
	const core = req('../../../../lib/authoring/lint-core.js');
	const at = (doc: string) => new CompletionContext(EditorState.create({ doc }), doc.length, false);
	const build = () => {
		let loaded: typeof core | null = null;
		let loads = 0;
		const studio = makeStudioCompletion([], [], [], { inlineNext: (span) => loaded?.inlineCodeCompletions(span) ?? null });
		const source = withLazyInlineCore(studio, () => loaded !== null, async () => {
			loads++;
			loaded = core;
		});
		return { source, loads: () => loads };
	};

	it('inside a span, waits for the core and then answers', async () => {
		const { source, loads } = build();
		const got = source(at('Owner: `@ava'));
		expect(got).toBeInstanceOf(Promise);
		const result = (await got) as CompletionResult | null;
		expect(result?.options.map((o) => o.label)).toEqual(['@avatar{']);
		expect(loads()).toBe(1);
		// Once the core is in, the source answers synchronously and never loads again.
		const again = source(at('Owner: `@ava')) as CompletionResult | null;
		expect(again?.options.map((o) => o.label)).toEqual(['@avatar{']);
		expect(loads()).toBe(1);
	});

	it('outside a span it never waits on the core', () => {
		const { source, loads } = build();
		expect(source(at('Ping @ava'))).toBeNull();
		expect(loads()).toBe(0);
	});
});

describe('inlineCodeCompletion — an icon name, from the icon set', () => {
	// The icons note § 10, phase 3: the names come from the lint core's vocabulary (no drawing).
	const req = createRequire(import.meta.url);
	const core = req('../../../../lib/authoring/lint-core.js');
	const next = (span: string) => core.inlineCodeCompletions(span);

	it('`^{da` offers the names that start with it, database, dashboard and dataset among them', () => {
		const r = inlineCodeCompletion('Storage `^{da', next);
		const labels = r?.options.map((o) => o.label) || [];
		for (const want of ['database', 'dashboard', 'dataset']) expect(labels).toContain(want);
		expect(labels.every((l) => l.startsWith('da') || l === 'lake')).toBe(true); // `lake` is there for its alias "datalake"
		expect(r?.typed).toBe('da');
		expect(r?.filter).toBe(false);
		expect(r?.options.every((o) => o.detail === 'icon')).toBe(true);
	});
	it('an alias offers the name it stands for', () => {
		const r = inlineCodeCompletion('`^{db', next);
		expect(r?.options.map((o) => o.label)).toEqual(['database']);
		expect(r?.options[0].info).toBe('for "db"');
	});
	it('`icon=` inside a pill or a chart record offers names too', () => {
		expect(inlineCodeCompletion('`{S3, icon=buck', next)?.options.map((o) => o.label)).toEqual(['bucket']);
		expect(inlineCodeCompletion('- API `{#api, diamond, icon=gate', next)?.options.map((o) => o.label)).toEqual(['gateway']);
		expect(inlineCodeCompletion('- Hub `{icon=', next)?.options.length).toBe(265);
	});
	it('offers nothing for a name no icon starts with, or outside a span', () => {
		expect(inlineCodeCompletion('`^{zzz', next)).toBeNull();
		expect(inlineCodeCompletion('^{da', next)).toBeNull();
		expect(inlineCodeCompletion('`^{database}` and ^{da', next)).toBeNull();
	});
});

describe('inlineCodeCompletion — TeX stays quiet', () => {
	const req = createRequire(import.meta.url);
	const core = req('../../../../lib/authoring/lint-core.js');
	it('`^{2` (a superscript) opens no icon menu: a name starts with a letter', () => {
		expect(inlineCodeCompletion('`^{2', (s: string) => core.inlineCodeCompletions(s))).toBeNull();
	});
});

describe('makeAssetCompletion — Library photos', () => {
	const PHOTOS = [
		{ name: 'team-photo', scope: 'library', width: 1920, height: 1080, sourceName: 'Team Photo.jpg' },
		{ name: 'my-chart', scope: 'deck-a', width: 800, height: 600, sourceName: 'chart.png' },
	];
	const photos = makeAssetCompletion(() => PHOTOS);
	const run = async (doc: string, explicit = true) => photos(new CompletionContext(EditorState.create({ doc }), doc.length, explicit));

	it('offers asset:<name> inside the parentheses of any image, with size and scope', async () => {
		for (const doc of ['![alt](', '![bg](', '![bg right](', '- ![Tall](', '![alt](as', '![alt](asset:te']) {
			const r = await run(doc);
			expect(r?.options.map((o) => o.label), doc).toEqual(['asset:team-photo', 'asset:my-chart']);
		}
		const r = await run('![alt](');
		expect(r?.options[0].detail).toBe('1920×1080');
		expect(r?.options[1].detail).toBe('800×600 · this deck');
	});

	it('replaces what is typed, so `as` becomes the whole reference', async () => {
		const r = await run('![alt](as');
		expect(r?.from).toBe('![alt]('.length);
	});

	it('leaves a URL or sample: reference alone', async () => {
		for (const doc of ['![alt](https://x.test/a.png', '![alt](sample:photo', '![alt](./local.png', 'plain text ](asset:']) expect(await run(doc), doc).toBeNull();
	});

	it('offers nothing when there are no photos, and never throws when the shelf cannot be read', async () => {
		const none = makeAssetCompletion(() => []);
		expect(await none(new CompletionContext(EditorState.create({ doc: '![a](' }), 5, true))).toBeNull();
		const broken = makeAssetCompletion(() => Promise.reject(new Error('no shelf')));
		expect(await broken(new CompletionContext(EditorState.create({ doc: '![a](' }), 5, true))).toBeNull();
	});

	it('on a collage slide a bare list item offers whole photo lines, and elsewhere it does not', async () => {
		const collage = '<!-- @meta{layout=collage} -->\n\n## Site walk\n\n- te';
		const r = await run(collage);
		expect(r?.options.map((o) => o.label)).toEqual(['team-photo', 'my-chart']);
		expect(r?.from).toBe(collage.length - 2);
		expect(await run('<!-- @meta{layout=kpi} -->\n\n- te')).toBeNull();
		expect(await run('<!-- @meta{layout=collage} -->\n\n---\n\n## Other slide\n\n- te')).toBeNull();
	});

	/** The longest input each regex (`/source/flags`) was run on while `fn` ran synchronously: the trace is lifted before `fn`'s promise settles, so a regex run after an await is not seen.
	 *  `makeAssetCompletion` runs all of its regexes synchronously, and the IMAGE_REF witness below shows the trace is live. */
	const regexInputs = async (fn: () => unknown): Promise<Map<string, number>> => {
		const exec = RegExp.prototype.exec;
		const longest = new Map<string, number>();
		RegExp.prototype.exec = function (this: RegExp, s: string) {
			const k = `/${this.source}/${this.flags}`;
			longest.set(k, Math.max(longest.get(k) ?? 0, String(s).length));
			return exec.call(this, s);
		};
		let out: unknown;
		try {
			out = fn();
		} finally {
			RegExp.prototype.exec = exec;
		}
		await out;
		return longest;
	};
	const key = (re: RegExp) => `/${re.source}/${re.flags}`;

	it('a huge line costs a bounded amount per keystroke', async () => {
		// COUNTED, not timed (HARD RULE #32). The image-reference pattern backtracks: recheck 4.6.2 calls it polynomial
		// (attack `'(![' × n`), and on a 250 KB line it cost seconds per keystroke. So the completion runs it on the end of
		// the line only. Held here: the slow pattern never sees more than that window, and every pattern that reads the
		// whole line is one recheck calls linear (`npm run regex:census -- --check`).
		const WINDOW = 300;
		const IMAGE_REF = key(/!\[[^\]\n]*\]\(([^)\s]*)$/);
		const LINEAR = new Set([key(/^[ \t]*[-*][ \t]+([\w-]*)$/), key(/^asset:/i)]);
		const doc = `${'![a]('.repeat(40_000)} `;
		// The editor state is built outside the trace: it is CodeMirror's line split, not the keystroke.
		const context = new CompletionContext(EditorState.create({ doc }), doc.length, true);
		const longest = await regexInputs(() => photos(context));
		expect(longest.has(IMAGE_REF), 'the path under test ran the image-reference pattern').toBe(true);
		expect(longest.get(IMAGE_REF)).toBeLessThanOrEqual(WINDOW);
		for (const [k, n] of longest) if (n > WINDOW) expect(LINEAR.has(k), `${k} ran on ${n} characters`).toBe(true);
	});

	it('an empty bullet opens no menu until Ctrl-Space, so Enter stays a newline', async () => {
		const doc = '<!-- @meta{layout=collage} -->\n\n- ';
		expect(await run(doc, false)).toBeNull();
		expect((await run(doc, true))?.options).toHaveLength(2);
	});

	it('the whole-line option inserts the image with its alt text selected', async () => {
		const doc = '<!-- @meta{layout=collage} -->\n\n- te';
		const r = await run(doc);
		const opt = r?.options[0];
		let tr: { changes: { from: number; to: number; insert: string }; selection: { anchor: number; head: number } } | undefined;
		(opt?.apply as (v: unknown, c: unknown, from: number, to: number) => void)({ dispatch: (t: typeof tr) => (tr = t) }, opt, r?.from as number, doc.length);
		expect(tr?.changes.insert).toBe('![Team photo](asset:team-photo)');
		const text = tr?.changes.insert as string;
		expect(text.slice((tr?.selection.anchor as number) - (r?.from as number), (tr?.selection.head as number) - (r?.from as number))).toBe('Team photo');
	});
});

describe('altFromAssetName / inCollageSlide', () => {
	it('humanizes a name as a starting alt text', () => {
		expect(altFromAssetName('img-0042')).toBe('Img 0042');
		expect(altFromAssetName('team_photo')).toBe('Team photo');
		expect(altFromAssetName('---')).toBe('Photo');
	});
	it('finds the slide’s own _class and stops at the slide break', () => {
		const lines = ['---', 'palette: x', '---', '<!-- @meta{layout=collage} -->', '', '- a', '---', '- b'];
		const at = (n: number) => inCollageSlide((i) => lines[i - 1], n);
		expect(at(6)).toBe(true);
		expect(at(8)).toBe(false);
	});
	it('reads a slide record the same way (`@meta{layout=collage}`)', () => {
		const lines = ['---', 'palette: x', '---', '<!-- @meta{layout=collage} -->', '', '- a', '---', '- b'];
		const at = (n: number) => inCollageSlide((i) => lines[i - 1], n);
		expect(at(6)).toBe(true);
		expect(at(8)).toBe(false);
	});
});

describe('frontMatterKeyAt — the hover over a front-matter key', () => {
	const doc = '---\nfinish: halo\nplugins: [icons]\nicon: bare\n  terms: x\n---\n\n## A\n';
	const at = (lineNo: number, col: number) => {
		const lines = doc.split('\n');
		const from = lines.slice(0, lineNo - 1).reduce((n, l) => n + l.length + 1, 0);
		return frontMatterKeyAt(doc, lines[lineNo - 1], from, from + col, { finish: ['none', 'halo'] });
	};
	it('describes a key from the engine table, with its values and default', () => {
		const h = at(2, 2);
		expect(h?.key).toBe('finish');
		expect(h?.values).toEqual(['none', 'halo']);
		expect(h?.default).toBe('none');
	});
	it('knows the keys the old hand list missed: plugins, and a plugin register', () => {
		expect(at(3, 1)?.key).toBe('plugins');
		expect(at(4, 1)?.values).toEqual(expect.arrayContaining(['framed', 'bare', 'pigment']));
	});
	it('is silent over the value, an indented line, and the body', () => {
		expect(at(2, 10)).toBeNull();
		expect(at(5, 3)).toBeNull();
		expect(at(8, 1)).toBeNull();
	});
});

describe('chart-finish: completes one word per axis', () => {
	it('after a finish word, offers the sources and not a second finish', async () => {
		const { nextAxisWords } = await import('./editor-complete');
		const words = ['pigment', 'etch', 'tone', 'ink', 'accent'];
		expect(nextAxisWords('chart-finish', 'tone ', words)).toEqual(['ink', 'accent']);
		expect(nextAxisWords('chart-finish', 'ink ', words)).toEqual(['pigment', 'etch', 'tone']);
		expect(nextAxisWords('chart-finish', 'tone ink', words)).toEqual([]);
	});
});

// Slice 1 of the autocomplete audit (engineering/decisions/2026-11-13-studio-autocomplete-audit.md): the Studio's deck
// editor and the Playground's run the same slide-context sources (playground/context-sources.js). Each probe asks every
// source an EXPLICIT question (Ctrl-Space) at the end of `doc`, the way CodeMirror does, and merges what they answer.
describe('studioCompletionSources ⇄ the Playground (one shared list)', () => {
	const CATALOG = [
		{ name: 'cards-grid', bucket: 'inventory', description: 'Cards', skeleton: '<!-- @meta{layout=cards-grid} -->\n\n## Slide heading.\n\n- First card title\n  - Body.' },
		{ name: 'table', bucket: 'evidence', description: 'A table', skeleton: '<!-- @meta{layout=table} -->\n\n| a | b |', focusAxes: ['row', 'col', 'cell'] },
		{ name: 'map', bucket: 'chart', description: 'A map', skeleton: '<!-- @meta{layout=map} -->\n\n- California: 4' },
		{ name: 'flowchart', bucket: 'chart', description: 'A flowchart', skeleton: '<!-- @meta{layout=flowchart} -->\n\n- A -> B' },
	];
	const lintVocab = buildVocab();
	// The flowchart words come through the lint core; here it is loaded directly rather than through the site's lazy door.
	const loadFlowchart = async () => lintCore;
	const studio = studioCompletionSources(makeStudioCompletion(CATALOG), () => null, CATALOG, registerValueLists(lintVocab), loadFlowchart);
	const playground = playgroundCompletionSources({ catalog: CATALOG, vocab: lintVocab, loadFlowchart });
	async function ask(sources: CompletionSource[], doc: string): Promise<string[]> {
		const context = new CompletionContext(EditorState.create({ doc }), doc.length, true);
		const got = await Promise.all(sources.map((s) => s(context)));
		return got.flatMap((r) => (r ? r.options.map((o) => o.label) : []));
	}
	const FM = '---\ntitle: T\n---\n\n';
	const FLOW = `${FM}<!-- @meta{layout=flowchart} -->\n\n## Flow\n\n- Storefront => Payments\n- Payments\n- Ledger\n- Risk\n  - KYC check\n`;
	// [what, doc, a label both editors must offer, a label neither may offer]
	const PROBES: [string, string, string, string | null][] = [
		// Since the cut the record is the only setting offered after `<!-- `: never an old directive name (slice E).
		['the record after <!--, never an old directive name', `${FM}<!-- @m`, '@meta{', '_header'],
		['a _focusStyle value', `${FM}<!-- _focusStyle: `, 'spotlight', null],
		['a _focus axis, narrowed by the layout', `${FM}<!-- @meta{layout=table} -->\n\n<!-- _focus: `, 'row', 'item'],
		['a nested backdrop axis, never a deck key', '---\nbackdrop:\n  ', 'strength', 'title'],
		['a mermaid keyword', `${FM}\`\`\`mermaid\nflow`, 'flowchart', null],
		['the slot skeleton on an empty classed slide', `${FM}<!-- @meta{layout=cards-grid} -->\n\n`, 'skeleton', null],
		['a map region (the lazily loaded data source)', `${FM}<!-- @meta{layout=map} -->\n\n- Fra`, 'France', null],
		// Slice 3.
		['a slide directive value', `${FM}<!-- _pagination: `, 'false', null],
		['a note after <!--', `${FM}<!-- @sa`, '@say{', null],
		['the slide record after <!--', `${FM}<!-- @me`, '@meta{', null],
		['a layout word inside @meta, never inside the bare spelling', `${FM}<!-- @meta{`, 'cards-grid', 'layout'],
		['a record field inside @meta', `${FM}<!-- @meta{va`, 'variant', null],
		['a register value inside @meta', `${FM}<!-- @meta{headline-align=`, 'left', null],
		['a pane key inside a record, and never a retired note key', `${FM}<!-- @meta{pa`, 'panes', 'say'],
		['a TeX command in inline math', `${FM}Growth $g = \\fr`, '\\frac', null],
		['a TeX command in a display block', `${FM}$$\n\\sum_{i=1}^{n} \\al`, '\\alpha', null],
		['a TeX command in a math fence', `${FM}\`\`\`math\n\\sq`, '\\sqrt', null],
		['the insert list on a blank body line', `${FM}# Title\n\n`, '<!-- @meta{} -->', '<!-- @meta{class=""} -->'],
		['the record insert, never the bare one', `${FM}# Title\n\n`, '<!-- @meta{} -->', '<!-- @meta{ } -->'],
		['the plugin fences after ```', `${FM}\`\`\``, 'functionplot', 'chart'],
		['a flowchart name after an arrow', `${FLOW}- Storefront -> Le`, 'Ledger', 'Storefront -> Le'],
		['a flowchart group name after an arrow', `${FLOW}- Ledger => Ri`, 'Risk', null],
		['a flowchart span word', `${FLOW}- Ledger \`dia`, 'diamond', null],
		['a flowchart status in a record', `${FLOW}- Ledger \`{cylinder, do`, 'done', null],
		['a flowchart arrow after a name', `${FLOW}- Ledger -`, '->', null],
		['an arrow to chain after a target', `${FLOW}- Ledger -> Payments =`, '=>', null],
	];
	for (const [what, doc, want, never] of PROBES) {
		it(`both editors complete ${what}`, async () => {
			const s = await ask(studio, doc);
			const p = await ask(playground, doc);
			expect(s).toContain(want);
			expect(p).toContain(want);
			if (never) {
				expect(s).not.toContain(never);
				expect(p).not.toContain(never);
			}
		});
	}

	it('code is never math: a shell line continuation, a `$VAR`, an inline code span', async () => {
		expect(await ask(studio, `${FM}\`\`\`bash\ncp $SRC \\`)).toEqual([]);
		expect(await ask(studio, `${FM}\`\`\`bash\necho $$\n\`\`\`\n\nText \\fr`)).not.toContain('\\frac');
		expect(await ask(studio, `${FM}Run \`echo $PATH\` then \\fr`)).not.toContain('\\frac');
	});

	it('a bare backslash opens TeX only on Ctrl-Space, never while typing', async () => {
		const doc = `${FM}Rate $r = \\`;
		const typed = new CompletionContext(EditorState.create({ doc }), doc.length, false);
		const got = await Promise.all(studio.map((s) => s(typed)));
		expect(got.flatMap((r) => (r ? r.options.map((o) => o.label) : []))).not.toContain('\\frac');
		expect(await ask(studio, doc)).toContain('\\frac');
	});

	it('a backslash outside math, or after a closed `$…$`, offers no TeX', async () => {
		expect(await ask(studio, `${FM}A path C:\\Users\\fr`)).not.toContain('\\frac');
		expect(await ask(studio, `${FM}Costs $5 and $10 then \\fr`)).not.toContain('\\frac');
		expect(await ask(studio, `${FM}An escaped \\$ sign \\fr`)).not.toContain('\\frac');
	});

	it('the retired bare record `<!-- {` completes no field in either editor (only `@meta{` is taught)', async () => {
		for (const ed of [studio, playground]) {
			expect(await ask(ed, `${FM}<!-- {lay`)).not.toContain('layout');
			expect(await ask(ed, `${FM}<!-- {headline-align=`)).not.toContain('left');
		}
	});

	it('a word that is not a slide directive gets no directive values (it is a speaker note)', async () => {
		expect(await ask(studio, `${FM}<!-- cards: `)).toEqual([]);
	});

	it('the insert list stays out of the front matter, fences and lines with text', async () => {
		expect(await ask(studio, '---\ntitle: T\n')).not.toContain('<!-- @meta{} -->');
		expect(await ask(studio, `${FM}\`\`\`js\n`)).not.toContain('<!-- @meta{} -->');
		expect(await ask(studio, `${FM}Prose`)).not.toContain('<!-- @meta{} -->');
	});

	it('the insert list opens only on Ctrl-Space, never while typing', async () => {
		const doc = `${FM}# Title\n\n`;
		const typed = new CompletionContext(EditorState.create({ doc }), doc.length, false);
		const got = await Promise.all(studio.map((s) => s(typed)));
		expect(got.flatMap((r) => (r ? r.options.map((o) => o.label) : []))).not.toContain('<!-- @meta{} -->');
	});

	it('the map completer loads only on a map slide', async () => {
		const elsewhere = await ask(studio, `${FM}<!-- @meta{layout=cards-grid} -->\n\n- Fra`);
		expect(elsewhere).not.toContain('France');
	});
});

// Slice 2 of the audit: a key the front matter already sets is not offered again, and picking a key whose value
// completes opens that value's menu (the second half is driven in the real Studio, docs/e2e/editor-completion-keys.spec.ts).
describe('front-matter keys already set', () => {
	const lines = (doc: string) => doc.split('\n');
	it('reads the top-level keys of the leading block, skipping the line being typed', () => {
		const doc = '---\npalette: indaco\nbackdrop:\n  strength: 0.5\npal\n---\n\nfooter: not front matter';
		const l = lines(doc);
		expect([...frontMatterKeysSet((n) => l[n - 1], l.length, 5)]).toEqual(['palette', 'backdrop']);
	});
	it('reads nothing without a leading block', () => {
		const l = lines('# Title\npalette: x');
		expect(frontMatterKeysSet((n) => l[n - 1], l.length, 0).size).toBe(0);
	});
	it('a key already set is not offered, and the others still are', () => {
		const offered = labels(complete('---\npalette: indaco\npal'));
		expect(offered).not.toContain('palette');
		expect(labels(complete('---\npal'))).toContain('palette');
	});
	it('the key being retyped on its own line is still offered', () => {
		const doc = '---\npalet\n---';
		expect(labels(complete(doc, '---\npalet'.length))).toContain('palette');
	});
});

// Slice 3's empty-Library gap: an image reference completes Lattice's sample art (`sample:<name>`) beside the photos.
describe('makeAssetCompletion: sample art', () => {
	const samples = makeAssetCompletion(() => [], () => ['photo-wide.jpg', 'logo-acme.svg']);
	const at = async (doc: string) => {
		const got = await samples(new CompletionContext(EditorState.create({ doc }), doc.length, false));
		return got ? got.options.map((o) => o.label) : [];
	};
	it('offers the samples inside an image reference, even with no Library photos', async () => {
		expect(await at('![Team](')).toEqual(['sample:photo-wide.jpg', 'sample:logo-acme.svg']);
		expect(await at('![Team](sam')).toEqual(['sample:photo-wide.jpg', 'sample:logo-acme.svg']);
		expect(await at('![Team](sample:ph')).toEqual(['sample:photo-wide.jpg', 'sample:logo-acme.svg']);
	});
	it('stays out of a reference that is neither (a URL, an asset)', async () => {
		expect(await at('![Team](https:')).toEqual([]);
		expect(await at('![Team](as')).toEqual([]);
	});
	it('an editor without the sample list offers none', async () => {
		const none = makeAssetCompletion(() => []);
		const got = await none(new CompletionContext(EditorState.create({ doc: '![a](' }), 5, false));
		expect(got).toBeNull();
	});
});

// The FIELDS of a `terms:` entry complete where they go, and nowhere else.
describe('termFieldCompletion', () => {
	const at = (src: string) => {
		const lines = src.split('\n');
		const n = lines.findIndex((l) => l.includes('|')) + 1;
		// The cursor marker is the line's one `|`: cut it out by position, so nothing else on the line moves.
		const col = lines[n - 1].indexOf('|');
		const before = lines[n - 1].slice(0, col);
		lines[n - 1] = before + lines[n - 1].slice(col + 1);
		return termFieldCompletion((k) => lines[k - 1], n, before);
	};
	it('offers the three fields on a child line under a term', () => {
		expect(at('---\nterms:\n  EBITDA:\n    pro|\n---')?.options.map((o) => o.label)).toEqual(['pronounce', 'expansion', 'definition']);
		expect(at('---\nterms:\n  EBITDA:\n    pro|\n---')?.typed).toBe('pro');
	});
	it('leaves out a field the entry already has', () => {
		expect(at('---\nterms:\n  EBITDA:\n    pronounce: ee bit dah\n    |\n---')?.options.map((o) => o.label)).toEqual(['expansion', 'definition']);
	});
	it('offers them inside a { } after the brace or a comma, not after a field colon', () => {
		expect(at('---\nterms:\n  CRO: { |\n---')?.options.map((o) => o.label)).toEqual(['pronounce', 'expansion', 'definition']);
		expect(at('---\nterms:\n  CRO: { expansion: chief revenue officer, d|\n---')?.options.map((o) => o.label)).toEqual(['pronounce', 'definition']);
		expect(at('---\nterms:\n  CRO: { expansion: ch|\n---')).toBeNull();
	});
	it('reads a header comment, skips comment lines, and offers nothing under a term that has a value', () => {
		expect(at('---\nterms: # names\n  # the CFO deck\n  EBITDA:\n    |\n---')?.options.map((o) => o.label)).toEqual(['pronounce', 'expansion', 'definition']);
		expect(at('---\nterms:\n  Yearn: yurn\n    |\n---')).toBeNull();
	});
	it('stays closed on a term line, under another key, and outside the block', () => {
		expect(at('---\nterms:\n  Derb|\n---')).toBeNull();
		expect(at('---\nsay:\n  1:\n    pro|\n---')).toBeNull();
		expect(at('---\npalette: indaco\n|\n---')).toBeNull();
	});
});

// The help text beside a completion list never covers an option. On a narrow screen CodeMirror's own
// placement hung it under the SELECTED option, over the options below it.
describe('positionCompletionInfo', () => {
	const view = { textDirection: 0 };
	const tooltip = { offsetWidth: 250, offsetHeight: 60 };
	const list = { left: 74, right: 324, top: 234, bottom: 294 };
	const option = { left: 74, right: 324, top: 234, bottom: 254 }; // the first of three options
	it('on a narrow screen, goes under the whole list, not under the selected option', () => {
		const out = positionCompletionInfo(view, list, option, { left: 0, right: 300, top: 0, bottom: 40 }, { left: 0, right: 390, top: 0, bottom: 844 }, tooltip);
		expect(out.class).toBe('cm-completionInfo-right-narrow');
		expect(out.style).toMatch(/^top: 60px;/); // the list's full height, past its last option
		expect(out.style).toMatch(/max-width: 278px$/); // stays 8px clear of the screen edge
	});
	it('goes above the list when there is no room below', () => {
		const low = { left: 74, right: 324, top: 780, bottom: 840 };
		expect(positionCompletionInfo(view, low, { ...low, bottom: 800 }, { left: 0, right: 300, top: 0, bottom: 40 }, { left: 0, right: 390, top: 0, bottom: 844 }, tooltip).style).toMatch(/^bottom: 60px;/);
	});
	it('on a wide screen, sits beside the list level with the selected option, as before', () => {
		const out = positionCompletionInfo(view, list, option, { left: 0, right: 300, top: 0, bottom: 40 }, { left: 0, right: 1440, top: 0, bottom: 900 }, tooltip);
		expect(out.class).toBe('cm-completionInfo-right');
		expect(out.style).toMatch(/^top: 0px;/);
	});
});

describe('card-tag: completes one word per axis under its renamed key', () => {
	it('after a color word, offers the other axes and not a second color', async () => {
		const { nextAxisWords } = await import('./editor-complete');
		const words = ['color', 'neutral', 'bare', 'small', 'large', 'corner', 'band', 'start', 'end'];
		const next = nextAxisWords('card-tag', 'neutral ', words);
		expect(next).not.toContain('color');
		expect(next).not.toContain('bare');
		expect(next).toEqual(expect.arrayContaining(['small', 'band', 'start']));
	});
});
