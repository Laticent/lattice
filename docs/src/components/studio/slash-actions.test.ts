import { describe, expect, it } from 'vitest';
import { matchSlash, promptFill, resolveSlash, slashItems, slashQuery } from './slash-actions';
import { COMMAND_DESCRIPTIONS, PROMPT_ACTIONS, SLASH_NAMES, type StudioCommand, type StudioCommandId } from './studio-commands';

const Icon = () => null;
const cmd = (id: StudioCommandId, label: string, keywords?: string[]): StudioCommand => ({ id, label, keywords, icon: Icon, group: 'actions', run: () => {} });
const COMMANDS = [cmd('present', 'Present', ['slideshow', 'full screen']), cmd('export-pdf', 'Export as PDF…', ['pdf', 'download']), cmd('workspace', 'Settings', ['preferences']), cmd('feedback', 'Send feedback'), cmd('new-deck', 'New deck', ['create']), cmd('slide-delete', 'Delete slide')];
const items = slashItems(COMMANDS);
const names = (q: string) => matchSlash(items, q).map((x) => x.slash);

describe('the registry: one /name per verb', () => {
	it('every command and prompt action has a unique, well-formed name', () => {
		const all = [...Object.values(SLASH_NAMES), ...PROMPT_ACTIONS.map((p) => p.slash)];
		expect(new Set(all).size).toBe(all.length);
		for (const n of all) expect(n).toMatch(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
		expect(Object.keys(SLASH_NAMES).sort()).toEqual(Object.keys(COMMAND_DESCRIPTIONS).sort());
	});
	it('six prompt actions, each with a label and an instruction', () => {
		expect(PROMPT_ACTIONS.map((p) => p.slash)).toEqual(['tighten', 'critique', 'notes', 'fact-check', 'shorten', 'summary']);
		for (const p of PROMPT_ACTIONS) expect(p.label && p.prompt.length > 20).toBeTruthy();
	});
	it('lists the prompt actions first, then only the commands the Studio offers now', () => {
		expect(items.map((x) => x.slash)).toEqual(['tighten', 'critique', 'notes', 'fact-check', 'shorten', 'summary', 'present', 'pdf', 'settings', 'feedback', 'new-deck', 'delete']);
	});
});

describe('slashQuery: the menu is open while the box holds /word and no space', () => {
	it.each([
		['/', ''],
		['/pdf', 'pdf'],
		['/Fact-ch', 'fact-ch'],
	])('%s opens it, filtering on %j', (input, q) => expect(slashQuery(input)).toBe(q));
	it.each(['', 'hello', '/feedback the export', '//', '//pdf', ' /pdf', 'a/pdf', '/pdf\n'])('%j keeps it shut', (input) => expect(slashQuery(input)).toBeNull());
});

describe('matchSlash: names first, then the row words', () => {
	it('an empty query lists everything in registry order', () => expect(names('')).toEqual(items.map((x) => x.slash)));
	it('an exact name comes first', () => expect(names('new-deck')[0]).toBe('new-deck'));
	it('a name prefix beats a word in a label', () => {
		expect(names('s')).toEqual(['shorten', 'summary', 'tighten', 'notes', 'settings', 'present', 'feedback', 'delete']);
	});
	it("groups by kind, the best match's group first, so the list order is the arrow-key order", () => {
		expect(names('de')).toEqual(['delete', 'new-deck', 'critique', 'fact-check', 'shorten']);
		expect(names('s').slice(0, 4)).toEqual(['shorten', 'summary', 'tighten', 'notes']);
	});
	it('a word inside a hyphenated name matches', () => expect(names('check')).toEqual(['fact-check']));
	it('labels and keywords match on a word start', () => {
		expect(names('export')).toEqual(['pdf']);
		expect(names('slideshow')).toEqual(['present']);
		expect(names('preferences')).toEqual(['settings']);
	});
	it('matches case-blind and drops what does not match', () => {
		expect(names('PDF')).toEqual(['pdf']);
		expect(names('zzz')).toEqual([]);
	});
});

describe('resolveSlash: what Send means', () => {
	it('plain text is a message', () => expect(resolveSlash('make it shorter', items)).toEqual({ kind: 'send', text: 'make it shorter' }));
	it('// sends a literal slash', () => {
		expect(resolveSlash('//pdf', items)).toEqual({ kind: 'send', text: '/pdf' });
		expect(resolveSlash('// is a comment', items)).toEqual({ kind: 'send', text: '/ is a comment' });
	});
	it('an exact name runs, with the words after it', () => {
		const r = resolveSlash('/Feedback  the export skips a slide ', items);
		expect(r.kind === 'run' && [r.item.slash, r.rest]).toEqual(['feedback', 'the export skips a slide']);
		const p = resolveSlash('/tighten', items);
		expect(p.kind === 'run' && [p.item.slash, p.rest]).toEqual(['tighten', '']);
		const ml = resolveSlash('/feedback\nline one\nline two', items);
		expect(ml.kind === 'run' && ml.rest).toBe('line one\nline two');
	});
	it('only a leading /name counts', () => {
		expect(resolveSlash('please /feedback', items)).toEqual({ kind: 'send', text: 'please /feedback' });
		expect(resolveSlash('/feedbacks', items)).toEqual({ kind: 'unknown', name: 'feedbacks' });
	});
	it('a slash that names no action is never sent', () => {
		expect(resolveSlash('/xyz more words', items)).toEqual({ kind: 'unknown', name: 'xyz' });
		expect(resolveSlash('/', items)).toEqual({ kind: 'unknown', name: '' });
		expect(resolveSlash('/pd', items)).toEqual({ kind: 'unknown', name: 'pd' });
	});
	it('a verb the Studio leaves out right now does not resolve', () => expect(resolveSlash('/fix-all', items).kind).toBe('unknown'));
});

describe('promptFill', () => {
	it('keeps the words typed after the name', () => {
		expect(promptFill('Tighten this.', '')).toBe('Tighten this.');
		expect(promptFill('Tighten this.', 'keep the title')).toBe('Tighten this. keep the title');
	});
});
