// The one section rule (lib/core/section-boundary.mjs) and its gate.
//
// The owner, 2026-12-18: every divider opens a section, light or dark; `light` and `dark` only choose its look (event
// 2a27495f); and one shared model decides it (event 2fdadcd2). Before this, three places decided section boundaries and two
// of them read the color/layout word `light`, so a deck with a `divider light` showed one section count in Present and
// the Lente outline and another in its agenda and numbers (HARD RULE #1).
//
// This file holds three things:
//   1. THE LOCK: one deck with `divider light numbered`, one section count in every reader.
//   2. THE BLINDNESS: the rule reads no color, layout or variant word.
//   3. THE GATE: no code outside the rule decides a section boundary by naming `divider` itself.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { opensSection, SECTION_COMPONENT } from '../../../lib/core/section-boundary.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

describe('the lock: a `divider light` opens a section in every reader', () => {
	const slide = (cls, body) => `<!-- @meta{class=${cls}} -->\n\n${body}`;
	const slides = [
		slide('agenda', '## Agenda.'),
		slide('divider numbered', '# One'),
		'## Body one',
		slide('divider light numbered', '# A closer look'),
		'## Body two',
		slide('divider dark numbered', '# Two'),
		'## Body three',
	];
	const src = `---\ntheme: indaco\n---\n\n${slides.join('\n\n---\n\n')}\n`;
	const NAMES = ['One', 'A closer look', 'Two'];

	it('the agenda fill lists all three dividers', () => {
		const { autoAgendaPlan } = require('../../../lib/core/agenda-autofill');
		assert.deepEqual(autoAgendaPlan(src)[0].items, NAMES);
	});
	it('the agenda lint counts what the fill counts', () => {
		const { agendaLintPlan } = require('../../../lib/authoring/lint-core');
		assert.equal(agendaLintPlan(src)[0].sections, 3);
	});
	it('the numbered stamps run 01, 02, 03, the light divider among them', () => {
		const { createEngine } = require('../../../lib/engine');
		const { html } = createEngine().render(src, 'indaco');
		const stamps = [...html.matchAll(/<h1[^>]*data-lat-section="(\d+)"[^>]*>([^<]*)/g)].map((m) => [m[2], m[1]]);
		assert.deepEqual(stamps, [['One', '01'], ['A closer look', '02'], ['Two', '03']]);
	});
	it("Present's rail groups the same three sections after the cover run", async () => {
		const { sectionsFromSlides } = await import('../../../docs/src/components/studio/present-sections.ts');
		assert.deepEqual(sectionsFromSlides(slides).map((s) => s.name), ['', ...NAMES]);
	});
	it("the Lente outline's `sections` fact names the same three", async () => {
		const { openDeck } = await import('../../../lib/core/lente-host.mjs');
		const { derivedFact } = await import('../../../lib/core/deck-facts.mjs');
		const titles = derivedFact(openDeck(src), 'sections').value.map((g) => g.title).filter(Boolean);
		assert.deepEqual(titles, NAMES);
	});
});

describe('the blindness: the rule reads what the slide is, never how it looks', () => {
	const { modifiers, variants } = require('../../../lib/core/component-variants.generated.js');
	const LOOKS = new Set([...modifiers, ...Object.values(variants).flat(), 'light', 'dark', 'color-light', 'color-dark']);
	LOOKS.delete(SECTION_COMPONENT);

	it('a divider opens a section whatever look word rides with it', () => {
		for (const w of LOOKS) {
			assert.equal(opensSection(['divider', w]), true, `divider ${w}`);
			assert.equal(opensSection(`${w} divider`), true, `${w} divider`);
		}
	});
	it('no look word opens a section on a slide that is not a divider', () => {
		for (const w of LOOKS) assert.equal(opensSection([w]), false, w);
		assert.equal(opensSection(''), false);
		assert.equal(opensSection(null), false);
	});
	it("the rule's code names no color or layout word", () => {
		const code = fs
			.readFileSync(path.join(ROOT, 'lib/core/section-boundary.mjs'), 'utf8')
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replace(/\/\/.*$/gm, '');
		assert.doesNotMatch(code, /light|dark|color|variant|layout/);
	});
});

// THE GATE. A boundary is decided by naming the component in code: `includes('divider')`, `classList.contains('divider')`,
// `=== 'divider'`, `section.divider`, a `divider` regex. Each such line outside the rule is either listed here with why it
// is not a section decision, or it fails. A new reader calls `opensSection` instead; it never needs a row here.
const Q = `['"\`]`;
const NAMES_DIVIDER = new RegExp(
	[
		`(includes|contains|has|indexOf|startsWith|endsWith|matches|closest|querySelector|querySelectorAll)\\(\\s*${Q}[^'"\`]*\\bdivider\\b`, // a method asked about the word or a selector naming it
		`[!=]==?\\s*${Q}divider${Q}`, // compared to it
		`${Q}divider${Q}\\s*[!=]==?`,
		`case\\s+${Q}divider${Q}`, // switched on it
		`\\[\\s*${Q}divider${Q}`, // a list holding it
		`${Q}[^'"\`]*\\.divider\\b(?!-)`, // a selector string naming the class
		'\\\\bdivider\\\\b', // a word-boundary regex
		'\\(\\^\\|(\\\\s| )\\)divider', // a class-token regex
		'\\[class~=\\s*["\']?divider', // an attribute selector
		'\\bSECTION_COMPONENT\\b', // the rule's constant, used as a reader's own check
	].join('|'),
);
const NOT_A_BOUNDARY = [
	['docs/src/components/studio/present/rehearsal.js', "if (comp === 'divider') return 'section';", "a pacing ROLE for rehearsal coaching (a short hinge), not a section count"],
	['docs/src/lib/calco/pptx.ts', "layout.look === 'divider'", 'the PowerPoint layout type (`secHead`) for a divider-looking layout; no section list'],
	['docs/src/lib/lente/suggest.ts', "info.form === 'divider'", "a lens-membership heuristic: the Evidence lens drops anchor slides; it decides membership, not boundaries"],
	['lib/authoring/review-core.js', "comp === 'divider' && tokens.includes('numbered')", "a heading-length check on the numbered divider's mark band, a layout concern"],
	['lib/export/player-core.mjs', "{ cls: '.divider', unless: ':not(.light)' }", "the player's force-dark color selector: how a divider looks, not whether it opens a section"],
	['lib/transformers/qr-general.js', 'section.divider.qr', 'the QR card selector for a divider that carries a code'],
	['tools/type-voice-audit.mjs', "k === 'divider' ? 'eyebrow (divider)'", 'an audit label for type roles'],
	['tools/type-voice-audit.mjs', "k === 'divider' ? 'heading: h2 (divider)'", 'an audit label for type roles'],
	['lib/core/bleed-ink.mjs', "const CENTERED = new Set(['divider', 'title', 'closing', 'quote', 'big-number']);", 'the layouts whose content is centered, for bleed ink: a look'],
	['lib/export/player-core.mjs', ":not(.title):not(.closing):not(.divider)", "the player's logo color selector: which slides keep their own ground, a look"],
	['docs/src/playground/single-slide-render.ts', 'recordHasWord(deck, \'divider\') || /<!--[^>]*\\b_?class', "a deliberate SUPERSET probe that a deck MENTIONS a divider, to decide whether the preview's section count is ambiguous; the count itself comes from opensSection"],
];

describe('the gate: no section boundary is decided outside the rule', () => {
	it('every line that names `divider` in code is the rule, or a listed non-boundary use', () => {
		const files = execFileSync('git', ['ls-files', 'lib', 'docs/src', 'tools', 'desktop'], { cwd: ROOT, encoding: 'utf8' })
			.split('\n')
			.filter((f) => /\.(js|mjs|cjs|ts|tsx)$/.test(f) && !/\.test\.|\.spec\.|\/test\/|\.generated\.|\/vendor\//.test(f))
			.filter((f) => f !== 'lib/core/section-boundary.mjs');
		const found = [];
		for (const f of files) {
			const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n');
			lines.forEach((line, i) => {
				if (/^\s*(\/\/|\*|\/\*)/.test(line) || !NAMES_DIVIDER.test(line)) return;
				const listed = NOT_A_BOUNDARY.some(([file, text]) => file === f && line.includes(text));
				if (!listed) found.push(`${f}:${i + 1}: ${line.trim()}`);
			});
		}
		assert.deepEqual(found, [], 'decide a section boundary with opensSection (lib/core/section-boundary.mjs), or list a non-boundary use here with why');
	});
	it('every listed non-boundary use still exists (no stale row)', () => {
		for (const [file, text, why] of NOT_A_BOUNDARY) {
			assert.ok(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(text), `${file}: "${text}" is gone; delete its row (${why})`);
		}
	});
	it('no reader of the rule pairs it with a color or layout word within a line of the call', () => {
		const readers = execFileSync('git', ['grep', '-l', 'section-boundary', '--', 'lib', 'docs/src'], { cwd: ROOT, encoding: 'utf8' })
			.split('\n')
			.filter((f) => f && !/\.test\.|\.md$/.test(f));
		assert.ok(readers.length >= 11, `expected the readers to import the rule, found ${readers.length}`);
		for (const f of readers) {
			const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n');
			lines.forEach((line, i) => {
				if (!/opensSection(Rule)?\(/.test(line)) return;
				// The call's own line and its neighbors: a condition split across lines (`opensSection(t) &&\n !t.includes('light')`)
				// is the same check.
				const near = lines.slice(Math.max(0, i - 1), i + 2).join('\n');
				assert.doesNotMatch(near, /['"`](light|dark|color-[a-z]+)['"`]/, `${f}:${i + 1} reads a look word beside the section rule`);
			});
		}
	});
});

// A HIDDEN divider opens no section, in every reader: the audience's view decides (the owner, 2026-11-06, and for the
// Lente outline on 2026-12-18, event 9c99e86f, "we want the sound solution").
describe('a hidden divider opens no section, in Lente as in the engine', () => {
	const slide = (meta, body) => `<!-- @meta{${meta}} -->\n\n${body}`;
	const deck = (...slides) => `---\ntheme: indaco\n---\n\n${slides.join('\n\n---\n\n')}\n`;

	it('the rule: a hidden divider opens none', () => {
		assert.equal(opensSection('divider', { hidden: true }), false);
		assert.equal(opensSection('divider', { hidden: false }), true);
	});
	it('Part 1, a hidden Part 2, Part 3: two sections in the Lente outline, not three', async () => {
		const { openDeck } = await import('../../../lib/core/lente-host.mjs');
		const { derivedFact } = await import('../../../lib/core/deck-facts.mjs');
		const src = deck(slide('layout=divider', '# Part 1'), '## a', slide('layout=divider, hide', '# Part 2'), '## b', slide('layout=divider', '# Part 3'), '## c');
		assert.deepEqual(derivedFact(openDeck(src), 'sections').value.map((g) => g.title), ['Part 1', 'Part 3']);
	});
	it("Lente's sections equal the engine's on every tracked deck with a hidden divider", async () => {
		const { openDeck } = await import('../../../lib/core/lente-host.mjs');
		const { derivedFact } = await import('../../../lib/core/deck-facts.mjs');
		const { createEngine } = require('../../../lib/engine');
		const engine = createEngine();
		const decks = execFileSync('git', ['ls-files', '*.md'], { cwd: ROOT, encoding: 'utf8' })
			.split('\n')
			.filter((f) => f && /^(examples|test\/integration\/baseline-decks|test\/fixtures)\//.test(f));
		let checked = 0;
		for (const f of decks) {
			const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
			if (!/\bhide\b/.test(src) || !/divider/.test(src)) continue;
			const { html } = engine.render(src, 'indaco');
			// The engine's sections, read off its render independently of the rule under test: each top-level slide whose
			// class holds `divider` and that the engine did not mark hidden.
			const opened = [...html.matchAll(/<section\b([^>]*)>/g)]
				.map((m) => m[1])
				.filter((attrs) => /\sid="\d+"/.test(attrs) && !/data-lattice-hidden="true"/.test(attrs))
				.filter((attrs) => /(?:^|\s)divider(?:\s|$)/.test((/\sclass="([^"]*)"/.exec(attrs) || [])[1] || '')).length;
			// Lente's sections: the outline's groups that have an opener (the lead run before the first opener has none).
			const lenteSections = openDeck(src).outline().groups.filter((g) => g.opener !== null).length;
			assert.equal(lenteSections, opened, `${f}: Lente ${lenteSections} sections, engine ${opened}`);
			checked++;
		}
		assert.ok(checked >= 1, `checked ${checked} decks with a hidden divider`);
	});
});
