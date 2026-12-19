import { browserExit, exitLine, watchBrowser } from './browser-exit';
import { expect, test } from './studio-fixture';

// THE BROWSER-EXIT REPORT NAMES HOW A BROWSER ENDED (browser-exit.ts). Each test launches a browser of its own, beside
// the worker's (which the auto fixture has already claimed), so killing it leaves the worker's browser alone.

test('@gecko a browser killed mid-test is reported with its signal, and its own, not the worker\'s', async ({ browser }) => {
	const own = await browser.browserType().launch();
	const watch = watchBrowser(own);
	expect(watch, 'the launched browser\'s process was found').not.toBeNull();
	expect(watch?.pid, 'the watch is on the new browser, not the worker\'s').not.toBe(watchBrowser(browser)?.pid);
	const page = await own.newPage();
	await page.goto('about:blank');
	const closed = new Promise<void>((resolve) => own.once('disconnected', () => resolve()));
	process.kill(watch?.pid as number, 'SIGKILL');
	await closed;
	const exit = await browserExit(watch);
	expect(exitLine(exit)).toMatch(/^exitCode=null signal=SIGKILL pid=\d+$/);
	expect(browser.isConnected(), 'the worker\'s browser is untouched').toBe(true);
});

test('@gecko a browser closed cleanly is reported as a clean exit, not a crash', async ({ browser }) => {
	const own = await browser.browserType().launch();
	const watch = watchBrowser(own);
	await own.close();
	expect(exitLine(await browserExit(watch))).toMatch(/^exitCode=0 signal=null pid=\d+$/);
});
