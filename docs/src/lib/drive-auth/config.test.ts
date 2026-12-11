// @vitest-environment jsdom
/**
 * Which Google client the Studio signs in with: the committed ID, or, before one exists, an ID a page served from
 * localhost names in localStorage (a developer's own client, the e2e suite). lattice.style never reads that key.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clientId, GOOGLE_CLIENT_ID, LOCAL_CLIENT_ID_KEY } from './config';

afterEach(() => {
	localStorage.clear();
	vi.unstubAllGlobals();
});

const at = (hostname: string, protocol = 'http:') => vi.stubGlobal('location', { hostname, protocol });

describe('clientId', () => {
	it.skipIf(GOOGLE_CLIENT_ID !== '')('reads the local key on localhost only, and only a plausible ID', () => {
		localStorage.setItem(LOCAL_CLIENT_ID_KEY, 'dev.apps.googleusercontent.com');
		at('localhost');
		expect(clientId()).toBe('dev.apps.googleusercontent.com');
		at('127.0.0.1');
		expect(clientId()).toBe('dev.apps.googleusercontent.com');
		for (const host of ['lattice.style', 'pr-12.lattice-docs.pages.dev', 'localhost.evil.example']) {
			at(host);
			expect(clientId(), host).toBe('');
		}
		at('localhost', 'tauri:');
		expect(clientId(), 'the desktop app').toBe('');
		at('localhost', 'https:');
		expect(clientId()).toBe('');
		at('localhost');
		localStorage.setItem(LOCAL_CLIENT_ID_KEY, 'x" onload="alert(1)');
		expect(clientId()).toBe('');
	});
});
