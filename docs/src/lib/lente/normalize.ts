// The one text normalization (spine §3), a leaf both doc.ts and apply.ts read, so neither imports the other for it.

/** The one normalization (spine §3): BOM dropped, line ends folded to LF. A fingerprint also drops leading and trailing
 *  blank lines; trailing whitespace on each line is kept. */
export function normalizeText(text: string): string {
	const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
	return t.includes('\r') ? t.replace(/\r\n?/g, '\n') : t;
}


/** The one normalization's unit form (spine §3), the same function the typing passes compare with: BOM dropped, line
 *  ends folded to LF, blank lines at either edge dropped, every other byte kept. A linear scan: the regex it replaces
 *  (`(?:\n[ \t]*)+$`) retried from every line end, and ran on every unit of a 1,000-slide deck per op. */
export function normalizeUnit(text: string): string {
	const t = normalizeText(text);
	const blank = (c: number) => c === 32 || c === 9;
	// Leading: past every whole line that holds only spaces and tabs.
	let a = 0;
	for (let i = 0; i < t.length; i++) {
		const c = t.charCodeAt(i);
		if (c === 10) a = i + 1;
		else if (!blank(c)) break;
	}
	// Trailing: back to the last line end that only blank lines follow.
	let b = t.length;
	for (let i = t.length - 1; i >= a; i--) {
		const c = t.charCodeAt(i);
		if (c === 10) b = i;
		else if (!blank(c)) break;
	}
	return a === 0 && b === t.length ? t : t.slice(a, b);
}
