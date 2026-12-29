import { expect, it } from 'vitest';
import { surelyComputer } from './two-tab-fix';

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

it.each([
	['a Mac', MAC, 'MacIntel', 0, true],
	['a Windows PC', WINDOWS, 'Win32', 0, true],
	['a Windows laptop with a touch screen', WINDOWS, 'Win32', 10, true],
	['a Linux PC', LINUX, 'Linux x86_64', 0, true],
	['an iPad, which says it is a Mac', MAC, 'MacIntel', 5, false],
	['an iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1', 'iPhone', 5, false],
	['an iPhone asking for the desktop site', MAC, 'iPhone', 5, false],
	['an Android phone', 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36', 'Linux armv8l', 5, false],
	['an Android phone asking for the desktop site', LINUX, 'Linux armv8l', 5, false],
	['a Linux laptop with a touch screen, which looks the same', LINUX, 'Linux x86_64', 10, false],
])('%s', (_, userAgent, platform, maxTouchPoints, on) => {
	expect(surelyComputer({ userAgent, platform, maxTouchPoints })).toBe(on);
});
