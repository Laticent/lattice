import { readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WaitlistForm } from './sections';

// The privacy page says what this form sends (privacy.md §The email list). A field added here, or a
// renamed section there, fails, so someone has to read the text again. The wording itself is not checked.
describe('the email form and the privacy page', () => {
	it('sends the typed address and Buttondown’s form marker, nothing else', () => {
		const { container } = render(<WaitlistForm url={(p) => `/${p}`} />);
		const form = container.querySelector('form') as HTMLFormElement;
		expect(form.action).toBe('https://buttondown.com/api/emails/embed-subscribe/feybon');
		expect([...form.querySelectorAll('[name]')].map((el) => el.getAttribute('name'))).toEqual(['email', 'embed']);
	});

	it('links to the section that describes it', () => {
		const { container } = render(<WaitlistForm url={(p) => `/${p}`} />);
		expect(container.querySelector('form a')?.getAttribute('href')).toBe('/privacy/#the-email-list');
		expect(readFileSync('src/content/docs/privacy.md', 'utf8')).toContain('\n## The email list\n');
	});
});
