// One warning for a storage step that fails quietly: a photo read, the photo records, the backup. Each of these paths
// keeps going on purpose (an empty shelf, a photo marked unreadable, a move that tries again next start), so the
// warning is the only trace of why a backup left a photo out (#3581).
//
// Every warning starts with `lattice: <where>:`, so a console filter or a test finds it by path. The same warning is
// said once per tab: the shelf lists its photos often, and one damaged file must not flood the console.

const said = new Set<string>();

/** An error as one line: its name and its message ("DataError: …"), or the value as text. Never throws: it runs inside
 *  catch blocks that must still swallow the error, so a value it cannot read (a throwing getter, a revoked Proxy, an
 *  object with no prototype) comes back as a fixed phrase. */
export function causeOf(err: unknown): string {
	try {
		const e = err as { name?: unknown; message?: unknown } | null;
		const name = typeof e?.name === 'string' ? e.name : '';
		const message = typeof e?.message === 'string' ? e.message : String(err);
		const line = name && name !== 'Error' && !message.startsWith(name) ? `${name}: ${message}` : message;
		// Split and trim, not one `\s*\n\s*` pattern: that pattern backtracks on a long run of whitespace (CodeQL).
		return line
			.split('\n')
			.map((part) => part.trim())
			.filter(Boolean)
			.join(' ');
	} catch {
		return 'an error that cannot be read';
	}
}

/** Warn `lattice: <where>: <what> (<cause>)`, once per tab for the same text. */
export function warnStorage(where: string, what: string, err?: unknown): void {
	const text = `lattice: ${where}: ${what}${err === undefined ? '' : ` (${causeOf(err)})`}`;
	if (said.has(text)) return;
	said.add(text);
	console.warn(text);
}

/** Tests only: say every warning again. */
export function resetStorageWarnings(): void {
	said.clear();
}
