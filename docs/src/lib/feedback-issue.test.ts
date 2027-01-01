// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { describe, expect, it, vi } from 'vitest';
import { buildFeedbackIssueUrl, captureFeedbackContext } from './feedback-issue';

describe('buildFeedbackIssueUrl', () => {
	it('points at the studio-feedback issue template with no token/credential params', () => {
		const url = buildFeedbackIssueUrl({ category: 'bug', summary: 'Export hangs', details: 'It just spins.' });
		const parsed = new URL(url);
		expect(parsed.origin + parsed.pathname).toBe('https://github.com/Laticent/feybon/issues/new');
		expect(parsed.searchParams.get('template')).toBe('studio-feedback.yml');
		expect([...parsed.searchParams.keys()]).not.toContain('token');
	});

	it('prefixes the title by category and carries a feedback + category label', () => {
		const url = buildFeedbackIssueUrl({ category: 'idea', summary: 'Add dark-mode preview', details: '...' });
		const params = new URL(url).searchParams;
		expect(params.get('title')).toBe('[Idea] Add dark-mode preview');
		expect(params.get('labels')).toBe('feedback,enhancement');
	});

	it('deduplicates the label when the category label is already "feedback"', () => {
		const url = buildFeedbackIssueUrl({ category: 'other', summary: 'x', details: 'y' });
		expect(new URL(url).searchParams.get('labels')).toBe('feedback');
	});

	it('maps details and diagnostics onto the template field ids', () => {
		const url = buildFeedbackIssueUrl({
			category: 'confusing',
			summary: 'Where is Present?',
			details: 'Could not find the button.',
			context: { Page: '/studio/', Viewport: '1440×900' },
		});
		const params = new URL(url).searchParams;
		expect(params.get('details')).toBe('Could not find the button.');
		expect(params.get('diagnostics')).toBe('- **Page:** /studio/\n- **Viewport:** 1440×900');
	});

	it('omits empty context entries from the diagnostics block', () => {
		const url = buildFeedbackIssueUrl({ category: 'bug', summary: 's', details: 'd', context: { Deck: '', Page: '/studio/' } });
		expect(new URL(url).searchParams.get('diagnostics')).toBe('- **Page:** /studio/');
	});
});

describe('captureFeedbackContext', () => {
	it('folds in extra context and always stamps a Time', () => {
		const ctx = captureFeedbackContext({ Area: 'Studio', Deck: 'My deck' });
		expect(ctx.Area).toBe('Studio');
		expect(ctx.Deck).toBe('My deck');
		expect(ctx.Time).toBeTruthy();
	});

	it('names the copy the page is, and nothing on a page that does not say', () => {
		const page = (content: string | null) => ({ querySelector: () => (content ? { getAttribute: () => content } : null) });
		vi.stubGlobal('window', { location: { pathname: '/studio/', search: '' }, innerWidth: 1, innerHeight: 1 });
		vi.stubGlobal('document', page('1.0.0 96eab81 2027-01-01'));
		expect(captureFeedbackContext()).toMatchObject({ Version: '1.0.0', Build: '96eab81, January 1, 2027' });
		vi.stubGlobal('document', page(null));
		expect(captureFeedbackContext()).not.toHaveProperty('Version');
		vi.unstubAllGlobals();
	});
});
