import { beforeEach, describe, expect, it } from 'vitest';
import { __resetSentinelForTest, newRecord, SESSION_PREFIX, type SessionRecord } from './crash-sentinel';
import { formatErrorLog } from './error-log';

const T0 = Date.now() - 3_600_000;

/** A record that ended cleanly, unless `over` says otherwise. */
function rec(over: Partial<SessionRecord> = {}): SessionRecord {
	return newRecord(over.id ?? 'sess-1', T0, { lastBeat: T0 + 60_000, ...over });
}

describe('formatErrorLog — the error log a person copies', () => {
	beforeEach(() => {
		localStorage.clear();
		__resetSentinelForTest();
	});

	it('says plainly when nothing is recorded', () => {
		const log = formatErrorLog(T0);
		expect(log).toContain('0 sessions, 0 errors.');
		expect(log).toContain('No sessions recorded yet.');
		expect(log).toContain('Kept on this device only.');
	});

	it('lists a session that closed CLEANLY too, with each folded error, where it came from and when', () => {
		const clean = rec({
			id: 'clean',
			closed: true,
			page: '/studio/',
			ua: 'TestBrowser/1',
			errorCount: 4,
			errorGroups: [
				{ message: 'TypeError: x is undefined', n: 3, firstT: 1_900, lastT: 25_700, file: '/_astro/a.js', line: 12, source: 'console.error' },
				{ message: 'Script error.', n: 1, firstT: 4_000, lastT: 4_000, opaque: true, source: 'window.onerror' },
			],
			lastError: { message: 'TypeError: x is undefined', stack: 'TypeError: x is undefined\n  at f (/_astro/a.js:12:3)', t: 25_700 },
			failedLoads: ['/_astro/missing.js'],
		});
		localStorage.setItem(SESSION_PREFIX + clean.id, JSON.stringify(clean));
		const log = formatErrorLog(T0 + 120_000);
		expect(log).toContain('1 session, 4 errors.');
		expect(log).toContain('Browser: TestBrowser/1');
		expect(log).toContain('closed cleanly, /studio/');
		expect(log).toMatch(/×3 TypeError: x is undefined \(\/_astro\/a\.js:12\) \[console\.error\] \+1\.9s to \+25\.7s/);
		expect(log).toContain('(the browser hid the details: likely not Studio code)');
		expect(log).toContain('    at f (/_astro/a.js:12:3)');
		expect(log).toContain('Failed to load: /_astro/missing.js');
	});

	it('puts the newest session first, and marks a session with no errors', () => {
		const older = rec({ id: 'older', startedAt: T0, closed: true });
		const newer = rec({ id: 'newer', startedAt: T0 + 600_000, lastBeat: T0 + 660_000, errorCount: 1, errorGroups: [{ message: 'boom', n: 1, firstT: 10, lastT: 10 }] });
		for (const r of [older, newer]) localStorage.setItem(SESSION_PREFIX + r.id, JSON.stringify(r));
		const log = formatErrorLog(T0 + 700_000);
		expect(log.indexOf('boom')).toBeLessThan(log.indexOf('No errors.'));
		expect(log).toContain('ended without closing');
		expect(log).toContain('2 sessions, 1 error.');
	});

	it('reads only what is stored: no deck text reaches it, because none is recorded', () => {
		const r = rec({ id: 'ctx', closed: true, context: { deck: 'Board review' } });
		localStorage.setItem(SESSION_PREFIX + r.id, JSON.stringify(r));
		expect(formatErrorLog(T0)).not.toContain('Board review');
	});
});
