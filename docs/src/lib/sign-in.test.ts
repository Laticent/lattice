import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DESKTOP_SIGN_IN_CALLBACK, signIn } from './sign-in';

// The sign-in seam's two hosts. Desktop: the `sign_in` command contract
// (desktop/src-tauri/src/lib.rs): the service URL built for the localhost callback, and the
// callback URL back (or null when the window closed). Web: the page itself goes to the service.

type W = Window & { __TAURI_INTERNALS__?: unknown };

describe('signIn — the Studio never leaves the screen on desktop', () => {
	const invoke = vi.fn();
	beforeEach(() => {
		invoke.mockReset();
		(window as W).__TAURI_INTERNALS__ = { invoke };
	});
	afterEach(() => {
		delete (window as W).__TAURI_INTERNALS__;
	});

	it('builds the URL for the localhost callback and hands both to the sign-in window', async () => {
		invoke.mockResolvedValue(`${DESKTOP_SIGN_IN_CALLBACK}?code=abc`);
		const begin = vi.fn(async (cb: string) => `https://openrouter.ai/auth?callback_url=${encodeURIComponent(cb)}`);
		const done = await signIn(begin, 'https://lattice.example/studio/');
		expect(begin).toHaveBeenCalledWith(DESKTOP_SIGN_IN_CALLBACK);
		expect(invoke).toHaveBeenCalledWith('sign_in', {
			url: `https://openrouter.ai/auth?callback_url=${encodeURIComponent(DESKTOP_SIGN_IN_CALLBACK)}`,
			callback: DESKTOP_SIGN_IN_CALLBACK,
		});
		expect(done).toEqual({ kind: 'returned', url: `${DESKTOP_SIGN_IN_CALLBACK}?code=abc` });
	});

	it('reports closed when the user closes the sign-in window', async () => {
		invoke.mockResolvedValue(null);
		expect(await signIn(async () => 'https://openrouter.ai/auth', 'x')).toEqual({ kind: 'closed' });
	});

	it('a second sign-in while one is open answers busy, and never begins a new one', async () => {
		let answer: (v: string | null) => void = () => {};
		invoke.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
		const begin = vi.fn(async (cb: string) => `https://openrouter.ai/auth?callback_url=${encodeURIComponent(cb)}`);
		const first = signIn(begin, 'x');
		await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
		expect(await signIn(begin, 'x')).toEqual({ kind: 'busy' });
		expect(begin, 'a second begin overwrites the open window\'s PKCE verifier').toHaveBeenCalledTimes(1);
		expect(invoke).toHaveBeenCalledTimes(1);
		answer(`${DESKTOP_SIGN_IN_CALLBACK}?code=abc`);
		expect(await first).toEqual({ kind: 'returned', url: `${DESKTOP_SIGN_IN_CALLBACK}?code=abc` });
		// Once it has answered, the next Connect starts a new sign-in.
		invoke.mockResolvedValueOnce(null);
		expect(await signIn(begin, 'x')).toEqual({ kind: 'closed' });
		expect(begin).toHaveBeenCalledTimes(2);
	});

	it('opens no window when there is no URL to open', async () => {
		expect(await signIn(async () => null, 'x')).toEqual({ kind: 'closed' });
		expect(invoke).not.toHaveBeenCalled();
	});
});

describe('signIn — web host', () => {
	it('sends the page itself to the service, with the web callback', async () => {
		const assign = vi.fn();
		const original = window.location;
		Object.defineProperty(window, 'location', { configurable: true, value: { ...original, set href(v: string) { assign(v); } } });
		try {
			const begin = vi.fn(async (cb: string) => `https://openrouter.ai/auth?cb=${cb}`);
			expect(await signIn(begin, 'https://lattice.example/studio/')).toEqual({ kind: 'navigated' });
			expect(begin).toHaveBeenCalledWith('https://lattice.example/studio/');
			expect(assign).toHaveBeenCalledWith('https://openrouter.ai/auth?cb=https://lattice.example/studio/');
		} finally {
			Object.defineProperty(window, 'location', { configurable: true, value: original });
		}
	});
});
