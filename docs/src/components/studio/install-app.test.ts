import { afterEach, describe, expect, it, vi } from 'vitest';
import { installState, isStandalone, promptInstall } from './install-app';

type ParkedWindow = Window & { __feybonInstallPrompt?: unknown };

afterEach(() => {
	(window as ParkedWindow).__feybonInstallPrompt = null;
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function mockStandalone(matches: boolean) {
	vi.spyOn(window, 'matchMedia').mockReturnValue({ matches } as MediaQueryList);
}

describe('install-app — state ladder', () => {
	it('standalone wins over everything', () => {
		mockStandalone(true);
		(window as ParkedWindow).__feybonInstallPrompt = { prompt: vi.fn() };
		expect(installState()).toBe('installed');
	});

	it('a parked Chromium prompt makes it promptable', () => {
		mockStandalone(false);
		(window as ParkedWindow).__feybonInstallPrompt = { prompt: vi.fn() };
		expect(installState()).toBe('promptable');
	});

	it('the desktop app is already installed', () => {
		mockStandalone(false);
		vi.stubGlobal('__TAURI_INTERNALS__', { invoke: vi.fn() });
		expect(installState()).toBe('installed');
	});

	it('no prompt and no iOS → unsupported (jsdom UA)', () => {
		mockStandalone(false);
		expect(installState()).toBe('unsupported');
	});

	it('isStandalone is false in a plain tab', () => {
		mockStandalone(false);
		expect(isStandalone()).toBe(false);
	});
});

describe('install-app — promptInstall', () => {
	it('drives the parked prompt and reports the user choice', async () => {
		const prompt = vi.fn(async () => {});
		(window as ParkedWindow).__feybonInstallPrompt = { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) };
		expect(await promptInstall()).toBe('accepted');
		expect(prompt).toHaveBeenCalledOnce();
		// consumed — a second call reports unavailable rather than throwing
		expect(await promptInstall()).toBe('unavailable');
	});

	it('reports unavailable with nothing parked', async () => {
		expect(await promptInstall()).toBe('unavailable');
	});
});
