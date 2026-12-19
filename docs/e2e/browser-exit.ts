import { ChildProcess } from 'node:child_process';
import { constants } from 'node:os';
import type { Browser, TestInfo } from '@playwright/test';

// WHEN THE BROWSER DIES MID-TEST, SAY HOW. A browser that exits under a test fails it with "Target page, context or
// browser has been closed" and Playwright's "Browser logs", which it gathers at the disconnect, before the process
// has exited: so the logs never carry the exit code or the signal (Firefox, `divider-never-collapses.spec.ts`
// "quick flick" [gecko], 1 in 270, 2026-12-18: an OOM kill and a crash read the same). This records the browser
// process's own exit and its last output lines, and attaches them to the test that met it.
//
// Playwright spawns the browser in the worker process, so the browser is a `ChildProcess` of this process; it is
// found by its pipe flag, the one each engine is driven over. `_getActiveHandles` is Node's undocumented but
// long-stable handle list; if it is gone, `watchBrowser` returns null and the report says the exit was not seen.

const PIPE_FLAGS = ['-juggler-pipe', '--remote-debugging-pipe', '--inspector-pipe'];
const TAIL_LINES = 40;
/** How long to wait, after the disconnect, for the process to report its exit. */
const EXIT_WAIT_MS = 5000;
/** How long to wait, after the exit, for the last output lines (a dying browser's children write them as they go). */
const DRAIN_WAIT_MS = 2000;

/** `wrapper`: the process is a launcher script, not the browser (WebKit on Linux and macOS starts `pw_run.sh`, which runs
 *  the browser as its child), so a browser killed by signal N shows as the script's exit code 128 + N. */
export type BrowserExit = { pid: number | undefined; exitCode: number | null; signal: NodeJS.Signals | null; wrapper: boolean } | null;

/** `exit` settles when the process exits; `drained` when its output pipes close too (its children can hold them open). */
export type BrowserWatch = { pid: number | undefined; wrapper: boolean; tail: string[]; exit: Promise<BrowserExit>; drained: Promise<void> };

const watches = new WeakMap<Browser, BrowserWatch | null>();
const claimed = new Set<number>();

function browserProcesses(): ChildProcess[] {
	const handles = (process as unknown as { _getActiveHandles?: () => unknown[] })._getActiveHandles?.() ?? [];
	return handles.filter((h): h is ChildProcess => h instanceof ChildProcess && h.spawnargs.some((a) => PIPE_FLAGS.includes(a)));
}

/** Start watching `browser`'s process: its exit, and its last {@link TAIL_LINES} lines of output. Once per browser. */
export function watchBrowser(browser: Browser): BrowserWatch | null {
	if (watches.has(browser)) return watches.get(browser) ?? null;
	// The newest unclaimed browser process is this one: a worker launches its browsers one at a time.
	const child = browserProcesses()
		.filter((c) => c.pid !== undefined && !claimed.has(c.pid) && c.exitCode === null && c.signalCode === null)
		.at(-1);
	if (!child) {
		watches.set(browser, null);
		return null;
	}
	if (child.pid !== undefined) claimed.add(child.pid);
	const wrapper = child.spawnfile.endsWith('.sh');
	const tail: string[] = [];
	const keep = (stream: string) => (chunk: Buffer | string) => {
		for (const line of String(chunk).split('\n')) if (line.trim()) tail.push(`[${stream}] ${line}`);
		tail.splice(0, Math.max(0, tail.length - TAIL_LINES));
	};
	child.stdout?.on('data', keep('out'));
	child.stderr?.on('data', keep('err'));
	const exit = new Promise<BrowserExit>((resolve) => {
		child.once('exit', (exitCode, signal) => {
			if (child.pid !== undefined) claimed.delete(child.pid);
			resolve({ pid: child.pid, exitCode, signal, wrapper });
		});
	});
	const drained = new Promise<void>((resolve) => child.once('close', () => resolve()));
	const watch = { pid: child.pid, wrapper, tail, exit, drained };
	watches.set(browser, watch);
	return watch;
}

/** `promise`'s value, or null when it has not settled within `ms`. */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), ms);
	});
	try {
		return await Promise.race([promise, late]);
	} finally {
		clearTimeout(timer);
	}
}

/** The exit, once the process reports it, or null when it has not within `waitMs` (or was never watched). */
export async function browserExit(watch: BrowserWatch | null, waitMs = EXIT_WAIT_MS): Promise<BrowserExit> {
	return watch ? within(watch.exit, waitMs) : null;
}

/** The signal behind a launcher script's exit code: a shell exits 128 + N when its child dies on signal N. */
function wrappedSignal(exit: NonNullable<BrowserExit>): string | null {
	if (!exit.wrapper || exit.exitCode === null || exit.exitCode <= 128) return null;
	const n = exit.exitCode - 128;
	return Object.entries(constants.signals).find(([, v]) => v === n)?.[0] ?? `signal ${n}`;
}

/** One line naming how the browser ended: `exitCode=null signal=SIGKILL pid=123`, and for a launcher script whose
 *  browser died on a signal, `exitCode=137 signal=null pid=123 (the browser behind the launcher script ended on SIGKILL)`. */
export function exitLine(exit: BrowserExit): string {
	if (!exit) return 'the process exit was not seen';
	const behind = wrappedSignal(exit);
	return `exitCode=${exit.exitCode} signal=${exit.signal} pid=${exit.pid}${behind ? ` (the browser behind the launcher script ended on ${behind})` : ''}`;
}

/** Attach the exit and the last output lines to the test, as an annotation, an attachment and a stderr line. */
export async function reportBrowserExit(testInfo: TestInfo, watch: BrowserWatch | null): Promise<BrowserExit> {
	const exit = await browserExit(watch);
	if (watch) await within(watch.drained, DRAIN_WAIT_MS);
	const line = exitLine(exit);
	testInfo.annotations.push({ type: 'browser-exit', description: line });
	await testInfo.attach('browser-exit', { contentType: 'text/plain', body: [`the browser closed during the test: ${line}`, '', ...(watch?.tail ?? [])].join('\n') });
	console.error(`[browser-exit] ${testInfo.project.name} › ${testInfo.title}: ${line}`);
	return exit;
}

/** The body of the `browserExitWatch` auto fixture (studio-fixture.ts): watch the worker's browser through one test,
 *  and report it when it closes during that test. A close in worker teardown, after the test, is not reported. */
export async function watchThroughTest(browser: Browser, testInfo: TestInfo, use: () => Promise<void>): Promise<void> {
	const watch = watchBrowser(browser);
	let closed = false;
	const onClose = () => {
		closed = true;
	};
	browser.on('disconnected', onClose);
	try {
		await use();
	} finally {
		browser.off('disconnected', onClose);
		if (closed) await reportBrowserExit(testInfo, watch);
	}
}
