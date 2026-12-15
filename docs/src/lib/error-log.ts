// The error log, as text the person copies (Settings → Advanced → Error log → Copy log). Its own module, imported only
// by the lazy Settings sheet, so the Studio's boot bundle does not carry it (route budget): the recorder itself is
// `crash-sentinel.ts`, which loads at boot.
import { type ErrorGroup, elapsedLabel, isSessionRecord, liveSession, SESSION_PREFIX, type SessionRecord } from './crash-sentinel';

/** Every session record this browser holds. Read here, not through the recorder's own helpers, so the recorder (which
 *  loads at boot) exports nothing new for a module that loads only with Settings. An unreadable record is skipped. */
function storedSessions(): SessionRecord[] {
	const out: SessionRecord[] = [];
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const k = localStorage.key(i);
			if (!k?.startsWith(SESSION_PREFIX)) continue;
			try {
				const rec: unknown = JSON.parse(localStorage.getItem(k) ?? 'null');
				if (isSessionRecord(rec)) out.push(rec);
			} catch {
				/* one unreadable record costs only itself */
			}
		}
	} catch {
		/* no storage: an empty log */
	}
	return out;
}

/** One folded error, as a line of the error log. */
function errorLogLine(g: ErrorGroup): string {
	const where = g.file ? ` (${g.file}${g.line ? `:${g.line}` : ''})` : '';
	const when = g.n > 1 ? `${elapsedLabel(g.firstT)} to ${elapsedLabel(g.lastT)}` : elapsedLabel(g.firstT);
	const source = g.source ? ` [${g.source}]` : '';
	const opaque = g.opaque ? ' (the browser hid the details: likely not Studio code)' : '';
	return `  ×${g.n} ${g.message}${where}${source} ${when}${opaque}`;
}

/** One session of the error log, and how many errors it holds. */
function errorLogSession(r: SessionRecord): { lines: string[]; errors: number } {
	const ended = r.id === liveSession()?.id ? 'running now' : r.closed ? 'closed cleanly' : 'ended without closing';
	const lines = [`Session started ${new Date(r.startedAt).toISOString()}, ran ${elapsedLabel(r.lastBeat - r.startedAt).slice(1)}, ${ended}${r.page ? `, ${r.page}` : ''}`];
	const groups = Array.isArray(r.errorGroups) ? r.errorGroups : [];
	const failed = r.failedLoads ?? [];
	if (!groups.length && !r.lastError && !failed.length) return { lines: [...lines, '  No errors.'], errors: 0 };
	lines.push(...groups.map(errorLogLine));
	let errors = groups.reduce((n, g) => n + g.n, 0);
	if (!groups.length && r.lastError) {
		errors += 1;
		if (!r.lastError.stack) lines.push(`  ${r.lastError.message}`);
	}
	if (r.lastError?.stack) lines.push(`  Last error's stack:`, ...r.lastError.stack.split('\n').map((l) => `    ${l.trim()}`));
	lines.push(...failed.map((url) => `  Failed to load: ${url}`));
	return { lines, errors };
}

/**
 * The error log as plain text, for the person to copy: every session this device still holds, the one running
 * now included, newest first, with each error it saw. A crash report (`formatCrashReport`) covers only a session
 * that ended badly; this covers a session that closed cleanly too, since most errors worth a report are caught,
 * logged and survived. It reads only this device's records and sends nothing: the person copies it and decides
 * where it goes. Error messages and stacks are already clipped when recorded (`noteError`); deck text is never
 * recorded (the module header).
 */
export function formatErrorLog(now: number): string {
	const records = storedSessions().sort((a, b) => b.startedAt - a.startedAt);
	const sessions = records.map(errorLogSession);
	const errors = sessions.reduce((n, x) => n + x.errors, 0);
	const ua = records.find((r) => r.ua)?.ua;
	const lines = [
		`Lattice Studio error log, copied ${new Date(now).toISOString()}`,
		'Kept on this device only. Read it before you share it.',
		`${records.length} session${records.length === 1 ? '' : 's'}, ${errors} error${errors === 1 ? '' : 's'}.`,
		...(ua ? [`Browser: ${ua}`] : []),
	];
	for (const x of sessions) lines.push('', ...x.lines);
	if (!records.length) lines.push('', 'No sessions recorded yet.');
	return lines.join('\n');
}
