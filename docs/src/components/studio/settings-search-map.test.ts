import { describe, expect, it } from 'vitest';
import { filterSettingsGroups } from './settings-map';

const found = (q: string) => filterSettingsGroups(q).flatMap((g) => g.sections.map((s) => s.label));

describe('Settings search: what people type finds the right section', () => {
	it.each([
		['api key', ['OpenRouter', 'Other providers']],
		['claude', ['Models', 'Other providers']],
		['gpt', ['Models', 'Other providers']],
		['log in', ['OpenRouter']],
		['night', ['Appearance']],
		['font', ['Appearance']],
		['tts', ['Narration']],
		['sound', ['Narration']],
		['money', ['Spend and limits']],
		['privacy', ['Storage and backup']],
		['reset', ['Storage and backup']],
		['offline', ['Other providers']],
		['print', ['Export']],
		['error log', ['Advanced']],
		['version', ['Tours and help']],
		['update', ['Tours and help']],
	])('%s → %j', (q, want) => {
		expect(found(q)).toEqual(want);
	});

	it('repairs a typo only when nothing matched as typed', () => {
		// "speed" is one edit from "spend": it must find Narration's pace, not Spend as well.
		expect(found('speed')).toEqual(['Narration']);
		// "model" is one edit from "mode": Models only, not every section that says "mode".
		expect(found('model')).toEqual(['Models']);
		expect(found('language model')).toEqual(['Models']);
		// A real typo with no exact hit still lands: "gemni" reaches Other providers through the repair.
		expect(found('gemni')).toContain('Other providers');
	});

	it('an empty query keeps every section', () => {
		expect(found('').length).toBe(found('   ').length);
		expect(found('')).toContain('Advanced');
	});
});
