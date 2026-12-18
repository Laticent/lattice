// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { GOOGLE_CLIENT_ID } from './config';

describe('the Google client ID', () => {
	it('is a Google web client ID: a project number, a key, and Google’s suffix', () => {
		expect(GOOGLE_CLIENT_ID).toMatch(/^\d+-[a-z0-9]{32}\.apps\.googleusercontent\.com$/);
	});
});
