// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { createRequire } from 'node:module';
import { Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { splitTopLevel } from '../../../lib/core/slide-boundaries.mjs';
import { packVocabNames, withUnpackedNames } from '../components/studio/lint-vocab-names';
import { buildVocabSets, chunkStartLines, externalPluginsVersion, findingsToDiagnostics, inlineCodeRuns, setExternalPlugins, subscribeExternalPlugins, } from './editor-diagnostics.js';

const require = createRequire(import.meta.url);

const doc = (s: string) => Text.of(s.split('\n'));

describe('chunkStartLines', () => {
	it('maps human slide numbers to 1-based start lines (no front matter)', () => {
		// slide 1 starts at line 1; the `---` separator is line 3, so slide 2's chunk
		// starts on line 4 (the line right after the separator) — matching the
		// the Coach's existing reveal numbering.
		const starts = chunkStartLines('# A\n\n---\n\n# B\n');
		expect(starts[0]).toBe(1); // deck top (slide 0 / deck-level findings)
		expect(starts[1]).toBe(1); // slide 1
		expect(starts[2]).toBe(4); // slide 2
	});

	it('skips a front-matter block so slide 1 is the first real slide', () => {
		const src = '---\npalette: indaco\n---\n\n# A\n\n---\n\n# B\n';
		const starts = chunkStartLines(src);
		expect(starts[1]).toBe(4); // first content line after the closing `---`
		expect(starts[2]).toBe(8); // line after the slide separator
	});

	it("F12: `***`, `--- ` and a fenced `---` land the underline on the slide the lint numbered", () => {
		// Lines: 1 # A · 3 *** · 5 # B · 7-9 a fence holding `---` · 11 `--- ` · 13 # C
		const src = '# A\n\n***\n\n# B\n\n```\n---\n```\n\n--- \n\n# C\n';
		expect(chunkStartLines(src)).toEqual([1, 1, 4, 12]);
		// One start per written slide the kernel cuts (lib/core/slide-boundaries.mjs `splitTopLevel`).
		expect(chunkStartLines(src).length - 1).toBe(splitTopLevel(src).length);
	});
});

describe('buildVocabSets', () => {
	it('rehydrates arrays into the Sets/shape lint-core expects', () => {
		const sets = buildVocabSets({
			names: ['title', 'kpi'],
			modifiers: ['compact'],
			mapRegions: { us: { valid: ['CA'], names: ['California'] } },
			finishNames: ['none', 'atrium'],
			drawingNames: ['boardroom', 'sketch'],
			capacity: { kpi: { axis: 'item', hard: 4 } },
		});
		expect(sets.names instanceof Set).toBe(true);
		expect(sets.names.has('kpi')).toBe(true);
		expect(sets.modifiers.has('compact')).toBe(true);
		expect(sets.mapRegions?.us.valid.has('CA')).toBe(true);
		expect(sets.finishNames).toEqual(['none', 'atrium']);
		// The `drawing:` validator must survive rehydration too — without this forward
		// the browser/Drawing Board unknown-drawing rule is silently dead (only the CLI
		// catches a typo). Regression guard for the maker-checker #3 finding.
		expect(sets.drawingNames).toEqual(['boardroom', 'sketch']);
		expect(sets.capacity?.kpi.hard).toBe(4);
	});

	// The Studio's inline lint and the Coach read the vocab through this builder, and
	// every `*Names` list gates one `findUnknown*` rule in lint-core. When the builder
	// forwarded a hand-kept six, fifteen of those rules were dead in the Studio while
	// `lint:deck` still fired them. So: take the LIVE vocab down the same road
	// studio.astro ships it (packed, then unpacked by the island), and prove a bad value
	// on each register's key draws that register's warning.
	it('forwards every *Names register list, so each findUnknown* rule fires in the Studio', () => {
		const { loadAll } = require('../../../lib/components/index.js');
		const { buildVocab } = require('../../../lib/authoring/lint.js');
		const { lintTextWith } = require('../../../lib/authoring/lint-core.js');
		const live = buildVocab(loadAll());
		const shipped = withUnpackedNames({ names: [...live.names], modifiers: [...live.modifiers], packedNames: packVocabNames(live) });
		const sets = buildVocabSets(shipped) as unknown as Record<string, unknown>;
		const lists = Object.keys(live).filter((k) => k.endsWith('Names'));
		expect(lists.length).toBeGreaterThanOrEqual(21);
		// The front-matter key each list validates: camelCase → kebab-case, with the two
		// SHAPE registers named for the key rather than the style.
		// `finishAxisNames` are the strength and mask words on the `finish:` line, so a bad one draws `unknown-finish`.
		const keyFor = (list: string) => ({ stampShapeNames: 'stamp-shape', statusShapeNames: 'status-shape', pluginNames: 'plugins', finishAxisNames: 'finish' })[list] ?? list.replace(/Names$/, '').replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
		// `plugins:` predates the `unknown-<key>` convention: its rule is the singular `unknown-plugin`.
		const ruleFor = (key: string) => ({ plugins: 'unknown-plugin' })[key] ?? `unknown-${key}`;
		const silent = lists.filter((list) => {
			expect(sets[list], list).toEqual(live[list]);
			// `logo:` leads with its FILE, so a lone token is the file; the bad word follows one (lib/core/resolve-logo.js).
			// `theme:` warns only on a near miss of a theme: a far word is the old palette key, `key-renamed`'s.
			const value = list === 'logoNames' ? 'lattice zzqx-not-a-value' : list === 'themeNames' ? `${(live.themeNames as string[])[0]}x` : 'zzqx-not-a-value';
			const deck = `---\n${keyFor(list)}: ${value}\n---\n\n# A\n`;
			// Each register's own rule, `unknown-<key>` — not any `unknown-*`, which a
			// neighboring rule could satisfy while this one stays dead.
			return !lintTextWith(deck, sets).some((f: { rule: string }) => f.rule === ruleFor(keyFor(list)));
		});
		expect(silent, `a bad value on these registers draws no warning in the Studio: ${silent.join(', ')}`).toEqual([]);
		// …and a GOOD strength and mask stay quiet: without `finishAxisNames` the Studio would call `40` a misspelled finish.
		const axes = live.finishAxes as { strength: string[]; mask: string[] };
		const finish = `${(live.finishNames as string[]).find((n) => n !== 'none')} ${axes.strength[0]} ${axes.mask[0]}`;
		expect(lintTextWith(`---\nfinish: ${finish}\n---\n\n# A\n`, sets).filter((f: { rule: string }) => f.rule === 'unknown-finish')).toEqual([]);
	});

	// The slot contract rides the vocabulary as one packed string, not lint-core's bundle. Take it
	// down the road studio.astro ships it (modifier lists packed, contract as-is) and prove the
	// three contract rules fire in the Studio exactly as they do in `lint:deck`.
	it('carries the slot contract, so slot-contract, variant-inert and foreign-variant fire in the Studio', () => {
		const { loadAll } = require('../../../lib/components/index.js');
		const { buildVocab } = require('../../../lib/authoring/lint.js');
		const { lintTextWith } = require('../../../lib/authoring/lint-core.js');
		const live = buildVocab(loadAll());
		const uni = [...live.universalModifiers];
		const shipped = withUnpackedNames({
			names: [...live.names],
			modifiersPacked: [...live.modifiers].filter((t: string) => !uni.includes(t)).join(' '),
			universalModifiersPacked: uni.join(' '),
			packedNames: packVocabNames(live),
			slotContract: live.slotContract,
		});
		const deck = '---\npalette: indaco\n---\n\n<!-- @meta{layout=agenda} -->\n\n# A\n\n1. one\n2. two\n\n---\n\n<!-- @meta{layout=cards-grid, class=numbered} -->\n\n## B\n\n1. x\n   - y\n\n---\n\n<!-- @meta{layout=kpi, class=gallery} -->\n\n## C\n\n1. 3\n   - x\n';
		const rules = (v: unknown) => lintTextWith(deck, v).map((f: { rule: string; slide: number }) => `${f.slide} ${f.rule}`).filter((r: string) => /slot-contract|variant-inert|foreign-variant/.test(r)).sort();
		expect(rules(buildVocabSets(shipped))).toEqual(['1 slot-contract', '2 variant-inert', '3 foreign-variant']);
		expect(rules(buildVocabSets(shipped))).toEqual(rules(live));
		expect(new Set((shipped as unknown as { modifiers: string[] }).modifiers)).toEqual(live.modifiers);
	});

	it('tolerates an empty/missing vocab', () => {
		const sets = buildVocabSets(undefined);
		expect(sets.names.size).toBe(0);
		expect(sets.modifiers.size).toBe(0);
		expect(sets.mapRegions).toBeUndefined();
	});
});

describe('findingsToDiagnostics', () => {
	const src = '<!-- @meta{layout=cards-grid} -->\n\n## Title\n\n- **A.** body\n';
	const d = doc(src);

	it('anchors a finding to its line and underlines the trimmed content', () => {
		const [diag] = findingsToDiagnostics(d, [
			{ slide: 1, rule: 'card-style-inline-title', severity: 'error', line: '- **A.** body', message: 'inline title', fix: 'nest it' },
		]);
		const line = d.lineAt(diag.from);
		expect(line.text).toBe('- **A.** body');
		expect(diag.from).toBe(line.from); // no leading indent on this line
		expect(diag.to).toBe(line.to);
		expect(diag.severity).toBe('error');
		expect(diag.message).toContain('inline title');
		expect(diag.message).toContain('Fix: nest it'); // fix folded into the tooltip
	});

	it('underlines only the SPAN a finding names, not the whole line', () => {
		const pills = doc('## Title\n\nStatus is `{OK, tag}` and `{WM, circle}` today.\n');
		const [diag] = findingsToDiagnostics(pills, [
			{ slide: 1, rule: 'pill-shape-crowded', severity: 'warning', line: 'Status is `{OK, tag}` and `{WM, circle}` today.', span: '`{WM, circle}`', message: 'm' },
		]);
		expect(pills.sliceString(diag.from, diag.to)).toBe('`{WM, circle}`');
		// A span that is not on the matched line falls back to the whole line, never elsewhere.
		const [fallback] = findingsToDiagnostics(pills, [
			{ slide: 1, rule: 'r', severity: 'warning', line: 'Status is `{OK, tag}` and `{WM, circle}` today.', span: '`{GONE, circle}`', message: 'm' },
		]);
		expect(pills.sliceString(fallback.from, fallback.to)).toBe('Status is `{OK, tag}` and `{WM, circle}` today.');
	});

	it('uses the finding COLUMN, so two identical pills on a line each get their own underline', () => {
		const twice = doc('## Title\n\nx `{WM, circle}` y `{WM, circle}`\n');
		const line = 'x `{WM, circle}` y `{WM, circle}`';
		const diags = findingsToDiagnostics(twice, [
			{ slide: 1, rule: 'pill-shape-crowded', severity: 'warning', line, span: '`{WM, circle}`', col: 2, message: 'm' },
			{ slide: 1, rule: 'pill-shape-crowded', severity: 'warning', line, span: '`{WM, circle}`', col: 19, message: 'm' },
		]);
		const lineFrom = twice.line(3).from;
		expect(diags.map((d) => d.from - lineFrom)).toEqual([2, 19]);
	});

	it('maps a slide-0 front-matter finding onto its directive line', () => {
		const fmDoc = doc('---\nmarp: true\nfooter: "F `{WM, circle}`"\n---\n\n## A\n\ntext\n');
		const [diag] = findingsToDiagnostics(fmDoc, [
			{ slide: 0, rule: 'pill-shape-crowded', severity: 'warning', line: 'footer: "F `{WM, circle}`"', span: '`{WM, circle}`', col: 11, message: 'm' },
		]);
		expect(fmDoc.sliceString(diag.from, diag.to)).toBe('`{WM, circle}`');
	});

	it('starts the underline past leading indentation', () => {
		const indented = doc('<!-- @meta{layout=kpi} -->\n\n  - **A.** body\n');
		const [diag] = findingsToDiagnostics(indented, [
			{ slide: 1, rule: 'r', severity: 'warning', line: '- **A.** body', message: 'm' },
		]);
		const line = indented.lineAt(diag.from);
		expect(diag.from).toBe(line.from + 2); // two-space indent skipped
	});

	it('prefers the line the finding quoted VERBATIM over one that merely trims to it', () => {
		// A nested render-target key and a top-level one trim to the same characters. The
		// finding is about the INDENTED line, so quoting it with its indentation has to win —
		// on the trimmed match alone the squiggle landed on the innocent top-level line while
		// the message said it was indented.
		const nested = doc('---\nfluid: true\nnest:\n  fluid: true\n---\n\n# One\n');
		const [diag] = findingsToDiagnostics(nested, [
			{ slide: 0, rule: 'nested-render-target-key', severity: 'warning', line: '  fluid: true', message: 'indented' },
		]);
		expect(nested.lineAt(diag.from).number).toBe(4);
		// And the trimmed form still lands on the first line that trims to it — the behavior
		// every other rule relies on, since they all quote their line trimmed.
		const [plain] = findingsToDiagnostics(nested, [{ slide: 0, rule: 'r', severity: 'warning', line: 'fluid: true', message: 'm' }]);
		expect(nested.lineAt(plain.from).number).toBe(2);
	});

	it('falls back to the trimmed match when the verbatim line is not in the document', () => {
		// The indentation is a preference, not a requirement: a finding quoting `  - **A.**
		// body` on a document that indents it differently still lands on the line.
		const indented = doc('<!-- @meta{layout=kpi} -->\n\n   - **A.** body\n');
		const [diag] = findingsToDiagnostics(indented, [{ slide: 1, rule: 'r', severity: 'warning', line: '  - **A.** body', message: 'm' }]);
		expect(indented.lineAt(diag.from).number).toBe(3);
	});

	it('attaches a quick-fix action only for autofixable findings with an onFix hook', () => {
		const calls: unknown[] = [];
		const diags = findingsToDiagnostics(
			d,
			[
				{ slide: 1, rule: 'a', severity: 'error', line: '- **A.** body', message: 'm', autofixable: true },
				{ slide: 1, rule: 'b', severity: 'warning', line: '## Title', message: 'm' },
			],
			{ onFix: (_v: unknown, f: unknown) => calls.push(f) },
		);
		// Results are returned sorted by position: '## Title' (line 3) before
		// '- **A.** body' (line 5).
		const withAction = diags.filter((x) => x.actions);
		const without = diags.filter((x) => !x.actions);
		expect(withAction).toHaveLength(1);
		expect(without).toHaveLength(1);
		const fixable = withAction[0];
		const plain = without[0];
		expect(plain.from).toBeLessThan(fixable.from);
		expect(fixable.actions?.[0].name).toBe('Quick fix');
		expect(plain.actions).toBeUndefined();
		fixable.actions?.[0].apply({} as never, fixable.from, fixable.to);
		expect(calls).toHaveLength(1);
	});

	it('offers "Fix all N in this deck" when the rule has two or more line fixes, and runs that rule', () => {
		const rules: string[] = [];
		const two = doc('# One\n\n<!-- say: a -->\n\n<!-- say: b -->\n\n<!-- say: c -->\n');
		const say = (line: string) => ({ slide: 1, rule: 'note-key-retired', severity: 'error', line, message: 'm', autofixable: true });
		const opts = { onFix: () => {}, onFixRule: (_v: unknown, rule: string) => rules.push(rule) };
		const diags = findingsToDiagnostics(two, [say('<!-- say: a -->'), say('<!-- say: b -->'), say('<!-- say: c -->')], opts);
		expect(diags.map((x) => x.actions?.map((a) => a.name))).toEqual(Array(3).fill(['Quick fix', 'Fix all 3 in this deck']));
		diags[1].actions?.[1].apply({} as never, diags[1].from, diags[1].to);
		expect(rules).toEqual(['note-key-retired']);
		// One finding: the Quick fix is the whole job. A whole-deck rewrite: its one Quick fix already fixes the deck.
		expect(findingsToDiagnostics(two, [say('<!-- say: a -->')], opts)[0].actions).toHaveLength(1);
		const meta = { slide: 1, rule: 'legacy-directive-comment', severity: 'error', message: 'm', autofixable: true, rewrite: 'migrate-meta' };
		const whole = findingsToDiagnostics(two, [{ ...meta, line: '<!-- say: a -->' }, { ...meta, line: '<!-- say: b -->' }], opts);
		expect(whole.every((x) => x.actions?.length === 1)).toBe(true);
	});

	it('names the button after what it will do, and drops the prose fix it replaces', () => {
		// #1658: a tooltip that prints "Fix: set it to one of: …" underneath a button that
		// already does it reads as the tool knowing the answer and making you type it.
		const [diag] = findingsToDiagnostics(
			d,
			[{ slide: 1, rule: 'unknown-class', severity: 'warning', line: '<!-- @meta{layout=kpi} -->', message: 'unknown', fix: 'Check the spelling.', autofixable: true, didYouMean: 'kpi' }],
			{ onFix: () => {} },
		);
		expect(diag.actions?.[0].name).toBe('Fix: use “kpi”');
		expect(diag.message).toBe('unknown');
		expect(diag.message).not.toContain('Fix:');
	});

	it('keeps the prose fix when the kernel cannot apply it — guidance is all there is', () => {
		const [diag] = findingsToDiagnostics(
			d,
			[{ slide: 1, rule: 'r', severity: 'warning', line: '<!-- @meta{layout=kpi} -->', message: 'unknown', fix: 'Check the spelling.' }],
			{ onFix: () => {} },
		);
		expect(diag.actions).toBeUndefined();
		expect(diag.message).toContain('Fix: Check the spelling.');
	});

	it('falls back to the generic label when a fixable finding names no suggestion', () => {
		const [diag] = findingsToDiagnostics(
			d,
			[{ slide: 1, rule: 'card-style-inline-title', severity: 'error', line: '- **A.** body', message: 'm', autofixable: true }],
			{ onFix: () => {} },
		);
		expect(diag.actions?.[0].name).toBe('Quick fix');
	});

	it('offers no button when there is no onFix hook, even for an autofixable finding', () => {
		// The Coach panel renders the same findings without an editor to dispatch into.
		const [diag] = findingsToDiagnostics(d, [
			{ slide: 1, rule: 'unknown-class', severity: 'warning', line: '<!-- @meta{layout=kpi} -->', message: 'unknown', fix: 'Check the spelling.', autofixable: true, didYouMean: 'kpi' },
		]);
		expect(diag.actions).toBeUndefined();
		expect(diag.message).toContain('Fix: Check the spelling.');
	});

	it('prefers an exact line match over an earlier superset line', () => {
		const d2 = doc('<!-- @meta{layout=cards-grid} -->\n\n- foobar baz\n- foo\n');
		const [diag] = findingsToDiagnostics(d2, [{ slide: 1, rule: 'r', severity: 'warning', line: '- foo', message: 'm' }]);
		expect(d2.lineAt(diag.from).text).toBe('- foo'); // not the earlier `- foobar baz`
	});

	it('starts at `chunkLine`, so a finding on a heading-split slide skips the same line above it', () => {
		// One `---` chunk, two rendered slides (split: headings), the same line on both.
		const d3 = doc('## A\n\n- **Same.** body\n\n<!-- @meta{layout=cards-grid} -->\n\n## B\n\n- **Same.** body\n');
		const f = { slide: 1, rule: 'r', severity: 'warning', line: '- **Same.** body', message: 'm' } as const;
		expect(d3.lineAt(findingsToDiagnostics(d3, [f])[0].from).number).toBe(3);
		expect(d3.lineAt(findingsToDiagnostics(d3, [{ ...f, chunkLine: 4 }])[0].from).number).toBe(9);
	});

	it('falls back to the slide start when a finding has no line', () => {
		const [diag] = findingsToDiagnostics(d, [{ slide: 1, rule: 'r', severity: 'warning', message: 'm' }]);
		expect(d.lineAt(diag.from).number).toBe(1);
	});

	it('maps an unknown severity to info', () => {
		const [diag] = findingsToDiagnostics(d, [{ slide: 1, rule: 'r', severity: 'suggestion', message: 'm' } as never]);
		expect(diag.severity).toBe('info');
	});
});

describe('the shared plugin vocabulary has a version (importing a plugin must re-lint)', () => {
	it('moves, and tells subscribers, only when the plugins a lint could name change', () => {
		setExternalPlugins([]);
		const before = externalPluginsVersion();
		let heard = 0;
		const off = subscribeExternalPlugins(() => { heard++; });
		setExternalPlugins(['gantt-plugin'], ['gantt'], [[]]);
		expect(externalPluginsVersion()).toBe(before + 1);
		expect(heard).toBe(1);
		// The shell calls this on every plugin read: the same list is not news, or a re-lint would loop.
		setExternalPlugins(['gantt-plugin'], ['gantt'], [[]]);
		expect(externalPluginsVersion()).toBe(before + 1);
		expect(heard).toBe(1);
		// A plugin that gains an inline kind IS news: `@kind{…}` stops being unknown.
		setExternalPlugins(['gantt-plugin'], ['gantt'], [['chip']]);
		expect(heard).toBe(2);
		off();
		setExternalPlugins([]);
		expect(heard).toBe(2);
	});

	it('hands the lint the names it was just given, by the same reference it built its vocabulary from', () => {
		setExternalPlugins(['a-plug']);
		const sets = buildVocabSets({});
		expect(sets.externalPlugins).toEqual(['a-plug']);
		setExternalPlugins(['a-plug', 'b-plug']);
		expect(sets.externalPlugins).toEqual(['a-plug', 'b-plug']);
		setExternalPlugins([]);
	});
});

// The owner's lint card on an iPhone (2026-12-07) printed "`@Say` is not a note" with its backticks showing: the card
// drew the message as raw text. A backticked span now draws as <code>, built from text nodes only (HARD RULE #22).
describe('a lint card draws backticked spans as code', () => {
	it('splits a message into prose and code runs; an unpaired backtick stays literal', () => {
		expect(inlineCodeRuns('`@Say` is not an aside: write `@say{…}`.')).toEqual([
			{ code: true, text: '@Say' },
			{ code: false, text: ' is not an aside: write ' },
			{ code: true, text: '@say{…}' },
			{ code: false, text: '.' },
		]);
		expect(inlineCodeRuns('no code here')).toEqual([{ code: false, text: 'no code here' }]);
		expect(inlineCodeRuns('a ` alone')).toEqual([{ code: false, text: 'a ` alone' }]);
	});

	it('reads double-backtick spans and fence names the way the real lint messages write them (the checker on PR 3983)', () => {
		// A fence name is never a span: lint-core's `latticeplot` message names two fences.
		const fence = '```latticeplot is the pre-1.0 name; Lattice draws only ```functionplot, so this renders as code.';
		expect(inlineCodeRuns(fence)).toEqual([{ code: false, text: fence }]);
		// A double-backtick span holds single backticks (the `qr` and `hero` fixes).
		expect(inlineCodeRuns('Give it a value: ``- text `qr` ``.')).toEqual([
			{ code: false, text: 'Give it a value: ' },
			{ code: true, text: '- text `qr` ' }, // one end has a space, so CommonMark keeps it
			{ code: false, text: '.' },
		]);
		// A span never crosses the line break before `Fix:`.
		expect(inlineCodeRuns('a ` b\n\nFix: `c`')).toEqual([
			{ code: false, text: 'a ` b\n\nFix: ' },
			{ code: true, text: 'c' },
		]);
	});

	it('builds the card from text nodes and <code> elements only, so markup-like text stays text', () => {
		// A fake document: it records what the renderer creates, and has no innerHTML to reach for.
		const made: string[] = [];
		const fakeDoc = {
			createDocumentFragment: () => ({ parts: [] as unknown[], append(...n: unknown[]) { this.parts.push(...n); } }),
			createTextNode: (text: string) => (made.push(`text:${text}`), { text }),
			createElement: (tag: string) => {
				const el = { tag, textContent: '' };
				made.push(`el:${tag}`);
				return el;
			},
		};
		const doc = Text.of(['# A', '', '<!-- @Say{x} -->']);
		const [d] = findingsToDiagnostics(doc, [{ slide: 1, rule: 'note-malformed', severity: 'error', line: '<!-- @Say{x} -->', message: '`<img src=x onerror=alert(1)>` and `@Say`' }], [0]);
		const render = d.renderMessage;
		if (!render) throw new Error('a message with backticks sets renderMessage');
		const frag = render({ dom: { ownerDocument: fakeDoc as unknown as Document } }) as unknown as { parts: { tag?: string; textContent?: string; text?: string }[] };
		expect(made).toEqual(['el:code', 'text: and ', 'el:code']);
		expect(frag.parts.map((p) => (p.tag ? `<${p.tag}>${p.textContent}` : p.text))).toEqual(['<code><img src=x onerror=alert(1)>', ' and ', '<code>@Say']);
	});

	it('leaves a message with no backtick to the stock text rendering', () => {
		const doc = Text.of(['# A']);
		const [d] = findingsToDiagnostics(doc, [{ slide: 1, rule: 'x', severity: 'info', line: '# A', message: 'plain' }], [0]);
		expect(d.renderMessage).toBeUndefined();
	});
});

describe('title-missing: a text field with Done in place of a fix button', () => {
	const finding = { slide: 1, rule: 'title-missing', severity: 'warning', line: '> A quote.', message: 'This slide has no title.', fix: 'Write a title.', input: 'title', guess: 'Ada Slide' };
	it('draws the field only when the editor wires onTitle, and never a fix action', () => {
		const d = doc('> A quote.\n\n— Ada Slide');
		const [plain] = findingsToDiagnostics(d, [finding]);
		expect(plain.renderMessage).toBeUndefined();
		const got: string[] = [];
		const [wired] = findingsToDiagnostics(d, [finding], { onTitle: (_v: unknown, _f: unknown, t: string) => got.push(t), onFix: () => {} });
		expect(wired.actions).toBeUndefined();
		expect(typeof wired.renderMessage).toBe('function');
	});
});
