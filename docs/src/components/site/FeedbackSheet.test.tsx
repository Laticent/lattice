import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fitLog, LOG_CUT } from './FeedbackAttachLog';
import { FeedbackSheet } from './FeedbackSheet';

// "Attach the error log" (#4243; owner: "Attachable, with review"): off by default, read only when ticked, shown in
// full before anything leaves, and in the GitHub link only then. The docs site passes no log and gets no box.
const LOG = 'Feybon Studio error log, copied 2026-12-15T03:00:00.000Z\n1 session, 1 error.\n×1 TypeError: boom';

function setup(errorLog?: () => Promise<string>) {
	const user = userEvent.setup();
	render(<FeedbackSheet open onOpenChange={() => {}} prefill="Export drops the last slide" area="Studio" errorLog={errorLog} />);
	const sheet = within(screen.getByRole('dialog', { name: 'Send feedback' }));
	const href = () => decodeURIComponent((sheet.getByRole('link', { name: 'Open on GitHub' }).getAttribute('href') ?? '').replace(/\+/g, ' '));
	return { user, sheet, href };
}

describe('Attach the error log', () => {
	it('is off by default: the log is never read, and the link carries none of it', async () => {
		const errorLog = vi.fn(async () => LOG);
		const { sheet, href } = setup(errorLog);
		await waitFor(() => expect(href()).toContain('Export drops the last slide'));
		expect(await sheet.findByRole('checkbox', { name: 'Attach the error log' })).not.toBeChecked();
		expect(errorLog).not.toHaveBeenCalled();
		expect(href()).not.toContain('TypeError: boom');
	});

	it('ticked, shows the whole log for review and only then puts it in the link; unticked, takes it out', async () => {
		const { user, sheet, href } = setup(async () => LOG);
		await user.click(await sheet.findByRole('checkbox', { name: 'Attach the error log' }));
		await waitFor(() => expect(sheet.getByRole('textbox', { name: 'The error log that goes along' })).toHaveValue(LOG));
		expect(href()).toContain('TypeError: boom');
		expect(href()).toContain('<summary>Error log</summary>');
		await user.click(sheet.getByRole('checkbox', { name: 'Attach the error log' }));
		expect(sheet.queryByRole('textbox', { name: 'The error log that goes along' })).toBeNull();
		expect(href()).not.toContain('TypeError: boom');
	});

	it('a log that cannot be read says so, and nothing of it goes along', async () => {
		const { user, sheet, href } = setup(() => Promise.reject(new Error('no storage')));
		await user.click(await sheet.findByRole('checkbox', { name: 'Attach the error log' }));
		await waitFor(() => expect(sheet.getByRole('textbox', { name: 'The error log that goes along' })).toHaveValue('The error log could not be read here, so none goes along.'));
		expect(href()).not.toContain('no storage');
		expect(href()).not.toContain('<summary>Error log</summary>');
	});

	it('a log too long for GitHub\'s link is cut to fit, and the box shows exactly what goes (#4243 checker)', async () => {
		const long = Array.from({ length: 400 }, (_, i) => `×1 TypeError: session ${i} broke at line ${i * 7}`).join('\n');
		const { user, sheet, href } = setup(async () => long);
		await user.click(await sheet.findByRole('checkbox', { name: 'Attach the error log' }));
		const box = sheet.getByRole('textbox', { name: 'The error log that goes along' });
		await waitFor(() => expect((box as HTMLTextAreaElement).value).toContain('Older lines cut'));
		const shown = (box as HTMLTextAreaElement).value;
		const link = sheet.getByRole('link', { name: 'Open on GitHub' }).getAttribute('href') ?? '';
		expect(link.length).toBeLessThanOrEqual(7000);
		// What the box shows is what the issue carries, folded block closed, and the generic "truncated" note never fires.
		expect(href()).toContain(shown);
		expect(href()).toContain('</details>');
		expect(href()).not.toContain('truncated to fit');
		expect(shown.startsWith('×1 TypeError: session 0 ')).toBe(true);
	});

	it('names what goes along: the surface\'s own context lines, and the log only if attached', () => {
		render(<FeedbackSheet open onOpenChange={() => {}} area="Studio" context={{ Deck: 'Q3 plan', Theme: 'cuoio' }} errorLog={async () => LOG} />);
		expect(screen.getByText(/with the deck and theme names, and the error log if you attach it\. GitHub shows all of it before you post\./)).toBeTruthy();
	});

	it('in the Studio the version and build go along, and in the desktop app its own version too', async () => {
		document.head.insertAdjacentHTML('beforeend', '<meta name="feybon-build" content="1.0.0 96eab81 2027-01-01">');
		vi.stubGlobal('__TAURI_INTERNALS__', { invoke: async () => '0.1.0' });
		const { sheet, href } = setup(async () => LOG);
		await waitFor(() => expect(href()).toContain('**Desktop app:** 0.1.0'));
		expect(href()).toContain('**Version:** 1.0.0');
		expect(href()).toContain('**Build:** 96eab81, January 1, 2027');
		expect(sheet.getByText(/Your Feybon version, page, screen size and browser go along/)).toBeTruthy();
		vi.unstubAllGlobals();
		document.head.querySelector('meta[name="feybon-build"]')?.remove();
	});

	it('a typed message too long for the link says where the full text is, not a Copy report this popup lacks', () => {
		render(<FeedbackSheet open onOpenChange={() => {}} prefill={'x'.repeat(9000)} />);
		const link = decodeURIComponent((screen.getByRole('link', { name: 'Open on GitHub' }).getAttribute('href') ?? '').replace(/\+/g, ' '));
		expect(link).toContain('Your full text is still in the feedback popup: open it again to copy the rest.');
		expect(link).not.toContain('Copy report');
	});

	it('and the hint is true: a cut report keeps its draft after Open on GitHub', async () => {
		const user = userEvent.setup();
		const long = 'y'.repeat(9000);
		const { rerender } = render(<FeedbackSheet open onOpenChange={() => {}} prefill={long} />);
		await user.click(screen.getByRole('link', { name: 'Open on GitHub' }));
		rerender(<FeedbackSheet open onOpenChange={() => {}} prefill="" />);
		expect(screen.getByRole('textbox', { name: 'Feedback for the Feybon team' })).toHaveValue(long);
	});

	it('fitLog keeps whole lines, newest first, and says where it cut', () => {
		const log = 'a\nbb\nccc\ndddd';
		expect(fitLog(log, () => true)).toBe(log);
		expect(fitLog(log, (l) => l.endsWith(LOG_CUT) && l.length <= 5 + LOG_CUT.length)).toBe(`a\nbb${LOG_CUT}`);
		expect(fitLog(log, () => false)).toBeNull();
	});

	it('on the docs site (no log passed) there is no box', () => {
		const { sheet } = setup();
		expect(sheet.queryByRole('checkbox', { name: 'Attach the error log' })).toBeNull();
	});
});
