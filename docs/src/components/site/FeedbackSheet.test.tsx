import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FeedbackSheet } from './FeedbackSheet';

// "Attach the error log" (#4243; owner: "Attachable, with review"): off by default, read only when ticked, shown in
// full before anything leaves, and in the GitHub link only then. The docs site passes no log and gets no box.
const LOG = 'Lattice Studio error log, copied 2026-12-15T03:00:00.000Z\n1 session, 1 error.\n×1 TypeError: boom';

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

	it('on the docs site (no log passed) there is no box', () => {
		const { sheet } = setup();
		expect(sheet.queryByRole('checkbox', { name: 'Attach the error log' })).toBeNull();
	});
});
