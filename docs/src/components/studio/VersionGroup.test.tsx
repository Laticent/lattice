import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILD_META } from '@/lib/running-build.mjs';
import { VersionGroup } from './VersionGroup';

function page(content: string) {
	const meta = document.createElement('meta');
	meta.name = BUILD_META;
	meta.content = content;
	document.head.append(meta);
}
const desktop = (invoke: (cmd: string) => Promise<unknown>) => vi.stubGlobal('__TAURI_INTERNALS__', { invoke });

afterEach(() => {
	vi.unstubAllGlobals();
	document.head.querySelector(`meta[name="${BUILD_META}"]`)?.remove();
});

describe('Settings › Version', () => {
	it('names the version and the build, and no app, in a browser', () => {
		page('1.0.0 96eab81 2027-01-01');
		render(<VersionGroup />);
		expect(screen.getByTestId('version')).toHaveTextContent(/^Feybon 1\.0\.0Build 96eab81, January 1, 2027$/);
	});

	it('says so on the test address, and nowhere else', () => {
		page('1.0.0-rc.2+test 96eab81 2027-01-01');
		const { unmount } = render(<VersionGroup />);
		expect(screen.getByTestId('version')).toHaveTextContent(/^Feybon 1\.0\.0-rc\.2\+testBuild 96eab81, January 1, 2027This is the test version\./);
		unmount();
		document.head.querySelector(`meta[name="${BUILD_META}"]`)?.remove();
		page('1.0.0-rc.2 96eab81 2027-01-01');
		render(<VersionGroup />);
		expect(screen.queryByText(/test version/)).toBeNull();
	});

	it("adds the desktop app's own version, which is the one its update prompt names", async () => {
		page('1.0.0 96eab81 2027-01-01');
		const invoke = vi.fn(async () => '0.1.0');
		desktop(invoke);
		render(<VersionGroup />);
		expect(screen.getByText('Feybon Studio Desktop')).toBeInTheDocument(); // the line is there before the answer
		expect(await screen.findByText('Feybon Studio Desktop 0.1.0')).toBeInTheDocument();
		expect(invoke).toHaveBeenCalledWith('plugin:app|version');
		expect(screen.getByText('Feybon 1.0.0')).toBeInTheDocument();
	});

	it('still names the build when the app does not answer', async () => {
		page('1.0.0 96eab81 2027-01-01');
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		desktop(async () => { throw new Error('not allowed'); });
		render(<VersionGroup />);
		await vi.waitFor(() => expect(warn).toHaveBeenCalled());
		expect(screen.getByTestId('version')).toHaveTextContent(/^Feybon Studio DesktopFeybon 1\.0\.0Build/);
		warn.mockRestore();
	});

	it('shows nothing on a page that does not say what it is', () => {
		const { container } = render(<VersionGroup />);
		expect(container).toBeEmptyDOMElement();
	});
});
