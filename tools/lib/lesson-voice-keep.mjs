// What a recording run leaves in one clip folder: the entries of its voice.json, and the files to
// delete. Pure, so a failed run is testable without a voice (tools/record-lesson-voice.mjs).

/**
 * A line takes the clip just recorded, else the one it has under its current key, else the one it
 * had under an older voice or spelling: an old clip beats silence, and `--check` still reports the
 * line, because its key is not the current one. Files are pruned only once every line has its
 * current clip, so a run that failed or stopped early deletes nothing.
 * @template {{ key: string, text: string, file: string, bytes: number, speechMs: number, leadMs: number }} E
 * @param {{ texts: string[], keyOf: (text: string) => string, old: E[], recorded: Map<string, { bytes: number, speechMs: number, leadMs: number }>, files: string[] }} o
 * @returns {{ entries: Omit<E, 'track'>[], prune: string[] }}
 */
export function keepClips({ texts, keyOf, old, recorded, files }) {
	const there = new Set(files);
	const had = old.filter((l) => there.has(l.file));
	let finished = true;
	const entries = [];
	for (const text of texts) {
		const key = keyOf(text);
		const fresh = recorded.get(key);
		const prev = had.find((l) => l.key === key && l.text === text);
		if (!fresh && !prev) finished = false;
		const from = fresh ? { key, text, file: `${key}.mp3`, ...fresh } : (prev ?? had.find((l) => l.text === text));
		if (from) entries.push({ key: from.key, text, file: from.file, bytes: from.bytes, speechMs: from.speechMs, leadMs: from.leadMs });
	}
	const used = new Set(entries.map((e) => e.file));
	return { entries, prune: finished ? files.filter((f) => f.endsWith('.mp3') && !used.has(f)) : [] };
}
