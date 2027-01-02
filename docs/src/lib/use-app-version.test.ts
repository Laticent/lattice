import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BUILD_META } from './running-build.mjs';

// The tag is read once, as the page loads, so each case loads the module after its own tag.
async function versionLine() {
	const meta = Object.assign(document.createElement('meta'), { name: BUILD_META, content: '1.0.0 96eab81 2027-01-01' });
	document.head.append(meta);
	vi.resetModules();
	const { useVersionLine } = await import('./use-app-version');
	return renderHook(() => useVersionLine()).result;
}

afterEach(() => {
	vi.unstubAllGlobals();
	document.head.querySelector(`meta[name="${BUILD_META}"]`)?.remove();
});

it('a report from a browser names the version and the build', async () => {
	expect((await versionLine()).current).toBe('1.0.0 96eab81 2027-01-01');
});

it("a report from the desktop app adds the app's own version", async () => {
	vi.stubGlobal('__TAURI_INTERNALS__', { invoke: async () => '0.1.0' });
	const line = await versionLine();
	await waitFor(() => expect(line.current).toBe('1.0.0 96eab81 2027-01-01, desktop app 0.1.0'));
});
