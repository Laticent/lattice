// @critical: type and keep the text
import { execFileSync } from 'node:child_process';
import { browserExit, exitLine, watchBrowser } from './browser-exit';
import { expect, test } from './studio-fixture';

// THE BROWSER-EXIT REPORT NAMES HOW A BROWSER ENDED (browser-exit.ts). Each test launches a browser of its own, beside
// the worker's (which the auto fixture has already claimed), so killing it leaves the worker's browser alone.

/** The browser's own process: the watched one, or for a launcher script (WebKit's `pw_run.sh`) the child it started. */
function browserPid(pid: number, wrapper: boolean): number {
	if (!wrapper) return pid;
	const kids = execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
	expect(kids, 'the launcher script started one browser').toHaveLength(1);
	return Number(kids[0]);
}

// `desktop` and `gecko` take `@gecko`; `webkit-tablet` takes its own tag only.
for (const tag of ['@gecko', '@webkit-tablet']) {
	test(`${tag} a browser killed mid-test is reported with its signal, and its own, not the worker's`, async ({ browser }) => {
		const own = await browser.browserType().launch();
		const watch = watchBrowser(own);
		expect(watch, 'the launched browser\'s process was found').not.toBeNull();
		expect(watch?.pid, 'the watch is on the new browser, not the worker\'s').not.toBe(watchBrowser(browser)?.pid);
		const page = await own.newPage();
		await page.goto('about:blank');
		const closed = new Promise<void>((resolve) => own.once('disconnected', () => resolve()));
		process.kill(browserPid(watch?.pid as number, watch?.wrapper ?? false), 'SIGKILL');
		await closed;
		const line = exitLine(await browserExit(watch));
		if (watch?.wrapper) expect(line).toMatch(/^exitCode=137 signal=null pid=\d+ \(the browser behind the launcher script ended on SIGKILL\)$/);
		else expect(line).toMatch(/^exitCode=null signal=SIGKILL pid=\d+$/);
		expect(browser.isConnected(), 'the worker\'s browser is untouched').toBe(true);
	});

	test(`${tag} a browser closed cleanly is reported as a clean exit, not a crash`, async ({ browser }) => {
		const own = await browser.browserType().launch();
		const watch = watchBrowser(own);
		await own.close();
		expect(exitLine(await browserExit(watch))).toMatch(/^exitCode=0 signal=null pid=\d+$/);
	});
}
